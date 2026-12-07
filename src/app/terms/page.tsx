import type { Metadata } from "next";
import { BRAND_NAME } from "@/lib/brand";
import { CONCIERGERIE_QUOTA, OFFERS, formatEur } from "@/lib/plans";

// Date of the last change to THIS text (it used to print today's date, which
// claimed a fresh update on every visit). Update it with every change.
const LAST_UPDATED = "7 décembre 2026";

// Legal notice (owner's details, given 2026-12-07; public INSEE record).
const PUBLISHER = {
  name: "James Mfomou",
  status: "Entrepreneur individuel",
  siret: "923 994 107 00012",
  address: "4 rue Albert Schweitzer, 94240 L'Haÿ-les-Roses, France",
  email: "james.mfomou@gmail.com",
  vat: "TVA non applicable, art. 293 B du CGI",
};
// Consumer mediator (mandatory for sales to consumers): CM2C, membership active
// from 7 December 2026 to 7 December 2029 (owner, 2026-12-07).
const MEDIATOR = {
  name: "CM2C",
  address: "49 rue de Ponthieu, 75008 Paris",
  phone: "01 89 47 00 14",
  phoneHref: "tel:+33189470014",
  email: "litiges@cm2c.net",
  url: "https://www.cm2c.net/declarer-un-litige.php",
};

