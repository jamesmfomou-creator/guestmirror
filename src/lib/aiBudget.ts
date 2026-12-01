// AI spending guard (supabase/migrations/0020_ai_budget.sql), used by B2B
// analyses: every model call first reserves its MAXIMUM cost in the database
// ledger, atomically against a cap; the reservation is then settled with the
// real cost from the token usage. Fail closed: no cap configured, a database
// error, or a full budget -> no model call.
//
// Why (staging run of 2026-12-01): the previous guard read `vercel logs`,
// which only return the last lines; it saw none of the calls it had to cap.
//
// Configuration (server env):
//   AI_BUDGET_USD         cap in dollars for the window (required for B2B real AI)
//   AI_BUDGET_WINDOW      "month" (default, calendar month UTC), "day", or an
//                         ISO timestamp (a test run counted from that instant)
//   AI_BUDGET_SCOPE       ledger scope (default "b2b"); local load tests use their own
//   AI_PRICE_INPUT_PER_MTOK / AI_PRICE_OUTPUT_PER_MTOK   default 2 / 10 $
//                         (Claude Sonnet 5, pricing page read 01/12/2026: the
//                         introductory price became the standard price)
// Calls that fail are counted at their full reservation: Anthropic's pricing
// page does not say whether an error or a timed-out request is billed.

export class AiBudgetError extends Error {
  constructor(public code: "ai_budget_exhausted" | "ai_budget_unavailable", message: string) {
    super(message);
  }
}

export interface BudgetHandle {
  id: string;
  reservedUsd: number;
}

export interface CallUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  outcome: string;
}

export interface AiBudget {
  /** Reserves `maxUsd` before a call. Throws AiBudgetError: exhausted (cap) or unavailable (cannot verify). */
  reserve(maxUsd: number, attemptId: string): Promise<BudgetHandle>;
  /** Settles a reservation with the real usage (null usage: the full reservation stays counted). Never throws. */
  settle(handle: BudgetHandle, usage: CallUsage | null): Promise<void>;
}

export interface Prices {
  inputPerMTok: number;
  outputPerMTok: number;
}

export function pricesFromEnv(env: Record<string, string | undefined> = process.env): Prices {
  const inP = Number(env.AI_PRICE_INPUT_PER_MTOK ?? 2);
  const outP = Number(env.AI_PRICE_OUTPUT_PER_MTOK ?? 10);
  return { inputPerMTok: Number.isFinite(inP) && inP > 0 ? inP : 2, outputPerMTok: Number.isFinite(outP) && outP > 0 ? outP : 10 };
}

export function callCostUsd(usage: { inputTokens: number; outputTokens: number }, p: Prices): number {
  return (usage.inputTokens * p.inputPerMTok + usage.outputTokens * p.outputPerMTok) / 1e6;
}

/**
 * Upper bound of one call's cost, from the request itself, meant to hold for
 * ANY input the B2B forms accept (10 photos, title 300 and description 8,000
 * characters, lib/b2b/validation.ts):
 *  - all text (system prompt, tool schema, message with the owner's title
 *    and description): 1 token per character. Measured on the real calls of
 *    2026-12-01, our French prompt runs at ~2.1 characters per token, so a
 *    "half the characters" rule would leave almost no margin; one token per
 *    character is a safe ceiling for any ordinary text;
 *  - 3,200 tokens per image: Anthropic counts ceil(w/28) x ceil(h/28)
 *    visual tokens (vision docs, read 01/12/2026) and ours are resized to at
 *    most 1,568 x 1,568 px (lib/imageOptimize.ts), i.e. at most 56 x 56 =
 *    3,136, whatever further downscaling Anthropic applies;
 *  - the full max_tokens of output.
 * Real B2B calls (2026-12-01): 15.4k-17.2k input tokens for 3-4 photos and
 * ~5k output, i.e. 0.08-0.09 $; this bound gives 0.16-0.22 $ (0.22 $ for the
 * largest request the forms accept).
 */
export function maxCallCostUsd(request: { max_tokens: number; system?: unknown; messages: unknown[]; tools?: unknown[] }, p: Prices): number {
  const instructionChars = JSON.stringify(request.system ?? "").length + JSON.stringify(request.tools ?? []).length;
  let messageChars = 0;
  let images = 0;
  for (const m of request.messages as { content: unknown }[]) {
    const parts = Array.isArray(m.content) ? m.content : [m.content];
    for (const part of parts as { type?: string; text?: string }[]) {
      if (part && part.type === "image") images++;
      else messageChars += typeof part?.text === "string" ? part.text.length : JSON.stringify(part ?? "").length;
    }
  }
  const inputTokens = instructionChars + messageChars + images * 3200;
  return callCostUsd({ inputTokens, outputTokens: request.max_tokens }, p);
}

export function windowStart(window: string | undefined, now = new Date()): Date | null {
  const w = (window ?? "month").trim();
  if (w === "month") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  if (w === "day") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const t = Date.parse(w);
  return Number.isFinite(t) ? new Date(t) : null;
}

export type BudgetRpc = (fn: "reserve_ai_budget" | "settle_ai_budget", args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;

/** The database-backed budget of `scope`. Configuration errors surface at reserve time (fail closed). */
export function dbBudget(opts: { scope: string; cap: number | null; since: Date | null; prices: Prices }, rpc: BudgetRpc): AiBudget {
  return {
    async reserve(maxUsd, attemptId) {
      if (opts.cap === null || !Number.isFinite(opts.cap) || opts.cap < 0) throw new AiBudgetError("ai_budget_unavailable", "AI_BUDGET_USD is not configured");
      if (!opts.since) throw new AiBudgetError("ai_budget_unavailable", "AI_BUDGET_WINDOW is not valid");
      let res: Awaited<ReturnType<BudgetRpc>>;
      try {
        res = await rpc("reserve_ai_budget", { p_scope: opts.scope, p_attempt: attemptId, p_amount: Number(maxUsd.toFixed(5)), p_cap: opts.cap, p_since: opts.since.toISOString() });
      } catch (err) {
        throw new AiBudgetError("ai_budget_unavailable", `budget check failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      if (res.error) throw new AiBudgetError("ai_budget_unavailable", `budget check failed: ${res.error.message}`);
      if (typeof res.data !== "string" || !res.data) throw new AiBudgetError("ai_budget_exhausted", `AI budget of ${opts.cap} $ reached`);
      return { id: res.data, reservedUsd: maxUsd };
    },
    async settle(handle, usage) {
      const known = usage && usage.inputTokens !== null && usage.outputTokens !== null;
      const actual = known ? callCostUsd({ inputTokens: usage!.inputTokens!, outputTokens: usage!.outputTokens! }, opts.prices) : handle.reservedUsd;
      try {
        const res = await rpc("settle_ai_budget", { p_id: handle.id, p_actual: Number(actual.toFixed(5)), p_input: usage?.inputTokens ?? null, p_output: usage?.outputTokens ?? null, p_outcome: usage?.outcome ?? "unknown" });
        if (res.error) console.error(`[ai-budget] settle failed id=${handle.id}: ${res.error.message} (the full reservation stays counted)`);
      } catch (err) {
        console.error(`[ai-budget] settle failed id=${handle.id}: ${err instanceof Error ? err.message : err} (the full reservation stays counted)`);
      }
    },
  };
}
