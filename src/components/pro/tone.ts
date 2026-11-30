import { scoreLabel, scoreTier } from "@/lib/utils";

// Colours of the professional space, checked for WCAG AA text contrast
// (>= 4.5:1 on their background). Darker inks of the GuestMirror score and
// accent colours, used inside /espace/logements only: the B2C pages keep
// their tokens unchanged.
export const PRO = {
  /** Primary button: deep GuestMirror orange, white text 4.9:1. */
  btn: "bg-[#b8522d] text-white hover:bg-[#a3482a]",
  /** Text links / accents on light backgrounds: 5.5:1. */
  link: "text-[#a94e2b]",
  /** Secondary text: --muted (5.1:1); --muted-2 is only 2.6:1. */
  soft: "text-muted",
} as const;

export const SCORE_TONE = {
  high: { ink: "text-[#2c6b45]", bg: "bg-[#e6f2ea]", ring: "ring-[#3f8f5f]/30" },
  mid: { ink: "text-[#94531a]", bg: "bg-[#fbeee0]", ring: "ring-[#d9873f]/35" },
  low: { ink: "text-[#a83a3a]", bg: "bg-[#f8e6e6]", ring: "ring-[#c94f4f]/30" },
} as const;

/** Below this score a property is "à optimiser en priorité". */
export const PRIORITY_BELOW = 60;

export function scoreTone(score: number) {
  return { ...SCORE_TONE[scoreTier(score)], label: scoreLabel(score) };
}
