// AI budget ledger against the TEST database (supabase/migrations/0020_ai_budget.sql): concurrency, cap,
// settlement, unavailable database. Gated like the other integration tests (B2B_INTEGRATION_TEST=1, test URL).
import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { AiBudgetError, dbBudget, type BudgetRpc } from "@/lib/aiBudget";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const enabled = process.env.B2B_INTEGRATION_TEST === "1" && url.includes("brascwgzqaxrpkdrlbji") && Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
const P = { inputPerMTok: 2, outputPerMTok: 10 };

describe.skipIf(!enabled)("AI budget ledger (TEST database)", () => {
  const admin = enabled ? createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }) : null;
  const rpc: BudgetRpc = async (fn, args) => {
    const { data, error } = await admin!.rpc(fn, args);
    return { data, error: error ? { message: error.message } : null };
  };
  const fresh = (cap: number) => dbBudget({ scope: `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, cap, since: new Date(Date.now() - 1000), prices: P }, rpc);

  it("20 concurrent reservations of 0.10 $ under a 0.50 $ cap: exactly 5 pass", async () => {
    const b = fresh(0.5);
    const out = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => b.reserve(0.1, `c${i}`)));
    expect(out.filter((o) => o.status === "fulfilled")).toHaveLength(5);
    const refused = out.filter((o): o is PromiseRejectedResult => o.status === "rejected");
    expect(refused.every((o) => (o.reason as AiBudgetError).code === "ai_budget_exhausted")).toBe(true);
  }, 60000);

  it("settling with the real cost frees the difference; unsettled reservations keep counting in full", async () => {
    const b = fresh(0.5);
    const hs = await Promise.all([0, 1, 2, 3, 4].map((i) => b.reserve(0.1, `s${i}`)));
    await expect(b.reserve(0.1, "full")).rejects.toMatchObject({ code: "ai_budget_exhausted" });
    // two calls really cost 0.03 $ each (3,000 in / 2,400 out); three are still in flight
    await b.settle(hs[0], { inputTokens: 3000, outputTokens: 2400, outcome: "valid" });
    await b.settle(hs[1], { inputTokens: 3000, outputTokens: 2400, outcome: "valid" });
    // used = 3 × 0.10 + 2 × 0.03 = 0.36 → room for exactly one more 0.10
    await expect(b.reserve(0.1, "one-more")).resolves.toBeTruthy();
    await expect(b.reserve(0.1, "too-many")).rejects.toMatchObject({ code: "ai_budget_exhausted" });
    // a failed call (unknown usage) stays at its full reservation: nothing is freed
    await b.settle(hs[2], null);
    await expect(b.reserve(0.05, "after-failure")).rejects.toMatchObject({ code: "ai_budget_exhausted" });
  }, 60000);

  it("a reservation is settled only once", async () => {
    const b = fresh(1);
    const h = await b.reserve(0.1, "once");
    const first = await admin!.rpc("settle_ai_budget", { p_id: h.id, p_actual: 0.05, p_input: 1, p_output: 1, p_outcome: "valid" });
    const second = await admin!.rpc("settle_ai_budget", { p_id: h.id, p_actual: 0.0, p_input: 1, p_output: 1, p_outcome: "valid" });
    expect(first.data).toBe(true);
    expect(second.data).toBe(false);
  }, 30000);

  it("unreachable database: reserve refuses (no call), settle never throws", async () => {
    const down = createClient("https://nonexistent-project-guestmirror.supabase.co", "invalid-key", { auth: { persistSession: false } });
    const b = dbBudget({ scope: "down", cap: 1, since: new Date(), prices: P }, async (fn, args) => {
      const { data, error } = await down.rpc(fn, args);
      return { data, error: error ? { message: error.message } : null };
    });
    await expect(b.reserve(0.1, "x")).rejects.toMatchObject({ code: "ai_budget_unavailable" });
    await expect(b.settle({ id: "00000000-0000-0000-0000-000000000000", reservedUsd: 0.1 }, null)).resolves.toBeUndefined();
  }, 30000);

  it("the RPCs are not callable with the public key", async () => {
    const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
    const { error } = await anon.rpc("reserve_ai_budget", { p_scope: "x", p_attempt: "x", p_amount: 0.1, p_cap: 100, p_since: new Date().toISOString() });
    expect(error).toBeTruthy();
  }, 30000);
});
