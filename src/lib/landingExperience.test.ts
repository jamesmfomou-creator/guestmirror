import { describe, expect, it } from "vitest";
import { landingExperience } from "./landingExperience";

describe("landingExperience", () => {
  it("serves the current landing by default", () => expect(landingExperience({})).toBe("results_v1"));
  it("serves the transformation landing only with the transformation result page", () => {
    expect(landingExperience({ LANDING_EXPERIENCE: "transform_v1" })).toBe("results_v1");
    expect(landingExperience({ LANDING_EXPERIENCE: "transform_v1", RESULT_EXPERIENCE: "transformation_v1" })).toBe("transform_v1");
  });
});
