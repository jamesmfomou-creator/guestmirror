import { describe, expect, it } from "vitest";
import { alertsDue } from "./budgetAlert";

describe("B2B AI budget alerts", () => {
  it("80 % then 100 %, each once per window", () => {
    expect(alertsDue(39, 50, new Set())).toEqual([]);
    expect(alertsDue(40, 50, new Set())).toEqual([0.8]);
    expect(alertsDue(45, 50, new Set([0.8]))).toEqual([]);
    expect(alertsDue(49.8, 50, new Set([0.8]))).toEqual([1]); // less than one bounded call left
    expect(alertsDue(50, 50, new Set([0.8, 1]))).toEqual([]);
  });
  it("jumping straight past both thresholds sends both; no cap, no alert", () => {
    expect(alertsDue(60, 50, new Set())).toEqual([0.8, 1]);
    expect(alertsDue(60, 0, new Set())).toEqual([]);
  });
});
