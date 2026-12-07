"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowRight, CheckCircle2, X } from "lucide-react";
import { track } from "@/lib/analytics";
import { PROPERTY_COUNT_OPTIONS, type ProAccessSource } from "@/lib/proAccess";
import { cn } from "@/lib/utils";

// GuestMirror Pro private beta: access request form (no price, no payment, no
// account). Opened from the Pro card (/pricing, landing) or from the paywall's
// secondary line. Same dialog pattern as ConciergerieCheckoutSheet: bottom
// sheet on phones, centred card from sm, Escape / backdrop close, focus moved
// into the dialog and given back on close.

type Status = "idle" | "sending" | "done" | "error";

export function ProAccessDialog({
  open,
  onClose,
  source,
  analysisId,
}: {
  open: boolean;
  onClose: () => void;
  source: ProAccessSource;
  analysisId?: string;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.querySelector<HTMLInputElement>("input[name=email]")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    track("pro_access_form_viewed", { source, analysisId });
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opening
  }, [open]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (status === "sending") return;
    const form = new FormData(e.currentTarget);
    const propertyCount = String(form.get("propertyCount") ?? "");
    setStatus("sending");
    setError(null);
    try {
      const res = await fetch("/api/pro-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: String(form.get("email") ?? ""),
          company: String(form.get("company") ?? ""),
          propertyCount,
          source,
          analysisId: analysisId ?? null,
          website: String(form.get("website") ?? ""),
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Ta demande n'a pas pu être envoyée.");
      // No email in the event: the request itself is stored server side.
      track("pro_access_requested", { source, analysisId, property_count: propertyCount });
      setStatus("done");
    } catch (err) {
      track("pro_access_request_failed", { source, analysisId });
      setError(err instanceof Error ? err.message : "Ta demande n'a pas pu être envoyée.");
      setStatus("error");
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
      <button
        type="button"
        aria-label="Fermer"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-[#15120e]/45 backdrop-blur-[3px] animate-[fade-in_0.2s_ease-out]"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="animate-fade-up relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] border border-border bg-background p-6 text-left shadow-[0_40px_80px_-30px_rgba(21,18,14,0.55)] outline-none sm:rounded-[28px] sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="label-mono text-muted-2">Bêta privée — Pour les professionnels</p>
            <h2 id={titleId} className="text-display mt-2 text-[1.9rem] text-foreground">
              GuestMirror Pro
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="mt-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border text-muted transition-colors hover:text-foreground"
          >
            <X size={16} />
          </button>
        </div>

        {status === "done" ? (
          <div role="status" className="mt-6 rounded-2xl border border-score-high/25 bg-score-high/[0.07] p-5">
            <p className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
              <CheckCircle2 aria-hidden size={18} className="text-score-high" />
              Demande bien reçue
            </p>
            <p className="mt-2 text-[14px] leading-relaxed text-muted">
              Merci ! L&apos;accès à la bêta se fait sur invitation : nous revenons vers toi par e-mail si ta conciergerie
              correspond aux places ouvertes. Aucun paiement n&apos;est demandé à cette étape.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-5 inline-flex w-full items-center justify-center rounded-full border border-border px-6 py-3 text-[15px] font-medium text-foreground hover:bg-background-alt"
            >
              Fermer
            </button>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="mt-5 space-y-4" noValidate={false}>
            <p className="text-[14px] leading-relaxed text-muted">
              La solution d&apos;optimisation Airbnb &amp; Booking conçue pour les conciergeries. Laisse-nous tes
              coordonnées&nbsp;: nous ouvrons la bêta progressivement.
            </p>
            <Field label="E-mail professionnel">
              <input name="email" type="email" required autoComplete="email" maxLength={200} className={inputClass} />
            </Field>
            <Field label="Nom de la conciergerie">
              <input name="company" type="text" required minLength={2} maxLength={120} autoComplete="organization" className={inputClass} />
            </Field>
            <Field label="Nombre de logements gérés">
              <select name="propertyCount" required defaultValue="" className={cn(inputClass, "appearance-none bg-[length:0]")}>
                <option value="" disabled>
                  Choisir…
                </option>
                {PROPERTY_COUNT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Field>
            {/* Honeypot, invisible to people and screen readers. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
              <label>
                Site web
                <input name="website" type="text" tabIndex={-1} autoComplete="off" />
              </label>
            </div>

            {error && (
              <p role="alert" className="rounded-2xl border border-score-low/20 bg-score-low/[0.07] px-4 py-3 text-sm text-score-low">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={status === "sending"}
              className="btn-sheen group inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent px-7 py-3.5 text-base font-medium text-accent-foreground transition-all hover:bg-accent-hover active:scale-[0.98] disabled:pointer-events-none disabled:opacity-60"
            >
              {status === "sending" ? "Envoi…" : "Demander un accès à la bêta privée"}
              {status !== "sending" && <ArrowRight aria-hidden size={18} className="transition-transform duration-300 group-hover:translate-x-0.5" />}
            </button>
            <p className="text-center text-[12.5px] leading-relaxed text-muted-2">
              Accès réservé aux professionnels sur invitation. Sans engagement, aucun paiement. Tes informations servent
              uniquement à te recontacter au sujet de la bêta (
              <a href="/privacy#guestmirror-pro" target="_blank" rel="noopener" className="underline underline-offset-2">
                confidentialité
              </a>
              ).
            </p>
          </form>
        )}
      </div>
    </div>
  );
}

const inputClass =
  "mt-1.5 block w-full rounded-2xl border border-border bg-card px-4 py-3 text-[15px] text-foreground outline-none transition-colors focus:border-accent focus:ring-2 focus:ring-accent/25";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-[14px] font-medium text-foreground">
      {label}
      {children}
    </label>
  );
}

/**
 * The Pro card's button (marketing pages) and the paywall's secondary link:
 * opens the access request. Never a checkout.
 */
export function ProAccessButton({
  source,
  analysisId,
  className,
  children = "Demander un accès à la bêta privée",
  variant = "button",
}: {
  source: ProAccessSource;
  analysisId?: string;
  className?: string;
  children?: ReactNode;
  variant?: "button" | "link";
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  function onOpen() {
    track("pro_offer_clicked", { source, analysisId });
    setOpen(true);
  }
  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        className={
          className ??
          (variant === "link"
            ? "font-semibold text-accent-hover underline underline-offset-2 hover:text-accent"
            : "mt-6 inline-flex w-full items-center justify-center rounded-full bg-accent px-7 py-3.5 text-base font-medium text-accent-foreground shadow-sm shadow-accent/20 transition-all hover:bg-accent-hover active:scale-[0.98]")
        }
      >
        {children}
      </button>
      <ProAccessDialog open={open} onClose={close} source={source} analysisId={analysisId} />
    </>
  );
}
