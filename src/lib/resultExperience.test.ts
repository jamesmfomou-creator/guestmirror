import { describe, expect, it } from "vitest";
import { resultExperience } from "./resultExperience";

describe("resultExperience", () => {
  it("off by default, query ignored without QA", () => {
    expect(resultExperience(undefined, {})).toBe("classic");
    expect(resultExperience("transformation", {})).toBe("classic");
    expect(resultExperience("transformation", { RESULT_EXPERIENCE: "yes" })).toBe("classic");
  });
  it("on for everyone when configured", () => {
    expect(resultExperience(undefined, { RESULT_EXPERIENCE: "transformation_v1" })).toBe("transformation_v1");
    expect(resultExperience("classic", { RESULT_EXPERIENCE: "transformation_v1" })).toBe("transformation_v1");
  });
  it("QA overrides both ways", () => {
    const qa = { RESULT_EXPERIENCE_QA: "1" };
    expect(resultExperience("transformation", qa)).toBe("transformation_v1");
    expect(resultExperience("classic", { ...qa, RESULT_EXPERIENCE: "transformation_v1" })).toBe("classic");
    expect(resultExperience(undefined, qa)).toBe("classic");
  });
});
