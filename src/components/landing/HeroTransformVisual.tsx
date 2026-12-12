import { ArrowRight, Check, Sparkles } from "lucide-react";
import { HeroCompareSlider } from "./HeroCompareSlider";

// Hero visual of the transformation landing (lib/landingExperience.ts, "transform_v1").
// ONE photo, shown before and after the real GuestMirror photo studio (lib/photoStudio.ts, impact 73: "Photo
// éclaircie", "Contraste local renforcé"). Royalty-free: Pexels licence, photographer Jonathan Borba, photo 30767888
// (see public/landing/transform/CREDITS.md). Both versions come from the same frame with the same crop, so the slider
// lines up pixel for pixel. Nothing is added to or removed from the room. The title and description are written for
// the example from what the photo shows, and the caption says so.
// Animation: CSS (globals.css, .htx-*), starting with the first paint, without waiting for JavaScript; the resting
// state is the final state. The slider (HeroCompareSlider) then lets the visitor drag it.

const DIR = "/landing/transform";

function Pic({
  name,
  widths,
  sizes,
  alt,
  className = "",
  priority = false,
}: {
  name: string;
  widths: number[];
  sizes: string;
  alt: string;
  className?: string;
  priority?: boolean;
}) {
  const set = (ext: string) => widths.map((w) => `${DIR}/${name}-${w}.${ext} ${w}w`).join(", ");
  return (
    <picture>
      <source type="image/avif" srcSet={set("avif")} sizes={sizes} />
      <source type="image/webp" srcSet={set("webp")} sizes={sizes} />
      <img
        src={`${DIR}/${name}-${widths[0]}.webp`}
        alt={alt}
        width={1600}
        height={1200}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        draggable={false}
        className={`h-full w-full object-cover ${className}`}
      />
    </picture>
  );
}

const BEFORE_TITLE = "Chambre double";
const AFTER_TITLE = "Loft chaleureux : lit double, briques apparentes et poutre en bois";
const AFTER_DESCRIPTION =
  "Grand lit double au linge blanc, mur en briques apparentes et décoration artisanale. Penderie ouverte, télévision et climatisation pour un séjour confortable.";
const CHIPS = ["Photos retouchées", "Titre optimisé", "Description réécrite"];
const SIZES = "(min-width: 1280px) 26rem, (min-width: 640px) 30rem, 92vw";
const PHOTO = "loft-chambre";

/** The current listing (desktop only: left card). */
function BeforeCard() {
  return (
    <div className="htx-before rounded-[22px] border border-border bg-card p-3 shadow-[0_24px_50px_-36px_rgba(21,18,14,0.45)]">
      <span className="inline-flex rounded-full bg-background-alt px-2.5 py-1 text-[11.5px] font-semibold text-muted">Avant GuestMirror</span>
      <div className="mt-2.5 aspect-[4/3] overflow-hidden rounded-[14px] bg-background-alt">
        <Pic name={`${PHOTO}-avant`} widths={[640, 1080]} sizes="(min-width: 1280px) 15rem, 50vw" alt="Annonce avant GuestMirror : la photo d'origine de la chambre" priority />
      </div>
      <p className="mt-2.5 truncate text-[14px] font-medium text-foreground/80">{BEFORE_TITLE}</p>
      <div className="mt-2 space-y-1.5" aria-hidden>
        <div className="h-1.5 w-full rounded-full bg-border/80" />
        <div className="h-1.5 w-3/4 rounded-full bg-border/80" />
        <div className="h-1.5 w-1/2 rounded-full bg-border/80" />
      </div>
    </div>
  );
}

