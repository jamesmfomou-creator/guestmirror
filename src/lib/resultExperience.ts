// GuestMirror 3.0 result experience switch (lib/transformation.ts,
// components/transformation/*). OFF by default: production renders the
// classic result page until the owner decides otherwise.
//
//   RESULT_EXPERIENCE=transformation_v1  the transformation page for every
//                                        report it applies to (TEST / staging).
//   RESULT_EXPERIENCE_QA=1               QA overrides by query string on that
//                                        environment: ?xp=transformation forces
//                                        it on, ?xp=classic forces it off.
//   (unset)                              classic page, QA overrides ignored.
//
// Read on the server only (env literal names, see lib/proOffer.ts note).

export type ResultExperience = "classic" | "transformation_v1";

export function resultExperience(
  query: string | undefined,
  env: Record<string, string | undefined> = process.env
): ResultExperience {
  const configured: ResultExperience = env.RESULT_EXPERIENCE === "transformation_v1" ? "transformation_v1" : "classic";
  if (env.RESULT_EXPERIENCE_QA === "1") {
    if (query === "transformation") return "transformation_v1";
    if (query === "classic") return "classic";
  }
  return configured;
}
