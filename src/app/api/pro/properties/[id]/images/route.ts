import { NextRequest } from "next/server";
import { z } from "zod";
import { requirePro, json } from "@/lib/b2b/auth";
import { imageSchema, MAX_PROPERTY_IMAGES } from "@/lib/b2b/validation";
import * as store from "@/lib/b2b/store";
import { storeImage } from "@/lib/images";
import { toPropertyView } from "@/lib/b2b/portfolio";
import { airbnbAutoFetchEnabled } from "@/lib/b2b/runtime";

// Manual import photos, one per request (compressed in the browser). Stored
// privately under properties/<id>/ in the existing bucket.

const idSchema = z.string().uuid();

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  if (!idSchema.safeParse(id).success) return json({ error: "Logement introuvable." }, 404);
  const property = await store.getProperty(id, auth.ctx.email);
  if (!property) return json({ error: "Logement introuvable." }, 404);
  if (property.imagePaths.length >= MAX_PROPERTY_IMAGES) {
    return json({ error: `${MAX_PROPERTY_IMAGES} photos au maximum par logement.`, code: "too_many_images" }, 409);
  }
  const parsed = imageSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Cette image n'est pas valide (PNG, JPEG ou WebP)." }, 400);
  let path: string;
  try {
    path = await storeImage(`properties/${id}`, property.imagePaths.length, parsed.data.base64, parsed.data.mediaType);
  } catch (err) {
    console.error(`[pro] image store failed property=${id}:`, err instanceof Error ? err.message : err);
    return json({ error: "La photo n'a pas pu être enregistrée. Réessaie dans un instant.", code: "storage_unavailable" }, 503);
  }
  const updated = await store.updateProperty(id, auth.ctx.email, { imagePaths: [...property.imagePaths, path] });
  if (!updated) return json({ error: "Logement introuvable." }, 404);
  return json({ property: await toPropertyView(updated, null, airbnbAutoFetchEnabled()) }, 201);
}

const removeSchema = z.object({ path: z.string().min(1).max(300) });

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePro();
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const parsed = removeSchema.safeParse(await req.json().catch(() => null));
  if (!idSchema.safeParse(id).success || !parsed.success) return json({ error: "Requête invalide." }, 400);
  const property = await store.getProperty(id, auth.ctx.email);
  if (!property || !property.imagePaths.includes(parsed.data.path)) return json({ error: "Photo introuvable." }, 404);
  const updated = await store.updateProperty(id, auth.ctx.email, { imagePaths: property.imagePaths.filter((p) => p !== parsed.data.path) });
  return json({ property: updated ? await toPropertyView(updated, null, airbnbAutoFetchEnabled()) : null });
}
