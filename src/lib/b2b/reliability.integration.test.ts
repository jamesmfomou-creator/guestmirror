import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Reliability of grouped analyses against a REAL database (migration 0017):
// the races only the SQL functions can settle. Skipped by default; runs
// only with B2B_INTEGRATION_TEST=1 and Supabase env vars pointing at the TEST
// project (NEXT_PUBLIC_SUPABASE_URL must equal TEST_SUPABASE_URL), with
// DEMO_MODE=true so no AI is ever called. Never against production.

const enabled =
  process.env.B2B_INTEGRATION_TEST === "1" &&
  !!process.env.TEST_SUPABASE_URL &&
  process.env.NEXT_PUBLIC_SUPABASE_URL === process.env.TEST_SUPABASE_URL &&
  process.env.DEMO_MODE === "true";

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!enabled)("B2B reliability (TEST database)", () => {
  type Mods = {
    db: ReturnType<typeof import("@/lib/supabase/admin").getSupabaseAdmin> & object;
    store: typeof import("./store");
    engine: typeof import("./engine");
    runtime: typeof import("./runtime");
  };
  let m: Mods;
  const ts = Date.now();
  const emails: string[] = [];

  beforeAll(async () => {
    const admin = await import("@/lib/supabase/admin");
    m = {
      db: admin.getSupabaseAdmin()!,
      store: await import("./store"),
      engine: await import("./engine"),
      runtime: await import("./runtime"),
    };
  });

  afterAll(async () => {
    if (!m) return;
    for (const email of emails) {
      await m.db.from("batch_runs").delete().eq("owner_email", email);
      await m.db.from("properties").delete().eq("owner_email", email);
    }
  });

  async function account(tag: string, quota: number) {
    const email = `it+b2b-${tag}-${ts}@example.com`;
    emails.push(email);
    const { data, error } = await m.db
      .from("access_grants")
      .insert({
        email,
        kind: "conciergerie",
        status: "active",
        quota_per_period: quota,
        paid_period_start: new Date(Date.now() - 86_400_000).toISOString(),
        paid_period_end: new Date(Date.now() + 29 * 86_400_000).toISOString(),
      })
      .select("id")
      .single();
    if (error) throw error;
    return { email, grantId: String(data.id) };
  }

  async function properties(email: string, n: number): Promise<string[]> {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) {
      const r = await m.store.insertProperty({
        ownerEmail: email,
        name: `Logement ${i + 1}`,
        platform: "airbnb",
        source: "manual",
        listingUrl: null,
        pmsProvider: null,
        externalRef: null,
        manualTitle: `Titre ${i + 1}`,
        manualDescription: "Description de test.",
        imagePaths: [PIXEL],
        city: null,
        propertyType: null,
        guestCapacity: null,
        nightlyPrice: null,
      });
      if (!r.ok) throw new Error("insert failed");
      ids.push(r.property.id);
    }
    return ids;
  }

  /** Real deps (demo analysis, no AI) with a probe on concurrent analyses. */
  function deps(email: string, opts: { failFor?: Set<string>; delayMs?: number } = {}) {
    const base = m.runtime.engineDepsFor(email);
    const probe = { now: 0, max: 0, calls: 0 };
    const d = {
      ...base,
      track: async () => {},
      runAnalysis: async (content: Parameters<typeof base.runAnalysis>[0], attemptId: string) => {
        probe.calls++;
        probe.now++;
        probe.max = Math.max(probe.max, probe.now);
        try {
          await sleep(opts.delayMs ?? 400);
          if (opts.failFor?.has(content.title ?? "")) throw Object.assign(new Error("ai"), { code: "ai_timeout" });
          return await base.runAnalysis(content, attemptId);
        } finally {
          probe.now--;
        }
      },
    };
    return { d, probe };
  }

  async function worker(batchId: string, d: Parameters<typeof import("./engine").processNextItem>[1]) {
    for (let i = 0; i < 40; i++) {
      const r = await m.engine.processNextItem(batchId, d);
      if (r.done) return;
      if ("busy" in r) await sleep(150);
    }
  }

  async function items(batchId: string) {
    const { data } = await m.db.from("batch_items").select("*").eq("batch_id", batchId).order("position");
    return data ?? [];
  }

  async function usages(grantId: string) {
    const { count } = await m.db.from("credit_usages").select("id", { count: "exact", head: true }).eq("grant_id", grantId);
    return count ?? 0;
  }

  it("6 workers (3 tabs x 2), 3 credits, 6 properties: exactly 3 analyses, 3 credits, never more than 2 at once", async () => {
    const a = await account("race", 3);
    const ids = await properties(a.email, 6);
    // Queued beyond the credits on purpose (as two tabs could): the database must hold the line.
    const batch = await m.store.createBatch(a.email, ids);
    expect(batch?.items).toHaveLength(6);
    const { d, probe } = deps(a.email);
    await Promise.all(Array.from({ length: 6 }, () => worker(batch!.id, d)));

    const rows = await items(batch!.id);
    expect(rows.filter((r) => r.status === "completed")).toHaveLength(3);
    expect(rows.filter((r) => r.status === "skipped" && r.error_code === "no_credit")).toHaveLength(3);
    expect(rows.filter((r) => r.status === "locked")).toHaveLength(0);
    expect(await usages(a.grantId)).toBe(3);
    expect(probe.calls).toBe(3); // no AI call without a reserved credit
    expect(probe.max).toBeLessThanOrEqual(2);
    const { count } = await m.db.from("analyses").select("id", { count: "exact", head: true }).in("batch_item_id", rows.map((r) => r.id));
    expect(count).toBe(3); // one analysis per completed item, no double
  }, 60_000);

  it("two tabs launching the same properties at the same time: each property queued once", async () => {
    const a = await account("tabs", 10);
    const ids = await properties(a.email, 4);
    const [b1, b2] = await Promise.all([m.store.createBatch(a.email, ids), m.store.createBatch(a.email, [...ids].reverse())]);
    const queued = [...(b1?.items ?? []), ...(b2?.items ?? [])].map((i) => i.propertyId);
    expect(queued.sort()).toEqual([...ids].sort());
    // Once finished, the property can be analysed again in a new batch.
    const { d } = deps(a.email, { delayMs: 50 });
    await Promise.all([b1, b2].filter(Boolean).map((b) => worker(b!.id, d)));
    const again = await m.store.createBatch(a.email, ids.slice(0, 1));
    expect(again?.items).toHaveLength(1);
    await m.store.cancelQueued(again!.id, a.email);
  }, 60_000);

  it("a failed AI call uses no credit and frees it for the next property", async () => {
    const a = await account("fail", 1);
    const ids = await properties(a.email, 2);
    const batch = await m.store.createBatch(a.email, ids);
    const { d } = deps(a.email, { failFor: new Set(["Titre 1"]) });
    await worker(batch!.id, d);
    const rows = await items(batch!.id);
    expect(rows.map((r) => [r.status, r.error_code])).toEqual([
      ["failed", "ai_timeout"],
      ["completed", null],
    ]);
    expect(await usages(a.grantId)).toBe(1);
  }, 60_000);

  it("resumes an item interrupted after its analysis and credit: no second analysis, no second credit", async () => {
    const a = await account("resume", 2);
    const ids = await properties(a.email, 1);
    const batch = await m.store.createBatch(a.email, ids);
    const { d, probe } = deps(a.email, { delayMs: 10 });
    // First pass, then simulate a crash before the item was marked finished.
    await m.engine.processNextItem(batch!.id, d);
    const [done] = await items(batch!.id);
    expect(done.status).toBe("completed");
    await m.db
      .from("batch_items")
      .update({ status: "running", started_at: new Date(Date.now() - 10 * 60_000).toISOString(), finished_at: null })
      .eq("id", done.id);
    await worker(batch!.id, d);
    const [after] = await items(batch!.id);
    expect(after.status).toBe("completed");
    expect(after.attempts).toBe(2);
    expect(after.analysis_id).toBe(done.analysis_id);
    expect(await usages(a.grantId)).toBe(1);
    expect(probe.calls).toBe(2); // called again, but found the stored analysis (idempotent attempt id)
    const { count } = await m.db.from("analyses").select("id", { count: "exact", head: true }).eq("attempt_id", `b2b:${done.id}`);
    expect(count).toBe(1);
  }, 60_000);

  it("an item abandoned after its last attempt is failed and releases its reservation", async () => {
    const a = await account("abandon", 1);
    const ids = await properties(a.email, 2);
    const batch = await m.store.createBatch(a.email, ids);
    const [first] = await items(batch!.id);
    await m.db
      .from("batch_items")
      .update({ status: "running", attempts: 2, credit_reserved_at: new Date().toISOString(), started_at: new Date(Date.now() - 10 * 60_000).toISOString() })
      .eq("id", first.id);
    const { d } = deps(a.email, { delayMs: 10 });
    await worker(batch!.id, d);
    const rows = await items(batch!.id);
    expect(rows.map((r) => [r.status, r.error_code])).toEqual([
      ["failed", "interrupted"],
      ["completed", null],
    ]);
  }, 60_000);

  it("isolation: another account cannot queue, reserve or claim on my data", async () => {
    const mine = await account("iso-a", 3);
    const other = await account("iso-b", 3);
    const ids = await properties(mine.email, 1);
    expect(await m.store.createBatch(other.email, ids)).toBeNull();
    const batch = await m.store.createBatch(mine.email, ids);
    const claim = await m.store.claimNextItem(batch!.id, 2);
    expect(claim.outcome).toBe("claimed");
    if (claim.outcome !== "claimed") return;
    expect(await m.store.reserveCredit(claim.item.id, other.grantId)).toBe("not_found");
    expect(await m.store.getBatch(batch!.id, other.email)).toBeNull();
    expect(await m.store.getProperty(ids[0], other.email)).toBeNull();
    expect(await m.store.cancelQueued(batch!.id, other.email)).toBe(0);
    await m.store.finishItem(claim.item.id, { status: "canceled" });
  }, 60_000);
});
