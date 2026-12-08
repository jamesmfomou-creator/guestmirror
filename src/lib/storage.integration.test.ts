// Photo storage against the TEST project (storage audit 2026-12-08): content addressing per owner,
// concurrent analyses, alignment of a photo that could not be stored, and the sweep with files shared by
// two reports. Gated like the other integration tests (B2B_INTEGRATION_TEST=1, TEST URL). The sweep part
// ages files in SQL and needs TEST_SUPABASE_DB_URL plus the "pg" module (PG_MODULE = its path when it is
// not installed in the project).
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { optimizeForStorage, optimizeImage } from "@/lib/imageOptimize";
import { ownerStorageKey, removeStoredImages, storeAnalysisPhoto } from "@/lib/images";
import { storeAnalysisPhotos } from "@/lib/photoStore";
import { createAnalysis, deleteAnalysis, getAnalysis } from "@/lib/store";
import { supabaseSweepDeps, sweepUnreferencedPhotos } from "@/lib/storageSweep";
import { DEMO_RESULT } from "@/lib/demo-data";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.B2B_INTEGRATION_TEST === "1" && url.includes("brascwgzqaxrpkdrlbji") && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
const dbUrl = process.env.TEST_SUPABASE_DB_URL ?? "";
const BUCKET = "listing-screenshots";
const photo = (n: string) => fs.readFileSync(path.join(process.cwd(), "public/demo", n)).toString("base64");

