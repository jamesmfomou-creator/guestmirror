"use client";

import { Check } from "lucide-react";
import { OptionTile } from "./OnboardingUI";
import type { PropertyCountRange, UserType } from "@/lib/types";

// Onboarding single_profile_v3 (lib/resultVersion.ts ONBOARDING_VERSION): the
// only question left, asked while the transformation runs. Optional, for
// commercial segmentation (GuestMirror Pro). It never reaches the AI and
// changes nothing in the result, so nothing on screen says it does.
//
// Stored with the existing profile columns (no migration):
//   single     -> user_type "host",      property_count_range "1"
//   multi      -> user_type "host",      property_count_range null -- the
//                 number of listings is unknown, so no range is invented
//                 (the precise answer is in analytics: profile "multi")
//   concierge  -> user_type "concierge", property_count_range null

export type ProfileChoice = "single" | "multi" | "concierge";

export const PROFILE_CHOICES: { value: ProfileChoice; label: string; userType: UserType; range: PropertyCountRange | null }[] = [
  { value: "single", label: "Propriétaire d'un logement", userType: "host", range: "1" },
  { value: "multi", label: "Propriétaire de plusieurs logements", userType: "host", range: null },
  { value: "concierge", label: "Conciergerie / Gestionnaire", userType: "concierge", range: null },
];

export function profileFields(choice: ProfileChoice): { user_type: UserType; property_count_range: PropertyCountRange | null } {
  const c = PROFILE_CHOICES.find((x) => x.value === choice)!;
  return { user_type: c.userType, property_count_range: c.range };
}

export function ProfileQuestionCard({
  choice,
  answered,
  onSelect,
  onSkip,
  compact = false,
}: {
  choice: ProfileChoice | null;
  /** Answered or skipped: a short thank-you line replaces the question. */
  answered: boolean;
  onSelect: (value: ProfileChoice) => void;
  onSkip: () => void;
  /** Under the reveal: tighter spacing. */
  compact?: boolean;
}) {
  if (answered) {
    return (
      <p className="animate-fade-up flex items-center gap-2 px-1 text-[13.5px] text-muted" role="status">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-score-high/15">
          <Check size={12} className="text-score-high" aria-hidden />
        </span>
        {choice ? "Merci, c'est noté." : "Question passée."}
      </p>
    );
  }
  return (
    <section
      aria-labelledby="profile-question"
      className={`animate-fade-up rounded-[var(--radius-lg)] border border-border bg-card text-left shadow-[0_24px_50px_-40px_rgba(21,18,14,0.45)] ${compact ? "p-4" : "p-5 sm:p-6"}`}
    >
      <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-2">
        {compact ? "Une dernière question · facultatif" : "Pendant que GuestMirror travaille · facultatif"}
      </p>
      <h2 id="profile-question" className="mt-2 text-balance text-[16.5px] leading-snug font-semibold text-foreground sm:text-[17.5px]">
        Tu es propriétaire ou professionnel de la location courte durée ?
      </h2>
      <div className="mt-4 grid gap-2">
        {PROFILE_CHOICES.map((opt) => (
          <OptionTile
            key={opt.value}
            selected={choice === opt.value}
            onClick={() => onSelect(opt.value)}
            className="px-4 py-3 text-[14px] leading-snug"
          >
            {opt.label}
          </OptionTile>
        ))}
      </div>
      <button
        type="button"
        onClick={onSkip}
        className="mt-3 w-full text-center text-[13px] font-medium text-muted underline-offset-4 transition-colors hover:text-foreground hover:underline"
      >
        Passer cette question
      </button>
    </section>
  );
}
