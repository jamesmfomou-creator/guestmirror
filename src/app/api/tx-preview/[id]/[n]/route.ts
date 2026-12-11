import { NextRequest, NextResponse } from "next/server";
import sharp from "sharp";
import { getAnalysisForViewer } from "@/lib/b2b/reportPrivacy";
import { readStoredImage } from "@/lib/images";

// GET /api/tx-preview/<analysis id>/<photo number>
//
// The "protected gallery" tile of a LOCKED transformation page: the host's own
// photo, degraded ON THE SERVER to a 24 px wide image, blurred. Nothing can be
// recovered from it (no CSS to switch off: the file itself is the blur). The
// page shows these tiles in the photos' CURRENT order, never the new one.
// Same visibility as the report. Computed on the fly (≈ 1 KB), nothing stored.

export const runtime = "nodejs";

const WIDTH = 24;

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; n: string }> }) {
  const { id, n: rawN } = await params;
  const analysis = await getAnalysisForViewer(id).catch(() => null);
  if (!analysis) return new NextResponse(null, { status: 404 });
  const n = Number(rawN);
  const path = Number.isInteger(n) && n >= 1 ? analysis.images[n - 1] : null;
  if (!path) return new NextResponse(null, { status: 404 });
  const bytes = await readStoredImage(path).catch(() => null);
  if (!bytes) return new NextResponse(null, { status: 404 });
  const jpeg = await sharp(bytes)
    .rotate()
    .resize({ width: WIDTH, height: Math.round((WIDTH * 3) / 4), fit: "cover" })
    .blur(1.2)
    .modulate({ saturation: 0.85 })
    .jpeg({ quality: 60 })
    .toBuffer();
  return new NextResponse(new Uint8Array(jpeg), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
  });
}
