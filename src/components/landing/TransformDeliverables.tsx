import { ArrowRight, Image as ImageIcon, LayoutGrid, PenLine, Sparkles, Type } from "lucide-react";
import { Reveal } from "./Reveal";
import { SectionHeading } from "./SectionHeading";
import { CtaTrackedButton } from "./CtaTrackedButton";

// Transformation landing ("transform_v1"): what the host gets, in the words of the result page. Replaces the
// diagnostic preview (ReportMockup) of the current landing. Every line is something the product really does.
const ITEMS = [
  {
    icon: Sparkles,
    title: "Photos retouchées",
    text: "Lumière, couleurs, contraste et netteté corrigés sur tes propres photos. Rien n'est ajouté ni retiré.",
  },
  {
    icon: ImageIcon,
    title: "Nouvelle couverture",
    text: "La photo qui donne le plus envie de cliquer passe en premier, choisie parmi les tiennes.",
  },
  {
    icon: LayoutGrid,
    title: "Galerie réorganisée",
    text: "Tes meilleures pièces apparaissent tôt, dans un ordre qui raconte ton logement.",
  },
  {
    icon: Type,
    title: "Titre optimisé",
    text: "Un titre clair qui met en avant ce qui rend ton logement unique, sans rien inventer.",
  },
  {
    icon: PenLine,
    title: "Description réécrite",
    text: "Une description structurée, prête à copier-coller dans Airbnb.",
  },
];

export function TransformDeliverables() {
  return (
    <section className="py-24 sm:py-32">
      <div className="mx-auto max-w-6xl px-5">
        <SectionHeading
          index="01"
          label="Ce que tu récupères"
          layout="split"
          title={
            <>
              Ton annonce, <em>prête à publier.</em>
            </>
          }
          description="GuestMirror ne se contente pas de te dire quoi changer : il prépare les changements pour toi. Tu découvres l'aperçu gratuitement, puis tu récupères tout pour 7,90 €."
        />
        <div role="list" className="mt-14 grid gap-px overflow-hidden rounded-[24px] border border-border bg-border sm:grid-cols-2 lg:grid-cols-5">
          {ITEMS.map(({ icon: Icon, title, text }, i) => (
            <Reveal key={title} delay={i * 0.06} className="h-full">
              <div role="listitem" className="flex h-full flex-col bg-background p-6 sm:p-7">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-accent-soft text-accent-hover">
                  <Icon aria-hidden size={18} />
                </span>
                <h3 className="mt-6 text-[16.5px] font-medium tracking-tight text-foreground">{title}</h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-muted">{text}</p>
              </div>
            </Reveal>
          ))}
        </div>
        <Reveal delay={0.2} className="mt-10 flex flex-col items-center text-center">
          <CtaTrackedButton href="/analyze" size="lg" className="btn-sheen group gap-2" ctaLocation="deliverables">
            Transformer mon annonce
            <ArrowRight size={16} className="transition-transform duration-300 group-hover:translate-x-0.5" />
          </CtaTrackedButton>
          <p className="mt-3 text-xs text-muted-2">Aperçu gratuit · Paiement unique · GuestMirror ne modifie jamais ton annonce sur Airbnb</p>
        </Reveal>
      </div>
    </section>
  );
}
