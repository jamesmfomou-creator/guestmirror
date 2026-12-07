import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePro, json } from "@/lib/b2b/auth";
import { B2B_LIMITS } from "@/lib/b2b/quota";
import { BULK_MAX, planBulkLinks, type BulkLine } from "@/lib/b2b/bulkLinks";
import { defaultPropertyName } from "@/lib/platforms";
import * as store from "@/lib/b2b/store";
import { toPropertyView, type PropertyView } from "@/lib/b2b/portfolio";
import { airbnbAutoFetchEnabled, trackB2B } from "@/lib/b2b/runtime";

// Adds up to BULK_MAX Airbnb listings from pasted links, one per line. Same
// rules as the single "Par lien" add: the platform is recognised from the
// link, NOTHING is fetched (no page read, no AI, no credit). Whether a
// listing is read later, at analysis time, still depends on the Airbnb
// kill switch.

const bodySchema = z.object({ text: z.string().max(20_000) });

export async function POST(req: NextRequest) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { email } = auth.ctx;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "La liste envoyée n'est pas valide." }, 400);

  const owned = await store.listProperties(email);
  const lines: (BulkLine & { propertyId?: string })[] = planBulkLinks(
    parsed.data.text,
    owned.map((p) => p.listingUrl).filter((u): u is string => !!u)
  );
  if (lines.length === 0) return json({ error: "Colle au moins un lien Airbnb, un par ligne.", code: "empty" }, 400);

  let room = Math.max(0, B2B_LIMITS.maxProperties - owned.length);
  const added: PropertyView[] = [];
  const autoFetch = airbnbAutoFetchEnabled();
  for (const l of lines) {
    if (l.status !== "new" || !l.url) continue;
    if (room <= 0) {
      l.status = "over_limit";
      continue;
    }
    const res = await store.insertProperty({
      ownerEmail: email,
      name: defaultPropertyName(l.url),
      platform: "airbnb",
      source: "link",
      listingUrl: l.url,
      pmsProvider: null,
      externalRef: null,
      manualTitle: null,
      manualDescription: null,
      imagePaths: [],
      city: null,
      propertyType: null,
      guestCapacity: null,
      nightlyPrice: null,
    });
    if (!res.ok) {
      l.status = "already_added"; // added meanwhile (another tab)
      continue;
    }
    room--;
    l.propertyId = res.property.id;
    added.push(await toPropertyView(res.property, null, autoFetch));
  }
  await trackB2B("b2b_properties_bulk_added", email, {
    lines: lines.length,
    added: added.length,
    rejected: lines.length - added.length,
  });
  return json({ lines, added, max: BULK_MAX }, added.length ? 201 : 200);
}
