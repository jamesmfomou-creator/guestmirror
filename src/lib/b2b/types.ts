import type { PlatformId } from "@/lib/platforms";
import type { ContentSource } from "@/lib/listingContent";

export interface Property {
  id: string;
  ownerEmail: string;
  name: string;
  platform: PlatformId;
  source: ContentSource;
  listingUrl: string | null;
  pmsProvider: string | null;
  externalRef: string | null;
  manualTitle: string | null;
  manualDescription: string | null;
  imagePaths: string[];
  city: string | null;
  propertyType: string | null;
  guestCapacity: string | null;
  nightlyPrice: string | null;
  createdAt: string;
  updatedAt: string;
}

export type BatchStatus = "queued" | "running" | "completed" | "partial" | "failed" | "canceled";
export type BatchItemStatus = "queued" | "running" | "completed" | "locked" | "failed" | "skipped" | "canceled";
export type CreditSource = "monthly" | "pack" | "unlimited";

export interface BatchItem {
  id: string;
  batchId: string;
  propertyId: string;
  position: number;
  status: BatchItemStatus;
  analysisId: string | null;
  errorCode: string | null;
  creditSource: CreditSource | null;
  attempts: number;
  startedAt: string | null;
  finishedAt: string | null;
  /** A delayed retry: queued again, not before this time. */
  nextAttemptAt: string | null;
}

export interface BatchRun {
  id: string;
  ownerEmail: string;
  status: BatchStatus;
  total: number;
  createdAt: string;
  finishedAt: string | null;
  items: BatchItem[];
}

/** Last analysis of a property, for the dashboard (figures only). */
export interface PropertyLastAnalysis {
  analysisId: string;
  score: number;
  createdAt: string;
  unlocked: boolean;
  /** First photo stored with that report (our bucket), for the thumbnail. */
  imagePath: string | null;
}

export const FINAL_ITEM_STATUSES: readonly BatchItemStatus[] = ["completed", "locked", "failed", "skipped", "canceled"];

/** A batch's overall status from its items. */
export function batchStatusFrom(items: Pick<BatchItem, "status">[]): BatchStatus {
  if (items.length === 0) return "failed";
  const s = items.map((i) => i.status);
  if (s.some((x) => x === "queued" || x === "running")) return s.some((x) => x !== "queued") ? "running" : "queued";
  if (s.every((x) => x === "canceled")) return "canceled";
  if (s.every((x) => x === "completed")) return "completed";
  if (s.some((x) => x === "completed" || x === "locked")) return "partial";
  return "failed";
}
