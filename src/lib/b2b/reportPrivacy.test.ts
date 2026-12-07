import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/store", () => ({ getAnalysis: vi.fn() }));
vi.mock("@/lib/access/session", () => ({ currentIdentity: vi.fn() }));
vi.mock("@/lib/access/accessStore", () => ({ normalizeEmail: (e: string | null) => (e ? e.trim().toLowerCase() : null) }));

import { getAnalysis } from "@/lib/store";
import { currentIdentity } from "@/lib/access/session";
import { getAnalysisForViewer, isProReport, reportVisibleTo } from "./reportPrivacy";

const pro = { id: "a1", email: "Owner@Conciergerie.fr", property_id: "p1", batch_item_id: "i1" };
const b2c = { id: "a2", email: "guest@example.com", property_id: null, batch_item_id: null };

describe("Conciergerie reports are private to their owner", () => {
  it("anonymous, another Conciergerie account, the owner", () => {
    expect(reportVisibleTo(pro, null)).toBe(false);
    expect(reportVisibleTo(pro, "other@conciergerie.fr")).toBe(false);
    expect(reportVisibleTo(pro, "owner@conciergerie.fr")).toBe(true); // case-insensitive
  });
  it("a report without owner email is never visible", () => {
    expect(reportVisibleTo({ ...pro, email: null }, "owner@conciergerie.fr")).toBe(false);
  });
  it("B2C reports stay readable by their link, for anyone", () => {
    expect(isProReport(b2c)).toBe(false);
    expect(reportVisibleTo(b2c, null)).toBe(true);
  });
  it("getAnalysisForViewer: not found for others, the report for the owner, B2C untouched without reading the session", async () => {
    vi.mocked(getAnalysis).mockResolvedValue(pro as never);
    vi.mocked(currentIdentity).mockResolvedValue(null);
    expect(await getAnalysisForViewer("a1")).toBeNull();
    vi.mocked(currentIdentity).mockResolvedValue({ email: "other@conciergerie.fr", scopeCheckoutSessionId: null });
    expect(await getAnalysisForViewer("a1")).toBeNull();
    vi.mocked(currentIdentity).mockResolvedValue({ email: "owner@conciergerie.fr", scopeCheckoutSessionId: null });
    expect(await getAnalysisForViewer("a1")).toBe(pro);
    vi.mocked(currentIdentity).mockClear();
    vi.mocked(getAnalysis).mockResolvedValue(b2c as never);
    expect(await getAnalysisForViewer("a2")).toBe(b2c);
    expect(currentIdentity).not.toHaveBeenCalled();
  });
});
