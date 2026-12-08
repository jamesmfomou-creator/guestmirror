import sharp from "sharp";

// Claude's vision encoder downscales any image whose long edge exceeds
// ~1568px before looking at it -- pixels beyond that are discarded
// server-side and contribute nothing to the analysis, only to upload size
// and processing time. Pre-resizing to that same ceiling loses no signal
// the model would have used anyway; it just moves the resize step from
// Anthropic's side (after a full-size upload) to ours (before it).
const MAX_DIMENSION = 1568;
const JPEG_QUALITY = 85;

/**
 * Re-encodes an image for the AI call and for storage: capped to
 * MAX_DIMENSION on the long edge (never upscaled) and JPEG at a quality
 * that keeps listing photos and on-screen text legible. Falls back to the
 * original bytes if decoding fails, so a single malformed upload can't
 * turn into an analysis failure.
 */
export async function optimizeImage(
  base64: string,
  mediaType: string
): Promise<{ base64: string; mediaType: string }> {
  try {
    const input = Buffer.from(base64, "base64");
    const output = await sharp(input)
      .rotate() // apply EXIF orientation before measuring/resizing
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer();
    return { base64: output.toString("base64"), mediaType: "image/jpeg" };
  } catch {
    return { base64, mediaType };
  }
}

export async function optimizeImages(
  images: { base64: string; mediaType: string }[]
): Promise<{ base64: string; mediaType: string }[]> {
  return Promise.all(images.map((img) => optimizeImage(img.base64, img.mediaType)));
}

// Stored copy only (storage audit 2026-12-08): the stored photo is only ever
// displayed (result page, Pro PDF, portfolio thumbnail), never sent back to
// the model, so it does not need the 1568 px / q85 version the AI receives.
// 1280 px at q75 stays sharp at the largest size the pages show it and
// weighs about half. The AI keeps receiving optimizeImage's output, untouched.
const STORAGE_MAX_DIMENSION = 1280;
const STORAGE_JPEG_QUALITY = 75;

/** JPEG bytes of the copy we keep in storage; null if the image cannot be decoded (caller keeps the AI version). */
export async function optimizeForStorage(base64: string): Promise<Buffer | null> {
  try {
    return await sharp(Buffer.from(base64, "base64"))
      .rotate()
      .resize({ width: STORAGE_MAX_DIMENSION, height: STORAGE_MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: STORAGE_JPEG_QUALITY, mozjpeg: true })
      .toBuffer();
  } catch {
    return null;
  }
}
