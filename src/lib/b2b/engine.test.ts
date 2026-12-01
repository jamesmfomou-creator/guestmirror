import { describe, expect, it, vi } from "vitest";
import { processNextItem, retryDelayMs, type EngineDeps } from "./engine";
import type { BatchItem, BatchItemStatus, Property } from "./types";
import { batchStatusFrom } from "./types";
import type { ProPlan } from "./quota";
import { EMPTY_FACTS } from "@/lib/listingContent";

const IMG = { base64: "aGVsbG8=", mediaType: "image/png" };

function property(over: Partial<Property> = {}): Property {
  return {
    id: "p1",
    ownerEmail: "pro@example.com",
    name: "Studio",
    platform: "airbnb",
    source: "link",
    listingUrl: "https://www.airbnb.fr/rooms/1",
    pmsProvider: null,
    externalRef: null,
    manualTitle: null,
    manualDescription: null,
    imagePaths: [],
    city: null,
    propertyType: null,
    guestCapacity: null,
    nightlyPrice: null,
    createdAt: "",
    updatedAt: "",
    ...over,
  };
}

const conciergerie = (credits: number): ProPlan => ({
  kind: "conciergerie",
  grantId: "g1",
  credits,
  monthly: credits,
  extra: 0,
  quota: 20,
  blockedReason: credits > 0 ? null : "quota_exhausted",
  periodEnd: null,
});

/** In-memory world: a queue of items, properties, a credit counter. */
function world(opts: { properties: Property[]; plan: ProPlan | null; credits?: number; autoFetch?: boolean; fetchOk?: boolean; analysisFails?: string; reserveCredits?: number }) {
  let credits = opts.credits ?? (opts.plan?.kind === "conciergerie" ? opts.plan.credits : 0);
  const items: BatchItem[] = opts.properties.map((p, i) => ({
    id: `i${i}`,
    batchId: "b1",
    propertyId: p.id,
    position: i,
    status: "queued",
    analysisId: null,
    errorCode: null,
    creditSource: null,
    attempts: 0,
    startedAt: null,
    finishedAt: null,
    nextAttemptAt: null,
  }));
  const analyses = new Map<string, string>(); // attemptId -> analysisId
  const runAnalysis = vi.fn(async (_c, attemptId: string) => {
    if (opts.analysisFails) throw Object.assign(new Error("x"), { code: opts.analysisFails });
    const id = analyses.get(attemptId) ?? `a-${attemptId}`;
    analyses.set(attemptId, id);
    return { analysisId: id, score: 61 };
  });
  const consumeCredit = vi.fn(async () => (credits > 0 ? (credits--, { outcome: "consumed", source: "monthly" as const }) : { outcome: "quota_exhausted" }));
  // Reservations as reserve_b2b_credit computes them: credits minus the
  // other running items holding one.
  const reserved = new Set<string>();
  const requeued: string[] = [];
  const reserveCredit = vi.fn(async (itemId: string) => {
    const it = items.find((i) => i.id === itemId)!;
    if (it.status !== "running") return "not_running" as const;
    if (reserved.has(itemId)) return "already" as const;
    const held = [...reserved].filter((id) => items.find((i) => i.id === id)?.status === "running").length;
    if ((opts.reserveCredits ?? credits) - held <= 0) return "no_credit" as const;
    reserved.add(itemId);
    return "reserved" as const;
  });
  const deps: EngineDeps = {
    claimNextItem: async () => {
      const it = items.find((i) => i.status === "queued");
      if (!it) return { outcome: "empty" as const };
      it.status = "running";
      it.attempts++;
      return { outcome: "claimed" as const, item: { ...it } };
    },
    reserveCredit,
    requeueItem: async (id, code) => {
      const it = items.find((i) => i.id === id)!;
      Object.assign(it, { status: "queued", errorCode: code });
      requeued.push(code);
    },
    getProperty: async (id) => opts.properties.find((p) => p.id === id) ?? null,
    finishItem: async (id, r) => {
      const it = items.find((i) => i.id === id)!;
      Object.assign(it, { status: r.status, analysisId: r.analysisId ?? null, errorCode: r.errorCode ?? null, creditSource: r.creditSource ?? null });
    },
    refreshBatchStatus: async () => batchStatusFrom(items),
    plan: async () => (opts.plan?.kind === "conciergerie" ? { ...opts.plan, credits } : opts.plan),
    airbnbAutoFetchEnabled: () => opts.autoFetch ?? true,
    fetchAirbnb: async () =>
      opts.fetchOk === false
        ? { ok: false as const, errorCode: "fetch_failed" }
        : { ok: true as const, content: { platform: "airbnb", source: "link", listingUrl: "u", title: "t", description: "d", images: [IMG], facts: EMPTY_FACTS, galleryImageCount: 5 } },
    loadImages: async (paths) => paths.map(() => IMG),
    runAnalysis,
    tagAnalysis: async () => {},
    consumeCredit,
    track: async () => {},
  };
  const statuses = () => items.map((i) => [i.status, i.errorCode] as [BatchItemStatus, string | null]);
  return { deps, items, runAnalysis, consumeCredit, reserveCredit, statuses, requeued, credits: () => credits };
}

