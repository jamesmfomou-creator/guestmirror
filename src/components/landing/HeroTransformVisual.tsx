import { CalendarCheck, Check, Sparkles, TrendingUp } from "lucide-react";
import { Calendar } from "./HeroBookingVisual";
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
const CHIPS = ["Photos retouchées", "Titre optimisé", "Description réécrite"];
const PHOTO = "loft-chambre";

/** Bookings of the calendar (HeroBookingVisual BOOKINGS) that arrive after the retouch: 11-13, 20-23, 30-31 July. */
const LATE_BOOKINGS = [2, 4, 6];

/**
 * Every screen size (desktop since 2026-12-12 evening, owner's request): the optimised listing (before/after slider, same animation) in front of a phone whose
 * calendar fills up once the photo is retouched -- the result a host wants: fewer empty nights. One flat composition
 * scaled as a whole (1em = width / 40, container query units); the phone's tilt is ONE transform (WebKit). An
 * illustration, captioned as such: no booking is promised.
 */
function MobileComposition() {
  return (
    <div className="@container relative mx-auto w-full max-sm:w-[clamp(17rem,calc(100svh-24.5rem),100%)] sm:max-w-[30rem] lg:max-w-[32rem] xl:max-w-[37rem]">
      <div className="relative aspect-square" style={{ fontSize: "calc(100cqw / 40)" }}>
        <div
          aria-hidden
          className="pointer-events-none absolute inset-[-6%] -z-10 bg-[radial-gradient(closest-side,rgba(255,160,120,0.38),rgba(255,190,165,0.14)_62%,transparent)]"
        />

        <p className="absolute top-[4%] left-[1%] text-[max(10.5px,0.9em)] font-medium text-muted">Illustration du résultat recherché</p>

        {/* Phone with the booking calendar, behind the listing */}
        <div className="htx-before absolute top-0 right-[1%] w-[50%]">
          <div className="origin-center [transform:perspective(1800px)_rotateY(-12deg)_rotateX(4deg)_rotateZ(2.5deg)]">
            <div className="relative rounded-[3em] bg-[#121016] p-[0.55em] shadow-[0_0_0_0.12em_#3a3740,0_3.4em_5em_-2em_rgba(50,25,20,0.6)]">
              <div className="relative aspect-[9/16.4] overflow-hidden rounded-[2.5em] text-[0.9em]">
                <Calendar fresh={LATE_BOOKINGS} />
                <span aria-hidden className="absolute top-[0.75em] left-1/2 h-[1.25em] w-[4.6em] -translate-x-1/2 rounded-full bg-[#121016]" />
                <span aria-hidden className="pointer-events-none absolute inset-0 bg-[linear-gradient(120deg,rgba(255,255,255,0.18)_0%,transparent_30%)]" />
              </div>
            </div>
          </div>
        </div>

        {/* The optimised listing: before/after slider (draggable) */}
        <div className="htx-after absolute top-[19%] left-0 z-10 w-[58%] rounded-[1.5em] border border-accent/45 bg-card p-[0.75em] shadow-[0_2.6em_4em_-1.8em_rgba(120,50,25,0.55)]">
          <div className="relative h-[1.9em]">
            <span className="htx-label-before absolute inset-y-0 left-0 inline-flex items-center rounded-full bg-background-alt px-[0.7em] text-[0.95em] font-semibold text-muted">
              Avant GuestMirror
            </span>
            <span className="htx-label-after absolute inset-y-0 left-0 inline-flex items-center gap-[0.35em] rounded-full bg-accent-soft px-[0.7em] text-[0.95em] font-semibold whitespace-nowrap text-accent-hover">
              <Sparkles aria-hidden className="h-[1em] w-[1em]" /> Optimisée avec GuestMirror
            </span>
          </div>
          <div className="relative mt-[0.6em] aspect-[4/3] overflow-hidden rounded-[1em] bg-background-alt">
            <HeroCompareSlider
              before={<Pic name={`${PHOTO}-avant`} widths={[640, 1080]} sizes="(min-width: 1280px) 22rem, (min-width: 640px) 18rem, 62vw" alt="La photo d'origine de la chambre" priority />}
              after={<Pic name={`${PHOTO}-gm`} widths={[640, 1080]} sizes="(min-width: 1280px) 22rem, (min-width: 640px) 18rem, 62vw" alt="La même photo retouchée par le studio GuestMirror : plus lumineuse, contraste renforcé" priority />}
            >
              <span aria-hidden className="pointer-events-none absolute top-[0.55em] left-[0.55em] rounded-full bg-black/60 px-[0.6em] py-[0.2em] text-[0.9em] font-semibold text-white">
                Avant
              </span>
              <span aria-hidden className="htx-tag-after pointer-events-none absolute top-[0.55em] right-[0.55em] rounded-full bg-accent px-[0.6em] py-[0.2em] text-[0.9em] font-semibold text-white shadow-sm">
                Après
              </span>
            </HeroCompareSlider>
          </div>
          <div className="relative mt-[0.6em]">
            <p className="htx-title-before absolute inset-x-0 top-0 truncate text-[1.15em] font-medium text-foreground/70" aria-hidden>
              {BEFORE_TITLE}
            </p>
            <p className="htx-title-after line-clamp-2 text-[1.15em] leading-snug font-semibold text-foreground">{AFTER_TITLE}</p>
          </div>
        </div>

        {/* A booking arrives once the listing is optimised (illustration) */}
        <div className="htx-badge absolute right-0 bottom-[3%] z-20 w-[50%]" style={{ animationDelay: "4.15s" }}>
          <div className="animate-float-slow rounded-[1.1em] border border-white bg-white/95 p-[0.75em] shadow-[0_1.6em_2.6em_-1.2em_rgba(60,35,25,0.45)] motion-reduce:animate-none">
            <div className="flex items-center gap-[0.6em]">
              <span className="flex h-[2.4em] w-[2.4em] shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                <CalendarCheck aria-hidden className="h-[1.25em] w-[1.25em]" strokeWidth={2.3} />
              </span>
              <span className="min-w-0 leading-tight">
                <span className="block text-[1em] font-semibold text-neutral-900">Nouvelle réservation</span>
                <span className="block text-[0.88em] text-neutral-500">20 → 24 juillet · 4 nuits</span>
              </span>
            </div>
          </div>
        </div>

        <div className="htx-badge absolute bottom-[4.5%] left-[2%] z-20" style={{ animationDelay: "4.6s" }}>
          <span className="inline-flex items-center gap-[0.5em] rounded-full border border-white bg-white/95 py-[0.5em] pr-[0.95em] pl-[0.55em] text-[1em] font-semibold text-neutral-900 shadow-[0_1.2em_2em_-1em_rgba(60,35,25,0.45)]">
            <span className="flex h-[1.7em] w-[1.7em] items-center justify-center rounded-full bg-accent-soft text-accent-hover">
              <TrendingUp aria-hidden className="h-[1em] w-[1em]" strokeWidth={2.4} />
            </span>
            Moins de nuits vides
          </span>
        </div>
      </div>
    </div>
  );
}

