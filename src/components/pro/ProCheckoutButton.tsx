"use client";

import { useState } from "react";
import { track } from "@/lib/analytics";

/** Starts the 34,90 €/mois Stripe checkout for the logged-in account (/api/pro/checkout). */
export function ProCheckoutButton() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/pro/checkout", { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.url) throw new Error(body.error || "Le paiement n'a pas pu être initié.");
      track("pro_checkout_started", { price: 34.9, currency: "EUR" });
      window.location.href = body.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Une erreur est survenue.");
      setLoading(false);
    }
  }
  return (
    <>
      {error && (
        <p role="alert" className="mt-4 rounded-xl bg-score-low/10 px-4 py-3 text-center text-sm text-score-low">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={go}
        disabled={loading}
        className="btn-sheen mt-6 inline-flex w-full items-center justify-center rounded-full bg-accent px-6 py-4 text-base font-semibold text-accent-foreground shadow-[0_14px_28px_-12px_rgba(217,103,63,0.7)] transition-all hover:bg-accent-hover disabled:opacity-60"
      >
        {loading ? "Redirection…" : "Continuer vers le paiement"}
      </button>
    </>
  );
}
