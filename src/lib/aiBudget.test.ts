import { afterEach, describe, expect, it, vi } from "vitest";
import { AiBudgetError, callCostUsd, dbBudget, maxCallCostUsd, windowStart, type AiBudget, type BudgetRpc } from "@/lib/aiBudget";
import { buildAnalysisRequest } from "@/lib/ai";
import { DEMO_RESULT } from "@/lib/demo-data";

const P = { inputPerMTok: 2, outputPerMTok: 10 };

describe("cost bounds", () => {
  it("the reserved maximum covers the real B2B calls of 2026-12-01", () => {
    const img = { base64: "A".repeat(200_000), mediaType: "image/jpeg" };
    const req = buildAnalysisRequest({ images: [img, img, img, img], input: { listing_url: null, city: null, property_type: null, guest_capacity: null, nightly_price: null }, platform: "abritel", textSource: "manual", pro: true, extractedListingText: { title: "Maison de village 3 chambres, terrasse, plage à pied", description: "x".repeat(640) } });
    const max = maxCallCostUsd(req, P);
    for (const real of [{ inputTokens: 15454, outputTokens: 5626 }, { inputTokens: 16059, outputTokens: 4869 }, { inputTokens: 17225, outputTokens: 5104 }, { inputTokens: 15131, outputTokens: 5284 }]) {
      expect(max).toBeGreaterThan(callCostUsd(real, P));
    }
    expect(max).toBeLessThan(0.2); // and stays a usable bound
  });
  it("windows", () => {
    const now = new Date("2026-12-01T16:00:00Z");
    expect(windowStart("month", now)?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(windowStart(undefined, now)?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(windowStart("2026-12-01T15:00:00Z", now)?.toISOString()).toBe("2026-12-01T15:00:00.000Z");
    expect(windowStart("n'importe quoi", now)).toBeNull();
  });
});

describe("dbBudget fails closed", () => {
  const ok: BudgetRpc = async (fn) => ({ data: fn === "reserve_ai_budget" ? "r1" : true, error: null });
  const since = new Date("2026-12-01T00:00:00Z");
  it("no cap configured, no valid window", async () => {
    await expect(dbBudget({ scope: "t", cap: null, since, prices: P }, ok).reserve(0.1, "a")).rejects.toMatchObject({ code: "ai_budget_unavailable" });
    await expect(dbBudget({ scope: "t", cap: 1, since: null, prices: P }, ok).reserve(0.1, "a")).rejects.toMatchObject({ code: "ai_budget_unavailable" });
  });
  it("database error or unreachable database", async () => {
    await expect(dbBudget({ scope: "t", cap: 1, since, prices: P }, async () => ({ data: null, error: { message: "timeout" } })).reserve(0.1, "a")).rejects.toMatchObject({ code: "ai_budget_unavailable" });
    await expect(dbBudget({ scope: "t", cap: 1, since, prices: P }, async () => { throw new Error("ECONNREFUSED"); }).reserve(0.1, "a")).rejects.toMatchObject({ code: "ai_budget_unavailable" });
  });
  it("cap reached", async () => {
    await expect(dbBudget({ scope: "t", cap: 1, since, prices: P }, async () => ({ data: null, error: null })).reserve(0.1, "a")).rejects.toMatchObject({ code: "ai_budget_exhausted" });
  });
  it("settles with the real cost, or keeps the full reservation when the usage is unknown, and never throws", async () => {
    const calls: Record<string, unknown>[] = [];
    const b = dbBudget({ scope: "t", cap: 1, since, prices: P }, async (fn, args) => { calls.push({ fn, ...args }); return { data: "r1", error: null }; });
    const h = await b.reserve(0.14, "a");
    await b.settle(h, { inputTokens: 16000, outputTokens: 5000, outcome: "valid" });
    await b.settle(h, null);
    expect(calls[1]).toMatchObject({ fn: "settle_ai_budget", p_actual: 0.082 });
    expect(calls[2]).toMatchObject({ fn: "settle_ai_budget", p_actual: 0.14 });
    const broken = dbBudget({ scope: "t", cap: 1, since, prices: P }, async () => { throw new Error("down"); });
    await expect(broken.settle(h, null)).resolves.toBeUndefined();
  });
});

// analyzeListing with a budget, the Anthropic SDK replaced by a fake (no network, no cost).
const create = vi.fn();
const clientOptions: { maxRetries?: number }[] = [];
vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const real = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class FakeAnthropic {
    messages = { create: (...a: unknown[]) => create(this.opts.maxRetries, ...a) };
    constructor(public opts: { maxRetries?: number }) {
      clientOptions.push(opts);
    }
  }
  return { ...real, default: Object.assign(FakeAnthropic, real.default) };
});

const toolMessage = (input: unknown) => ({ id: "m", type: "message", role: "assistant", model: "claude-sonnet-5", stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 16000, output_tokens: 5000 }, content: [{ type: "tool_use", id: "t", name: "submit_guestmirror_analysis", input }] });
const valid = (() => { const rest: Record<string, unknown> = { ...DEMO_RESULT }; delete rest.disclaimer; return { ...rest, information_sources: { declared: [], visible: [], to_confirm: [] } }; })();

