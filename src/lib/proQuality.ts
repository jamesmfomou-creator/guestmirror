// Deterministic quality backstop of a B2B (Conciergerie) report, applied
// after the AI answer (fresh or kept on the batch item) and before the
// report is stored. Pure functions, unit-tested on the three real staging
// reports of 2026-12-01 (lib/__fixtures__/staging-2026-12-01/).
//
// It only REMOVES what the rules forbid or FLAGS what must be checked; it
// never writes a word of the report:
//  - suggested titles out of the platform's bounds are dropped, never cut;
//    titles stating something absent from the owner's text are flagged;
//  - "issues" that are not problems (compliant points, "rien à signaler",
//    the Booking.com name-rules caveat now shown by the page) are dropped;
//  - the proposed description is checked against the owner's own text
//    (synonyms and numbers written in words accepted, visible facts listed
//    by the AI accepted for visual features): terms and numbers it adds, "tu"
//    addressed to travellers, a mix of "tu" and "vous". Passing these checks
//    never means "exact": the page says a human review is still needed;
//  - a priority, weakness or action that says an element is absent from the
//    photos while the photo analysis describes it, or that asks to put photo
//    n°1 first (already first among the imported photos), is MASKED and
//    listed with its reason; the same contradiction in the summary or the
//    first impression (which cannot be removed) gets a visible warning, as
//    does a cover proposed for a photo whose link to the property is in doubt;
//  - assertive claims that a photo is generated are counted (logs, events).

import { PLATFORM_CRITERIA, type AnalysisPlatform } from "@/lib/platformCriteria";
import { titleCharCount } from "@/lib/titles";
import type { AnalysisResult } from "@/lib/types";

export interface ProSources {
  platform: AnalysisPlatform;
  title: string | null;
  description: string | null;
  /** Free-text facts given with the listing (city, type, capacity, price…). */
  facts?: (string | number | null | undefined)[];
}

export interface DescriptionReview {
  /** Words or phrases of the proposed text found nowhere in the owner's text. */
  unverifiedTerms: string[];
  /** Numbers of the proposed text found nowhere in the owner's text. */
  unverifiedNumbers: string[];
  /** How travellers are addressed: "vous"/impersonal is expected. */
  register: "ok" | "tutoiement" | "mixed";
}

export interface ProWarning {
  kind: "contradiction" | "doubtful_cover";
  /** Where it applies: "summary", "first_hesitation", "photo_order". */
  target: string;
  message: string;
}

export interface MaskedItem {
  /** "top_priorities", "weaknesses" or "action_plan". */
  section: string;
  title: string;
  reason: string;
  /** The whole masked text, kept for review (the report no longer shows it as advice). */
  text?: string;
}

export interface ProChecks {
  version: 2;
  droppedTitles: number;
  /** The titles dropped for being out of bounds, with their length (diagnosis only). */
  droppedTitleList?: { title: string; length: number }[];
  droppedIssues: number;
  description: DescriptionReview;
  /** True when the automatic checks found nothing to review (never a guarantee of exactness). */
  descriptionReady: boolean;
  /** Suggested titles kept but stating something absent from the owner's text. */
  titleReviews: { title: string; terms: string[]; numbers: string[] }[];
  contradictions: { field: string; element: string; photo: number }[];
  masked: MaskedItem[];
  warnings: ProWarning[];
  assertiveAiImageClaims: number;
}

// ---------------------------------------------------------------------------
// Text helpers

