import { NextRequest, NextResponse } from "next/server";
import { getAnalysisForViewer } from "@/lib/b2b/reportPrivacy";
import { getAccessForEmail } from "@/lib/access/reportAccess";
import { readStoredImage } from "@/lib/images";
import { enhancePhoto, photoStudioEnabled, STUDIO_FULL_MAX, STUDIO_PREVIEW_MAX, STUDIO_SMALL_MAX, type StudioResult } from "@/lib/photoStudio";

// GET /api/photo-studio/<analysis id>/<photo number>[?size=full|small][&download=1][&meta=1]
//
// The retouched version of one analysed photo, computed on the fly from the
// stored copy (lib/photoStudio.ts: global corrections only, nothing
// generated). Nothing is written to storage: no duplicate of the photo.
// Same visibility as the report itself (a Pro report: its owner only). The
// screen-sized preview is free; the full-size file and the download are part
// of the paid report.

export const runtime = "nodejs";

// Per-instance memo: the image and its ?meta=1 sibling are asked for together.
const memo = new Map<string, Promise<StudioResult>>();
function remember(key: string, make: () => Promise<StudioResult>): Promise<StudioResult> {
  let p = memo.get(key);
  if (!p) {
    p = make();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
    if (memo.size > 40) memo.delete(memo.keys().next().value!);
  }
  return p;
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; n: string }> }) {
  if (!photoStudioEnabled()) return new NextResponse(null, { status: 404 });
  const { id, n: rawN } = await params;
  const n = Number(rawN);
  const analysis = await getAnalysisForViewer(id).catch(() => null);
  if (!analysis || !Number.isInteger(n) || n < 1 || n > analysis.images.length) return new NextResponse(null, { status: 404 });
  const path = analysis.images[n - 1];
  if (!path) return new NextResponse(null, { status: 404 });

  const sp = req.nextUrl.searchParams;
  const wantsFull = sp.get("size") === "full" || sp.get("download") === "1";
  if (wantsFull) {
    const access = await getAccessForEmail(analysis.email);
    const unlocked = analysis.is_unlocked || access.unlimited !== null;
    if (!unlocked) return NextResponse.json({ error: "Les photos retouchées en haute qualité font partie du rapport complet." }, { status: 403 });
  }
  const max = wantsFull ? STUDIO_FULL_MAX : sp.get("size") === "small" ? STUDIO_SMALL_MAX : STUDIO_PREVIEW_MAX;

  let result: StudioResult;
  try {
    result = await remember(`${id}:${n}:${max}`, async () => {
      const bytes = await readStoredImage(path);
      if (!bytes) throw new Error("unreadable");
      // The paid file: best JPEG quality and full colour resolution (4:4:4), at the stored photo's own size.
      return enhancePhoto(bytes, wantsFull ? { maxDimension: max, quality: 92, fullChroma: true } : { maxDimension: max });
    });
  } catch {
    return new NextResponse(null, { status: 404 });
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