async function loadAi() {
  vi.resetModules();
  vi.stubEnv("ANTHROPIC_API_KEY", "sk-ant-test-fake");
  vi.stubEnv("DEMO_MODE", "false");
  return import("@/lib/ai");
}
function recorder(reserveImpl?: () => Promise<{ id: string; reservedUsd: number }>) {
  const log: string[] = [];
  const budget: AiBudget = {
    reserve: vi.fn(async (max: number) => { log.push(`reserve:${max.toFixed(2)}`); return reserveImpl ? reserveImpl() : { id: `r${log.length}`, reservedUsd: max }; }),
    settle: vi.fn(async (_h, usage) => { log.push(`settle:${usage ? `${usage.inputTokens}/${usage.outputTokens}/${usage.outcome}` : "unknown"}`); }),
  };
  return { budget, log };
}
const params = (budget: AiBudget) => ({ images: [{ base64: "AAAA", mediaType: "image/jpeg" }], input: { listing_url: null, city: null, property_type: null, guest_capacity: null, nightly_price: null }, platform: "airbnb" as const, textSource: "manual" as const, pro: true, attemptId: "b2b:item", budget });

afterEach(() => {
  vi.unstubAllEnvs();
  create.mockReset();
});

describe("analyzeListing never calls the model without a reservation", () => {
  it("budget reached: no call", async () => {
    const { analyzeListing } = await loadAi();
    const { budget } = recorder(async () => { throw new AiBudgetError("ai_budget_exhausted", "cap"); });
    await expect(analyzeListing(params(budget))).rejects.toMatchObject({ code: "ai_budget_exhausted" });
    expect(create).not.toHaveBeenCalled();
  });
  it("budget cannot be verified (database down): no call", async () => {
    const { analyzeListing } = await loadAi();
    const { budget } = recorder(async () => { throw new AiBudgetError("ai_budget_unavailable", "down"); });
    await expect(analyzeListing(params(budget))).rejects.toMatchObject({ code: "ai_budget_unavailable" });
    expect(create).not.toHaveBeenCalled();
  });
  it("one call: one reservation, settled with the real tokens", async () => {
    const { analyzeListing } = await loadAi();
    create.mockResolvedValueOnce(toolMessage(valid));
    const { budget, log } = recorder();
    await analyzeListing(params(budget));
    expect(log).toEqual([expect.stringMatching(/^reserve:0\.1\d$/), "settle:16000/5000/valid"]);
  });
  it("a retry reserves again before its own call; refused retry = no second call", async () => {
    const { analyzeListing } = await loadAi();
    create.mockResolvedValueOnce(toolMessage({ summary: "x" })).mockResolvedValueOnce(toolMessage(valid));
    const { budget, log } = recorder();
    await analyzeListing(params(budget));
    expect(log.filter((l) => l.startsWith("reserve"))).toHaveLength(2);
    expect(log.filter((l) => l.startsWith("settle"))).toHaveLength(2);
    create.mockReset();
    create.mockResolvedValueOnce(toolMessage({ summary: "x" }));
    let n = 0;
    const second = recorder(async () => { if (n++ === 0) return { id: "r", reservedUsd: 0.14 }; throw new AiBudgetError("ai_budget_exhausted", "cap"); });
    await expect(analyzeListing(params(second.budget))).rejects.toMatchObject({ code: "ai_budget_exhausted" });
    expect(create).toHaveBeenCalledTimes(1);
  });
  it("a failed call keeps its full reservation counted", async () => {
    const { analyzeListing } = await loadAi();
    create.mockRejectedValueOnce(new Error("socket hang up"));
    const { budget, log } = recorder();
    await expect(analyzeListing(params(budget))).rejects.toBeTruthy();
    expect(log).toEqual([expect.stringMatching(/^reserve:/), "settle:unknown"]);
  });
  it("budgeted calls are never retried by the SDK (each retry must reserve its own budget); B2C keeps its SDK retry", async () => {
    const { analyzeListing } = await loadAi();
    create.mockResolvedValueOnce(toolMessage(valid));
    await analyzeListing(params(recorder().budget));
    expect(create.mock.calls[0][0]).toBe(0);
    const b2cInput: Record<string, unknown> = { ...valid };
    delete b2cInput.information_sources;
    create.mockResolvedValueOnce(toolMessage(b2cInput));
    const b2c: Record<string, unknown> = { ...params({} as AiBudget) };
    delete b2c.pro;
    delete b2c.budget;
    await analyzeListing(b2c as never);
    expect(create.mock.calls[1][0]).toBe(1);
  });
  it("without a budget (every B2C call) nothing is reserved", async () => {
    const { analyzeListing } = await loadAi();
    const b2cInput: Record<string, unknown> = { ...valid };
    delete b2cInput.information_sources;
    create.mockResolvedValueOnce(toolMessage(b2cInput));
    const b2c: Record<string, unknown> = { ...params({} as AiBudget) };
    delete b2c.pro;
    delete b2c.budget;
    await analyzeListing(b2c as never);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
