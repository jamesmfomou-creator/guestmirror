import { NextResponse } from "next/server";
import { getAnalysisForViewer } from "@/lib/b2b/reportPrivacy";
import { getAccessForEmail } from "@/lib/access/reportAccess";
import { readStoredImage } from "@/lib/images";
import { enhancePhoto, photoStudioEnabled, STUDIO_FULL_MAX } from "@/lib/photoStudio";
import { rememberStudio } from "@/lib/photoStudioCache";
import { normalizedOrder } from "@/lib/transformation";
import { makeZip } from "@/lib/zipStore";

// GET /api/photo-studio/<analysis id>/zip
//
// Every retouched photo of the report in one ZIP, full quality, named in the
// recommended order ("01-couverture-photo-3.jpg", "02-photo-5.jpg"...) so the
// host uploads them in that order. Paid report only, same visibility as the
// report (a Pro report: its owner). Computed on the fly, nothing stored.

export const runtime = "nodejs";
export const maxDuration = 60;

const README = `Photos retouchées par GuestMirror
=================================

Ces fichiers sont TES photos, retouchées automatiquement : lumière, couleurs,
contraste et, si nécessaire, redressement. Rien n'a été ajouté, retiré ni
inventé dans l'image.

Elles sont numérotées dans l'ordre recommandé par ton rapport : la photo 01
est ta nouvelle couverture. Sur Airbnb, ajoute-les dans cet ordre (ou
réorganise ta galerie pour suivre la même numérotation).

Résolution : celle de la photo analysée (jusqu'à 1280 px de côté).
`;

async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]);
      }
    })
  );
  return out;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!photoStudioEnabled()) return new NextResponse(null, { status: 404 });
  const { id } = await params;
  const analysis = await getAnalysisForViewer(id).catch(() => null);
  if (!analysis) return new NextResponse(null, { status: 404 });
  const access = await getAccessForEmail(analysis.email);
  if (!(analysis.is_unlocked || access.unlimited !== null)) {
    return NextResponse.json({ error: "Les photos retouchées à télécharger font partie de l'annonce complète." }, { status: 403 });
  }

  const raw = (analysis.result ?? {}) as unknown as Record<string, unknown>;
  const order = normalizedOrder(raw.recommended_photo_order, analysis.images.length).filter((n) => Boolean(analysis.images[n - 1]));
  if (order.length === 0) return new NextResponse(null, { status: 404 });

  let photos: { n: number; jpeg: Buffer }[];
  try {
    photos = await pool(order, 3, async (n) => {
      const r = await rememberStudio(`${id}:${n}:${STUDIO_FULL_MAX}`, async () => {
        const bytes = await readStoredImage(analysis.images[n - 1]);
        if (!bytes) throw new Error("unreadable");
        return enhancePhoto(bytes, { maxDimension: STUDIO_FULL_MAX, quality: 92, fullChroma: true });
      });
      return { n, jpeg: r.jpeg };
    });
  } catch {
    return NextResponse.json({ error: "Une photo n'a pas pu être lue. Réessaie dans un instant." }, { status: 502 });
  }

  const pad = (i: number) => String(i + 1).padStart(2, "0");
  const zip = makeZip([
    ...photos.map((p, i) => ({ name: `${pad(i)}-${i === 0 ? "couverture-" : ""}photo-${p.n}.jpg`, data: p.jpeg })),
    { name: "LISEZ-MOI.txt", data: Buffer.from(README, "utf8") },
  ]);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="guestmirror-photos-retouchees.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
