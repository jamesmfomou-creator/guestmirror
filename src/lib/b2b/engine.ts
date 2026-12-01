import { contentGap, EMPTY_FACTS, normalizeContent, type ListingContent } from "@/lib/listingContent";
import { PLATFORMS } from "@/lib/platforms";
import type { ProPlan } from "./quota";
import { B2B_LIMITS } from "./quota";
import type { ClaimResult, ReserveOutcome } from "./store";
import type { BatchItem, BatchItemStatus, CreditSource, Property } from "./types";

// Grouped analysis engine (B2B v1), independent of where a listing comes
// from and of what triggers it. One call = one property analysed (or
// skipped, or queued again for a later attempt). The trigger is a server
// worker (lib/b2b/worker.ts: Vercel Cron every minute + a start right after
// the batch is created); nothing depends on the owner's browser.
//
// Money rules, in order (the first three are enforced by the database,
// migration 0017, whatever the number of tabs or workers):
//  1. an item is claimed atomically, at most B2B_LIMITS.maxConcurrency at
//     a time per account (never analysed twice by two workers);
//  2. no AI call before one credit is reserved for this item under the
//     grant lock; the reservation ends when the item leaves "running", so a
//     failed or skipped item never holds a credit;
//  3. a property is queued/running in one batch only;
//  4. the analysis is idempotent per item (attempt id "b2b:<item id>"): a
//     resumed item finds its stored analysis instead of a second AI call;
//  5. a credit is consumed only for a stored analysis, never for a failure;
//  6. if the credit vanished anyway (only a B2C unlock of the same account
//     during the AI call can do that), the report stays locked ("locked")
//     and can be unlocked later like any B2C report.

export interface EngineDeps {
  claimNextItem(batchId: string, maxRunning: number): Promise<ClaimResult>;
  reserveCredit(itemId: string, grantId: string): Promise<ReserveOutcome>;
  getProperty(id: string): Promise<Property | null>;
  finishItem(itemId: string, r: { status: BatchItemStatus; analysisId?: string | null; errorCode?: string | null; creditSource?: CreditSource | null }): Promise<void>;
  /** Back to the queue for a later attempt (ends the item's credit reservation). */
  requeueItem(itemId: string, errorCode: string, delayMs: number): Promise<void>;
  refreshBatchStatus(batchId: string): Promise<string>;
  /** Current rights, read fresh for each item. */
  plan(): Promise<ProPlan | null>;
  airbnbAutoFetchEnabled(): boolean;
  /** Reads an Airbnb listing from its link (B2C extraction). */
  fetchAirbnb(url: string): Promise<{ ok: true; content: ListingContent } | { ok: false; errorCode: string }>;
  loadImages(paths: string[]): Promise<ListingContent["images"]>;
  /** Runs (or finds, for the same attempt id) the analysis; returns its id. */
  runAnalysis(content: ListingContent, attemptId: string): Promise<{ analysisId: string; score: number }>;
  tagAnalysis(analysisId: string, tag: { propertyId: string; platform: string; source: string; batchItemId: string }): Promise<void>;
  consumeCredit(grantId: string, analysisId: string): Promise<{ outcome: string; source?: "monthly" | "pack" | null }>;
  track(event: string, props: Record<string, unknown>): Promise<void>;
  /** Called once a batch has nothing left to do (the email of lib/b2b/notify.ts). Never blocks the item. */
  onBatchFinished?(batchId: string): Promise<void>;
}

export type ItemStep = { done: false; itemId: string; propertyId: string; status: BatchItemStatus; errorCode: string | null; analysisId: string | null };
export type StepResult = { done: true; batchStatus: string } | { done: false; busy: true } | ItemStep;

