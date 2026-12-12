"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowRight, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { track } from "@/lib/analytics";
import { isLandingPath } from "@/lib/landingPath";
import { useHeaderAction } from "@/lib/transformationStore";
import { Logo } from "./Logo";

// The query string never changes without a navigation (which re-renders).
const noSubscribe = () => () => {};

// Floating glass bar. On the landing page the links scroll to its sections;
// elsewhere they go to the matching pages.
export function Header({
  ctaLabel = "Tester mon annonce",
  ctaShortLabel,
}: { ctaLabel?: string; ctaShortLabel?: string } = {}) {
  const pathname = usePathname();
  // Not `pathname === "/"`: an ISR regeneration of the landing renders it as
  // "/index" on the server (lib/landingPath.ts), which broke hydration.
  const onLanding = isLandingPath(pathname);
  // Professional space (B2B, Conciergerie only): portfolio navigation and a
  // portfolio action instead of the B2C "Tester mon annonce". Pathname only,
  // so every other page renders exactly as before.
  // A report opened from the portfolio (/result/<id>?from=logements, set by
  // the portfolio links only) keeps the portfolio navigation. Read on the
  // client only (server snapshot ""): the server render is the usual one.
  const search = useSyncExternalStore(noSubscribe, () => window.location.search, () => "");
  const fromPortfolio = Boolean(pathname?.startsWith("/result/")) && new URLSearchParams(search).get("from") === "logements";
  const onPortfolio = (pathname?.startsWith("/espace/logements") ?? false) || fromPortfolio;
  const onResult = pathname?.startsWith("/result/") ?? false;
  const [scrolled, setScrolled] = useState(false);
  // A locked transformation result sets this: "Récupérer mon annonce" (its own paywall) instead of starting a
  // new analysis. null on every other page: the usual "Tester mon annonce".
  const resultAction = useHeaderAction();

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 8);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const links = onPortfolio
    ? [
        { href: "/espace/logements", label: "Mes logements" },
        { href: "/espace", label: "Mon espace", wide: true },
      ]
    : onLanding
    ? [
        { href: "#methode", label: "Méthode" },
        { href: "#exemple", label: "Exemple" },
        { href: "#tarifs", label: "Tarifs" },
        { href: "/espace", label: "Mon espace", wide: true },
      ]
    : [
        { href: "/pricing", label: "Tarifs" },
        { href: "/espace", label: "Mon espace", wide: true },
      ];

  return (
    <header
      className={cn(
        "sticky z-40 px-4 max-[374px]:px-3 sm:px-5",
        // Result pages (long, photo-heavy): once scrolled, an opaque band from the very top of the screen to under the
        // pill, so nothing scrolls visibly above or around the header (phones and desktop). Other pages unchanged.
        onResult
          ? cn(
              "top-0 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 transition-colors duration-300 sm:pt-4",
              scrolled ? "bg-background/95 backdrop-blur-xl" : "bg-transparent"
            )
          : "top-[max(0.75rem,env(safe-area-inset-top))] sm:top-4"
      )}
    >
      {/* Below 375px (iPhone SE 1st gen, small Androids at 320-360px) the logo and the CTA are
          tightened so they sit side by side without overlapping. */}
      <div
        className={cn(
          "mx-auto flex max-w-5xl items-center justify-between gap-2 rounded-full border py-2 pr-2 pl-5 transition-all duration-500 max-sm:py-1.5 max-sm:pr-1.5 max-sm:pl-4 max-[374px]:pl-3",
          scrolled
            ? // Near-opaque: the content scrolling behind (photos, the dark paywall) never shows through the logo.
              "border-border bg-card/95 shadow-[0_18px_40px_-24px_rgba(21,18,14,0.35)] backdrop-blur-xl"
            : "border-transparent bg-transparent"
        )}
      >
        <Logo className="shrink-0 max-[374px]:gap-1.5 max-[374px]:text-[15px]" />
        <nav className="flex min-w-0 items-center gap-1 text-[13.5px] text-muted">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              // "Mon espace" from lg only: at md the bar has no room for it
              // (it stays in the footer on every screen).
              className={`hidden rounded-full px-3.5 py-2 transition-colors hover:bg-foreground/[0.04] hover:text-foreground ${"wide" in l ? "lg:inline" : "md:inline"}`}
            >
              {l.label}
            </Link>
          ))}
          {onPortfolio ? (
            // Plain <a>: a same-page hash change fires "hashchange", which the
            // dashboard listens to (next/link would not).
            <a
              href="/espace/logements#ajouter"
              onClick={() => track("b2b_header_add_clicked", {})}
              className="btn-ink group ml-2 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2.5 text-[13.5px] font-medium transition-colors max-sm:py-2 max-[374px]:ml-0 max-[374px]:px-3 max-[374px]:text-[12.5px]"
              data-header-portfolio-cta
            >
              <Plus size={14} aria-hidden className="max-[374px]:hidden" />
              Ajouter des logements
            </a>
          ) : resultAction ? (
            <button
              type="button"
              onClick={resultAction.onClick}
              className="btn-ink group ml-2 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2.5 text-[13.5px] font-medium transition-colors max-sm:ml-1 max-sm:px-3.5 max-sm:py-2 max-sm:text-[13px] max-[374px]:ml-0 max-[374px]:px-3 max-[374px]:text-[12.5px]"
              data-header-result-cta
            >
              {resultAction.shortLabel ? (
                <>
                  <span className="max-[389px]:hidden">{resultAction.label}</span>
                  <span className="hidden max-[389px]:inline">{resultAction.shortLabel}</span>
                </>
              ) : (
                resultAction.label
              )}
              <ArrowRight size={14} className="transition-transform duration-300 group-hover:translate-x-0.5 max-[374px]:hidden" />
            </button>
          ) : (
          <Link
            href="/analyze"
            onClick={() => track("cta_test_clicked", { cta_location: "navbar" })}
            className="btn-ink group ml-2 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2.5 text-[13.5px] font-medium transition-colors max-sm:py-2 max-[374px]:ml-0 max-[374px]:px-3 max-[374px]:text-[12.5px]"
          >
            {ctaShortLabel ? (
              <>
                <span className="max-[459px]:hidden">{ctaLabel}</span>
                <span className="hidden max-[459px]:inline">{ctaShortLabel}</span>
              </>
            ) : (
              ctaLabel
            )}
            <ArrowRight size={14} className="transition-transform duration-300 group-hover:translate-x-0.5 max-[374px]:hidden" />
          </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
