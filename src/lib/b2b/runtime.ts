import { randomUUID } from "crypto";
import { DEMO_MODE, SUPABASE_CONFIGURED } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { analyzeListing } from "@/lib/ai";
import { createAnalysis, findAnalysisByAttemptId } from "@/lib/store";
import { removeStoredImages, storeAnalysisPhoto } from "@/lib/images";
import { storeAnalysisPhotos } from "@/lib/photoStore";
import { applyProQuality } from "@/lib/proQuality";
import { dbBudget, pricesFromEnv, windowStart, type AiBudget } from "@/lib/aiBudget";

/** The B2B AI budget (lib/aiBudget.ts), from AI_BUDGET_USD / AI_BUDGET_WINDOW. Unset cap: every call is refused. */
export function b2bBudget(): AiBudget {
  const raw = process.env.AI_BUDGET_USD;
  const cap = raw !== undefined && raw.trim() !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
  return dbBudget({ scope: process.env.AI_BUDGET_SCOPE?.trim() || "b2b", cap, since: windowStart(process.env.AI_BUDGET_WINDOW), prices: pricesFromEnv() }, async (fn, args) => {
    const admin = getSupabaseAdmin();
    if (!admin) return { data: null, error: { message: "database not configured" } };
    const { data, error } = await admin.rpc(fn as never, args as never);
    return { data, error: error ? { message: error.message } : null };
  });
}
import { DEMO_IMAGES, DEMO_RESULT } from "@/lib/demo-data";
import { extractAirbnbListing, downloadImageAsBase64 } from "@/lib/airbnbExtract";
import { optimizeImages } from "@/lib/imageOptimize";
import { buildUrlCoverage, uploadedPhotosCoverage } from "@/lib/photoCoverage";
import { descriptionExcerpt } from "@/lib/listingMakeover";
import { consumeAnalysisCredit } from "@/lib/access/accessStore";
import { proPlanForOwner } from "./rights";
import { notifyBatchFinished, type NotifyDeps } from "./notify";
import { sendTransactionalEmail } from "@/lib/email";

/** Real sender of B2B notifications (no-op while RESEND_API_KEY is empty, as in every test). */
export const batchEmailSender: NotifyDeps = { send: (p) => sendTransactionalEmail(p) };
import type { ListingContent } from "@/lib/listingContent";
import { EMPTY_FACTS } from "@/lib/listingContent";
import { analysisPlatformFor } from "@/lib/platformCriteria";
import type { EngineDeps } from "./engine";
import { airbnbAutoFetchEnabled } from "@/lib/airbnbSwitch";
import * as store from "./store";

// The real dependencies of the B2B engine (server only). Each piece reuses
// the B2C building blocks unchanged; api/analyze itself is not modified.

const BUCKET = "listing-screenshots";

/** Airbnb kill switch, shared with the B2C journey (lib/airbnbSwitch.ts). */
export { airbnbAutoFetchEnabled } from "@/lib/airbnbSwitch";

