import { ArrowRight, Check, Sparkles } from "lucide-react";

// Hero visual of the transformation landing (lib/landingExperience.ts, "transform_v1").
// One villa, two royalty-free photos (Pexels licence, photographer Ahmet ÇÖTÜR), passed through the real
// GuestMirror photo studio (lib/photoStudio.ts, scripts in the session notes): what the visual shows is what the
// product does, a better cover chosen among the host's own photos, retouched, the gallery reordered, a clearer title
// and description. Nothing is added to the photos. The title and description are written for the example and the
// caption says so.
// Animation: CSS only (globals.css, .htx-*): it starts with the first paint, needs no JavaScript, never delays the
// form, and the resting state IS the final state (prefers-reduced-motion and no-animation browsers see it at once).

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

const BEFORE_TITLE = "Belle villa avec piscine";
const AFTER_TITLE = "Villa vue mer, piscine à débordement et baies vitrées";
const AFTER_DESCRIPTION =
  "Face à la mer, la villa s'ouvre sur une piscine à débordement et une terrasse en pierre. Le salon, baigné de lumière par ses baies vitrées, donne directement sur l'eau.";
const CHIPS = ["Photos retouchées", "Nouvelle couverture", "Galerie réorganisée", "Titre optimisé", "Description réécrite"];

/** The current listing (desktop: left card). */
function BeforeCard() {
  return (
    <div className="htx-before rounded-[22px] border border-border bg-card p-3 shadow-[0_24px_50px_-36px_rgba(21,18,14,0.45)]">
      <span className="inline-flex rounded-full bg-background-alt px-2.5 py-1 text-[11.5px] font-semibold text-muted">Avant GuestMirror</span>
      <div className="mt-2.5 aspect-[4/3] overflow-hidden rounded-[14px] bg-background-alt">
        <Pic name="villa-salon-avant" widths={[640, 1080]} sizes="(min-width: 1280px) 15rem, 50vw" alt="Annonce avant GuestMirror : le salon en couverture" priority />
      </div>
      <p className="mt-2.5 truncate text-[14px] font-medium text-foreground/80">{BEFORE_TITLE}</p>
      <div className="mt-2 space-y-1.5" aria-hidden>
        <div className="h-1.5 w-full rounded-full bg-border/80" />
        <div className="h-1.5 w-3/4 rounded-full bg-border/80" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-1.5" aria-hidden>
        <div className="aspect-[4/3] overflow-hidden rounded-[8px] bg-background-alt">
          <Pic name="villa-salon-avant" widths={[640]} sizes="7rem" alt="" />
        </div>
        <div className="aspect-[4/3] overflow-hidden rounded-[8px] bg-background-alt">
          <Pic name="villa-piscine-avant" widths={[640]} sizes="7rem" alt="" />
        </div>
      </div>
    </div>
  );
}

