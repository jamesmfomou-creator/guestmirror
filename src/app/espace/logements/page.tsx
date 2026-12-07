import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentIdentity } from "@/lib/access/session";
import { getAccessForEmail } from "@/lib/access/reportAccess";
import { proPlanFor } from "@/lib/b2b/quota";
import { b2bAllowed } from "@/lib/b2b/access";
import { getPortfolio } from "@/lib/b2b/portfolio";
import { SUPABASE_CONFIGURED } from "@/lib/env";
import { PortfolioDashboard } from "@/components/pro/PortfolioDashboard";
import { OFFERS, formatEur } from "@/lib/plans";
import { ActivationPending, ProWelcome } from "@/components/pro/ProWelcome";

// Professional dashboard (B2B v1): the properties of a conciergerie, their
// last analysis and grouped analyses. Same login as "Mon espace" (emailed
// code); reserved to the Conciergerie offer (lib/b2b/quota.ts).

export const metadata: Metadata = {
  title: "Mes logements",
  robots: { index: false, follow: false },
};

export default async function LogementsPage({ searchParams }: { searchParams: Promise<{ pro?: string }> }) {
  const welcome = (await searchParams).pro === "welcome";
  const identity = await currentIdentity();
  if (!identity || identity.scopeCheckoutSessionId !== null) redirect("/espace");

  const access = await getAccessForEmail(identity.email);
  const offerPlan = proPlanFor(access);
  const plan = offerPlan && (await b2bAllowed(identity.email)) ? offerPlan : null;

  return (
    <div className="px-4 pb-32 pt-10 sm:px-5 sm:pt-16">
      <div className="mx-auto max-w-4xl">
        <p className="text-center text-[13px] font-medium">
          <Link href="/espace" className="text-muted-2 underline-offset-4 hover:text-foreground hover:underline">
            ← Mon espace
          </Link>
        </p>
        <h1 className="text-display mt-3 text-balance text-center text-[2.1rem] text-foreground sm:text-[2.75rem]">
          Mes <em className="text-accent">logements</em>
        </h1>
        {!SUPABASE_CONFIGURED ? (
          <p className="mx-auto mt-6 max-w-md text-center text-[15px] text-muted">L&apos;espace logements n&apos;est pas disponible sur cet environnement.</p>
        ) : plan ? (
          <>
            {welcome && <ProWelcome />}
            <Dashboard email={identity.email} plan={plan} />
          </>
        ) : offerPlan ? (
          <PrivateBeta />
        ) : welcome ? (
          // Back from Stripe before the webhook opened the rights: wait here.
          <ActivationPending />
        ) : (
          <NotIncluded />
        )}
      </div>
    </div>
  );
}

async function Dashboard({ email, plan }: { email: string; plan: NonNullable<ReturnType<typeof proPlanFor>> }) {
  const portfolio = await getPortfolio(email, plan).catch((err) => {
    console.error("[logements] portfolio failed:", err instanceof Error ? err.message : err);
    return null;
  });
  if (!portfolio) {
    return <p className="mx-auto mt-6 max-w-md text-center text-[15px] text-muted">Tes logements n&apos;ont pas pu être chargés. Actualise la page dans un instant.</p>;
  }
  return <PortfolioDashboard initial={portfolio} />;
}

/** Conciergerie account outside the private beta (B2B_MODE, lib/b2b/access.ts). */
function PrivateBeta() {
  return (
    <section className="card mx-auto mt-8 max-w-xl p-6 text-center sm:p-8">
      <h2 className="text-lg font-semibold tracking-tight text-foreground">Bientôt dans ton espace</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        L&apos;espace professionnel n&apos;est pas encore ouvert sur cet environnement. Ton abonnement y aura accès dès son ouverture ; tes analyses habituelles restent disponibles dans Mon espace.
      </p>
      <Link
        href="/espace"
        className="mt-5 inline-flex items-center justify-center rounded-full border border-border bg-background px-6 py-3 text-[15px] font-semibold text-foreground transition-colors hover:border-accent hover:text-accent-hover"
      >
        Retour à Mon espace
      </Link>
    </section>
  );
}

function NotIncluded() {
  return (
    <section className="card mx-auto mt-8 max-w-xl p-6 text-center sm:p-8">
      <h2 className="text-lg font-semibold tracking-tight text-foreground">Gère tous tes logements au même endroit</h2>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        L&apos;espace logements, les analyses groupées et l&apos;export PDF sont inclus dans GuestMirror Pro ({formatEur(OFFERS.conciergerie.amountEur)}/mois,{" "}
        {OFFERS.conciergerie.quotaPerPeriod} analyses par mois, sans engagement).
      </p>
      <Link
        href="/pro"
        className="btn-sheen mt-5 inline-flex items-center justify-center rounded-full bg-accent px-6 py-3 text-[15px] font-semibold text-accent-foreground transition-colors hover:bg-accent-hover"
      >
        Découvrir GuestMirror Pro
      </Link>
    </section>
  );
}