/** The content of a property from what it stores (manual import, or a manual fallback). */
async function storedContent(p: Property, deps: EngineDeps): Promise<ListingContent> {
  return normalizeContent({
    platform: p.platform,
    source: p.source === "pms" ? "pms" : "manual",
    listingUrl: p.listingUrl,
    title: p.manualTitle,
    description: p.manualDescription,
    images: p.imagePaths.length ? await deps.loadImages(p.imagePaths) : [],
    facts: { ...EMPTY_FACTS, city: p.city, propertyType: p.propertyType, guestCapacity: p.guestCapacity, nightlyPrice: p.nightlyPrice },
    galleryImageCount: null,
  });
}

/**
 * The content to analyse, with the fallbacks: an Airbnb link is read only
 * while the switch allows it; a failed or disabled read falls back to the
 * manual import if the property has one; otherwise "manual_import_required".
 */
export async function resolveContent(
  p: Property,
  deps: EngineDeps
): Promise<{ ok: true; content: ListingContent } | { ok: false; errorCode: string }> {
  const hasManual = p.imagePaths.length > 0;
  if (p.source === "link" && p.listingUrl && PLATFORMS[p.platform].linkFetch) {
    if (deps.airbnbAutoFetchEnabled()) {
      const fetched = await deps.fetchAirbnb(p.listingUrl);
      if (fetched.ok) {
        const c = normalizeContent({
          ...fetched.content,
          facts: {
            ...fetched.content.facts,
            city: fetched.content.facts.city ?? p.city,
            propertyType: p.propertyType ?? fetched.content.facts.propertyType,
            nightlyPrice: p.nightlyPrice ?? fetched.content.facts.nightlyPrice,
          },
        });
        if (!contentGap(c)) return { ok: true, content: c };
      }
      if (!hasManual) return { ok: false, errorCode: fetched.ok ? "manual_import_required" : "extraction_failed" };
    } else if (!hasManual) {
      return { ok: false, errorCode: "manual_import_required" };
    }
  }
  const c = await storedContent(p, deps);
  return contentGap(c) ? { ok: false, errorCode: "manual_import_required" } : { ok: true, content: c };
}

/**
 * Attempts per item (claim counts them): transient failures (AI timeout or
 * overload, network, storage) are retried up to MAX_ATTEMPTS; a malformed AI
 * answer, already retried once inside analyzeListing, gets one more attempt
 * only (each costs model calls); anything else is final at once.
 */
export const MAX_ATTEMPTS = 3;
const TRANSIENT = new Set(["ai_timeout", "ai_rate_limited", "ai_overloaded", "ai_connection_error", "ai_error", "content_unavailable", "credit_error", "analysis_failed", "storage_unavailable", "ai_budget_unavailable"]);
const MALFORMED = new Set(["ai_schema_mismatch", "ai_invalid_response", "ai_tool_missing", "ai_empty_response", "ai_truncated_response"]);

/** Delay before the next attempt, or null when the failure is final. */
export function retryDelayMs(code: string, attempts: number): number | null {
  if (TRANSIENT.has(code) && attempts < MAX_ATTEMPTS) return attempts <= 1 ? 60_000 : 5 * 60_000;
  if (MALFORMED.has(code) && attempts < 2) return 60_000;
  return null;
}

export async function processNextItem(batchId: string, deps: EngineDeps): Promise<StepResult> {
  const claim = await deps.claimNextItem(batchId, B2B_LIMITS.maxConcurrency);
  if (claim.outcome !== "claimed") {
    if (claim.outcome === "busy") return { done: false, busy: true };
    return { done: true, batchStatus: await deps.refreshBatchStatus(batchId) };
  }
  return processClaimedItem(claim.item, deps);
}