/** The optimised listing: the dominant card, built around the before/after slider. */
function AfterCard() {
  return (
    <div className="htx-after relative rounded-[26px] border border-accent/45 bg-card p-3.5 shadow-[0_40px_80px_-40px_rgba(217,103,63,0.55),0_2px_8px_-2px_rgba(21,18,14,0.08)] sm:p-4">
      <div className="relative h-7">
        <span className="htx-label-before absolute inset-y-0 left-0 inline-flex items-center rounded-full bg-background-alt px-2.5 text-[12px] font-semibold text-muted">
          Avant GuestMirror
        </span>
        <span className="htx-label-after absolute inset-y-0 left-0 inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 text-[12px] font-semibold text-accent-hover">
          <Sparkles aria-hidden size={13} /> Optimisée avec GuestMirror
        </span>
      </div>
      <div className="relative mt-2.5 aspect-[4/3] overflow-hidden rounded-[16px] bg-background-alt">
        <HeroCompareSlider
          before={<Pic name={`${PHOTO}-avant`} widths={[640, 1080, 1600]} sizes={SIZES} alt="La photo d'origine de la chambre" priority />}
          after={<Pic name={`${PHOTO}-gm`} widths={[640, 1080, 1600]} sizes={SIZES} alt="La même photo retouchée par le studio GuestMirror : plus lumineuse, contraste renforcé" priority />}
        >
          <span aria-hidden className="pointer-events-none absolute top-2.5 left-2.5 rounded-full bg-black/60 px-2.5 py-1 text-[11.5px] font-semibold text-white backdrop-blur">
            Avant
          </span>
          <span aria-hidden className="htx-tag-after pointer-events-none absolute top-2.5 right-2.5 rounded-full bg-accent px-2.5 py-1 text-[11.5px] font-semibold text-white shadow-sm">
            Après
          </span>
          <span className="htx-badge pointer-events-none absolute right-2.5 bottom-2.5 inline-flex items-center gap-1 rounded-full bg-white/92 px-2.5 py-1 text-[11.5px] font-semibold text-foreground shadow-sm backdrop-blur">
            <Check aria-hidden size={12} strokeWidth={3} className="text-accent" /> Plus lumineuse · contraste renforcé
          </span>
        </HeroCompareSlider>
      </div>
      <div className="relative mt-3">
        <p className="htx-title-before absolute inset-x-0 top-0 truncate text-[15.5px] font-medium text-foreground/70" aria-hidden>
          {BEFORE_TITLE}
        </p>
        <p className="htx-title-after text-[15.5px] font-semibold leading-snug text-foreground sm:text-[17px]">{AFTER_TITLE}</p>
      </div>
      <p className="htx-desc mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-muted sm:text-[13.5px]">{AFTER_DESCRIPTION}</p>
    </div>
  );
}

export function HeroTransformVisual() {
  return (
    <figure className="htx relative mx-auto w-full max-w-[31rem] xl:max-w-[46rem]">
      <div className="relative grid items-center gap-4 xl:grid-cols-[minmax(0,0.72fr)_auto_minmax(0,1.28fr)] xl:gap-3">
        <div className="hidden xl:block">
          <BeforeCard />
        </div>
        <div className="hidden xl:flex xl:justify-center" aria-hidden>
          <span className="htx-arrow grid h-11 w-11 place-items-center rounded-full bg-accent text-white shadow-[0_12px_28px_-10px_rgba(217,103,63,0.9)]">
            <ArrowRight size={19} strokeWidth={2.4} />
          </span>
        </div>
        <AfterCard />
      </div>
      {/* What was done, lighting up in order. */}
      <ul className="mt-4 flex flex-wrap justify-center gap-1.5 xl:mt-5 xl:gap-2" aria-label="Ce que GuestMirror a fait sur cette annonce">
        {CHIPS.map((c, i) => (
          <li
            key={c}
            className="htx-chip inline-flex items-center gap-1 rounded-full border border-accent/25 bg-card px-2.5 py-1 text-[12px] font-semibold text-accent-hover shadow-sm sm:text-[12.5px]"
            style={{ animationDelay: `${4.1 + i * 0.18}s` }}
          >
            <Check aria-hidden size={12} strokeWidth={3} /> {c}
          </li>
        ))}
      </ul>
      <figcaption className="mt-3 text-center text-[11.5px] leading-snug text-muted-2">
        Exemple illustratif : la même photo libre de droits (Jonathan Borba, Pexels) avant et après le studio GuestMirror,
        sans rien ajouter ni retirer. Fais glisser le curseur pour comparer. Titre et description rédigés pour
        l&apos;exemple.
      </figcaption>
    </figure>
  );
}