/** The optimised listing: the dominant card. Below xl it also tells the "before" itself (the cover wipes over). */
function AfterCard() {
  return (
    <div className="htx-after relative rounded-[26px] border border-accent/45 bg-card p-3.5 shadow-[0_40px_80px_-40px_rgba(217,103,63,0.55),0_2px_8px_-2px_rgba(21,18,14,0.08)] sm:p-4">
      <div className="relative h-7">
        <span className="htx-label-before absolute inset-y-0 left-0 inline-flex items-center rounded-full bg-background-alt px-2.5 text-[12px] font-semibold text-muted xl:hidden">
          Avant GuestMirror
        </span>
        <span className="htx-label-after absolute inset-y-0 left-0 inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 text-[12px] font-semibold text-accent-hover">
          <Sparkles aria-hidden size={13} /> Optimisée avec GuestMirror
        </span>
      </div>
      <div className="relative mt-2.5 aspect-[16/11] overflow-hidden rounded-[16px] bg-background-alt sm:aspect-[4/3]">
        {/* The current cover, under the new one (wiped away by it). */}
        <div className="absolute inset-0" aria-hidden>
          <Pic name="villa-salon-avant" widths={[640, 1080]} sizes="(min-width: 1280px) 24rem, (min-width: 640px) 30rem, 92vw" alt="" priority />
        </div>
        <div className="htx-cover absolute inset-0">
          <Pic
            name="villa-piscine-gm"
            widths={[640, 1080, 1600]}
            sizes="(min-width: 1280px) 24rem, (min-width: 640px) 30rem, 92vw"
            alt="Annonce optimisée : la piscine face à la mer en couverture, photo retouchée par GuestMirror"
            priority
          />
        </div>
        <span aria-hidden className="htx-sweep pointer-events-none absolute inset-y-0 -left-1/3 w-1/3 bg-gradient-to-r from-transparent via-white/60 to-transparent" />
        <span className="htx-badge absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 rounded-full bg-white/92 px-2.5 py-1 text-[11.5px] font-semibold text-foreground shadow-sm backdrop-blur">
          <Check aria-hidden size={12} strokeWidth={3} className="text-accent" /> Nouvelle couverture
        </span>
        {/* Phones / tablets: the former cover stays in a corner, the comparison at a glance. */}
        <span className="htx-inset absolute top-2.5 right-2.5 w-[28%] overflow-hidden rounded-[10px] border-2 border-white shadow-md xl:hidden" aria-hidden>
          <span className="block aspect-[4/3]">
            <Pic name="villa-salon-avant" widths={[640]} sizes="8rem" alt="" />
          </span>
          <span className="absolute inset-x-0 bottom-0 bg-black/55 py-0.5 text-center text-[9.5px] font-semibold text-white">Avant</span>
        </span>
      </div>
      <div className="relative mt-3">
        <p className="htx-title-before absolute inset-x-0 top-0 truncate text-[15.5px] font-medium text-foreground/70 xl:hidden" aria-hidden>
          {BEFORE_TITLE}
        </p>
        <p className="htx-title-after text-[15.5px] font-semibold leading-snug text-foreground sm:text-[17px]">{AFTER_TITLE}</p>
      </div>
      <p className="htx-desc mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-muted sm:text-[13.5px]">{AFTER_DESCRIPTION}</p>
      <div className="mt-3 hidden grid-cols-2 gap-1.5 xl:grid" aria-hidden>
        <div className="htx-thumb relative aspect-[4/3] overflow-hidden rounded-[8px] bg-background-alt">
          <Pic name="villa-piscine-gm" widths={[640]} sizes="9rem" alt="" />
          <span className="absolute top-1 left-1 grid h-4.5 w-4.5 place-items-center rounded-full bg-accent text-[10px] font-bold text-white">1</span>
        </div>
        <div className="htx-thumb relative aspect-[4/3] overflow-hidden rounded-[8px] bg-background-alt" style={{ animationDelay: "2.9s" }}>
          <Pic name="villa-salon-gm" widths={[640]} sizes="9rem" alt="" />
          <span className="absolute top-1 left-1 grid h-4.5 w-4.5 place-items-center rounded-full bg-accent text-[10px] font-bold text-white">2</span>
        </div>
      </div>
    </div>
  );
}

export function HeroTransformVisual() {
  return (
    <figure className="htx relative mx-auto w-full max-w-[31rem] xl:max-w-[46rem]">
      <div className="relative grid items-center gap-4 xl:grid-cols-[minmax(0,0.78fr)_auto_minmax(0,1.22fr)] xl:gap-3">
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
            style={{ animationDelay: `${3.1 + i * 0.16}s` }}
          >
            <Check aria-hidden size={12} strokeWidth={3} /> {c}
          </li>
        ))}
      </ul>
      <figcaption className="mt-3 text-center text-[11.5px] leading-snug text-muted-2">
        Exemple illustratif : photos libres de droits (Ahmet ÇÖTÜR, Pexels) passées dans le studio GuestMirror. Titre et
        description rédigés pour l&apos;exemple.
      </figcaption>
    </figure>
  );
}