export function HeroTransformVisual() {
  return (
    <figure className="htx relative mx-auto w-full max-w-[31rem] lg:max-w-[34rem] xl:max-w-[40rem]">
      <MobileComposition />
      {/* What was done, lighting up in order (from tablets). */}
      <ul className="mt-5 hidden flex-wrap justify-center gap-2 sm:flex" aria-label="Ce que GuestMirror a fait sur cette annonce">
        {CHIPS.map((c, i) => (
          <li
            key={c}
            className="htx-chip inline-flex items-center gap-1 rounded-full border border-accent/25 bg-card px-2.5 py-1 text-[12.5px] font-semibold text-accent-hover shadow-sm"
            style={{ animationDelay: `${4.1 + i * 0.18}s` }}
          >
            <Check aria-hidden size={12} strokeWidth={3} /> {c}
          </li>
        ))}
      </ul>
      <figcaption className="mx-auto mt-4 max-w-[34rem] text-center text-[11px] leading-snug text-muted-2 sm:text-[11.5px]">
        Illustration du résultat recherché : la même photo libre de droits (Jonathan Borba, Pexels) avant et après le
        studio GuestMirror, sans rien ajouter ni retirer. GuestMirror ne gère pas tes réservations : calendrier et
        réservation fictifs, aucune réservation n&apos;est garantie.
      </figcaption>
    </figure>
  );
}
