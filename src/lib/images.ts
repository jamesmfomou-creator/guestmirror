import { createHash, createHmac, randomUUID } from "crypto";
import { SUPABASE_CONFIGURED } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { optimizeForStorage } from "@/lib/imageOptimize";

const BUCKET = "listing-screenshots";

/**
 * Persists an uploaded screenshot. When Supabase is configured the image is
 * stored privately in the storage bucket and only ever exposed via a
 * signed URL. Otherwise, for local dev / demo mode, the raw data URL is
 * kept in memory so the flow still works end to end without any keys.
 */
export async function storeImage(
  analysisId: string,
  index: number,
  base64: string,
  mediaType: string
): Promise<string> {
  if (!SUPABASE_CONFIGURED) {
    return `data:${mediaType};base64,${base64}`;
  }

  const supabase = getSupabaseAdmin()!;
  const ext = mediaType.split("/")[1] || "jpg";
  const path = `${analysisId}/${index}-${randomUUID()}.${ext}`;
  const buffer = Buffer.from(base64, "base64");

  const { error } = await supabase.storage.from(BUCKET).upload(path, buffer, {
    contentType: mediaType,
    upsert: false,
  });
  if (error) throw new Error(`Échec du stockage de l'image : ${error.message}`);
  return path;
}

// Analysis photos (storage audit 2026-12-08): one file per distinct photo AND
// per owner, at u/<owner key>/<sha256 of the stored bytes>.jpg. A listing
// analysed again by the same account reuses its files instead of storing
// copies (180 MB of exact copies were found in production). Two different
// accounts never share a file, even for identical photos: deleting one
// account's data can never touch another account's reports.
// The owner key is an HMAC of the normalised e-mail under a server secret, so
// a path seen in a signed URL reveals nothing about the address.
const CONTENT_PREFIX = "u/";

export function ownerStorageKey(email: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return createHmac("sha256", `guestmirror-storage:${secret}`).update(email.trim().toLowerCase()).digest("hex").slice(0, 32);
}

export function contentAddressedPath(ownerKey: string, bytes: Buffer): string {
  return `${CONTENT_PREFIX}${ownerKey}/${createHash("sha256").update(bytes).digest("hex")}.jpg`;
}

/**
 * Stores the display copy of one analysed photo (1280 px, lib/imageOptimize
 * optimizeForStorage; the AI already received its own version). The upload
 * overwrites an identical file of the same owner (same bytes, same path):
 * this refreshes its date, which the 24 h grace of the storage sweep relies
 * on while the new report is being written.
 */
export async function storeAnalysisPhoto(ownerEmail: string, index: number, base64: string, mediaType: string): Promise<string> {
  const bytes = await optimizeForStorage(base64);
  if (!SUPABASE_CONFIGURED) {
    return bytes ? `data:image/jpeg;base64,${bytes.toString("base64")}` : `data:${mediaType};base64,${base64}`;
  }
  if (!bytes) return storeImage(`${CONTENT_PREFIX}undecodable/${randomUUID()}`, index, base64, mediaType);
  const path = contentAddressedPath(ownerStorageKey(ownerEmail), bytes);
  const { error } = await getSupabaseAdmin()!.storage.from(BUCKET).upload(path, bytes, { contentType: "image/jpeg", upsert: true });
  if (error) throw new Error(`Échec du stockage de l'image : ${error.message}`);
  return path;
}

/**
 * Removes stored images of a failed attempt. Content-addressed files may be
 * shared with other reports of the same owner: they are never removed here,
 * only by the storage sweep once nothing references them (lib/storageSweep.ts).
 * No-op without Supabase.
 */
export async function removeStoredImages(paths: string[]): Promise<void> {
  const own = paths.filter((p) => p && !p.startsWith(CONTENT_PREFIX) && !p.startsWith("data:"));
  if (!SUPABASE_CONFIGURED || own.length === 0) return;
  const { error } = await getSupabaseAdmin()!.storage.from(BUCKET).remove(own);
  if (error) throw new Error(error.message);
}

export async function resolveImageUrl(pathOrUrl: string): Promise<string> {
  // "" = a photo that could not be stored (lib/photoStore.ts): nothing to sign.
  if (!pathOrUrl) return "";
  if (pathOrUrl.startsWith("data:") || pathOrUrl.startsWith("http") || pathOrUrl.startsWith("/")) {
    return pathOrUrl;
  }
  if (!SUPABASE_CONFIGURED) return pathOrUrl;

  const supabase = getSupabaseAdmin()!;
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .createSignedUrl(pathOrUrl, 60 * 60);
  if (error || !data) return pathOrUrl;
  return data.signedUrl;
}

export async function resolveImageUrls(paths: string[]): Promise<string[]> {
  return Promise.all(paths.map(resolveImageUrl));
}

/**
 * The bytes of one stored analysis photo (photo studio, lib/photoStudio.ts):
 * read from the private bucket with the server key, never re-uploaded.
 * Data URLs (local demo), public files ("/demo-photos/...") and absolute URLs
 * are read too. null when the photo cannot be read.
 */
export async function readStoredImage(pathOrUrl: string): Promise<Buffer | null> {
  if (!pathOrUrl) return null;
  if (pathOrUrl.startsWith("data:")) {
    const comma = pathOrUrl.indexOf(",");
    return comma > 0 ? Buffer.from(pathOrUrl.slice(comma + 1), "base64") : null;
  }
  if (pathOrUrl.startsWith("/")) {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    return readFile(join(process.cwd(), "public", pathOrUrl)).catch(() => null);
  }
  if (pathOrUrl.startsWith("http")) {
    const res = await fetch(pathOrUrl).catch(() => null);
    return res?.ok ? Buffer.from(await res.arrayBuffer()) : null;
  }
  if (!SUPABASE_CONFIGURED) return null;
  const { data, error } = await getSupabaseAdmin()!.storage.from(BUCKET).download(pathOrUrl);
  if (error || !data) return null;
  return Buffer.from(await data.arrayBuffer());
}