/** Lower case, no accents, typographic apostrophes folded: comparison only. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’`]/g, "'").toLowerCase();
}

const LETTER = "a-z0-9à-ÿ";
const wordRe = (stem: string, prefix = false) => new RegExp(`(^|[^${LETTER}])${stem}${prefix ? "" : `(?=[^${LETTER}]|$)`}`, "i");

// ---------------------------------------------------------------------------
// Titles

const SYMBOL = /\p{Extended_Pictographic}|[★☆♥❤✓✔•@*"«»]/u;

export function filterProTitles(titles: unknown[], platform: AnalysisPlatform, currentTitle?: string | null): { titles: string[]; dropped: number } {
  const p = PLATFORM_CRITERIA[platform];
  const seen = new Set<string>(currentTitle ? [fold(currentTitle.trim())] : []);
  const out: string[] = [];
  for (const raw of titles) {
    if (typeof raw !== "string") continue;
    const t = raw.replace(/\s+/g, " ").trim();
    const n = titleCharCount(t);
    if (n < p.titleMinLength || n > p.titleMaxLength || SYMBOL.test(t)) continue;
    const key = fold(t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return { titles: out, dropped: titles.length - out.length };
}

// ---------------------------------------------------------------------------
// Issues that are not problems

// Always dropped: the platform caveat the page now shows itself.
const PLATFORM_CAVEAT = /applique ses propres r[eè]gles|n'est pas garanti|ne sera pas forc[ée]ment accept|se v[ée]rifie dans l'extranet/i;
// A statement of compliance or of nothing to report...
const NOT_A_PROBLEM = /rien [àa] signaler|\bconformes?\b|\brespecte(nt)? (bien )?(la|les|ses) (r[eè]gles?|limites?|bornes?|consignes?)|aucune? (coordonn[ée]es?|information de contact|lien externe)/i;
// ...unless the same item also criticises something.
const CRITICISM = /\b(mais|cependant|toutefois|pourtant|manque|manquent|absente?s?|trop|insuffisant|pourrait|gagnerait|m[ée]riterait|devrait|[àa] (am[ée]liorer|revoir|corriger|pr[ée]ciser))\b|\bne\s+\S+\s+pas\b|\bn'\S+\s+pas\b/i;

export function isNonIssue(text: string): boolean {
  if (PLATFORM_CAVEAT.test(text)) return true;
  return NOT_A_PROBLEM.test(text) && !CRITICISM.test(text.replace(NOT_A_PROBLEM, ""));
}

// ---------------------------------------------------------------------------
// Proposed description and titles, checked against the owner's text

// A claim the proposal may only make when the owner's text says it -- in its
// own words or a synonym (`source`). `visual`: may also come from what the
// AI listed as VISIBLE on the photos (information_sources.visible), since
// the pro rules allow visible facts. [label, proposed pattern, source pattern, visual]
type Claim = [string, string, string | null, boolean];
const CLAIM_TERMS: Claim[] = [
  ["moderne", "modernes?", "modernes?|contemporain[a-z]*", true],
  ["neuf / neuve", "neu(f|ve|fs|ves)", "neu(f|ve|fs|ves)|refait[a-z]*", false],
  ["rénové", "renov[a-z]*", "renov[a-z]*|refait[a-z]*", false],
  ["entièrement", "entierement", "entierement|totalement|integralement", false],
  ["refait à neuf", "refait[a-z]*", "refait[a-z]*|renov[a-z]*", false],
  ["vue dégagée", "degage[a-z]*", "degage[a-z]*|vue (imprenable|panoramique)", true],
  ["panoramique", "panoramique", "panoramique|imprenable", true],
  ["imprenable", "imprenable", "imprenable|panoramique", true],
  ["lever du soleil", "lever (du|de) soleil", null, false],
  ["coucher du soleil", "coucher (du|de) soleil", null, false],
  ["calme", "calmes?", "calmes?|tranquill[a-z]*|paisible|silenci[a-z]*", false],
  ["silencieux", "silenci[a-z]*", "silenci[a-z]*|calmes?|tranquill[a-z]*", false],
  ["confortable", "confortables?", "confort[a-z]*", false],
  ["spacieux", "spacieu[a-z]*", "spacieu[a-z]*|grande?s?|vaste|genereu[a-z]*", true],
  ["cosy", "cos(y|i)", "cos(y|i)|chaleureu[a-z]*|douillet[a-z]*", true],
  ["chaleureux", "chaleureu[a-z]*", "chaleureu[a-z]*|cos(y|i)|douillet[a-z]*", true],
  ["haut de gamme", "haut de gamme", "haut de gamme|luxe|luxueu[a-z]*|standing", false],
  ["luxe", "luxe|luxueu[a-z]*", "luxe|luxueu[a-z]*|haut de gamme|standing", false],
  ["standing", "standing", "standing|haut de gamme|luxe", false],
  ["climatisation", "clim[a-z]*", "clim[a-z]*|air conditionne", false],
  ["wifi", "wi-?fi|internet|fibre", "wi-?fi|internet|fibre|connexion", false],
  ["télévision", "television|tele|tv|netflix", "television|tele|tv|netflix|ecran", false],
  ["piscine", "piscines?", null, true],
  ["jardin", "jardins?", null, true],
  ["balcon", "balcons?", null, true],
  ["terrasse", "terrasses?", null, true],
  ["parking", "parkings?|stationnement|garage", "parkings?|stationnement|garage|se garer", false],
  ["ascenseur", "ascenseurs?", null, false],
  ["lave-vaisselle", "lave-?vaisselle", null, false],
  ["lave-linge", "lave-?linge|machine a laver", null, false],
  ["sèche-linge", "seche-?linge", null, false],
  ["barbecue", "barbecue|plancha", null, true],
  ["jacuzzi / spa", "jacuzzi|spa|sauna|hammam", null, true],
  ["animaux acceptés", "animaux", null, false],
  ["équipement bébé", "bebe|lit parapluie|chaise haute", null, false],
  ["vélos", "velos?", null, false],
  ["ménage", "menage", "menage|nettoyage", false],
  ["linge fourni", "linge", "linge|draps|serviettes", false],
  ["vue mer", "vue (sur la |sur )?mer", "vue (sur la |sur )?mer|face a la mer|vue sur l'ocean", true],
  ["plage", "plages?", null, false],
  ["centre-ville", "centre(-| )ville", "centre(-| )ville|hyper-?centre|coeur de (la )?ville", false],
  ["commerces", "commerces?", "commerces?|boulangerie|marche|magasins?|boutiques?|superette|supermarche", false],
  ["gare / transports", "gare|metro|tram|bus|navette", "gare|metro|tram|bus|navette|train|transports?", false],
];

// Numbers the owner wrote in words count too ("deux personnes" -> "2 personnes").
const NUMBER_WORDS: Record<string, string> = {
  un: "1", une: "1", premier: "1", premiere: "1", deux: "2", second: "2", seconde: "2", deuxieme: "2", trois: "3", troisieme: "3",
  quatre: "4", quatrieme: "4", cinq: "5", cinquieme: "5", six: "6", sept: "7", huit: "8", neuf: "9", dix: "10", douze: "12",
  quinze: "15", vingt: "20", trente: "30", quarante: "40", cinquante: "50", cent: "100",
};

interface SourceText {
  text: string;
  visible: string;
  numbers: Set<string>;
}

function sourceText(sources: ProSources, visible: string[] = []): SourceText {
  const text = fold([sources.title ?? "", sources.description ?? "", ...(sources.facts ?? []).map((f) => (f == null ? "" : String(f)))].join(" \n "));
  const numbers = new Set((text.match(/\d+/g) ?? []).map((n) => String(Number(n))));
  for (const w of text.split(/[^a-z]+/)) if (NUMBER_WORDS[w]) numbers.add(NUMBER_WORDS[w]);
  return { text, visible: fold(visible.join(" \n ")), numbers };
}

function unverified(proposed: string, src: SourceText): { terms: string[]; numbers: string[] } {
  const text = fold(proposed);
  const terms = CLAIM_TERMS.filter(([, pat, srcPat, visual]) => {
    if (!wordRe(`(${pat})`).test(text)) return false;
    const re = wordRe(`(${srcPat ?? pat})`);
    return !re.test(src.text) && !(visual && re.test(src.visible));
  }).map(([label]) => label);
  // Minutes ("16h00") and zero are not facts to check.
  const numbers = [...new Set((text.match(/\d+/g) ?? []).map((n) => String(Number(n))).filter((n) => n !== "0" && !src.numbers.has(n)))];
  return { terms, numbers };
}

const TU = /(^|[^a-zà-ÿ'])(tu|toi|ton|ta|tes|te)(?=[^a-zà-ÿ]|$)|(^|[^a-zà-ÿ])t'[a-zà-ÿ]|-toi\b/i;
const VOUS = /(^|[^a-zà-ÿ])(vous|votre|vos)(?=[^a-zà-ÿ]|$)/i;

export function reviewDescription(proposed: string, sources: ProSources, visible: string[] = []): DescriptionReview {
  const { terms, numbers } = unverified(proposed, sourceText(sources, visible));
  const text = fold(proposed);
  const tu = TU.test(text);
  const vous = VOUS.test(text);
  return { unverifiedTerms: terms, unverifiedNumbers: numbers, register: tu && vous ? "mixed" : tu ? "tutoiement" : "ok" };
}

/** Suggested titles that state something absent from the owner's text (and not seen on the photos). */
export function reviewTitles(titles: string[], sources: ProSources, visible: string[] = []): { title: string; terms: string[]; numbers: string[] }[] {
  const src = sourceText(sources, visible);
  return titles.map((title) => ({ title, ...unverified(title, src) })).filter((r) => r.terms.length > 0 || r.numbers.length > 0);
}