export const metadata: Metadata = {
  title: "Conditions d'utilisation et mentions légales",
};

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Conditions d&apos;utilisation</h1>
      <p className="mt-2 text-sm text-muted-2">Dernière mise à jour : {LAST_UPDATED}</p>

      <div className="mt-10 space-y-6 text-[15px] leading-relaxed text-foreground">
        <section id="mentions-legales">
          <h2 className="text-lg font-semibold">Mentions légales</h2>
          <ul className="mt-2 space-y-1 text-muted">
            <li>
              Éditeur et vendeur : {PUBLISHER.name}, {PUBLISHER.status.toLowerCase()}, SIRET {PUBLISHER.siret}
            </li>
            <li>Adresse : {PUBLISHER.address}</li>
            <li>
              Contact :{" "}
              <a href={`mailto:${PUBLISHER.email}`} className="underline underline-offset-2">
                {PUBLISHER.email}
              </a>
            </li>
            <li>{PUBLISHER.vat}. Les prix indiqués sont des prix finaux, sans TVA à ajouter.</li>
            <li>Directeur de la publication : {PUBLISHER.name}</li>
            <li>Hébergement : Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis</li>
            <li>Paiements : Stripe Payments Europe, Ltd., 1 Grand Canal Street Lower, Dublin 2, Irlande</li>
            <li>
              Médiateur de la consommation : {MEDIATOR.name} (
              <a href="#mediation" className="underline underline-offset-2">
                voir « Médiation de la consommation »
              </a>
              )
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Nature du service</h2>
          <p className="mt-2 text-muted">
            {BRAND_NAME} est un outil indépendant d&apos;analyse de la présentation d&apos;annonces
            de location courte durée. {BRAND_NAME} n&apos;est ni affilié, ni sponsorisé, ni
            approuvé par Airbnb ou toute autre plateforme de location.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Aucune garantie de résultat</h2>
          <p className="mt-2 text-muted">
            Le {BRAND_NAME} et l&apos;ensemble des recommandations fournies sont des estimations
            produites par notre outil à partir des éléments visibles de l&apos;annonce. Ils ne
            prédisent ni ne garantissent une augmentation des réservations, un meilleur classement
            dans les résultats de recherche, ou tout autre résultat commercial.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Analyse gratuite</h2>
          <p className="mt-2 text-muted">
            Chaque analyse est gratuite et affiche le score de l&apos;annonce et un premier point
            identifié. Le rapport complet (l&apos;ensemble des points identifiés, les recommandations,
            les propositions de titre, la description améliorée, l&apos;ordre de photos recommandé et
            le plan d&apos;actions) est accessible avec l&apos;une des formules payantes ci-dessous.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Formules payantes</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-muted">
            <li>
              <strong className="font-semibold text-foreground">{OFFERS.one_time.name}</strong> :{" "}
              {formatEur(OFFERS.one_time.amountEur)} en paiement unique. Débloque le rapport complet de
              l&apos;analyse pour laquelle il est acheté. Ce rapport reste accessible avec son lien.
            </li>
            <li>
              <strong className="font-semibold text-foreground">{OFFERS.conciergerie.name}</strong> :{" "}
              {formatEur(OFFERS.conciergerie.amountEur)} TTC par mois, abonnement mensuel sans engagement,
              renouvelé automatiquement à chaque échéance, destiné aux professionnels (conciergeries,
              gestionnaires de plusieurs logements). Il inclut {CONCIERGERIE_QUOTA} analyses complètes par
              période payée, un espace pour gérer plusieurs logements, des analyses groupées et l&apos;export
              des rapports en PDF. Les analyses non utilisées ne sont pas reportées sur la période suivante.
            </li>
            <li>
              <strong className="font-semibold text-foreground">{OFFERS.lifetime.name}</strong> :{" "}
              {formatEur(OFFERS.lifetime.amountEur)} en paiement unique, sans renouvellement. Débloque
              tous les rapports complets associés à l&apos;adresse e-mail utilisée lors du paiement,
              sans quota mensuel, pour toute la durée d&apos;exploitation du service. Le nombre
              d&apos;analyses reste soumis à l&apos;usage raisonnable décrit ci-dessous.
            </li>
          </ul>
          <p className="mt-3 text-muted">
            Les droits sont rattachés à l&apos;adresse e-mail utilisée lors du paiement. Pour utiliser
            un abonnement ou l&apos;accès à vie sur plusieurs rapports, un code de vérification est
            envoyé à cette adresse. Les rapports débloqués restent accessibles, y compris après la fin
            d&apos;un abonnement.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">{OFFERS.conciergerie.name} : fonctionnement</h2>
          <ul className="mt-2 list-disc space-y-2 pl-5 text-muted">
            <li>
              Le compte est créé avec une adresse e-mail professionnelle, vérifiée par un code à 6
              chiffres. L&apos;accès à l&apos;espace professionnel s&apos;ouvre dès que Stripe confirme le
              paiement.
            </li>
            <li>
              Une analyse n&apos;est décomptée que si son rapport est produit. Une analyse qui échoue de
              notre côté (erreur technique, annonce illisible, capacité momentanément atteinte) ne
              consomme aucune analyse et peut être relancée.
            </li>
            <li>
              Les annonces Airbnb peuvent être ajoutées par leur lien public. Les annonces Booking.com
              s&apos;ajoutent par import manuel (texte et photos fournis par l&apos;abonné). Les éléments
              marqués « à vérifier » dans les rapports doivent être confirmés avant toute publication.
            </li>
            <li>
              Les rapports d&apos;un compte professionnel sont privés : seul le compte qui les a produits
              peut les consulter et les exporter. L&apos;abonné peut transmettre les PDF à ses
              propriétaires et clients sous sa propre responsabilité.
            </li>
            <li>
              L&apos;abonné garantit disposer des droits nécessaires sur les textes et photos des
              annonces qu&apos;il importe ou analyse, notamment l&apos;accord des propriétaires des
              logements qu&apos;il gère.
            </li>
          </ul>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Paiement et résiliation</h2>
          <p className="mt-2 text-muted">
            Les paiements sont traités par Stripe. {BRAND_NAME} n&apos;a jamais accès aux données de
            ta carte. Les droits sont activés une fois le paiement confirmé par Stripe.
          </p>
          <p className="mt-2 text-muted">
            L&apos;abonnement {OFFERS.conciergerie.name} peut être résilié à tout moment depuis Mon
            espace (« Gérer mon abonnement »). La résiliation prend effet à la fin de la période déjà
            payée : l&apos;accès reste ouvert jusque-là, aucun nouveau prélèvement n&apos;a lieu, et la
            période en cours n&apos;est pas remboursée au prorata.
          </p>
          <p className="mt-2 text-muted">
            Si un prélèvement mensuel échoue, Stripe le représente automatiquement ; les analyses de
            l&apos;abonnement sont suspendues jusqu&apos;au paiement. En cas de dysfonctionnement majeur
            imputable à {BRAND_NAME} empêchant l&apos;utilisation du service, l&apos;abonné peut demander
            le remboursement de la période concernée en nous contactant.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Droit de rétractation</h2>
          <p className="mt-2 text-muted">
            Les rapports {BRAND_NAME} sont des contenus numériques fournis immédiatement après le
            paiement. En validant ton paiement, tu demandes leur fourniture immédiate et tu reconnais
            perdre ton droit de rétractation de 14 jours dès que le rapport est mis à ta disposition
            (article L221-28 13° du Code de la consommation). Pour l&apos;abonnement{" "}
            {OFFERS.conciergerie.name}, réservé aux professionnels, le droit de rétractation des
            consommateurs ne s&apos;applique pas ; l&apos;abonnement reste résiliable à tout moment.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Réclamations</h2>
          <p className="mt-2 text-muted">
            Pour toute réclamation, écris-nous à{" "}
            <a href={`mailto:${PUBLISHER.email}`} className="underline underline-offset-2">
              {PUBLISHER.email}
            </a>
            : nous répondons sous 7 jours ouvrés.
          </p>
        </section>

        <section id="mediation" className="scroll-mt-24">
          <h2 className="text-lg font-semibold">Médiation de la consommation</h2>
          <p className="mt-2 text-muted">
            Conformément aux dispositions du Code de la consommation concernant « le processus de
            médiation des litiges de la consommation », après une réclamation préalable auprès de{" "}
            {BRAND_NAME} n&apos;ayant pas abouti à une solution satisfaisante, le consommateur peut
            recourir gratuitement à une procédure de médiation de la consommation auprès de :
          </p>
          <address className="mt-3 not-italic text-muted">
            <strong className="font-semibold text-foreground">{MEDIATOR.name}</strong>
            <br />
            {MEDIATOR.address}
            <br />
            Téléphone :{" "}
            <a href={MEDIATOR.phoneHref} className="underline underline-offset-2">
              {MEDIATOR.phone}
            </a>
            <br />
            E-mail :{" "}
            <a href={`mailto:${MEDIATOR.email}`} className="underline underline-offset-2">
              {MEDIATOR.email}
            </a>
            <br />
            Saisine en ligne :{" "}
            <a href={MEDIATOR.url} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2">
              {MEDIATOR.url}
            </a>
          </address>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Usage raisonnable</h2>
          <p className="mt-2 text-muted">
            Pour protéger le service contre les abus, une limite automatique s&apos;applique à tous
            les comptes, payants ou non, au nombre d&apos;analyses lancées sur une courte période.
            Cette limite est plus élevée pour les abonnés et les titulaires de l&apos;accès à vie, et
            elle n&apos;est pas atteinte par un usage normal, même pour plusieurs logements. Un usage
            manifestement abusif ou automatisé peut être limité.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Responsabilité de l&apos;utilisateur</h2>
          <p className="mt-2 text-muted">
            Tu es responsable des captures d&apos;écran et informations que tu importes, ainsi que
            du respect des conditions d&apos;utilisation des plateformes tierces mentionnées dans
            ton annonce.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-semibold">Contact</h2>
          <p className="mt-2 text-muted">
            Pour toute question relative à ces conditions :{" "}
            <a href={`mailto:${PUBLISHER.email}`} className="underline underline-offset-2">
              {PUBLISHER.email}
            </a>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
