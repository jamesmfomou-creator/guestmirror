import { afterEach, describe, expect, it, vi } from "vitest";
import { b2bAllowed, b2bMode } from "./access";

afterEach(() => vi.unstubAllEnvs());

describe("B2B feature flag", () => {
  it("is off by default", async () => {
    vi.stubEnv("B2B_MODE", "");
    expect(b2bMode()).toBe("off");
    expect(await b2bAllowed("pro@example.com")).toBe(false);
  });
  it("unknown values mean off", () => {
    vi.stubEnv("B2B_MODE", "yes");
    expect(b2bMode()).toBe("off");
  });
  it("all lets every Conciergerie account in", async () => {
    vi.stubEnv("B2B_MODE", "ALL");
    expect(await b2bAllowed("pro@example.com")).toBe(true);
  });
  it("beta without a readable list refuses (fails closed)", async () => {
    vi.stubEnv("B2B_MODE", "beta");
    expect(await b2bAllowed(null)).toBe(false);
  });
});