// ---------------------------------------------------------------------------
// Contradictions with the photo analysis, assertive "generated image" claims

const ELEMENTS: [string, string][] = [
  ["terrasse", "terrasses?"],
  ["pergola", "pergolas?"],
  ["balcon", "balcons?"],
  ["piscine", "piscines?"],
  ["jardin", "jardins?"],
  ["chambre", "chambres?"],
  ["cuisine", "cuisines?|kitchenette"],
  ["salon", "salons?|sejour"],
  ["salle d'eau", "salles? (de bains?|d'eau|de douche)"],
  ["façade", "facade"],
  ["escalier", "escaliers?"],
  ["table", "table"],
];
const QUALIFIER = /(avec |aux |a deux |dans son ensemble|d'ensemble|en entier|entiere?|complete?|principale|secondaire|autres?\b|deuxieme|troisieme|seconde|lits? simples?|lits? doubles?|toutes? les|chaque|elle-meme|lui-meme)/;
// "n'apparaît qu'en photo n°2" / "ne montre que" say where it IS: not an absence.
const ABSENT = /n'appara(i|î)(t|ssent)(?!\s+qu)|ne (montre|montrent|voit|vois|figure|figurent)(?!\s+qu)|aucune? (des )?(\d+ )?(photos?|images?)|absente?s? des (photos|images)|pas visibles?|\bni\b[^.]{0,60}\bni\b/;

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/);
}

