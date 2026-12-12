import { describe, expect, it } from "vitest";
import { PRODUCT_VERSION, isTestOrInternalEvent } from "./productVersion";
import { computeWeek, weekWindows, type WEvent } from "./admin/weeklyComparison";
import { PAYWALL_PLAN_EXPERIMENT } from "./experimentFreeze";

const ev = (event_name: string, anonymous_id: string, metadata: Record<string, unknown> = {}, email: string | null = null): WEvent => ({
  event_name,
  anonymous_id,
  analysis_id: null,
  metadata,
  created_at: "2026-12-12T15:00:00.000Z",
  email,
});

describe("GuestMirror 3.0 measurement", () => {
  it("tags the product version", () => expect(PRODUCT_VERSION).toBe("guestmirror_v3"));

  it("excludes internal traffic and test addresses from commercial statistics", () => {
    expect(isTestOrInternalEvent({ metadata: { internal: true } })).toBe(true);
    expect(isTestOrInternalEvent({ metadata: {}, email: "qa-pro-transformation@example.com" })).toBe(true);
    expect(isTestOrInternalEvent({ metadata: { email: "smoke-e2e@guestmirror.fr" } })).toBe(true);
    expect(isTestOrInternalEvent({ metadata: {}, email: "hote@gmail.com" })).toBe(false);
    const w = computeWeek(
      [ev("landing_view", "a"), ev("landing_view", "b", { internal: true }), ev("transformation_viewed", "a"), ev("photo_studio_viewed", "c", {}, "x@example.com")],
      { key: "v3", label: "v3", from: "2026-12-12T00:00:00.000Z", to: "2026-12-13T00:00:00.000Z", started: true, now: Date.parse("2026-12-12T16:00:00.000Z") }
    );
    expect(w.landingVisitors).toBe(1);
    expect(w.transformationViewers).toBe(1);
    expect(w.studioViewers).toBe(0);
  });

  it("the paywall plan window stops at its closure; the GuestMirror 3.0 window starts there", () => {
    const ws = weekWindows(Date.parse(PAYWALL_PLAN_EXPERIMENT.endedAt) + 3600_000);
    const exp = ws.find((w) => w.key === "experiment")!;
    const v3 = ws.find((w) => w.key === "v3")!;
    expect(exp.to).toBe(new Date(PAYWALL_PLAN_EXPERIMENT.endedAt).toISOString());
    expect(v3.from).toBe(exp.to);
    expect(v3.started).toBe(true);
  });
});
