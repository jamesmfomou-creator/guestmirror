import { z } from "zod";

// GuestMirror Pro private beta: the access request form (no payment, no
// account, no B2B right). The request is only stored for the owner, who
// decides by hand whom to invite; nothing here opens the beta.

export const PROPERTY_COUNT_OPTIONS = [
  { value: "1-5", label: "1 à 5 logements" },
  { value: "6-20", label: "6 à 20 logements" },
  { value: "21-50", label: "21 à 50 logements" },
  { value: "51+", label: "Plus de 50 logements" },
] as const;
export type ProPropertyCount = (typeof PROPERTY_COUNT_OPTIONS)[number]["value"];

export const PRO_ACCESS_SOURCES = ["pricing_page", "landing", "paywall", "espace"] as const;
export type ProAccessSource = (typeof PRO_ACCESS_SOURCES)[number];

export const proAccessSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  company: z.string().trim().min(2).max(120),
  propertyCount: z.enum(["1-5", "6-20", "21-50", "51+"]),
  source: z.enum(PRO_ACCESS_SOURCES).catch("pricing_page"),
  analysisId: z.string().uuid().nullable().optional(),
  // Honeypot: a real visitor never fills this hidden field.
  website: z.string().max(200).optional(),
});
export type ProAccessInput = z.infer<typeof proAccessSchema>;

/** Requests accepted per client address and hour (one conciergerie rarely needs more than one). */
export const PRO_ACCESS_IP_LIMIT_PER_HOUR = 5;

export type ProAccessOutcome = "created" | "updated";

/** Storage port, so the route's rules can be tested without a database. */
export interface ProAccessStore {
  recentRequestsFromIp(ipHash: string, sinceIso: string): Promise<number>;
  findByEmail(email: string): Promise<{ id: string; request_count: number } | null>;
  insert(row: Record<string, unknown>): Promise<"ok" | "duplicate">;
  update(id: string, row: Record<string, unknown>): Promise<void>;
}

export class ProAccessUnavailable extends Error {}
export class ProAccessRateLimited extends Error {}

export async function saveProAccessRequest(
  input: ProAccessInput,
  ipHash: string | null,
  store: ProAccessStore,
  now: Date = new Date()
): Promise<ProAccessOutcome> {
  if (ipHash) {
    const since = new Date(now.getTime() - 3600_000).toISOString();
    if ((await store.recentRequestsFromIp(ipHash, since)) >= PRO_ACCESS_IP_LIMIT_PER_HOUR) throw new ProAccessRateLimited();
  }
  const fields = {
    company: input.company,
    property_count: input.propertyCount,
    source: input.source,
    analysis_id: input.analysisId ?? null,
    ip_hash: ipHash,
    updated_at: now.toISOString(),
  };
  const existing = await store.findByEmail(input.email);
  if (existing) {
    await store.update(existing.id, { ...fields, request_count: existing.request_count + 1 });
    return "updated";
  }
  if ((await store.insert({ ...fields, email: input.email })) === "ok") return "created";
  // Two submissions at once: the other one created the row.
  const raced = await store.findByEmail(input.email);
  if (!raced) throw new ProAccessUnavailable();
  await store.update(raced.id, { ...fields, request_count: raced.request_count + 1 });
  return "updated";
}
