// Stores the photos of one analysis (B2C and Pro alike) in Supabase Storage.
//
// History: the Pro engine introduced the retries (Booking.com staging failure,
// 2026-12-01: one of three uploads failed while another analysis was
// uploading). Storage audit 2026-12-08 changed the contract:
//
//  - A photo that cannot be stored no longer fails the analysis. The AI has
//    already received and analysed every photo (storage only keeps a copy for
//    display), so the report is complete and true; only that photo's image is
//    missing on the page. Its slot is kept as "" so photo numbers still match
//    the report ("Photo #3" stays the third photo) and photo counts do not
//    change. No credit question arises: the report is a full report.
//  - Nothing is removed here on failure: stored files may be shared by
//    several reports of the same owner (content addressing, lib/images.ts).
//    Unreferenced files are removed by the storage sweep after 24 h
//    (lib/storageSweep.ts), never while an analysis may still be running.

export const UPLOAD_ATTEMPTS = 3;
const PAUSES_MS = [400, 1500];

export interface PhotoStoreDeps {
  /** Stores one photo, returns its storage path. */
  store: (index: number, base64: string, mediaType: string) => Promise<string>;
  sleep?: (ms: number) => Promise<void>;
}

export interface StoredPhotos {
  /** One entry per photo, in order; "" for a photo that could not be stored. */
  paths: string[];
  failed: number;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function storeOne(deps: PhotoStoreDeps, index: number, img: { base64: string; mediaType: string }): Promise<string> {
  let last: unknown;
  for (let attempt = 0; attempt < UPLOAD_ATTEMPTS; attempt++) {
    try {
      return await deps.store(index, img.base64, img.mediaType);
    } catch (err) {
      last = err;
      if (attempt < UPLOAD_ATTEMPTS - 1) await (deps.sleep ?? wait)(PAUSES_MS[attempt] ?? 1500);
    }
  }
  throw last;
}

/** Never rejects. */
export async function storeAnalysisPhotos(deps: PhotoStoreDeps, images: { base64: string; mediaType: string }[]): Promise<StoredPhotos> {
  const settled = await Promise.allSettled(images.map((img, i) => storeOne(deps, i, img)));
  const paths = settled.map((s) => (s.status === "fulfilled" ? s.value : ""));
  const failed = paths.filter((p) => p === "").length;
  if (failed > 0) {
    const first = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
    const reason = first?.reason instanceof Error ? first.reason.message : String(first?.reason);
    console.error(`[photos] ${failed}/${images.length} photo(s) not stored after ${UPLOAD_ATTEMPTS} tries; report kept with the others: ${reason.slice(0, 200)}`);
  }
  return { paths, failed };
}