async function drain(deps: EngineDeps) {
  for (let i = 0; i < 50; i++) {
    const r = await processNextItem("b1", deps);
    if (r.done) return r.batchStatus;
  }
  throw new Error("did not finish");
}

describe("processNextItem", () => {
  it("analyses every property and consumes one credit each", async () => {
    const w = world({ properties: [property({ id: "p1" }), property({ id: "p2" })], plan: conciergerie(5) });
    expect(await drain(w.deps)).toBe("completed");
    expect(w.statuses()).toEqual([["completed", null], ["completed", null]]);
    expect(w.consumeCredit).toHaveBeenCalledTimes(2);
    expect(w.credits()).toBe(3);
  });

  it("never calls the AI once credits are gone", async () => {
    const w = world({ properties: [property({ id: "p1" }), property({ id: "p2" }), property({ id: "p3" })], plan: conciergerie(1) });
    expect(await drain(w.deps)).toBe("partial");
    expect(w.runAnalysis).toHaveBeenCalledTimes(1);
    expect(w.statuses()).toEqual([["completed", null], ["skipped", "no_credit"], ["skipped", "no_credit"]]);
  });

  it("keeps the report locked if the credit vanished during the analysis", async () => {
    // Reserved, then a B2C unlock of the same account used the last credit.
    const w = world({ properties: [property()], plan: conciergerie(1), credits: 0, reserveCredits: 1 });
    w.deps.plan = async () => conciergerie(1);
    await drain(w.deps);
    expect(w.statuses()).toEqual([["locked", "no_credit"]]);
  });

  it("never calls the AI without a reserved credit", async () => {
    const w = world({ properties: [property()], plan: conciergerie(1), reserveCredits: 0 });
    await drain(w.deps);
    expect(w.statuses()).toEqual([["skipped", "no_credit"]]);
    expect(w.runAnalysis).not.toHaveBeenCalled();
  });

  it("reserves after the content checks, so a skipped item holds nothing", async () => {
    const w = world({ properties: [property({ platform: "other", source: "manual", imagePaths: ["x"] })], plan: conciergerie(3) });
    await drain(w.deps);
    expect(w.reserveCredit).not.toHaveBeenCalled();
  });

  it("stops a worker when the account already runs the maximum", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3) });
    w.deps.claimNextItem = async () => ({ outcome: "busy" });
    expect(await processNextItem("b1", w.deps)).toEqual({ done: false, busy: true });
    expect(w.runAnalysis).not.toHaveBeenCalled();
  });

  it("fails the item when the reservation cannot be checked, without AI", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3) });
    w.deps.reserveCredit = async () => {
      throw new Error("db down");
    };
    await drain(w.deps);
    expect(w.statuses()).toEqual([["failed", "credit_error"]]);
    expect(w.runAnalysis).not.toHaveBeenCalled();
  });

  it("consumes nothing when the analysis fails (malformed answer: one more attempt, then final)", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3), analysisFails: "ai_schema_mismatch" });
    expect(await drain(w.deps)).toBe("failed");
    expect(w.statuses()).toEqual([["failed", "ai_schema_mismatch"]]);
    expect(w.runAnalysis).toHaveBeenCalledTimes(2);
    expect(w.requeued).toEqual(["ai_schema_mismatch"]);
    expect(w.consumeCredit).not.toHaveBeenCalled();
  });

  it("retries a transient AI failure up to 3 attempts, then fails without credit", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3), analysisFails: "ai_overloaded" });
    await drain(w.deps);
    expect(w.runAnalysis).toHaveBeenCalledTimes(3);
    expect(w.requeued).toEqual(["ai_overloaded", "ai_overloaded"]);
    expect(w.statuses()).toEqual([["failed", "ai_overloaded"]]);
    expect(w.consumeCredit).not.toHaveBeenCalled();
  });

  it("a photo storage failure after the AI answer is requeued and costs no credit (Booking.com staging case)", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3), analysisFails: "storage_unavailable" });
    await drain(w.deps);
    expect(w.requeued[0]).toBe("storage_unavailable");
    expect(w.consumeCredit).not.toHaveBeenCalled();
  });

  it("never retries a final failure (refusal, invalid request)", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3), analysisFails: "ai_refused" });
    await drain(w.deps);
    expect(w.runAnalysis).toHaveBeenCalledTimes(1);
    expect(w.statuses()).toEqual([["failed", "ai_refused"]]);
  });

  it("skips platforms whose criteria are not ready, without AI", async () => {
    const w = world({ properties: [property({ platform: "other", source: "manual", imagePaths: ["x"] })], plan: conciergerie(3) });
    await drain(w.deps);
    expect(w.statuses()).toEqual([["skipped", "platform_not_ready"]]);
    expect(w.runAnalysis).not.toHaveBeenCalled();
  });

  it("asks for a manual import when the Airbnb switch is off", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3), autoFetch: false });
    await drain(w.deps);
    expect(w.statuses()).toEqual([["skipped", "manual_import_required"]]);
    expect(w.runAnalysis).not.toHaveBeenCalled();
  });

  it("falls back to the manual import when the link cannot be read", async () => {
    const w = world({ properties: [property({ imagePaths: ["a", "b"], manualTitle: "Titre" })], plan: conciergerie(3), fetchOk: false });
    await drain(w.deps);
    expect(w.statuses()).toEqual([["completed", null]]);
    expect(w.runAnalysis.mock.calls[0][0]).toMatchObject({ source: "manual", title: "Titre" });
  });

  it("reports a failed read when there is no manual import", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3), fetchOk: false });
    await drain(w.deps);
    expect(w.statuses()).toEqual([["failed", "extraction_failed"]]);
  });

  it("uses one attempt id per item (idempotent analysis)", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3) });
    await drain(w.deps);
    expect(w.runAnalysis.mock.calls[0][1]).toBe("b2b:i0");
  });

  it("skips every item, without AI, when the owner lost its rights while the batch waited", async () => {
    const w = world({ properties: [property({ id: "p1" }), property({ id: "p2" })], plan: null });
    await drain(w.deps);
    expect(w.statuses()).toEqual([["skipped", "no_access"], ["skipped", "no_access"]]);
    expect(w.runAnalysis).not.toHaveBeenCalled();
  });
});

describe("batchStatusFrom", () => {
  it.each([
    [["queued", "queued"], "queued"],
    [["completed", "queued"], "running"],
    [["completed", "completed"], "completed"],
    [["completed", "failed"], "partial"],
    [["locked", "skipped"], "partial"],
    [["failed", "skipped"], "failed"],
    [["canceled", "canceled"], "canceled"],
  ] as [BatchItemStatus[], string][])("%j -> %s", (s, expected) => {
    expect(batchStatusFrom(s.map((status) => ({ status })))).toBe(expected);
  });
});

describe("retryDelayMs", () => {
  it("backs off transient failures and stops at the last attempt", () => {
    expect(retryDelayMs("ai_timeout", 1)).toBe(60_000);
    expect(retryDelayMs("ai_timeout", 2)).toBe(300_000);
    expect(retryDelayMs("ai_timeout", 3)).toBeNull();
    expect(retryDelayMs("ai_schema_mismatch", 1)).toBe(60_000);
    expect(retryDelayMs("ai_schema_mismatch", 2)).toBeNull();
    expect(retryDelayMs("ai_auth_error", 1)).toBeNull();
  });
});
