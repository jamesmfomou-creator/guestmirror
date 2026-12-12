"use client";

import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";

// Journey goal_value_v1: while the analysis runs, what GuestMirror looks at
// and why it matters -- an explanation of the analysis' scope, NOT a progress
// report. Honesty rules:
//  - Never a check mark, a percentage or "terminé": the analysis is one
//    request with no intermediate progress (see AnalysisImmersive's steps,
//    which stay "en cours" until it really ends).
//  - No finding: nothing of this analysis is known yet.
//  - Purely informative: it never delays the result; the loader that shows
//    it disappears the moment the analysis is done.

export const VALUE_MESSAGES = [
  { title: "Photos", text: "L'ordre de tes photos et leur retouche, pour mettre en avant les points forts de ton logement." },
  { title: "Titre", text: "Un titre qui dit clairement ce qui rend ton logement intéressant, dans la limite d'Airbnb." },
  { title: "Description", text: "Une description réécrite, claire et fidèle à ton logement, prête à copier dans Airbnb." },
  { title: "Première impression", text: "Une annonce que les voyageurs comprennent en quelques secondes." },
  { title: "Points de friction", text: "Les éléments qui pourraient faire hésiter un voyageur, pour les lever." },
] as const;

// Onboarding single_profile_v3, full-page loader: "Le savais-tu ?" -- what
// GuestMirror 3.0 delivers, in general terms (same honesty rules: nothing
// about this listing, no promise of bookings).
export const TIP_MESSAGES = [
  { title: "La première photo compte", text: "C'est elle que les voyageurs voient d'abord dans les résultats. GuestMirror propose un ordre qui met en avant les points forts de ton logement." },
  { title: "Tes vraies photos, mieux mises en valeur", text: "Le studio photo corrige la lumière, les couleurs et la netteté de tes photos. Rien n'est ajouté ni inventé." },
  { title: "Un titre qui donne envie de cliquer", text: "Clair, précis et dans la limite de caractères d'Airbnb, pour dire tout de suite ce qui rend ton logement intéressant." },
  { title: "Une description prête à copier", text: "Réécrite pour aider les voyageurs à se projeter, fidèle à ton logement, à coller directement dans Airbnb." },
  { title: "Ton avant / après", text: "Tu compareras ton annonce actuelle et ta nouvelle annonce, côte à côte." },
] as const;

const ROTATE_MS = 6500;

export function AnalysisValueMessages({ className = "", wide = false, tips = false }: { className?: string; wide?: boolean; tips?: boolean }) {
  const reduceMotion = useReducedMotion() ?? false;
  const [index, setIndex] = useState(0);
  const list = tips ? TIP_MESSAGES : VALUE_MESSAGES;

  useEffect(() => {
    const t = window.setInterval(() => setIndex((i) => (i + 1) % list.length), ROTATE_MS);
    return () => window.clearInterval(t);
  }, [list.length]);

  const m = list[index % list.length];
  if (tips) {
    return (
      <section aria-label="Le savais-tu ?" className={`w-full rounded-[var(--radius-lg)] bg-accent-soft/70 p-5 text-left sm:p-6 ${className}`}>
        <p className="text-[14px] font-semibold text-foreground">Le savais-tu ?</p>
        <div className="mt-1.5 min-h-[5.25rem]">
          <p key={index} className={`${reduceMotion ? "" : "animate-fade-up"}`}>
            <span className="block text-[14.5px] font-semibold text-accent-hover">{m.title}</span>
            <span className="mt-1 block text-[13.5px] leading-relaxed text-foreground/80">{m.text}</span>
          </p>
        </div>
        <div className="mt-2 flex gap-1.5" aria-hidden>
          {list.map((x, i) => (
            <span key={x.title} className={`h-1 w-4 rounded-full ${i === index % list.length ? "bg-accent" : "bg-foreground/10"}`} />
          ))}
        </div>
      </section>
    );
  }
  return (
    <section
      aria-label="Ce que GuestMirror optimise dans ton annonce"
      className={`w-full ${wide ? "p-5 sm:p-6" : "max-w-sm px-4 py-4"} rounded-[var(--radius-lg)] border border-border bg-card/80 text-left ${className}`}
    >
      <p className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-2">Ce que GuestMirror optimise</p>
      {/* Fixed height for the longest message: no layout jump when it changes. */}
      <div className="mt-2 min-h-[5.5rem]">
        <p key={index} className={`${reduceMotion ? "" : "animate-fade-up"}`}>
          <span className="block text-[14.5px] font-semibold text-foreground">{m.title}</span>
          <span className="mt-1 block text-[13.5px] leading-relaxed text-muted">{m.text}</span>
        </p>
      </div>
      <div className="mt-2 flex gap-1.5" aria-hidden>
        {VALUE_MESSAGES.map((x, i) => (
          <span key={x.title} className={`h-1 w-4 rounded-full ${i === index ? "bg-accent" : "bg-foreground/10"}`} />
        ))}
      </div>
    </section>
  );
}
