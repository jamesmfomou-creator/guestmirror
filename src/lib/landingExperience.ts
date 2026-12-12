// Landing page version (owner's brief, 2026-12-12).
// - "results_v1": the current hero ("Moins de nuits vides. Plus de réservations.").
// - "transform_v1": the transformation hero (before/after listing).
// The transformation landing promises the transformation result page, so it is only served when that page is the
// result experience: LANDING_EXPERIENCE=transform_v1 AND RESULT_EXPERIENCE=transformation_v1. Otherwise: results_v1.
// Every analytics event of the session carries landing_version (lib/analytics.ts).
export type LandingVersion = "results_v1" | "transform_v1";

export function landingExperience(env: Record<string, string | undefined> = process.env): LandingVersion {
  return env.LANDING_EXPERIENCE === "transform_v1" && env.RESULT_EXPERIENCE === "transformation_v1" ? "transform_v1" : "results_v1";
}
