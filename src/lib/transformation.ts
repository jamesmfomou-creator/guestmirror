import type { AnalysisResult } from "@/lib/types";
import { AIRBNB_TITLE_MAX_LENGTH, titleCharCount } from "@/lib/titles";
import { isPlaceholderValue } from "@/lib/placeholderValue";
import { formatListingDescription } from "@/lib/descriptionFormat";
import { unsupportedClaims, type ClaimEvidence } from "@/lib/claimCheck";
import { openingOf } from "@/lib/listingMakeover";

// GuestMirror 3.0 "transformation" result (result_version transformation_v1,
// components/transformation/*). The visitor first sees THEIR listing as the
// report would publish it -- recommended cover, photos in the recommended
// order, optimised title and description -- next to the listing as it is.
// The diagnostic (score, weaknesses, priorities) comes after, as the reasons.
//
// Same rules as lib/listingMakeover.ts and lib/freeReveal.ts:
//   - built from the stored report and the listing's own photos only: no AI
//     call, nothing generated, nothing invented. A missing piece is null and
//     the page says so; never a placeholder, a stock photo or a projected score;
//   - a boundary: the object returned is serialized into the page. For a
//     LOCKED report it carries only what the free page may show (one
//     optimised title, the opening of the rewritten description, the photo
//     order, the report's first issue per change, counts). Everything else
//     (title variants, the full description, per-photo verdicts, missing
//     information) is left out here, not hidden by the browser.
//
// Pure and dependency-light (no Supabase, no SDK): unit-tested.

export const TRANSFORMATION_VERSION = "transformation_v1";
/**
 * Layout of the page (analytics), sent with every event of the page as tx_layout:
 *   v2 = free demonstration / paid result split (2026-12-11, staging);
 *   v3 = protected blurred gallery, CTA after the preview, sticky phone CTA,
 *        shorter reveal (2026-12-11, staging).
 */
export const TRANSFORMATION_LAYOUT = "tx_layout_v3";

/** Locked page: opening of the rewritten description (about two lines), in characters. */
export const LOCKED_DESCRIPTION_MAX = 160;
/** Locked page: share of the new title's words shown (the rest is the paid part). */
const LOCKED_TITLE_SHARE = 0.6;
const MAX_HIGHLIGHTS = 4;
const MAX_REASON = 180;

export interface TxPhoto {
  url: string;
  /** 1-based number of the analysed photo (photo_analysis.image_index). */
  n: number;
  /** Position in the published gallery (link import), or null. */
  galleryPosition: number | null;
  /** Unlocked only: the report's score for this photo. */
  score: number | null;
  /** Unlocked only: the report's one-line advice for this photo. */
  note: string | null;
  /** Unlocked only: the report rates this photo low (< 50): it weakens the listing where it stands. */
  weak: boolean;
}

export interface TxFacts {
  city: string | null;
  propertyType: string | null;
  guests: string | null;
  bedrooms: number | null;
  beds: number | null;
  baths: number | null;
  /** Public rating read on the listing page (e.g. "4,92"), or null. */
  rating: string | null;
}

export type TxChangeKind = "cover" | "order" | "title" | "description";

export interface TxChange {
  kind: TxChangeKind;
  /** Short label shown on the marker ("Nouvelle couverture"). */
  label: string;
  /** What changed, in one sentence, from facts only. */
  summary: string;
  /** Why: the report's own reasons (locked: its first issue only), or null. */
  reasons: string[];
  /** More reasons exist in the full report (locked page). */
  moreLocked: boolean;
}

export interface TxSide {
  /** Locked "after" side: only the opening words of the new title (see after.titleIsExcerpt). */
  title: string | null;
  cover: TxPhoto | null;
  gallery: TxPhoto[];
  description: string | null;
}

