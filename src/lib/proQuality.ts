// Deterministic quality backstop of a B2B (Conciergerie) report, applied
// after the AI answer (fresh or kept on the batch item) and before the
// report is stored. Pure functions, unit-tested on the three real staging
// reports of 2026-12-01 (lib/__fixtures__/staging-2026-12-01/).
//
// It only REMOVES what the rules forbid or FLAGS what must be checked; it
// never writes a word of the report:
//  - suggested titles out of the platform's bounds are dropped, never cut;
//  - "issues" that are not problems (compliant points, "rien à signaler",
//    the Booking.com name-rules caveat now shown by the page) are dropped;
//  - the ready-to-publish description is checked against the owner's own
//    text: terms and numbers it adds, "tu" addressed to travellers, a mix of
//    "tu" and "vous". The page then shows it as a draft to review, with
//    those terms, instead of a text ready to publish;
//  - statements that an element is absent from the photos while the photo
//    analysis mentions it, and assertive claims that a photo is generated,
//    are counted (logs, events) for the next real-AI check; they stay in the
//    report: rewriting them would mean writing in the model's place.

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

export interface ProChecks {
  version: 1;
  droppedTitles: number;
  droppedIssues: number;
  description: DescriptionReview;
  /** True when the proposed description can be shown as ready to publish. */
  descriptionReady: boolean;
  contradictions: { field: string; element: string; photo: number }[];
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
// Ready-to-publish description

// Claims that must come from the owner's text (or are simply not checkable).
// [label shown, folded pattern, prefix match]
const CLAIM_TERMS: [string, string, boolean][] = [
  ["moderne", "modernes?", false],
  ["neuf / neuve", "neu(f|ve|fs|ves)", false],
  ["rénové", "renov", true],
  ["entièrement", "entierement", false],
  ["refait à neuf", "refait", true],
  ["vue dégagée", "degage", true],
  ["panoramique", "panoramique", true],
  ["imprenable", "imprenable", true],
  ["lever du soleil", "lever (du|de) soleil", false],
  ["coucher du soleil", "coucher (du|de) soleil", false],
  ["calme", "calmes?", false],
  ["silencieux", "silenci", true],
  ["confortable", "confortables?", false],
  ["spacieux", "spacieu", true],
  ["cosy", "cos(y|i)", false],
  ["chaleureux", "chaleureu", true],
  ["haut de gamme", "haut de gamme", false],
  ["luxe", "luxe|luxueu", true],
  ["standing", "standing", false],
  ["climatisation", "clim", true],
  ["wifi", "wi-?fi|internet|fibre", false],
  ["télévision", "television|tele|tv|netflix", false],
  ["piscine", "piscines?", false],
  ["jardin", "jardins?", false],
  ["balcon", "balcons?", false],
  ["terrasse", "terrasses?", false],
  ["parking", "parkings?|stationnement|garage", false],
  ["ascenseur", "ascenseurs?", false],
  ["lave-vaisselle", "lave-?vaisselle", false],
  ["lave-linge", "lave-?linge|machine a laver", false],
  ["sèche-linge", "seche-?linge", false],
  ["barbecue", "barbecue|plancha", false],
  ["jacuzzi / spa", "jacuzzi|spa|sauna|hammam", false],
  ["animaux acceptés", "animaux", false],
  ["équipement bébé", "bebe|lit parapluie|chaise haute", false],
  ["vélos", "velos?", false],
  ["ménage", "menage", false],
  ["linge fourni", "linge", false],
  ["vue mer", "vue (sur la |sur )?mer", false],
  ["plage", "plages?", false],
  ["centre-ville", "centre(-| )ville", false],
  ["commerces", "commerces?", false],
  ["gare / transports", "gare|metro|tram|bus|navette", false],
];

const TU = /(^|[^a-zà-ÿ'])(tu|toi|ton|ta|tes|te)(?=[^a-zà-ÿ]|$)|(^|[^a-zà-ÿ])t'[a-zà-ÿ]|-toi\b/i;
const VOUS = /(^|[^a-zà-ÿ])(vous|votre|vos)(?=[^a-zà-ÿ]|$)/i;

export function reviewDescription(proposed: string, sources: ProSources): DescriptionReview {
  const source = fold([sources.title ?? "", sources.description ?? "", ...(sources.facts ?? []).map((f) => (f == null ? "" : String(f)))].join(" \n "));
  const text = fold(proposed);
  const unverifiedTerms = CLAIM_TERMS.filter(([, pat, prefix]) => wordRe(`(${pat})`, prefix).test(text) && !wordRe(`(${pat})`, prefix).test(source)).map(([label]) => label);
  const sourceNumbers = new Set(source.match(/\d+/g) ?? []);
  const unverifiedNumbers = [...new Set((text.match(/\d+/g) ?? []).filter((n) => !sourceNumbers.has(n)))];
  const tu = TU.test(text);
  const vous = VOUS.test(text);
  return { unverifiedTerms, unverifiedNumbers, register: tu && vous ? "mixed" : tu ? "tutoiement" : "ok" };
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
  ];
  const out: { field: string; element: string; photo: number }[] = [];
  for (const [field, text] of fields) {
    for (const s of sentences(fold(text))) {
      if (!ABSENT.test(s)) continue;
      for (const [element, pat] of ELEMENTS) {
        const re = wordRe(`(${pat})`);
        if (!re.test(s)) continue;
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

/** The B2B report as stored: titles and issues filtered, checks attached. Idempotent. */
export function applyProQuality<T extends Partial<AnalysisResult>>(result: T, sources: ProSources): { result: T & { pro_checks: ProChecks }; checks: ProChecks } {
  const ta = result.title_analysis;
  const titles = filterProTitles(ta?.suggested_titles ?? [], sources.platform, ta?.current_title ?? sources.title);
  const titleIssues = (ta?.issues ?? []).filter((i) => typeof i === "string" && !isNonIssue(i));
  const da = result.description_analysis;
  const descIssues = (da?.issues ?? []).filter((i) => typeof i === "string" && !isNonIssue(i));
  const droppedIssues = (ta?.issues?.length ?? 0) - titleIssues.length + (da?.issues?.length ?? 0) - descIssues.length;
  const description = reviewDescription(da?.improved_description ?? "", sources);
  const checks: ProChecks = {
    version: 1,
    droppedTitles: titles.dropped,
    droppedIssues,
    description,
    descriptionReady: description.unverifiedTerms.length === 0 && description.unverifiedNumbers.length === 0 && description.register === "ok",
    contradictions: findContradictions(result),
    assertiveAiImageClaims: countAssertiveAiImageClaims(result),
  };
  const out = {
    ...result,
    ...(ta ? { title_analysis: { ...ta, issues: titleIssues, suggested_titles: titles.titles } } : {}),
    ...(da ? { description_analysis: { ...da, issues: descIssues } } : {}),
    pro_checks: checks,
  };
  return { result: out as T & { pro_checks: ProChecks }, checks };
}
