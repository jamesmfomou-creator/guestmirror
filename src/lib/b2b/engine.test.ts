import { describe, expect, it, vi } from "vitest";
import { processNextItem, type EngineDeps } from "./engine";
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
function world(opts: { properties: Property[]; plan: ProPlan | null; credits?: number; autoFetch?: boolean; fetchOk?: boolean; analysisFails?: string }) {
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
  }));
  const analyses = new Map<string, string>(); // attemptId -> analysisId
  const runAnalysis = vi.fn(async (_c, attemptId: string) => {
    if (opts.analysisFails) throw Object.assign(new Error("x"), { code: opts.analysisFails });
    const id = analyses.get(attemptId) ?? `a-${attemptId}`;
    analyses.set(attemptId, id);
    return { analysisId: id, score: 61 };
  });
  const consumeCredit = vi.fn(async () => (credits > 0 ? (credits--, { outcome: "consumed", source: "monthly" as const }) : { outcome: "quota_exhausted" }));
  const deps: EngineDeps = {
    claimNextItem: async () => {
      const it = items.find((i) => i.status === "queued");
      if (!it) return null;
      it.status = "running";
      it.attempts++;
      return { ...it };
    },
    getProperty: async (id) => opts.properties.find((p) => p.id === id) ?? null,
    finishItem: async (id, r) => {
      const it = items.find((i) => i.id === id)!;
      Object.assign(it, { status: r.status, analysisId: r.analysisId ?? null, errorCode: r.errorCode ?? null, creditSource: r.creditSource ?? null });
    },
    refreshBatchStatus: async () => batchStatusFrom(items),
    plan: async () => (opts.plan?.kind === "conciergerie" ? { ...opts.plan, credits } : opts.plan),
    activity: async () => ({ running: 0, startedToday: 0 }),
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
  return { deps, items, runAnalysis, consumeCredit, statuses, credits: () => credits };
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
    const w = world({ properties: [property()], plan: conciergerie(1), credits: 0 });
    // plan() says 1 credit at the start, but consumption finds none.
    w.deps.plan = async () => conciergerie(1);
    await drain(w.deps);
    expect(w.statuses()).toEqual([["locked", "no_credit"]]);
  });

  it("consumes nothing when the analysis fails", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3), analysisFails: "ai_schema_mismatch" });
    expect(await drain(w.deps)).toBe("failed");
    expect(w.statuses()).toEqual([["failed", "ai_schema_mismatch"]]);
    expect(w.consumeCredit).not.toHaveBeenCalled();
  });

  it("skips platforms whose criteria are not ready, without AI", async () => {
    const w = world({ properties: [property({ platform: "booking", source: "manual", imagePaths: ["x"] })], plan: conciergerie(3) });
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

  it("unlimited rights: no credit consumed, daily cap enforced", async () => {
    const w = world({ properties: [property({ id: "p1" }), property({ id: "p2" })], plan: { kind: "unlimited", source: "lifetime" } });
    w.deps.activity = async () => ({ running: 0, startedToday: 30 });
    await drain(w.deps);
    expect(w.statuses()).toEqual([["skipped", "daily_cap_reached"], ["skipped", "daily_cap_reached"]]);
    const w2 = world({ properties: [property()], plan: { kind: "unlimited", source: "lifetime" } });
    await drain(w2.deps);
    expect(w2.statuses()).toEqual([["completed", null]]);
    expect(w2.items[0].creditSource).toBe("unlimited");
    expect(w2.consumeCredit).not.toHaveBeenCalled();
  });

  it("uses one attempt id per item (idempotent analysis)", async () => {
    const w = world({ properties: [property()], plan: conciergerie(3) });
    await drain(w.deps);
    expect(w.runAnalysis.mock.calls[0][1]).toBe("b2b:i0");
  });

  it("stops without touching the queue when the visitor lost its rights", async () => {
    const w = world({ properties: [property()], plan: null });
    expect((await processNextItem("b1", w.deps)).done).toBe(true);
    expect(w.items[0].status).toBe("queued");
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
