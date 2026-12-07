"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** First visit after the Stripe payment: what the subscription includes and its limits. */
export function ProWelcome() {
  return (
    <section role="status" className="mx-auto mt-6 max-w-2xl rounded-2xl border border-score-high/25 bg-score-high/[0.07] p-5 text-[14.5px] leading-relaxed text-foreground">
      <p className="font-semibold">Bienvenue dans GuestMirror Pro 🎉</p>
      <p className="mt-1.5 text-muted">
        Ton abonnement est actif : 20 analyses par mois, renouvelées à chaque échéance (non cumulables). Ajoute tes logements,
        lance une analyse groupée, puis exporte chaque rapport en PDF.
      </p>
      <p className="mt-1.5 text-muted">
        Bon à savoir : les annonces Booking.com s&apos;ajoutent par import manuel (texte et photos), et les éléments marqués
        « à vérifier » sont à confirmer avant publication. Une analyse qui échoue de notre côté ne consomme aucun crédit.
      </p>
    </section>
  );
}

/**
 * Back from Stripe before the webhook has opened the rights (usually a few
 * seconds): refreshes the page for up to 90 s, then says what to do.
 */
export function ActivationPending() {
  const router = useRouter();
  const [late, setLate] = useState(false);
  useEffect(() => {
    const started = Date.now();
    const t = window.setInterval(() => {
      if (Date.now() - started > 90_000) {
        setLate(true);
        window.clearInterval(t);
        return;
      }
      router.refresh();
    }, 3000);
    return () => window.clearInterval(t);
  }, [router]);
  return (
    <section role="status" aria-live="polite" className="card mx-auto mt-8 max-w-xl p-6 text-center sm:p-8">
      <h2 className="text-lg font-semibold tracking-tight text-foreground">Paiement reçu, activation en cours…</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        {late
          ? "L'activation prend plus de temps que prévu. Actualise la page dans quelques minutes ; si rien ne change, réponds à l'e-mail de confirmation et nous activons ton accès à la main."
          : "Stripe confirme ton abonnement, ton espace s'ouvre automatiquement dans quelques secondes."}
      </p>
    </section>
  );
}
