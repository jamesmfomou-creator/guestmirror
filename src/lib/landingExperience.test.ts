import { describe, expect, it } from "vitest";
import { landingExperience, proofPreviewCount } from "./landingExperience";

describe("landingExperience", () => {
  it("serves the current landing by default", () => expect(landingExperience({})).toBe("results_v1"));
  it("serves the transformation landing only with the transformation result page", () => {
    expect(landingExperience({ LANDING_EXPERIENCE: "transform_v1" })).toBe("results_v1");
    expect(landingExperience({ LANDING_EXPERIENCE: "transform_v1", RESULT_EXPERIENCE: "transformation_v1" })).toBe("transform_v1");
  });
});

describe("proofPreviewCount (staging preview of the hero social proof)", () => {
  it("is ignored outside staging", () => expect(proofPreviewCount({ HERO_PROOF_PREVIEW_COUNT: "1000" })).toBeNull());
  it("applies on staging", () =>
    expect(proofPreviewCount({ STAGING_SHOW_ACCESS_CODES: "1", HERO_PROOF_PREVIEW_COUNT: "1000" })).toBe(1000));
  it("rejects junk", () => expect(proofPreviewCount({ STAGING_SHOW_ACCESS_CODES: "1", HERO_PROOF_PREVIEW_COUNT: "abc" })).toBeNull());
  it("is off by default on staging", () => expect(proofPreviewCount({ STAGING_SHOW_ACCESS_CODES: "1" })).toBeNull());
});
