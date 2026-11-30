import { SUPABASE_CONFIGURED } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isPlatformId } from "@/lib/platforms";
import type { ContentSource } from "@/lib/listingContent";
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
    out[pid] = { analysisId: String(r.id), score: Number(r.overall_score), createdAt: String(r.created_at), unlocked: Boolean(r.is_unlocked) };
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

export async function createBatch(ownerEmail: string, propertyIds: string[]): Promise<BatchRun> {
  const supabase = db();
  const { data: run, error } = await supabase
    .from("batch_runs")
    .insert({ owner_email: ownerEmail, total: propertyIds.length })
    .select("*")
    .single();
  if (error) throw new Error(`batch insert failed: ${error.message}`);
  const { data: items, error: itemsError } = await supabase
    .from("batch_items")
    .insert(propertyIds.map((pid, i) => ({ batch_id: run.id, property_id: pid, position: i })))
    .select("*");
  if (itemsError) {
    await supabase.from("batch_runs").delete().eq("id", run.id);
    throw new Error(`batch items insert failed: ${itemsError.message}`);
  }
  return mapRun(run, items ?? []);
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

/** Atomic claim (SQL function claim_next_batch_item). */
export async function claimNextItem(batchId: string): Promise<BatchItem | null> {
  const { data, error } = await db().rpc("claim_next_batch_item", { p_batch_id: batchId });
  if (error) throw new Error(`claim failed: ${error.message}`);
  const row = (data ?? [])[0];
  return row ? mapItem(row) : null;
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

/** Items running now and items started today, across the account's batches. */
export async function activityCounts(ownerEmail: string): Promise<{ running: number; startedToday: number }> {
  const supabase = db();
  const since = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const { data: runs, error } = await supabase.from("batch_runs").select("id").eq("owner_email", ownerEmail).gte("created_at", since);
  if (error) throw new Error(`activity read failed: ${error.message}`);
  if (!runs?.length) return { running: 0, startedToday: 0 };
  const { data: items, error: e2 } = await supabase
    .from("batch_items")
    .select("status, started_at")
    .in("batch_id", runs.map((r) => r.id));
  if (e2) throw new Error(`activity items failed: ${e2.message}`);
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);
  let running = 0;
  let startedToday = 0;
  for (const i of items ?? []) {
    if (i.status === "running") running++;
    if (i.started_at && new Date(String(i.started_at)) >= dayStart && i.status !== "skipped" && i.status !== "canceled") startedToday++;
  }
  return { running, startedToday };
}
