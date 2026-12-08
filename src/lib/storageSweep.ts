import { SUPABASE_CONFIGURED } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

// Removes the stored photos nothing references any more (storage audit
// 2026-12-08: 306 such files, 58 MB, in production). Run hourly by the cron
// route, at most SWEEP_LIMIT files per run. The candidates come from the SQL
// function storage_unreferenced_objects (migration 0022): no analysis_images
// row, no Pro property photo, last written more than 24 h ago. Each candidate
// is checked once more just before deletion. Files are deleted through the
// Storage API. Without migration 0022 the sweep does nothing.
// Race-free by construction: the SQL function only lists files that no
// analysis can ever reference again (legacy random paths, Pro property
// uploads, undecodable uploads). Shared content-addressed photos
// (u/<owner>/<sha256>.jpg), which a new analysis may reuse at any moment, are
// never removed automatically; the one-off tool (scripts/storage/cleanup.mjs)
// reports them.

export const SWEEP_MIN_AGE_HOURS = 24;
export const SWEEP_LIMIT = 200;
const BUCKET = "listing-screenshots";

export interface SweepDeps {
  candidates: (minAgeHours: number, limit: number) => Promise<{ name: string; size: number }[] | null>;
  stillUnreferenced: (names: string[]) => Promise<string[]>;
  remove: (names: string[]) => Promise<void>;
}

export interface SweepReport {
  removed: number;
  bytes: number;
  skipped: number;
  unavailable?: boolean;
}

export async function sweepUnreferencedPhotos(deps: SweepDeps, limit = SWEEP_LIMIT): Promise<SweepReport> {
  const found = await deps.candidates(SWEEP_MIN_AGE_HOURS, limit);
  if (found === null) return { removed: 0, bytes: 0, skipped: 0, unavailable: true };
  if (found.length === 0) return { removed: 0, bytes: 0, skipped: 0 };
  // Second look right before deleting: still unreferenced (rows, properties)
  // AND still old (a photo reused by a new analysis has just been re-uploaded).
  const again = new Set(((await deps.candidates(SWEEP_MIN_AGE_HOURS, limit)) ?? []).map((f) => f.name));
  const confirmed = new Set(await deps.stillUnreferenced(found.map((f) => f.name).filter((n) => again.has(n))));
  const doomed = found.filter((f) => confirmed.has(f.name));
  for (let i = 0; i < doomed.length; i += 100) await deps.remove(doomed.slice(i, i + 100).map((f) => f.name));
  return { removed: doomed.length, bytes: doomed.reduce((s, f) => s + f.size, 0), skipped: found.length - doomed.length };
}

/** Production wiring (service role). */
export function supabaseSweepDeps(): SweepDeps | null {
  if (!SUPABASE_CONFIGURED) return null;
  const db = getSupabaseAdmin()!;
  return {
    async candidates(minAgeHours, limit) {
      const { data, error } = await db.rpc("storage_unreferenced_objects", { p_min_age_hours: minAgeHours, p_limit: limit });
      if (error) {
        // PGRST202 / 42883: migration 0022 not applied yet -> nothing to do.
        if (error.code === "PGRST202" || error.code === "42883") return null;
        throw new Error(error.message);
      }
      return ((data ?? []) as { name: string; size: number | string }[]).map((r) => ({ name: r.name, size: Number(r.size) }));
    },
    async stillUnreferenced(names) {
      const { data: rows, error } = await db.from("analysis_images").select("storage_path").in("storage_path", names);
      if (error) throw new Error(error.message);
      const used = new Set((rows ?? []).map((r) => String(r.storage_path)));
      const { data: props, error: e2 } = await db.from("properties").select("image_paths").overlaps("image_paths", names);
      if (e2) throw new Error(e2.message);
      for (const p of props ?? []) for (const x of (p.image_paths as string[]) ?? []) used.add(x);
      return names.filter((n) => !used.has(n));
    },
    async remove(names) {
      const { error } = await db.storage.from(BUCKET).remove(names);
      if (error) throw new Error(error.message);
    },
  };
}

/** Hourly slot of the every-minute cron: minute 17 of each hour (UTC). */
export function isSweepMinute(now: Date): boolean {
  return now.getUTCMinutes() === 17;
}
