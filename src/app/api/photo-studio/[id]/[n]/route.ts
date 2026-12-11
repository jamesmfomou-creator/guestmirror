import { NextRequest, NextResponse } from "next/server";
import { getAnalysisForViewer } from "@/lib/b2b/reportPrivacy";
import { getAccessForEmail } from "@/lib/access/reportAccess";
import { readStoredImage } from "@/lib/images";
import { rememberStudio } from "@/lib/photoStudioCache";
import { showcasePhotoNumber } from "@/lib/studioShowcase";
import { normalizedOrder } from "@/lib/transformation";
import { enhancePhoto, photoStudioEnabled, STUDIO_FULL_MAX, STUDIO_PREVIEW_MAX, STUDIO_SMALL_MAX, STUDIO_THUMB_MAX, type StudioResult } from "@/lib/photoStudio";

// GET /api/photo-studio/<analysis id>/<photo number>[?size=full|small][&download=1][&meta=1]
// GET /api/photo-studio/<analysis id>/showcase  ->  { n }: the photo a locked report shows full size
//
// The retouched version of one analysed photo, computed on the fly from the
// stored copy (lib/photoStudio.ts: global corrections only, nothing
// generated). Nothing is written to storage: no duplicate of the photo.
// Same visibility as the report itself (a Pro report: its owner only).
//
// Free / paid boundary (enforced here, not by the page):
//   - thumbnails (?size=thumb, 400 px) and the measurements (?meta=1): every viewer;
//   - small tiles (640 px) and the screen-size preview (960 px): every photo
//     once unlocked, ONE photo on a locked report (lib/studioShowcase.ts);
//   - the full-size file and the download: unlocked reports only.

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; n: string }> }) {
  if (!photoStudioEnabled()) return new NextResponse(null, { status: 404 });
  const { id, n: rawN } = await params;
  const analysis = await getAnalysisForViewer(id).catch(() => null);
  if (!analysis) return new NextResponse(null, { status: 404 });

  const compute = (n: number, max: number, full = false) =>
    rememberStudio(`${id}:${n}:${max}`, async () => {
      const path = analysis.images[n - 1];
      const bytes = path ? await readStoredImage(path) : null;
      if (!bytes) throw new Error("unreadable");
      // The paid file: best JPEG quality and full colour resolution (4:4:4), at the stored photo's own size.
      return enhancePhoto(bytes, full ? { maxDimension: max, quality: 92, fullChroma: true } : { maxDimension: max });
    });
  const report = analysis.result as unknown as { recommended_photo_order?: unknown; photo_analysis?: unknown };
  // What the report says about photo k (to tell a facade from a living room); used to choose, never shown.
  const wordsAbout = (k: number) => {
    const list = Array.isArray(report.photo_analysis) ? (report.photo_analysis as Record<string, unknown>[]) : [];
    const p = list.find((x) => x?.image_index === k);
    if (!p) return "";
    // Strengths and weaknesses describe the photo itself (the advice often talks about the other photos).
    const texts = [...(Array.isArray(p.strengths) ? p.strengths : []), ...(Array.isArray(p.weaknesses) ? p.weaknesses : [])];
    return texts.filter((t): t is string => typeof t === "string").join(" ");
  };
  const newCover = () => normalizedOrder(report.recommended_photo_order, analysis.images.length).find((k) => Boolean(analysis.images[k - 1])) ?? null;
  let showcaseCache: Promise<number | null> | null = null;
  const showcase = () => (showcaseCache ??= showcasePhotoNumber(report.recommended_photo_order, analysis.images, (k) => compute(k, STUDIO_SMALL_MAX), wordsAbout));
  let unlockedCache: boolean | null = null;
  const isUnlocked = async () => {
    if (unlockedCache === null) {
      const access = await getAccessForEmail(analysis.email);
      unlockedCache = analysis.is_unlocked || access.unlimited !== null;
    }
    return unlockedCache;
  };

  if (rawN === "showcase") {
    const n = (await isUnlocked()) ? null : await showcase();
    return NextResponse.json({ n, locked: n !== null }, { headers: NO_STORE });
  }

  const n = Number(rawN);
  if (!Number.isInteger(n) || n < 1 || n > analysis.images.length || !analysis.images[n - 1]) return new NextResponse(null, { status: 404 });

  const sp = req.nextUrl.searchParams;
  const wantsFull = sp.get("size") === "full" || sp.get("download") === "1";
  const wantsSmall = !wantsFull && sp.get("size") === "small";
  const wantsThumb = !wantsFull && sp.get("size") === "thumb";
  if (wantsFull && !(await isUnlocked())) {
    return NextResponse.json({ error: "Les photos retouchées à télécharger font partie de l'annonce complète." }, { status: 403, headers: NO_STORE });
  }
  // Locked report: 640 and 960 px for its showcase photo only; the others as thumbnails (measurements, ?meta=1,
  // are not pixels: they are computed on the small size whatever the viewer).
  // The new cover is part of the free preview too (shown large on the listing).
  const freeLarge = async () => n === newCover() || (await showcase()) === n;
  if (!wantsFull && !wantsThumb && sp.get("meta") !== "1" && !(await isUnlocked()) && !(await freeLarge())) {
    return NextResponse.json({ error: "Cette retouche fait partie de l'annonce complète." }, { status: 403, headers: NO_STORE });
  }
  const max = wantsFull ? STUDIO_FULL_MAX : wantsThumb ? STUDIO_THUMB_MAX : wantsSmall || sp.get("meta") === "1" ? STUDIO_SMALL_MAX : STUDIO_PREVIEW_MAX;

  let result: StudioResult;
  try {
    result = await compute(n, max, wantsFull);
  } catch {
    // The stored photo could not be read or retouched: an explicit error, never the original passed off as retouched.
    return NextResponse.json({ error: "Retouche indisponible pour cette photo." }, { status: 502, headers: NO_STORE });
  }

  const headers = { "Cache-Control": "private, max-age=86400" };
  if (sp.get("meta") === "1") {
    return NextResponse.json(
      { notes: result.notes, changed: result.changed, impact: result.impact, width: result.width, height: result.height, adjustments: result.adjustments, measured: result.measured, durationMs: result.durationMs },
      { headers }
    );
  }
  return new NextResponse(new Uint8Array(result.jpeg), {
    headers: {
      ...headers,
      "Content-Type": "image/jpeg",
      ...(sp.get("download") === "1" ? { "Content-Disposition": `attachment; filename="guestmirror-photo-${n}-retouchee.jpg"` } : {}),
    },
  });
}
