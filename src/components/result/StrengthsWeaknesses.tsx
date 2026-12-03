import { AnalysisResult } from "@/lib/types";
import { Section } from "./Section";
import { severityEmoji, severityLabel } from "@/lib/utils";
import { GoalBadge } from "./GoalBadge";

// B2B reports: a low-priority weakness is still a weakness -- a neutral dot, never the green of a strength.
const PRO_DOT = { high: "bg-[#c2412d]", medium: "bg-[#d9822b]", low: "bg-[#a8a29e]" } as const;

export function StrengthsWeaknesses({ result, matches, pro = false }: { result: AnalysisResult; matches?: boolean[]; pro?: boolean }) {
  return (
    <Section title="Points forts et points faibles">
      <div className="grid gap-8 sm:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wide text-score-high">
            Points forts
          </h3>
          <ul className="mt-4 space-y-4">
            {result.strengths.map((s) => (
              <li key={s.title}>
                <p className="text-sm font-medium text-foreground">{s.title}</p>
                <p className="mt-1 text-sm text-muted">{s.explanation}</p>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-2">
            Points faibles
          </h3>
          <ul className="mt-4 space-y-5">
            {result.weaknesses.map((w, i) => (
              <li key={`${w.title}-${i}`}>
                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                  {pro ? (
                    <span title={severityLabel(w.severity)} className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${PRO_DOT[w.severity] ?? PRO_DOT.low}`} data-pro-severity={w.severity}>
                      <span className="sr-only">{severityLabel(w.severity)}</span>
                    </span>
                  ) : (
                    <span title={severityLabel(w.severity)}>{severityEmoji(w.severity)}</span>
                  )}
                  {w.title}
                </p>
                {matches?.[i] && (
                  <p className="mt-1.5">
                    <GoalBadge />
                  </p>
                )}
                <p className="mt-1 text-sm text-muted">{w.explanation}</p>
                <p className="mt-1.5 text-sm text-foreground">
                  <span className="font-medium text-muted-2">Recommandation — </span>
                  {w.recommendation}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  );
}