export function findContradictions(result: Partial<AnalysisResult>): { field: string; element: string; photo: number }[] {
  const photos = (result.photo_analysis ?? []).map((p) => ({
    index: p.image_index,
    text: fold([...(p.strengths ?? []), ...(p.weaknesses ?? []), p.recommendation ?? ""].join(" ")),
  }));
  const fields: [string, string][] = [
    ["summary", result.summary ?? ""],
    ["first_hesitation", result.first_hesitation ?? ""],
    ...(result.top_priorities ?? []).map((p, i): [string, string] => [`top_priorities[${i}]`, `${p.title}. ${p.current_issue}`]),
    ...(result.weaknesses ?? []).map((w, i): [string, string] => [`weaknesses[${i}]`, `${w.title}. ${w.explanation}`]),
    ...(result.action_plan ?? []).map((a, i): [string, string] => [`action_plan[${i}]`, a]),
  ];
  const out: { field: string; element: string; photo: number }[] = [];
  for (const [field, text] of fields) {
    for (const s of sentences(fold(text))) {
      if (!ABSENT.test(s)) continue;
      for (const [element, pat] of ELEMENTS) {
        const re = wordRe(`(${pat})`);
        if (!re.test(s)) continue;
        // "la chambre avec deux lits simples", "le séjour dans son ensemble": a precise
        // room or view that may well be missing even if another one is shown.
        if (new RegExp(`(${pat})[^.]{0,30}${QUALIFIER.source}`).test(s)) continue;
        const shown = photos.find((p) => re.test(p.text));
        if (shown && !out.some((o) => o.field === field && o.element === element)) out.push({ field, element, photo: shown.index });
      }
    }
  }
  return out;
}