// 1x1 PNG: stands in for the listing photos in DEMO_MODE, where the analysis
// is the fixed demo report and nothing is read from Airbnb (as in api/analyze).
const DEMO_PIXEL = { base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==", mediaType: "image/png" };

async function fetchAirbnb(url: string): Promise<{ ok: true; content: ListingContent } | { ok: false; errorCode: string }> {
  if (DEMO_MODE) {
    return { ok: true, content: { platform: "airbnb", source: "link", listingUrl: url, title: null, description: null, images: [DEMO_PIXEL], facts: EMPTY_FACTS, galleryImageCount: null } };
  }
  const extraction = await extractAirbnbListing(url);
  if (!extraction.ok) return { ok: false, errorCode: extraction.errorCode };
  const downloaded = await Promise.all(extraction.data.imageUrls.map((u) => downloadImageAsBase64(u)));
  const images = downloaded.filter((x): x is { base64: string; mediaType: string } => x !== null);
  if (images.length === 0) return { ok: false, errorCode: "image_download_failed" };
  return {
    ok: true,
    content: {
      platform: "airbnb",
      source: "link",
      listingUrl: url,
      title: extraction.data.title,
      description: extraction.data.description,
      images,
      facts: {
        ...EMPTY_FACTS,
        city: extraction.data.city,
        guestCapacity: extraction.data.guestCapacity,
        bedroomCount: extraction.data.bedroomCount,
        bedCount: extraction.data.bedCount,
        bathroomCount: extraction.data.bathroomCount,
      },
      galleryImageCount: extraction.data.galleryImageCount,
    },
  };
}

/** Photos of a manual import, from the private bucket. */
export async function loadImages(paths: string[]): Promise<ListingContent["images"]> {
  const out: ListingContent["images"] = [];
  for (const p of paths) {
    if (p.startsWith("data:")) {
      const m = /^data:([^;]+);base64,(.+)$/.exec(p);
      if (m) out.push({ mediaType: m[1], base64: m[2] });
      continue;
    }
    if (!SUPABASE_CONFIGURED) continue;
    const { data, error } = await getSupabaseAdmin()!.storage.from(BUCKET).download(p);
    if (error || !data) continue;
    out.push({ mediaType: data.type || "image/jpeg", base64: Buffer.from(await data.arrayBuffer()).toString("base64") });
  }
  return out;
}

/** Writes a server analytics event (source "server"), never user content. */
export async function trackB2B(event: string, ownerEmail: string | null, props: Record<string, unknown>): Promise<void> {
  if (!SUPABASE_CONFIGURED) return;
  try {
    await getSupabaseAdmin()!.from("analytics_events").insert({
      id: randomUUID(),
      event_name: event,
      source: "server",
      email: ownerEmail,
      analysis_id: typeof props.analysis_id === "string" ? props.analysis_id : null,
      metadata: props,
    });
  } catch (err) {
    console.error(`[b2b] ${event} track failed:`, err instanceof Error ? err.message : err);
  }
}

/** One analysis from a ListingContent, idempotent per attempt id. */
/** The model call, injectable for tests (production: analyzeListing). */
export type Analyzer = typeof analyzeListing;

/**
 * One analysis from a ListingContent, idempotent per attempt id. Two layers
 * against paying twice for the same item after a crash:
 *  - the stored report (attempt id, unique) -> no AI call, no new report;
 *  - the AI answer kept on the batch item right after the call
 *    (batch_items.ai_result, 0019) -> a crash between the AI answer and the
 *    stored report reuses that answer instead of a second AI call.
 * Double BILLING of the owner is prevented separately, by the credit
 * functions (one credit per report, consume_analysis_credit idempotent).
 */
export async function runAnalysis(
  content: ListingContent,
  attemptId: string,
  ownerEmail: string,
  analyzer?: Analyzer
): Promise<{ analysisId: string; score: number }> {
  const existing = await findAnalysisByAttemptId(attemptId);
  if (existing) return { analysisId: existing.id, score: existing.overall_score };

  const input = {
    listing_url: content.listingUrl,
    city: content.facts.city,
    property_type: content.facts.propertyType,
    guest_capacity: content.facts.guestCapacity,
    nightly_price: content.facts.nightlyPrice,
  };

  // The criteria grid of the platform (lib/platformCriteria.ts); the engine
  // never sends a platform without one (PLATFORMS[..].analysisReady).
  const platform = analysisPlatformFor(content.platform) ?? "airbnb";
  const listingPlatform = platform === "airbnb" ? {} : { listing_platform: platform };

  if (DEMO_MODE && !analyzer) {
    // Local tests only: lets a demo analysis take a few seconds, as a real
    // one does, to observe closing the browser or killing the server mid-run.
    const delay = Number(process.env.B2B_DEMO_DELAY_MS);
    if (delay > 0) await new Promise((r) => setTimeout(r, Math.min(delay, 60_000)));
    const record = await createAnalysis({ input, email: ownerEmail, images: DEMO_IMAGES, result: { ...applyProQuality({ ...DEMO_RESULT, ...listingPlatform }, { platform, title: content.title, description: content.description }).result, ...(content.source === "link" ? {} : { photo_coverage: uploadedPhotosCoverage(content.images.length) }) }, attemptId, userType: "concierge" });
    await trackB2B("b2b_analysis_completed", ownerEmail, { analysis_id: record.id, attempt_id: attemptId, demo: true, platform: content.platform, source: content.source });
    return { analysisId: record.id, score: record.overall_score };
  }

  const startedAt = Date.now();
  const images = await optimizeImages(content.images);
  const coverage =
    content.source === "link"
      ? buildUrlCoverage(content.galleryImageCount, content.images.map(() => true))
      : uploadedPhotosCoverage(images.length);
  const itemId = attemptId.startsWith("b2b:") ? attemptId.slice(4) : null;
  const kept = itemId ? await store.loadAiResult(itemId).catch(() => null) : null;
  const ai = kept
    ? { result: kept, model: null, aiInputTokens: null, aiOutputTokens: null, retryCount: 0, attemptOutcomes: ["reused"] }
    : await (analyzer ?? analyzeListing)({
    images,
    input,
    extractedListingText: {
      title: content.title,
      description: content.description,
      bedroomCount: content.facts.bedroomCount,
      bedCount: content.facts.bedCount,
      bathroomCount: content.facts.bathroomCount,
    },
    attemptId,
    photoCoverage: coverage,
    platform,
    textSource: content.source === "link" ? "link" : "manual",
    pro: true,
    budget: b2bBudget(),
  });
  if (itemId && !kept) {
    await store.saveAiResult(itemId, ai.result).catch((err) => console.error(`[b2b] ai result not kept item=${itemId}:`, err instanceof Error ? err.message : err));
  }
  // Never rejects (lib/photoStore.ts): a photo that cannot be stored keeps an
  // empty slot; the report (analysed on every photo) is created as usual.
  const { paths: stored } = await storeAnalysisPhotos(
    { store: (i, base64, mediaType) => storeAnalysisPhoto(ownerEmail, i, base64, mediaType) },
    images
  );
  // Quality backstop of the pro rules (lib/proQuality.ts), on the fresh or
  // the kept AI answer alike: same input, same result.
  const quality = applyProQuality(ai.result, {
    platform,
    title: content.title,
    description: content.description,
    facts: [content.facts.city, content.facts.propertyType, content.facts.guestCapacity, content.facts.bedroomCount, content.facts.bedCount, content.facts.bathroomCount],
    // Only the photos the model received may be cited; the gallery size only from the public page's metadata.
    photoCount: images.length,
    galleryTotal: content.source === "link" ? content.galleryImageCount : null,
    guestCapacity: content.facts.guestCapacity,
  });
  // The AI's own answer, untouched, kept with the report for audit (never shown as advice).
  let result = { ...quality.result, photo_coverage: coverage, pro_original: ai.result };
  const title = content.title?.replace(/\s+/g, " ").trim();
  if (title) result = { ...result, listing_title: title };
  const excerpt = descriptionExcerpt(content.description ?? undefined);
  if (excerpt) result = { ...result, listing_description_excerpt: excerpt };
  let record;
  try {
    record = await createAnalysis({ input, email: ownerEmail, images: stored, result, attemptId, userType: "concierge" });
  } catch (err) {
    // No report: nothing of this attempt stays in storage (the kept AI answer makes the next attempt free).
    await removeStoredImages(stored).catch(() => {});
    throw err;
  }
  await trackB2B("b2b_analysis_completed", ownerEmail, {
    analysis_id: record.id,
    attempt_id: attemptId,
    platform: content.platform,
    source: content.source,
    model: ai.model,
    ai_input_tokens: ai.aiInputTokens,
    ai_output_tokens: ai.aiOutputTokens,
    ai_retry_count: ai.retryCount,
    ai_attempt_outcomes: ai.attemptOutcomes.join(","),
    ai_result_reused: Boolean(kept),
    pro_dropped_titles: quality.checks.droppedTitles,
    pro_dropped_issues: quality.checks.droppedIssues,
    pro_description_ready: quality.checks.descriptionReady,
    pro_unverified_terms: quality.checks.description.unverifiedTerms.length,
    pro_contradictions: quality.checks.contradictions.length,
    pro_assertive_ai_image_claims: quality.checks.assertiveAiImageClaims,
    image_count: images.length,
    total_duration_ms: Date.now() - startedAt,
  });
  return { analysisId: record.id, score: record.overall_score };
}

/** Engine dependencies for one owner already verified by the caller (no cookie needed). */
export function engineDepsFor(ownerEmail: string): EngineDeps {
  return {
    claimNextItem: store.claimNextItem,
    reserveCredit: store.reserveCredit,
    requeueItem: store.requeueItem,
    getProperty: (id) => store.getProperty(id, ownerEmail),
    finishItem: store.finishItem,
    refreshBatchStatus: store.refreshBatchStatus,
    plan: () => proPlanForOwner(ownerEmail),
    airbnbAutoFetchEnabled,
    fetchAirbnb,
    loadImages,
    runAnalysis: (content, attemptId) => runAnalysis(content, attemptId, ownerEmail),
    tagAnalysis: store.tagAnalysis,
    consumeCredit: async (grantId, analysisId) => {
      const r = await consumeAnalysisCredit(grantId, analysisId);
      return { outcome: r.outcome, source: r.source };
    },
    track: (event, props) => trackB2B(event, ownerEmail, props),
    onBatchFinished: async (batchId) => {
      try {
        await notifyBatchFinished(batchId, batchEmailSender);
      } catch (err) {
        // Retried by the cron sweep (notifyDueBatches).
        console.error(`[b2b] batch email failed batch=${batchId}:`, err instanceof Error ? err.message : err);
      }
    },
  };
}