export interface Transformation {
  locked: boolean;
  facts: TxFacts;
  before: TxSide;
  after: TxSide & {
    /** Locked page: after.title is only the opening of the new title (the rest is paid). */
    titleIsExcerpt: boolean;
    /** The after description is only the opening (locked page). */
    descriptionIsExcerpt: boolean;
    /** Passages the model left for the host to fill in ("précisez ici…", "[…]"), quoted: never published as is. */
    descriptionToFill: string[];
    /** Facts in the rewritten description that neither the listing nor its photos back ("piscine", "surface"...): to check before publishing. Locked: []. */
    descriptionToCheck: string[];
    /** Locked page: after.gallery is the new cover only; the order of the other photos is part of the paid listing. */
    orderLocked: boolean;
  };
  /** The current title already reads well: the report keeps it. */
  titleKept: boolean;
  /** Unlocked: every usable suggested title (the first is after.title). Locked: []. */
  titleVariants: string[];
  /** How many usable titles the report holds (locked page: shown as a count). */
  titleVariantCount: number;
  /** Strength titles of the report (what makes the place stand out), never their explanations. */
  highlights: string[];
  /** Unlocked: information the rewritten description says is missing. Locked: []. */
  missingInformation: string[];
  changes: TxChange[];
  photosAnalysed: number;
  /** Photos the listing publishes (link import), or null: unknown. */
  galleryTotal: number | null;
  /** The report's own action plan count (shown on the locked page as a count). */
  actionCount: number;
}

