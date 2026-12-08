import { SUPABASE_CONFIGURED } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isPlatformId } from "@/lib/platforms";
import type { ContentSource } from "@/lib/listingContent";
import type { AnalysisResult } from "@/lib/types";
import type { BatchItem, BatchItemStatus, BatchRun, CreditSource, Property, PropertyLastAnalysis } from "./types";
import { batchStatusFrom } from "./types";

// Supabase persistence of the B2B portfolio (migration 0016). Every read and
// write is scoped by the verified owner email given by the caller: a row of
// another account is "not found", never an error that confirms it exists.

export class B2BUnavailableError extends Error {
  constructor() {
    super("B2B portfolio requires Supabase");
  }
}

function db() {
  if (!SUPABASE_CONFIGURED) throw new B2BUnavailableError();
  return getSupabaseAdmin()!;
}

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function mapProperty(r: Row): Property {
  return {
    id: String(r.id),
    ownerEmail: String(r.owner_email),
    name: String(r.name),
    platform: isPlatformId(r.platform) ? r.platform : "unknown",
    source: (["link", "manual", "pms"].includes(String(r.source)) ? r.source : "manual") as ContentSource,
    listingUrl: str(r.listing_url),
    pmsProvider: str(r.pms_provider),
    externalRef: str(r.external_ref),
    manualTitle: str(r.manual_title),
    manualDescription: str(r.manual_description),
    imagePaths: Array.isArray(r.image_paths) ? (r.image_paths as string[]) : [],
    city: str(r.city),
    propertyType: str(r.property_type),
    guestCapacity: str(r.guest_capacity),
    nightlyPrice: str(r.nightly_price),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapItem(r: Row): BatchItem {
  return {
    id: String(r.id),
    batchId: String(r.batch_id),
    propertyId: String(r.property_id),
    position: Number(r.position),
    status: r.status as BatchItemStatus,
    analysisId: str(r.analysis_id),
    errorCode: str(r.error_code),
    creditSource: (str(r.credit_source) as CreditSource | null) ?? null,
    attempts: Number(r.attempts ?? 0),
    startedAt: str(r.started_at),
    finishedAt: str(r.finished_at),
    nextAttemptAt: str(r.next_attempt_at),
  };
}

// ---------------------------------------------------------------- properties

export async function listProperties(ownerEmail: string): Promise<Property[]> {
  const { data, error } = await db()
    .from("properties")
    .select("*")
    .eq("owner_email", ownerEmail)
    .is("archived_at", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error(`properties list failed: ${error.message}`);
  return (data ?? []).map(mapProperty);
}

export async function countProperties(ownerEmail: string): Promise<number> {
  const { count, error } = await db()
    .from("properties")
    .select("id", { count: "exact", head: true })
    .eq("owner_email", ownerEmail)
    .is("archived_at", null);
  if (error) throw new Error(`properties count failed: ${error.message}`);
  return count ?? 0;
}

export async function getProperty(id: string, ownerEmail: string): Promise<Property | null> {
  const { data, error } = await db()
    .from("properties")
    .select("*")
    .eq("id", id)
    .eq("owner_email", ownerEmail)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new Error(`property read failed: ${error.message}`);
  return data ? mapProperty(data) : null;
}

export type NewProperty = Omit<Property, "id" | "createdAt" | "updatedAt">;

/** "duplicate": the same listing link is already in this account. */
export async function insertProperty(p: NewProperty): Promise<{ ok: true; property: Property } | { ok: false; reason: "duplicate" }> {
  const { data, error } = await db()
    .from("properties")
    .insert({
      owner_email: p.ownerEmail,
      name: p.name,
      platform: p.platform,
      source: p.source,
      listing_url: p.listingUrl,
      pms_provider: p.pmsProvider,
      external_ref: p.externalRef,
      manual_title: p.manualTitle,
      manual_description: p.manualDescription,
      image_paths: p.imagePaths,
      city: p.city,
      property_type: p.propertyType,
      guest_capacity: p.guestCapacity,
      nightly_price: p.nightlyPrice,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") return { ok: false, reason: "duplicate" };
    throw new Error(`property insert failed: ${error.message}`);
  }
  return { ok: true, property: mapProperty(data) };
}

export async function updateProperty(
  id: string,
  ownerEmail: string,
  patch: Partial<Pick<Property, "name" | "platform" | "manualTitle" | "manualDescription" | "imagePaths" | "city" | "propertyType" | "guestCapacity" | "nightlyPrice">>
): Promise<Property | null> {
  const row: Database["public"]["Tables"]["properties"]["Update"] = { updated_at: new Date().toISOString() };
  if (patch.name !== undefined) row.name = patch.name;
  if (patch.platform !== undefined) row.platform = patch.platform;
  if (patch.manualTitle !== undefined) row.manual_title = patch.manualTitle;
  if (patch.manualDescription !== undefined) row.manual_description = patch.manualDescription;
  if (patch.imagePaths !== undefined) row.image_paths = patch.imagePaths;
  if (patch.city !== undefined) row.city = patch.city;
  if (patch.propertyType !== undefined) row.property_type = patch.propertyType;
  if (patch.guestCapacity !== undefined) row.guest_capacity = patch.guestCapacity;
  if (patch.nightlyPrice !== undefined) row.nightly_price = patch.nightlyPrice;
  const { data, error } = await db()
    .from("properties")
    .update(row)
    .eq("id", id)
    .eq("owner_email", ownerEmail)
    .is("archived_at", null)
    .select("*")
    .maybeSingle();
  if (error) throw new Error(`property update failed: ${error.message}`);
  return data ? mapProperty(data) : null;
}

/** Archive (soft delete): reports already produced stay in the account. */
export async function archiveProperty(id: string, ownerEmail: string): Promise<boolean> {
  const { data, error } = await db()
    .from("properties")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", id)
    .eq("owner_email", ownerEmail)
    .is("archived_at", null)
    .select("id");
  if (error) throw new Error(`property archive failed: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Latest analysis per property (figures only). */
export async function lastAnalyses(propertyIds: string[]): Promise<Record<string, PropertyLastAnalysis>> {
  if (propertyIds.length === 0) return {};
  const { data, error } = await db()
    .from("analyses")
    .select("id, property_id, overall_score, created_at, is_unlocked")
    .in("property_id", propertyIds)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`last analyses failed: ${error.message}`);
  const out: Record<string, PropertyLastAnalysis> = {};
  for (const r of data ?? []) {
    const pid = String(r.property_id);
    if (out[pid]) continue;
    out[pid] = { analysisId: String(r.id), score: Number(r.overall_score), createdAt: String(r.created_at), unlocked: Boolean(r.is_unlocked), imagePath: null };
  }
  const ids = Object.values(out).map((a) => a.analysisId);
  if (ids.length) {
    const { data: imgs } = await db().from("analysis_images").select("analysis_id, storage_path, position").in("analysis_id", ids).order("position");
    const first = new Map<string, string>();
    for (const i of imgs ?? []) if (i.storage_path && !first.has(String(i.analysis_id))) first.set(String(i.analysis_id), String(i.storage_path));
    for (const a of Object.values(out)) a.imagePath = first.get(a.analysisId) ?? null;
  }
  return out;
}

/** Marks an analysis as produced by the B2B engine (columns from 0016). */
export async function tagAnalysis(
  analysisId: string,
  tag: { propertyId: string; platform: string; source: string; batchItemId: string }
): Promise<void> {
  const { error } = await db()
    .from("analyses")
    .update({ property_id: tag.propertyId, platform: tag.platform, source: tag.source, batch_item_id: tag.batchItemId })
    .eq("id", analysisId);
  if (error) throw new Error(`analysis tag failed: ${error.message}`);
}

// ------------------------------------------------------------------- batches

/**
 * Queues a grouped analysis (SQL create_b2b_batch): only this owner's
 * properties, and never one already queued or running in another batch
 * (two tabs cannot analyse the same property twice). null = nothing queued.
 */
export async function createBatch(ownerEmail: string, propertyIds: string[]): Promise<BatchRun | null> {
  const { data, error } = await db().rpc("create_b2b_batch", { p_owner: ownerEmail, p_property_ids: propertyIds });
  if (error) throw new Error(`batch create failed: ${error.message}`);
  if (!data) return null;
  return getBatch(String(data), ownerEmail);
}

function mapRun(r: Row, items: Row[]): BatchRun {
  return {
    id: String(r.id),
    ownerEmail: String(r.owner_email),
    status: r.status as BatchRun["status"],
    total: Number(r.total),
    createdAt: String(r.created_at),
    finishedAt: str(r.finished_at),
    items: items.map(mapItem).sort((a, b) => a.position - b.position),
  };
}

export async function getBatch(id: string, ownerEmail: string): Promise<BatchRun | null> {
  const supabase = db();
  const { data: run, error } = await supabase.from("batch_runs").select("*").eq("id", id).eq("owner_email", ownerEmail).maybeSingle();
  if (error) throw new Error(`batch read failed: ${error.message}`);
  if (!run) return null;
  const { data: items, error: e2 } = await supabase.from("batch_items").select("*").eq("batch_id", id);
  if (e2) throw new Error(`batch items read failed: ${e2.message}`);
  return mapRun(run, items ?? []);
}

export async function listBatches(ownerEmail: string, limit = 5): Promise<BatchRun[]> {
  const supabase = db();
  const { data: runs, error } = await supabase
    .from("batch_runs")
    .select("*")
    .eq("owner_email", ownerEmail)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`batches list failed: ${error.message}`);
  if (!runs?.length) return [];
  const { data: items, error: e2 } = await supabase.from("batch_items").select("*").in("batch_id", runs.map((r) => r.id));
  if (e2) throw new Error(`batch items list failed: ${e2.message}`);
  return runs.map((r) => mapRun(r, (items ?? []).filter((i) => i.batch_id === r.id)));
}

export type ClaimResult = { outcome: "claimed"; item: BatchItem } | { outcome: "busy" | "empty" };

/**
 * Atomic claim (SQL claim_b2b_item): at most `maxRunning` items of the
 * account run at once, whatever the number of tabs; a stale item is
 * reclaimed once, then failed ("interrupted").
 */
export async function claimNextItem(batchId: string, maxRunning: number): Promise<ClaimResult> {
  const { data, error } = await db().rpc("claim_b2b_item", { p_batch_id: batchId, p_max_running: maxRunning });
  if (error) throw new Error(`claim failed: ${error.message}`);
  const row = (data ?? [])[0];
  if (row?.outcome === "claimed" && row.item) return { outcome: "claimed", item: mapItem(row.item as unknown as Row) };
  return { outcome: row?.outcome === "busy" ? "busy" : "empty" };
}

export type AnyClaimResult = { outcome: "claimed"; item: BatchItem; ownerEmail: string } | { outcome: "busy" | "empty" | "capped" };

/**
 * What a server worker calls (SQL claim_any_b2b_item): the next item of any
 * account, oldest batch first, within the per-account, global and daily
 * limits (lib/b2b/worker.ts).
 */
export async function claimAnyItem(limits: { maxPerAccount: number; maxGlobal: number; dailyCap: number; maxAttempts: number }): Promise<AnyClaimResult> {
  const { data, error } = await db().rpc("claim_any_b2b_item", {
    p_max_per_account: limits.maxPerAccount,
    p_max_global: limits.maxGlobal,
    p_daily_cap: limits.dailyCap,
    p_max_attempts: limits.maxAttempts,
  });
  if (error) throw new Error(`claim any failed: ${error.message}`);
  const row = (data ?? [])[0];
  if (row?.outcome === "claimed" && row.item && row.owner_email) {
    return { outcome: "claimed", item: mapItem(row.item as unknown as Row), ownerEmail: row.owner_email };
  }
  return { outcome: row?.outcome === "busy" ? "busy" : row?.outcome === "capped" ? "capped" : "empty" };
}

/** A failed attempt that may succeed later: back to the queue after a delay (its credit reservation ends). */
export async function requeueItem(itemId: string, errorCode: string, delayMs: number): Promise<void> {
  const { error } = await db()
    .from("batch_items")
    .update({ status: "queued", error_code: errorCode, credit_reserved_at: null, next_attempt_at: new Date(Date.now() + delayMs).toISOString() })
    .eq("id", itemId)
    .eq("status", "running");
  if (error) throw new Error(`item requeue failed: ${error.message}`);
}

/** The AI answer of an item, kept until its report is stored (0019). */
export async function loadAiResult(itemId: string): Promise<AnalysisResult | null> {
  const { data, error } = await db().from("batch_items").select("ai_result").eq("id", itemId).maybeSingle();
  if (error) throw new Error(`ai result read failed: ${error.message}`);
  return (data?.ai_result as AnalysisResult | null) ?? null;
}

export async function saveAiResult(itemId: string, result: AnalysisResult): Promise<void> {
  const { error } = await db().from("batch_items").update({ ai_result: result, ai_result_at: new Date().toISOString() }).eq("id", itemId);
  if (error) throw new Error(`ai result save failed: ${error.message}`);
}

export type ReserveOutcome = "reserved" | "already" | "no_credit" | "no_grant" | "not_found" | "not_running";

/** Reserves one credit for a running item before its AI call (SQL reserve_b2b_credit). */
export async function reserveCredit(itemId: string, grantId: string): Promise<ReserveOutcome> {
  const { data, error } = await db().rpc("reserve_b2b_credit", { p_item_id: itemId, p_grant_id: grantId });
  if (error) throw new Error(`reserve failed: ${error.message}`);
  return String(data) as ReserveOutcome;
}

export async function finishItem(
  itemId: string,
  result: { status: BatchItemStatus; analysisId?: string | null; errorCode?: string | null; creditSource?: CreditSource | null }
): Promise<void> {
  const { error } = await db()
    .from("batch_items")
    .update({
      status: result.status,
      analysis_id: result.analysisId ?? null,
      error_code: result.errorCode ?? null,
      credit_source: result.creditSource ?? null,
      finished_at: new Date().toISOString(),
      // The kept AI answer is in the stored report now (or useless): dropped.
      ai_result: null,
    })
    .eq("id", itemId)
    .eq("status", "running");
  if (error) throw new Error(`item finish failed: ${error.message}`);
}

/** Recomputes a batch's status from its items; sets finished_at once final. */
export async function refreshBatchStatus(batchId: string): Promise<BatchRun["status"]> {
  const supabase = db();
  const { data: items, error } = await supabase.from("batch_items").select("status").eq("batch_id", batchId);
  if (error) throw new Error(`batch status read failed: ${error.message}`);
  const status = batchStatusFrom((items ?? []) as { status: BatchItemStatus }[]);
  const final = !["queued", "running"].includes(status);
  await supabase
    .from("batch_runs")
    .update({ status, ...(final ? { finished_at: new Date().toISOString() } : {}) })
    .eq("id", batchId);
  return status;
}

/** Grouped analyses created by this owner in the last `windowMs`. */
export async function countRecentBatches(ownerEmail: string, windowMs: number): Promise<number> {
  const { count, error } = await db()
    .from("batch_runs")
    .select("id", { count: "exact", head: true })
    .eq("owner_email", ownerEmail)
    .gte("created_at", new Date(Date.now() - windowMs).toISOString());
  if (error) throw new Error(`batch count failed: ${error.message}`);
  return count ?? 0;
}

/** Cancels the items not started yet. */
export async function cancelQueued(batchId: string, ownerEmail: string): Promise<number> {
  const run = await getBatch(batchId, ownerEmail);
  if (!run) return 0;
  const { data, error } = await db()
    .from("batch_items")
    .update({ status: "canceled", finished_at: new Date().toISOString() })
    .eq("batch_id", batchId)
    .eq("status", "queued")
    .select("id");
  if (error) throw new Error(`cancel failed: ${error.message}`);
  await refreshBatchStatus(batchId);
  return (data ?? []).length;
}

/**
 * Items of this account's unfinished grouped analyses that are running now, and
 * those still waiting or running (each will need a credit).
 */
export async function activityCounts(ownerEmail: string): Promise<{ running: number; pending: number }> {
  const supabase = db();
  const { data: runs, error } = await supabase.from("batch_runs").select("id").eq("owner_email", ownerEmail).in("status", ["queued", "running"]);
  if (error) throw new Error(`activity read failed: ${error.message}`);
  if (!runs?.length) return { running: 0, pending: 0 };
  const { data: items, error: e2 } = await supabase
    .from("batch_items")
    .select("status")
    .in("batch_id", runs.map((r) => r.id))
    .in("status", ["queued", "running"]);
  if (e2) throw new Error(`activity items failed: ${e2.message}`);
  const running = (items ?? []).filter((i) => i.status === "running").length;
  return { running, pending: (items ?? []).length };
}