/** One claimed ("running") item, to its end: completed, locked, skipped, failed, or queued again. */
export async function processClaimedItem(item: BatchItem, deps: EngineDeps): Promise<ItemStep> {
  const batchId = item.batchId;
  const finish = async (status: BatchItemStatus, extra: { analysisId?: string | null; errorCode?: string | null; creditSource?: CreditSource | null } = {}) => {
    await deps.finishItem(item.id, { status, ...extra });
    const batchStatus = await deps.refreshBatchStatus(batchId);
    if (!["queued", "running"].includes(batchStatus) && deps.onBatchFinished) {
      await deps.onBatchFinished(batchId).catch(() => {});
    }
    await deps.track(status === "completed" ? "b2b_item_completed" : status === "locked" ? "b2b_item_locked" : "b2b_item_not_completed", {
      batch_id: batchId,
      batch_item_id: item.id,
      status,
      error_code: extra.errorCode ?? null,
      credit_source: extra.creditSource ?? null,
      analysis_id: extra.analysisId ?? null,
      attempt: item.attempts,
    });
    return { done: false as const, itemId: item.id, propertyId: item.propertyId, status, errorCode: extra.errorCode ?? null, analysisId: extra.analysisId ?? null };
  };
  /** A failure: queued again later when worth it, final otherwise. */
  const fail = async (errorCode: string) => {
    const delay = retryDelayMs(errorCode, item.attempts);
    if (delay === null) return finish("failed", { errorCode });
    await deps.requeueItem(item.id, errorCode, delay);
    await deps.track("b2b_item_retry_scheduled", { batch_id: batchId, batch_item_id: item.id, error_code: errorCode, attempt: item.attempts, delay_ms: delay });
    return { done: false as const, itemId: item.id, propertyId: item.propertyId, status: "queued" as const, errorCode, analysisId: null };
  };

  // Rights are read fresh for every item: a subscription that ended while
  // the batch waited gets no AI call.
  let plan: ProPlan | null;
  try {
    plan = await deps.plan();
  } catch {
    return fail("credit_error");
  }
  if (!plan) return finish("skipped", { errorCode: "no_access" });

  const property = await deps.getProperty(item.propertyId);
  if (!property) return finish("skipped", { errorCode: "property_removed" });
  if (!PLATFORMS[property.platform].analysisReady) return finish("skipped", { errorCode: "platform_not_ready" });

  let content: ListingContent;
  try {
    const resolved = await resolveContent(property, deps);
    if (!resolved.ok) return resolved.errorCode === "extraction_failed" ? finish("failed", { errorCode: resolved.errorCode }) : finish("skipped", { errorCode: resolved.errorCode });
    content = resolved.content;
  } catch {
    return fail("content_unavailable");
  }

  // No AI call without a reserved credit.
  let reservation: ReserveOutcome;
  try {
    reservation = await deps.reserveCredit(item.id, plan.grantId);
  } catch {
    return fail("credit_error");
  }
  if (reservation !== "reserved" && reservation !== "already") {
    return finish("skipped", { errorCode: "no_credit" });
  }

  let analysisId: string;
  try {
    ({ analysisId } = await deps.runAnalysis(content, `b2b:${item.id}`));
  } catch (err) {
    const code = (err as { code?: unknown })?.code;
    // The cause must reach the logs: a bare "analysis_failed" after a kept AI
    // answer (storage upload, analysis insert) was undiagnosable on staging.
    console.error(`[b2b] analysis failed item=${item.id} attempt=${item.attempts}:`, err instanceof Error ? `${err.name}: ${err.message}`.slice(0, 300) : String(err).slice(0, 300));
    return fail(typeof code === "string" ? code.slice(0, 60) : "analysis_failed");
  }

  try {
    await deps.tagAnalysis(analysisId, { propertyId: property.id, platform: content.platform, source: content.source, batchItemId: item.id });
  } catch {
    // The report exists and is reachable from the batch item: tagging is a convenience.
  }

  try {
    const credit = await deps.consumeCredit(plan.grantId, analysisId);
    if (credit.outcome === "consumed" || credit.outcome === "already") {
      return finish("completed", { analysisId, creditSource: credit.source ?? "monthly" });
    }
    return finish("locked", { analysisId, errorCode: "no_credit" });
  } catch {
    return finish("locked", { analysisId, errorCode: "credit_error" });
  }
}