const clean = (s: unknown): string | null => {
  if (typeof s !== "string") return null;
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > 0 ? t : null;
};
const looksBroken = (s: string) => /<\/?parameter\b|<\/?[a-z]+[^>]*>|\{\s*"|\bundefined\b|\bnull\b/i.test(s);
const ok = (s: unknown): string | null => {
  const t = clean(s);
  return t && !looksBroken(t) && !isPlaceholderValue(t) ? t : null;
};
const comparable = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
/** Long descriptions keep their paragraphs (the model writes \n\n between them). */
const cleanMultiline = (s: unknown): string | null => {
  if (typeof s !== "string") return null;
  const t = s
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map((p) => p.replace(/[ \t]*\n[ \t]*/g, "\n").replace(/[ \t]+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
  return t && !looksBroken(t) ? t : null;
};
/**
 * The model talking about its task instead of writing the listing ("Je ne
 * peux pas proposer de description...", "Je n'ai pas le texte...") -- about
 * 2 % of production reports (audit 2026-12-10, 8 of 374). Never presented as
 * a rewritten description.
 */
export function isMetaText(text: string): boolean {
  return /\b(je ne (peux|suis) pas|je n['’]ai pas|aucune description|ne m['’]a été fourni|j['’]aurais besoin|tant que (le|la) (vrai|vraie)?\s*(texte|lien|fiche|description)|en tant qu['’]ia)/i.test(
    text.slice(0, 240)
  );
}

/** The model sometimes explains its own limits ("je ne peux pas l'évaluer") instead of the listing's: never a "why". */
const usableReasons = (list: string[]) => list.filter((t) => !isMetaText(t) && !/(^|[\s,;:(])(je|j['’])(?=[\s\p{L}])/iu.test(t));

/**
 * Instructions the model sometimes leaves inside a "ready to publish" text:
 * "(précisez ici les équipements clés…)", "[nombre de lits]", "XX m²". The
 * page flags them so the host completes them before publishing (audit
 * 2026-12-10, Paris listing).
 */
export function placeholdersIn(text: string): string[] {
  const found = new Set<string>();
  const patterns = [
    /\((?:[^()]{0,40})?(?:précise[rz]?|indique[rz]?|ajoute[rz]?|complète[rz]?|à compléter|à préciser|exemple|ex\.)[^()]{0,160}\)/gi,
    /\[[^\]]{2,80}\]/g,
    /(?:XX+|xx+)[^.\n]{0,20}/g,
  ];
  for (const re of patterns) for (const m of text.matchAll(re)) found.add(m[0].trim());
  return [...found].slice(0, 4);
}

const strings = (list: unknown): string[] =>
  Array.isArray(list) ? list.map(ok).filter((t): t is string => t !== null) : [];
const reason = (t: string) => {
  const s = t.replace(/[.\s]+$/, "");
  return `${s.length > MAX_REASON ? `${s.slice(0, MAX_REASON - 1).replace(/\s+\S*$/, "")}…` : s}.`;
};
/**
 * Locked page: the opening words of a title (about 60 %, at least 2 words,
 * never all of them). Null when the title is too short to show a part of it.
 */
export function titleOpening(title: string): string | null {
  const words = title.split(/\s+/).filter(Boolean);
  if (words.length < 3) return null;
  const keep = Math.min(words.length - 1, Math.max(2, Math.round(words.length * LOCKED_TITLE_SHARE)));
  return words.slice(0, keep).join(" ").replace(/[\s,;:–-]+$/, "");
}

/**
 * A sentence that designates a photo by its place or number in the CURRENT
 * gallery ("La dernière photo montre…", "photo n°3", "ta couverture
 * actuelle"). True on the report's own wording, which always describes the
 * listing as it is.
 */
export function mentionsPhotoPlace(text: string): boolean {
  return /\b(derni[eè]re|premi[eè]re|deuxi[eè]me|troisi[eè]me|quatri[eè]me|cinqui[eè]me|seconde)s?\s+photos?\b|\bphotos?\s+(n°\s*)?\d|\bcouverture actuelle\b/i.test(text);
}

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : null;

/**
 * The recommended order as a full permutation of the analysed photos:
 * invalid or repeated numbers dropped, forgotten photos appended in their
 * current order. 1-based, like photo_analysis.image_index.
 */
export function normalizedOrder(order: unknown, count: number): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const v of Array.isArray(order) ? order : []) {
    if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= count && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  for (let n = 1; n <= count; n++) if (!seen.has(n)) out.push(n);
  return out;
}

export function buildTransformation(
  result: AnalysisResult,
  images: string[],
  opts: {
    locked: boolean;
    city?: string | null;
    propertyType?: string | null;
    guestCapacity?: string | null;
  }
): Transformation | null {
  const raw = result as unknown as Record<string, unknown>;
  const ta = (raw.title_analysis ?? {}) as Record<string, unknown>;
  const da = (raw.description_analysis ?? {}) as Record<string, unknown>;
  const locked = opts.locked;

  // ---- Photos: the analysed images of THIS listing, numbered like the report.
  // An empty slot ("" = photo not stored) keeps its number but is not shown.
  const count = images.length;
  const coverage = (raw.photo_coverage ?? null) as { positions?: unknown; galleryTotal?: unknown } | null;
  const positions = Array.isArray(coverage?.positions) ? (coverage!.positions as unknown[]) : null;
  const verdicts = new Map<number, Record<string, unknown>>();
  for (const p of Array.isArray(raw.photo_analysis) ? (raw.photo_analysis as Record<string, unknown>[]) : []) {
    const n = typeof p?.image_index === "number" ? p.image_index : null;
    if (n !== null && n >= 1 && n <= count && !verdicts.has(n)) verdicts.set(n, p);
  }
  const photo = (n: number): TxPhoto | null => {
    const url = images[n - 1];
    if (typeof url !== "string" || url.length === 0) return null;
    const v = verdicts.get(n);
    const score = !locked && typeof v?.score === "number" ? Math.round(v.score) : null;
    const pos = positions && typeof positions[n - 1] === "number" ? (positions[n - 1] as number) : null;
    return {
      url,
      n,
      galleryPosition: pos,
      score,
      note: locked ? null : ok(v?.recommendation),
      weak: score !== null && score < 50,
    };
  };
  const currentGallery = Array.from({ length: count }, (_, i) => photo(i + 1)).filter((p): p is TxPhoto => p !== null);
  const order = normalizedOrder(raw.recommended_photo_order, count);
  const recommendedGallery = order.map(photo).filter((p): p is TxPhoto => p !== null);
  const beforeCover = currentGallery[0] ?? null;
  const afterCover = recommendedGallery[0] ?? beforeCover;
  const coverChanged = Boolean(beforeCover && afterCover && afterCover.n !== beforeCover.n);
  const orderChanged =
    recommendedGallery.length > 1 && recommendedGallery.some((p, i) => currentGallery[i]?.n !== p.n);
  // Locked page (owner's briefs 2026-12-11): the new cover is shown free, the
  // order of the other photos is part of the paid listing. Not even a stand-in
  // order travels to the page (it could be read as the new one, or put next
  // to the paid one): the optimised gallery is the cover alone, the rest is a
  // locked panel. The host's own photos are never blurred.
  const afterGallery = locked && orderChanged && afterCover ? [afterCover] : recommendedGallery;

  // ---- Evidence for "nothing invented": the host's own title and description, the listing facts, and what was
  // seen on the photos (never the model's suggestions).
  const currentTitle = ok(raw.listing_title) ?? ok(ta.current_title);
  const beforeDescription = ok(raw.listing_description_excerpt);
  const factsRaw = (raw.listing_facts ?? {}) as Record<string, unknown>;
  const seen = Array.from(verdicts.values()).flatMap((v) => [...strings(v.strengths), ...strings(v.weaknesses)]);
  const evidence: ClaimEvidence = {
    text: [currentTitle, beforeDescription, opts.city, opts.propertyType, ...seen].filter(Boolean).join("\n"),
    guests: num(opts.guestCapacity),
    bedrooms: num(factsRaw.bedrooms),
    beds: num(factsRaw.beds),
    baths: num(factsRaw.baths),
  };

  // ---- Title. A suggestion that states a fact the listing does not back (a private bathroom, "centre", a view...)
  // is never proposed.
  const suggestions = strings(ta.suggested_titles).filter((t) => titleCharCount(t) <= AIRBNB_TITLE_MAX_LENGTH && unsupportedClaims(t, evidence).length === 0);
  const differing = suggestions.filter((t) => !currentTitle || comparable(t) !== comparable(currentTitle));
  // A title is only changed when the report found something to fix in it (or
  // there is none, or it is over the limit): a good title is kept, never
  // rewritten for the sake of showing work.
  const titleProblems = usableReasons(strings(ta.issues));
  const titleOverLimit = Boolean(currentTitle && titleCharCount(currentTitle) > AIRBNB_TITLE_MAX_LENGTH);
  const titleNeedsWork = !currentTitle || titleOverLimit || titleProblems.length > 0;
  const newTitle = titleNeedsWork ? (differing[0] ?? null) : null;
  const titleKept = Boolean(currentTitle && suggestions.length > 0 && !newTitle);
  const titleChanged = newTitle !== null;
  // Locked: only the opening words travel to the page (a very short title: none of it).
  const shownNewTitle = newTitle && locked ? titleOpening(newTitle) : newTitle;

  // ---- Description.
  const rewritten = cleanMultiline(da.improved_description);
  // Laid out for reading and pasting into Airbnb (paragraphs, sections, bullets); the words are the model's own.
  const fullAfter = rewritten && !isMetaText(rewritten) ? formatListingDescription(rewritten) : null;
  const afterDescription = fullAfter ? (locked ? openingOf(fullAfter, LOCKED_DESCRIPTION_MAX) : fullAfter) : null;
  // Same rule for the description: rewritten only when the report found a problem in it (or none was read).
  const descriptionNeedsWork = !beforeDescription || usableReasons(strings(da.issues)).length > 0;
  const descriptionChanged =
    descriptionNeedsWork &&
    afterDescription !== null &&
    (!beforeDescription || comparable(afterDescription).slice(0, 120) !== comparable(beforeDescription).slice(0, 120));

  if (!coverChanged && !orderChanged && !titleChanged && !descriptionChanged) return null;

  // ---- Why each change: the report's own words, never ours.
  const titleIssues = strings(ta.issues);
  const descIssues = strings(da.issues);
  const changes: TxChange[] = [];
  const usable = usableReasons;
  const take = (list: string[]) => {
    const u = usable(list);
    return (locked ? u.slice(0, 1) : u.slice(0, 3)).map(reason);
  };

  if (coverChanged && afterCover && beforeCover) {
    const why: string[] = [];
    if (!locked) {
      const good = strings(verdicts.get(afterCover.n)?.strengths)[0];
      const bad = strings(verdicts.get(beforeCover.n)?.weaknesses)[0];
      if (good) why.push(reason(`Photo ${afterCover.n} : ${good}`));
      if (bad) why.push(reason(`Photo ${beforeCover.n}, ta couverture actuelle : ${bad}`));
    }
    changes.push({
      kind: "cover",
      label: "Nouvelle couverture",
      summary: `Ta photo ${afterCover.n} passe en couverture, à la place de la photo ${beforeCover.n}.`,
      reasons: why,
      moreLocked: locked,
    });
  }
  if (titleChanged) {
    const tooLong = currentTitle && titleCharCount(currentTitle) > AIRBNB_TITLE_MAX_LENGTH;
    const why = take(titleIssues);
    if (tooLong) why.unshift(`${titleCharCount(currentTitle!)} caractères : au-delà de la limite Airbnb de ${AIRBNB_TITLE_MAX_LENGTH}.`);
    changes.push({
      kind: "title",
      label: "Titre optimisé",
      summary: currentTitle ? "Un titre plus précis, dans la limite de 50 caractères." : "Un titre écrit pour ce logement.",
      reasons: why,
      moreLocked: locked && usable(titleIssues).length > 1,
    });
  }
  if (descriptionChanged) {
    changes.push({
      kind: "description",
      label: "Description réécrite",
      summary: locked ? "Une description prête à publier, dont voici le début." : "Une description complète, prête à publier.",
      reasons: take(descIssues),
      moreLocked: locked,
    });
  }
  if (orderChanged) {
    const moved = recommendedGallery.filter((p, i) => currentGallery[i]?.n !== p.n).length;
    changes.push({
      kind: "order",
      label: "Photos réordonnées",
      summary: `${moved} ${moved === 1 ? "photo change" : "photos changent"} de place parmi les ${recommendedGallery.length} premières.`,
      reasons: locked
        ? []
        : recommendedGallery
            .filter((p) => p.weak)
            .slice(0, 2)
            .map((p) => reason(`Photo ${p.n} (${p.score}/100) descend : ${p.note ?? "elle dessert l'annonce là où elle est"}`)),
      moreLocked: locked,
    });
  }

  const facts: TxFacts = {
    city: ok(opts.city),
    propertyType: ok(opts.propertyType),
    guests: ok(opts.guestCapacity),
    bedrooms: num((raw.listing_facts as Record<string, unknown> | undefined)?.bedrooms),
    beds: num((raw.listing_facts as Record<string, unknown> | undefined)?.beds),
    baths: num((raw.listing_facts as Record<string, unknown> | undefined)?.baths),
    rating: ok((raw.listing_facts as Record<string, unknown> | undefined)?.rating),
  };

  // Shown on the OPTIMISED listing: a strength that points at a photo by its place ("la dernière photo", "photo 3")
  // describes the current gallery and reads wrong once the photos moved -- left to the diagnostic.
  const highlights = (Array.isArray(raw.strengths) ? (raw.strengths as Record<string, unknown>[]) : [])
    .map((s) => ok(s?.title))
    .filter((t): t is string => t !== null && t.length <= 70 && !mentionsPhotoPlace(t))
    .slice(0, MAX_HIGHLIGHTS);

  const galleryTotal = typeof coverage?.galleryTotal === "number" ? coverage.galleryTotal : null;

  return {
    locked,
    facts,
    before: { title: currentTitle, cover: beforeCover, gallery: currentGallery, description: beforeDescription },
    after: {
      title: titleChanged ? shownNewTitle : currentTitle,
      titleIsExcerpt: Boolean(titleChanged && locked),
      cover: afterCover,
      gallery: afterGallery,
      description: afterDescription,
      descriptionIsExcerpt: Boolean(locked && fullAfter && afterDescription && afterDescription.length < fullAfter.length),
      descriptionToFill: locked || !fullAfter ? [] : placeholdersIn(fullAfter),
      // Passages already flagged to fill in are not checked twice.
      descriptionToCheck: locked || !fullAfter ? [] : unsupportedClaims(placeholdersIn(fullAfter).reduce((t, p) => t.split(p).join(" "), fullAfter), evidence),
      orderLocked: locked && orderChanged,
    },
    titleKept,
    titleVariants: locked ? [] : differing,
    titleVariantCount: differing.length,
    highlights,
    missingInformation: locked ? [] : strings(da.missing_information).slice(0, 6),
    changes,
    photosAnalysed: currentGallery.length,
    galleryTotal,
    actionCount: Array.isArray(raw.action_plan) ? raw.action_plan.length : 0,
  };
}

/**
 * Paywall lines of the transformation page: what THIS report unlocks, from
 * counts only (same boundary as lib/paywallPlan.ts). A section the report
 * does not have is not mentioned.
 */
export function transformationUnlockLines(tx: Transformation, weaknessCount: number, opts: { studio?: boolean } = {}): string[] {
  const lines: string[] = [];
  const n = tx.photosAnalysed;
  // The downloads are the stored photos' own size (≤ 1280 px): said as such, never "HD restored".
  if (opts.studio && n > 0) lines.push(n > 1 ? `Tes ${n} photos retouchées à télécharger (jusqu'à 1 280 px)` : "Ta photo retouchée à télécharger (jusqu'à 1 280 px)");
  if (tx.titleVariantCount > 0)
    lines.push(tx.titleVariantCount > 1 ? `Ton nouveau titre et ${tx.titleVariantCount - 1} variante${tx.titleVariantCount > 2 ? "s" : ""}` : "Ton nouveau titre complet");
  if (tx.changes.some((c) => c.kind === "description")) lines.push("Ta description complète, prête à publier");
  if (tx.changes.some((c) => c.kind === "order")) lines.push(`Le nouvel ordre de tes photos${n > 1 ? ", avec le rôle de chacune" : ""}`);
  const diag = [weaknessCount > 0 ? `${weaknessCount} point${weaknessCount > 1 ? "s" : ""} et leurs solutions` : null, tx.actionCount > 0 ? `un plan d'action en ${tx.actionCount} étapes` : null].filter(Boolean);
  lines.push(diag.length ? `Ton diagnostic complet : ${diag.join(", ")}` : "Ton diagnostic complet");
  return lines;
}

/**
 * One line under the first purchase button: what the paid listing holds, from the changes this report really has
 * ("Photos retouchées, nouveau titre, description complète et nouvel ordre des photos.").
 */
export function txUnlockSummary(tx: Transformation, studio: boolean): string {
  const has = (k: TxChangeKind) => tx.changes.some((c) => c.kind === k);
  const parts = [
    studio && tx.photosAnalysed > 0 ? "photos retouchées" : null,
    has("title") ? "nouveau titre" : null,
    has("description") ? "description complète" : null,
    has("order") ? "nouvel ordre des photos" : has("cover") ? "nouvelle couverture" : null,
  ].filter((p): p is string => p !== null);
  if (parts.length === 0) return "Tous les éléments de ton annonce, prêts à publier.";
  const text = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}`;
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}, prêts à publier.`;
}

/**
 * The disclaimer stored with older reports reads "GuestMirror est une estimation…": it is the SCORE that is an
 * estimate. Fixed at display time (stored reports are never rewritten).
 */
export function disclaimerText(stored: string): string {
  return stored.replace(/^(GuestMirror) est une estimation/, "Le score $1 est une estimation");
}