const AI_IMAGE = /(^|[^a-z])(generee?s?|image generique|d'illustration|creee?s? par (l')?ia|par (l')?ia|rendu (de synthese|3d))(?=[^a-z]|$)/;
const HEDGE = /(sembl|peut|pourrait|parai|possible|verifi|\bsi\b|impression|on dirait|presque|probabl|peut-etre|ressembl|aspect|a l'air|donne l'impression)/;

/** Sentences that call a photo generated / an illustration without any hedge. */
export function assertiveAiImageSentences(texts: (string | null | undefined)[]): string[] {
  return texts.flatMap((t) => sentences(fold(t ?? ""))).filter((s) => AI_IMAGE.test(s) && !HEDGE.test(s) && !s.trim().endsWith("?")); // a question is not a claim
}

export function countAssertiveAiImageClaims(result: Partial<AnalysisResult>): number {
  const texts = [
    result.summary,
    result.first_hesitation,
    ...(result.weaknesses ?? []).flatMap((w) => [w.explanation, w.recommendation]),
    ...(result.top_priorities ?? []).flatMap((p) => [p.current_issue, p.recommended_change]),
    ...(result.photo_analysis ?? []).flatMap((p) => [...(p.weaknesses ?? []), p.recommendation]),
    ...(result.action_plan ?? []),
    ...(result.guest_questions ?? []),
  ];
  return assertiveAiImageSentences(texts).length;
}

// ---------------------------------------------------------------------------
// Photo order: redundant advice, doubtful cover

// "mets la photo n°1 en premier / en couverture": photo n°1 is already the
// first imported photo, and the publication order is unknown -- either
// redundant or a guess. Kept only when conditional ("si elle n'est pas déjà…").
const PHOTO1_FIRST = /photo (n°|no |numero |n° )?1(?![0-9])[^.]{0,90}(en premier|en premiere position|en 1re position|en couverture|comme couverture|en tete)|(en premier|en premiere position|en couverture|comme (photo de )?couverture)[^.]{0,40}photo (n°|no |numero )?1(?![0-9])/;
const CONDITIONAL = /\bsi\b|deja|n'est pas encore|ne l'est pas/;

export function isRedundantPhoto1First(text: string): boolean {
  return sentences(fold(text)).some((s) => PHOTO1_FIRST.test(s) && !CONDITIONAL.test(s));
}

// A photo whose link to the property the analysis itself puts in doubt.
const DOUBT = /(authenticit|appartien|appartenance|meme logement|autre (bien|logement)|d'illustration|generee?s?|generique|corresponde? (bien )?(a|au|aux) (ton|ta|tes|ce|cette|la|le)|correspond (bien )?(a|au) (ton|ce|la|le)|vraiment partie du logement)/;

export function doubtfulPhotos(result: Partial<AnalysisResult>): number[] {
  return (result.photo_analysis ?? [])
    .filter((p) => DOUBT.test(fold([...(p.weaknesses ?? []), p.recommendation ?? ""].join(" "))))
    .map((p) => p.image_index);
}

const quoted = (cs: { element: string }[]) => cs.map((c) => `« ${c.element} »`).join(", ");
const WHAT = (cs: { element: string; photo: number }[]) =>
  `elle dit que ${quoted(cs)} n'apparai${cs.length > 1 ? "ssent" : "t"} sur aucune photo, alors que la photo n°${cs[0].photo} en montre`;

// ---------------------------------------------------------------------------

/** The B2B report as stored: titles, issues and unreliable recommendations filtered, checks attached. Idempotent. */
export function applyProQuality<T extends Partial<AnalysisResult>>(result: T, sources: ProSources): { result: T & { pro_checks: ProChecks }; checks: ProChecks } {
  const visible = result.information_sources?.visible ?? [];
  const ta = result.title_analysis;
  const titles = filterProTitles(ta?.suggested_titles ?? [], sources.platform, ta?.current_title ?? sources.title);
  const titleIssues = (ta?.issues ?? []).filter((i) => typeof i === "string" && !isNonIssue(i));
  const da = result.description_analysis;
  const descIssues = (da?.issues ?? []).filter((i) => typeof i === "string" && !isNonIssue(i));
  const droppedIssues = (ta?.issues?.length ?? 0) - titleIssues.length + (da?.issues?.length ?? 0) - descIssues.length;
  const description = reviewDescription(da?.improved_description ?? "", sources, visible);

  const contradictions = findContradictions(result);
  const masked: MaskedItem[] = [];
  const warnings: ProWarning[] = [];
  const contradicted = (field: string) => {
    const cs = contradictions.filter((c) => c.field === field);
    return cs.length ? cs : null;
  };

  const top = (result.top_priorities ?? []).filter((p, i) => {
    const c = contradicted(`top_priorities[${i}]`);
    const redundant = isRedundantPhoto1First(`${p.title}. ${p.current_issue}. ${p.recommended_change}`);
    if (c || redundant) masked.push({ section: "top_priorities", title: p.title, reason: c ? WHAT(c) : "elle demande de mettre en premier la photo n°1, déjà la première des photos importées", text: `${p.current_issue} ${p.recommended_change}` });
    return !c && !redundant;
  }).map((p, i) => ({ ...p, rank: i + 1 }));
  const weaknesses = (result.weaknesses ?? []).filter((w, i) => {
    const c = contradicted(`weaknesses[${i}]`);
    const redundant = isRedundantPhoto1First(`${w.explanation}. ${w.recommendation}`);
    if (c || redundant) masked.push({ section: "weaknesses", title: w.title, reason: c ? WHAT(c) : "elle demande de mettre en premier la photo n°1, déjà la première des photos importées", text: `${w.explanation} ${w.recommendation}` });
    return !c && !redundant;
  });
  const actions = (result.action_plan ?? []).filter((a, i) => {
    const c = contradicted(`action_plan[${i}]`);
    const redundant = isRedundantPhoto1First(a);
    if (c || redundant) masked.push({ section: "action_plan", title: a.length > 90 ? `${a.slice(0, 87)}…` : a, reason: c ? WHAT(c) : "elle demande de mettre en premier la photo n°1, déjà la première des photos importées", text: a });
    return !c && !redundant;
  });
  for (const field of ["summary", "first_hesitation"]) {
    const c = contradicted(field);
    if (c) warnings.push({ kind: "contradiction", target: field, message: `${field === "summary" ? "Le résumé" : "La première impression"} dit que ${quoted(c)} n'apparai${c.length > 1 ? "ssent" : "t"} pas sur les photos, alors que la photo n°${c[0].photo} en montre : à lire avec prudence.` });
  }
  const doubtful = doubtfulPhotos(result);
  const cover = result.recommended_photo_order?.[0];
  if (cover !== undefined && doubtful.includes(cover)) {
    warnings.push({ kind: "doubtful_cover", target: "photo_order", message: `L'ordre proposé place la photo n°${cover} en couverture, mais l'analyse doute qu'elle montre bien ce logement : ne l'utilise en couverture qu'après l'avoir vérifiée.` });
  }

  const checks: ProChecks = {
    version: 2,
    droppedTitles: titles.dropped,
    droppedTitleList: (ta?.suggested_titles ?? []).filter((t): t is string => typeof t === "string" && !titles.titles.includes(t.replace(/\s+/g, " ").trim())).map((t) => ({ title: t, length: titleCharCount(t) })),
    droppedIssues,
    description,
    descriptionReady: description.unverifiedTerms.length === 0 && description.unverifiedNumbers.length === 0 && description.register === "ok",
    titleReviews: reviewTitles(titles.titles, sources, visible),
    contradictions,
    masked,
    warnings,
    assertiveAiImageClaims: countAssertiveAiImageClaims(result),
  };
  const out = {
    ...result,
    ...(ta ? { title_analysis: { ...ta, issues: titleIssues, suggested_titles: titles.titles } } : {}),
    ...(da ? { description_analysis: { ...da, issues: descIssues } } : {}),
    ...(result.top_priorities ? { top_priorities: top } : {}),
    ...(result.weaknesses ? { weaknesses } : {}),
    ...(result.action_plan ? { action_plan: actions } : {}),
    pro_checks: checks,
  };
  return { result: out as T & { pro_checks: ProChecks }, checks };
}
