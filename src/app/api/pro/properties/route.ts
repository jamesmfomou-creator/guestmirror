import { NextRequest } from "next/server";
import { requirePro, json } from "@/lib/b2b/auth";
import { addPropertySchema } from "@/lib/b2b/validation";
import { defaultPropertyName, detectPlatform, normalizeListingUrl } from "@/lib/platforms";
import { B2B_LIMITS } from "@/lib/b2b/quota";
import * as store from "@/lib/b2b/store";
import { toPropertyView } from "@/lib/b2b/portfolio";
import { airbnbAutoFetchEnabled, trackB2B } from "@/lib/b2b/runtime";

// Adds a property: from a listing link (platform recognised, nothing is
// fetched now) or a manual import (wording now, photos one by one after).
export async function POST(req: NextRequest) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { email } = auth.ctx;
  const parsed = addPropertySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Les informations envoyées ne sont pas valides." }, 400);
  const body = parsed.data;

  if ((await store.countProperties(email)) >= B2B_LIMITS.maxProperties) {
    return json({ error: `Tu as atteint la limite de ${B2B_LIMITS.maxProperties} logements.`, code: "too_many_properties" }, 409);
  }

  let listingUrl: string | null = null;
  let platform = body.kind === "manual" ? body.platform : null;
  if (body.url) {
    const detected = detectPlatform(body.url);
    if (!detected) return json({ error: "Ce lien ne semble pas valide.", code: "invalid_url" }, 400);
    listingUrl = normalizeListingUrl(body.url);
    platform = body.kind === "link" ? detected : platform;
  }
  if (body.kind === "link" && !listingUrl) return json({ error: "Ce lien ne semble pas valide.", code: "invalid_url" }, 400);

  const res = await store.insertProperty({
    ownerEmail: email,
    name: body.name?.trim() || (listingUrl ? defaultPropertyName(listingUrl) : "Logement"),
    platform: platform ?? "unknown",
    source: body.kind === "link" ? "link" : "manual",
    listingUrl,
    pmsProvider: null,
    externalRef: null,
    manualTitle: body.kind === "manual" ? (body.title ?? null) : null,
    manualDescription: body.kind === "manual" ? (body.description ?? null) : null,
    imagePaths: [],
    city: body.kind === "manual" ? (body.city ?? null) : null,
    propertyType: body.kind === "manual" ? (body.propertyType ?? null) : null,
    guestCapacity: body.kind === "manual" ? (body.guestCapacity ?? null) : null,
    nightlyPrice: body.kind === "manual" ? (body.nightlyPrice ?? null) : null,
  });
  if (!res.ok) return json({ error: "Ce logement est déjà dans ton espace.", code: "duplicate" }, 409);
  await trackB2B("b2b_property_added", email, { property_id: res.property.id, platform: res.property.platform, source: res.property.source });
  return json({ property: await toPropertyView(res.property, null, airbnbAutoFetchEnabled()) }, 201);
}
