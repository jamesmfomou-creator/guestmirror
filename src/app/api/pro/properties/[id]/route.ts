import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePro, json } from "@/lib/b2b/auth";
import { updatePropertySchema } from "@/lib/b2b/validation";
import * as store from "@/lib/b2b/store";
import { toPropertyView } from "@/lib/b2b/portfolio";
import { airbnbAutoFetchEnabled, trackB2B } from "@/lib/b2b/runtime";

const idSchema = z.string().uuid();

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return json({ error: "Logement introuvable." }, 404);
  const parsed = updatePropertySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Les informations envoyées ne sont pas valides." }, 400);
  const b = parsed.data;
  const updated = await store.updateProperty(id, auth.ctx.email, {
    name: b.name,
    platform: b.platform,
    manualTitle: b.title,
    manualDescription: b.description,
    city: b.city,
    propertyType: b.propertyType,
    guestCapacity: b.guestCapacity,
    nightlyPrice: b.nightlyPrice,
  });
  if (!updated) return json({ error: "Logement introuvable." }, 404);
  const last = (await store.lastAnalyses([id]))[id] ?? null;
  return json({ property: await toPropertyView(updated, last, airbnbAutoFetchEnabled()) });
}

/** Removes the property from the dashboard; its reports stay in the account. */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!idSchema.safeParse(id).success || !(await store.archiveProperty(id, auth.ctx.email))) {
    return json({ error: "Logement introuvable." }, 404);
  }
  await trackB2B("b2b_property_archived", auth.ctx.email, { property_id: id });
  return json({ ok: true });
}