describe.skipIf(!enabled)("photo storage (TEST project)", () => {
  const admin = enabled ? createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : null;
  const run = randomUUID().slice(0, 8);
  const ownerA = `storage-a-${run}@example.com`;
  const ownerB = `storage-b-${run}@example.com`;
  const created: string[] = [];
  const analyses: string[] = [];
  const meta = async (p: string) => {
    const dir = p.split("/").slice(0, -1).join("/");
    const { data } = await admin!.storage.from(BUCKET).list(dir, { search: p.split("/").pop() });
    return data?.find((x) => `${dir}/${x.name}` === p) ?? null;
  };

  afterAll(async () => {
    for (const id of analyses) await deleteAnalysis(id).catch(() => {});
    if (created.length) await admin!.storage.from(BUCKET).remove([...new Set(created)]);
  });

  it("the AI version is unchanged; the stored copy is smaller", async () => {
    const raw = photo("annonce-a.jpg");
    const ai = await optimizeImage(raw, "image/jpeg");
    const stored = await optimizeForStorage(raw);
    expect(stored).not.toBeNull();
    expect(stored!.length).toBeLessThan(Buffer.from(ai.base64, "base64").length);
  });

  it("same owner, same photo: one file, re-uploading refreshes its date", async () => {
    const raw = photo("annonce-b.jpg");
    const p1 = await storeAnalysisPhoto(ownerA, 0, raw, "image/jpeg");
    created.push(p1);
    const first = await meta(p1);
    await new Promise((r) => setTimeout(r, 1200));
    const p2 = await storeAnalysisPhoto(ownerA, 3, raw, "image/jpeg");
    expect(p2).toBe(p1);
    expect(p1.startsWith(`u/${ownerStorageKey(ownerA)}/`)).toBe(true);
    const second = await meta(p1);
    expect(Date.parse(second!.updated_at!)).toBeGreaterThan(Date.parse(first!.updated_at!));
  }, 60000);

  it("two accounts never share a file, even for the same photo", async () => {
    const raw = photo("annonce-b.jpg");
    const a = await storeAnalysisPhoto(ownerA, 0, raw, "image/jpeg");
    const b = await storeAnalysisPhoto(ownerB, 0, raw, "image/jpeg");
    created.push(a, b);
    expect(a).not.toBe(b);
    expect(a.split("/")[2]).toBe(b.split("/")[2]); // same content hash, different owner folder
  }, 60000);

  it("10 concurrent analyses of the same listing by the same owner all store their photos", async () => {
    const raw = photo("annonce-c.jpg");
    const out = await Promise.all(Array.from({ length: 10 }, () => storeAnalysisPhotos({ store: (i, b64, mt) => storeAnalysisPhoto(ownerA, i, b64, mt) }, [{ base64: raw, mediaType: "image/jpeg" }])));
    expect(out.every((o) => o.failed === 0)).toBe(true);
    expect(new Set(out.map((o) => o.paths[0])).size).toBe(1);
    created.push(out[0].paths[0]);
    const { data } = await admin!.storage.from(BUCKET).download(out[0].paths[0]);
    expect(data && data.size > 0).toBe(true);
  }, 60000);

  it("a photo that could not be stored keeps its slot: photo numbers and counts stay right", async () => {
    const raw = photo("annonce-d.jpg");
    const p0 = await storeAnalysisPhoto(ownerA, 0, raw, "image/jpeg");
    created.push(p0);
    const rec = await createAnalysis({ input: { city: "Test" } as never, email: ownerA, images: [p0, "", p0], result: DEMO_RESULT, attemptId: `storage-${run}-slots` });
    analyses.push(rec.id);
    const back = await getAnalysis(rec.id);
    expect(back!.images).toEqual([p0, "", p0]);
  }, 60000);

  it("content-addressed files are never removed by the failed-attempt clean-up", async () => {
    const p = await storeAnalysisPhoto(ownerA, 0, photo("annonce-e.jpg"), "image/jpeg");
    created.push(p);
    await removeStoredImages([p, ""]);
    expect(await meta(p)).not.toBeNull();
  }, 60000);

  it.skipIf(!dbUrl)("sweep: a file shared by two reports survives until neither references it, and nothing recent is touched", async () => {
    const { default: pg } = await import(/* @vite-ignore */ process.env.PG_MODULE ?? "pg");
    const u = new URL(dbUrl);
    const db = new pg.Client({ connectionString: `postgresql://postgres.brascwgzqaxrpkdrlbji:${u.password}@aws-1-eu-north-1.pooler.supabase.com:5432/postgres`, ssl: { rejectUnauthorized: false } });
    await db.connect();
    // storage.objects has a trigger that stamps updated_at = now() on every update: bypassed for this one statement.
    const age = async (p: string) => {
      await db.query("begin");
      await db.query("set local session_replication_role = replica");
      await db.query("update storage.objects set updated_at = now() - interval '25 hours' where bucket_id = $1 and name = $2", [BUCKET, p]);
      await db.query("commit");
    };
    try {
      const deps = supabaseSweepDeps()!;
      const raw = photo("annonce-a.jpg");
      // Legacy per-attempt paths (never reusable): the only kind besides property photos the sweep may remove.
      const legacy = async (name: string) => (await admin!.storage.from(BUCKET).upload(`${randomUUID()}/${name}`, Buffer.from(raw, "base64"), { contentType: "image/jpeg" })).data!.path;
      const shared = await legacy("0-shared.jpg");
      const fresh = await legacy("0-fresh.jpg");
      const reusable = await storeAnalysisPhoto(ownerB, 0, raw, "image/jpeg");
      created.push(shared, fresh, reusable);
      const r1 = await createAnalysis({ input: { city: "Test" } as never, email: ownerB, images: [shared], result: DEMO_RESULT, attemptId: `storage-${run}-r1` });
      const r2 = await createAnalysis({ input: { city: "Test" } as never, email: ownerB, images: [shared], result: DEMO_RESULT, attemptId: `storage-${run}-r2` });
      analyses.push(r1.id, r2.id);
      await age(shared);
      await age(reusable);
      const sweep = () => sweepUnreferencedPhotos(deps, 1000);
      await sweep();
      expect(await meta(shared)).not.toBeNull(); // two reports
      await deleteAnalysis(r1.id);
      await sweep();
      expect(await meta(shared)).not.toBeNull(); // still one report
      await deleteAnalysis(r2.id);
      await sweep();
      expect(await meta(shared)).toBeNull(); // nobody any more, > 24 h
      expect(await meta(fresh)).not.toBeNull(); // unreferenced but recent: an analysis could be running
      expect(await meta(reusable)).not.toBeNull(); // shared by content, reusable at any moment: never swept
    } finally {
      await db.end();
    }
  }, 120000);
});
