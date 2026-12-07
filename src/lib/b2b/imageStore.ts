// Stores the photos of one B2B analysis (Supabase Storage), resilient to a
// transient upload error.
//
// Why (staging run, 2026-12-01): the Booking.com analysis failed once AFTER
// its AI answer was saved. Storage showed 2 of its 3 photos uploaded: the
// third (the largest, 530 KB) failed while another analysis of the same
// batch was uploading 4 photos at the same moment. The AI answer kept on the
// batch item made the second attempt free, but the item waited a minute and
// left 2 orphan files behind.
//
// Now: each upload is retried twice with a short pause; if one still fails,
// the files already uploaded for this attempt are removed (best effort) and
// the error carries the transient code "storage_unavailable", so the engine
// requeues the item and the kept AI answer is reused (no new AI call, no
// credit: a credit is only consumed when the report exists).

export const UPLOAD_ATTEMPTS = 3;
const PAUSES_MS = [400, 1500];

export interface ImageStoreDeps {
  store: (analysisId: string, index: number, base64: string, mediaType: string) => Promise<string>;
  remove: (paths: string[]) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
}

export class StorageUnavailableError extends Error {
  code = "storage_unavailable" as const;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function storeOne(deps: ImageStoreDeps, tempId: string, index: number, img: { base64: string; mediaType: string }): Promise<string> {
  let last: unknown;
  for (let attempt = 0; attempt < UPLOAD_ATTEMPTS; attempt++) {
    try {
      return await deps.store(tempId, index, img.base64, img.mediaType);
    } catch (err) {
      last = err;
      if (attempt < UPLOAD_ATTEMPTS - 1) await (deps.sleep ?? wait)(PAUSES_MS[attempt] ?? 1500);
    }
  }
  throw last;
}

/** Paths of every photo, in order; on failure nothing of this attempt is left behind. */
export async function storeAnalysisImages(
  deps: ImageStoreDeps,
  tempId: string,
  images: { base64: string; mediaType: string }[]
): Promise<string[]> {
  const settled = await Promise.allSettled(images.map((img, i) => storeOne(deps, tempId, i, img)));
  const failed = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
  if (!failed) return settled.map((s) => (s as PromiseFulfilledResult<string>).value);
  const uploaded = settled.filter((s): s is PromiseFulfilledResult<string> => s.status === "fulfilled").map((s) => s.value);
  if (uploaded.length > 0) await deps.remove(uploaded).catch(() => {});
  const reason = failed.reason instanceof Error ? failed.reason.message : String(failed.reason);
  console.error(`[b2b] photo upload failed after ${UPLOAD_ATTEMPTS} tries (${uploaded.length}/${images.length} stored, cleaned up): ${reason.slice(0, 200)}`);
  throw new StorageUnavailableError(reason);
}
