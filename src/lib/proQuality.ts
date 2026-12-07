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
//
// Added after the first beta-tester run on real listings (03/12/2026; synthetic re-creations in
// proQuality.beta1.test.ts, no beta-tester data in the repository):
//  - photo numbers beyond the photos the model received are removed from lists; an item citing
//    only such photos is dropped (or masked); photos named as "not analysed" only with gallery metadata;
//  - in the text to publish: placeholder "contact us for details on …" sentences are removed;
//    equipment only SEEN on a photo is listed "to confirm" (visible is not confirmed); an undeclared
//    level, "au centre" for "proche du centre", a distance moved to another place are flagged;
//  - what a photo whose link to the property is in doubt shows never supports a claim;
//  - announced beds / double rooms above the declared capacity go to "to confirm";
//  - issues saying the text lacks what it gives, guest questions stating "en plein centre" for
//    "proche du centre", and platform functioning stated as a rule are dropped (or masked);
//  - "cosy" / "chaleureux" are an atmosphere, no longer a claim to check.

import { PLATFORM_CRITERIA, type AnalysisPlatform } from "@/lib/platformCriteria";
import { titleCharCount } from "@/lib/titles";
import { titleTarget } from "@/lib/proRules";
import type { AnalysisResult } from "@/lib/types";

export interface ProSources {
  platform: AnalysisPlatform;
  title: string | null;
  description: string | null;
  /** Free-text facts given with the listing (city, type, capacity, price…). */
  facts?: (string | number | null | undefined)[];
  /** Number of photos the model received: the report may only cite photos 1..photoCount. */
  photoCount?: number | null;
  /** Photos published on the listing when known from metadata (link import): only then may photos beyond photoCount be named, as "not analysed". */
  galleryTotal?: number | null;
  /** Declared guest capacity, compared with the beds and double rooms the text announces. */
  guestCapacity?: number | string | null;
}

export interface DescriptionReview {
  /** Words or phrases of the proposed text found nowhere in the owner's text. */
  unverifiedTerms: string[];
  /** Numbers of the proposed text found nowhere in the owner's text. */
  unverifiedNumbers: string[];
  /** How travellers are addressed: "vous"/impersonal is expected. */
  register: "ok" | "tutoiement" | "mixed";
  /** Equipment or features only SEEN on a photo, not declared: visible is not confirmed (absent on older reports). */
  visualOnlyTerms?: string[];
  /** A distance given for a place that the owner's text gives with another value. */
  distanceMismatches?: string[];
}

export interface ProWarning {
  kind: "contradiction" | "doubtful_cover" | "order_mismatch" | "platform_rule" | "photo_ref";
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
  version: 2 | 3;
  droppedTitles: number;
  /** Every title not proposed, with its length and why (audit only): too_long, too_short, symbol, contact, all_caps, forbidden_word, duplicate, unverified. */
  droppedTitleList?: { title: string; length: number; reason?: string }[];
  /** Titles composed by GuestMirror from the owner's own words when fewer than 3 AI titles were usable. */
  fallbackTitles?: string[];
  droppedIssues: number;
  description: DescriptionReview;
  /** True when the automatic checks found nothing to review (never a guarantee of exactness). */
  descriptionReady: boolean;
  /** AI titles stating something absent from the owner's text (not proposed, kept for audit). */
  titleReviews: { title: string; terms: string[]; numbers: string[] }[];
  contradictions: { field: string; element: string; photo: number }[];
  masked: MaskedItem[];
  warnings: ProWarning[];
  /** "Declared" items the owner's text does not support, moved to "to confirm" (the AI's visual guess is never a confirmed fact). */
  movedToConfirm?: string[];
  assertiveAiImageClaims: number;
  /** Photo numbers cited although they were not analysed (removed from lists, or the item dropped / masked). */
  photoRefs?: { removed: number[]; droppedItems: number };
  /** Sentences removed from the proposed description (placeholder "contact us for details on …"). */
  removedSentences?: string[];
  /** Beds / double rooms announced for more travellers than the declared capacity (added to "to confirm"). */
  capacityNote?: string | null;
  /** Guest questions dropped because they state something the owner's text does not (e.g. "en plein centre" for "proche du centre"). */
  droppedQuestions?: number;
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
// Abritel France ("Votre titre ne doit pas contenir", aide.abritel.fr, 01/12/2026): contact details,
// discounts, emojis, capitals only, policies or rules, the word « privé ». The capitals and contact
// rules apply everywhere.
const CONTACT = /(\+?\d[\d .-]{7,}\d)|@|www\.|https?:|\.(fr|com|net)\b/i;
const ABRITEL_FORBIDDEN = /(^|[^a-z])(privee?s?|remise|reduction|promo(tion)?|-\d+ ?%|\d+ ?% de)(?=[^a-z]|$)/;

/** Key used to tell two titles apart: case, accents, punctuation and spacing ignored. */
export function titleKey(t: string): string {
  return fold(t).replace(/[^a-z0-9]+/g, " ").trim();
}

function allCaps(t: string): boolean {
  const letters = t.replace(/[^A-Za-zÀ-ÿ]/g, "");
  return letters.length >= 4 && letters === letters.toUpperCase();
}

/** Why a title cannot be proposed on this platform (null: fine). Never shortens anything. */
export function titleRejection(t: string, platform: AnalysisPlatform): string | null {
  const p = PLATFORM_CRITERIA[platform];
  const n = titleCharCount(t);
  if (n < p.titleMinLength) return "too_short";
  if (n > p.titleMaxLength) return "too_long";
  if (SYMBOL.test(t)) return "symbol";
  if (CONTACT.test(t)) return "contact";
  if (allCaps(t)) return "all_caps";
  if (platform === "abritel" && ABRITEL_FORBIDDEN.test(fold(t))) return "forbidden_word";
  return null;
}

export function filterProTitles(titles: unknown[], platform: AnalysisPlatform, currentTitle?: string | null): { titles: string[]; dropped: number; rejected: { title: string; length: number; reason: string }[] } {
  const seen = new Set<string>(currentTitle ? [titleKey(currentTitle)] : []);
  const out: string[] = [];
  const rejected: { title: string; length: number; reason: string }[] = [];
  for (const raw of titles) {
    if (typeof raw !== "string") continue;
    const t = raw.replace(/\s+/g, " ").trim();
    const why = titleRejection(t, platform);
    if (why) {
      rejected.push({ title: t, length: titleCharCount(t), reason: why });
      continue;
    }
    const key = titleKey(t);
    if (seen.has(key)) {
      rejected.push({ title: t, length: titleCharCount(t), reason: "duplicate" });
      continue;
    }
    seen.add(key);
    out.push(t);
  }
  return { titles: out, dropped: titles.length - out.length, rejected };
}

// ---------------------------------------------------------------------------
// Deterministic fallback titles, built ONLY from what the owner wrote

const TYPES = ["maison de village", "maison de vacances", "maison", "villa", "appartement", "studio", "gite", "chalet", "loft", "duplex", "mas", "bastide", "longere", "chambre d'hotes", "cabane", "roulotte"];
const NUMBER_FR: Record<string, number> = { une: 1, un: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8 };
// [label written in the title, folded pattern that must be in the owner's text]
const FEATURES: [string, RegExp][] = [
  ["piscine privative", /piscine privative/],
  ["piscine", /(^|[^a-z])piscines?([^a-z]|$)/],
  ["vue mer", /vue (sur la |sur )?mer|face a la mer/],
  ["terrasse couverte", /terrasse couverte/],
  ["terrasse", /(^|[^a-z])terrasses?([^a-z]|$)/],
  ["balcon", /(^|[^a-z])balcons?([^a-z]|$)/],
  ["jardin", /(^|[^a-z])jardins?([^a-z]|$)/],
  ["plage à pied", /plage a pied|a deux pas de la plage|plage[^.]{0,40}a pied/],
  ["parking", /(^|[^a-z])parking/],
  ["climatisé", /climatis/],
];

function cap1(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** The words of `source` (original spelling) matching a folded pattern, for the type. */
function originalSpelling(sourceRaw: string, folded: string): string | null {
  const f = fold(sourceRaw);
  const i = f.indexOf(folded);
  return i < 0 ? null : sourceRaw.slice(i, i + folded.length);
}

export function factualTitleCandidates(sources: ProSources): string[] {
  const raw = `${sources.title ?? ""}\n${sources.description ?? ""}`;
  // What the text says the place does NOT have ("ne dispose pas de parking", "sans ascenseur") and
  // "linge de maison" are not features or a type (beta-tester run, 03/12/2026: "Maison avec parking"
  // was built for a studio without parking).
  const f = fold(raw)
    .replace(/linge de maison|maison d'hotes?/g, " ")
    .replace(/parking\s*:\s*(l'etablissement\s+)?(ne dispose|n'a|n'y a|pas|aucun)[^.\n]*/g, " ")
    .replace(/(ne dispose (pas|d'aucun)|n'a pas|pas|sans|aucune?|ni)\s+(de |d'|un |une |du |la |le )?(propre |prive |privee )?(parking|piscine|jardin|terrasse|balcon|ascenseur|climatisation|vue [a-z]+)/g, " ");
  const tf = fold(sources.title ?? "");
  // The type written in the title wins over one met in the description.
  const typeKey = TYPES.find((t) => wordRe(t.replace(/'/g, "'")).test(tf)) ?? TYPES.find((t) => wordRe(t.replace(/'/g, "'")).test(f));
  if (!typeKey) return [];
  const typeLong = cap1((originalSpelling(raw, typeKey) ?? typeKey).toLowerCase());
  const typeShort = cap1(typeLong.split(" ")[0]);
  const types = [...new Set([typeLong, typeShort])];
  const m = f.match(/(^|[^a-z0-9])(\d+|une|un|deux|trois|quatre|cinq|six|sept|huit) chambres?([^a-z]|$)/);
  const bedrooms = m ? (/^\d+$/.test(m[2]) ? Number(m[2]) : NUMBER_FR[m[2]]) : null;
  const rooms = bedrooms && bedrooms > 1 ? `${bedrooms} chambres` : null;
  const feats: string[] = [];
  for (const [label, re] of FEATURES) {
    if (!re.test(f)) continue;
    if (label === "terrasse" && feats.includes("terrasse couverte")) continue;
    if (label === "piscine" && feats.includes("piscine privative")) continue;
    feats.push(label);
  }
  const loc = (sources.title ?? "").match(/ [-–] ([A-ZÀ-Ý][\p{L}' -]{2,40})$/u)?.[1]?.trim() ?? null;
  // "avec …" only before a thing the place has; a location ("plage à pied") goes after a comma.
  // "climatisé" qualifies the type ("Studio climatisé"), it never follows "avec".
  const has = (x: string) => x !== "plage à pied" && x !== "climatisé";
  const out: string[] = [];
  for (const type of types) {
    if (feats.includes("climatisé")) {
      if (loc) out.push(`${type} climatisé - ${loc}`);
      out.push(`${type} climatisé`);
    }
    const [f1, f2, f3] = feats;
    if (rooms && f1) out.push(`${type} ${rooms}, ${f1}`);
    if (rooms && f1 && f2) out.push(`${type} ${rooms}, ${f1}, ${f2}`);
    if (rooms && f1 && has(f1)) out.push(`${type} ${rooms} avec ${f1}`);
    if (f1 && f2 && has(f1) && has(f2)) out.push(`${type} avec ${f1} et ${f2}`);
    if (f1 && has(f1)) out.push(`${type} avec ${f1}`);
    if (f1 && f2) out.push(`${type}, ${f1}, ${f2}`);
    if (rooms && f2) out.push(`${type} ${rooms}, ${f2}`);
    if (f1 && has(f1) && f2 && !has(f2)) out.push(`${type} avec ${f1}, ${f2}`);
    if (rooms && f3) out.push(`${type} ${rooms}, ${f3}`);
    if (loc && f1) out.push(`${type}${has(f1) ? " avec" : ","} ${f1} - ${loc}`);
    if (loc && rooms) out.push(`${type} ${rooms} - ${loc}`);
    if (loc) out.push(`${type} - ${loc}`);
  }
  return out;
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
  // "cosy", "chaleureux": an atmosphere, a legitimate opinion on the photos, not a fact to check
  // (beta-tester run, 03/12/2026: "Duplex cosy avec terrasse" was dropped for "cosy" alone).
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
  // A level the text does not give ("au rez-de-chaussée" for a duplex whose floor is unknown).
  ["rez-de-chaussée", "rez-de-chaussee|rdc|plain-pied", "rez-de-chaussee|rdc|plain-pied", false],
  ["lave-vaisselle", "lave-?vaisselle", null, true],
  ["lave-linge", "lave-?linge|machine a laver", null, true],
  ["sèche-linge", "seche-?linge", null, false],
  ["barbecue", "barbecue|plancha", null, true],
  ["jacuzzi / spa", "jacuzzi|spa|sauna|hammam", null, true],
  ["animaux acceptés", "animaux", null, false],
  ["équipement bébé", "bebe|lit parapluie|chaise haute", null, false],
  ["vélos", "velos?", null, false],
  ["ménage", "menage", "menage|nettoyage", false],
  ["linge fourni", "linge (de lit|de maison|de toilette|fourni)|draps|serviettes", "linge|draps|serviettes", false],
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

// Pure atmosphere or state words: allowed in a title when seen on the photos, never "to confirm" in the
// description review (an opinion, not an equipment). Everything else `visual` is a feature or an equipment.
const AMBIANCE = new Set(["moderne", "vue dégagée", "panoramique", "imprenable", "spacieux"]);

function unverified(proposed: string, src: SourceText): { terms: string[]; numbers: string[]; visualOnly: string[] } {
  const text = fold(proposed);
  const visualOnly: string[] = [];
  const terms = CLAIM_TERMS.filter(([label, pat, srcPat, visual]) => {
    if (!wordRe(`(${pat})`).test(text)) return false;
    const re = wordRe(`(${srcPat ?? pat})`);
    if (re.test(src.text)) return false;
    if (visual && re.test(src.visible)) {
      if (!AMBIANCE.has(label)) visualOnly.push(label);
      return false;
    }
    return true;
  }).map(([label]) => label);
  const centre = centreClaim(text, src.text);
  if (centre && !terms.includes(centre)) terms.push(centre);
  // Minutes ("16h00") and zero are not facts to check.
  const numbers = [...new Set((text.match(/\d+/g) ?? []).map((n) => String(Number(n))).filter((n) => n !== "0" && !src.numbers.has(n)))];
  return { terms, numbers, visualOnly };
}

// ---------------------------------------------------------------------------
// "Proche du centre" is not "au centre"

const CENTRE_RE = /(hyper-?)?centre(-| )?ville|hyper-?centre|centre historique|coeur de (la )?ville|(^|[^a-z-])centre(?![a-z-])/g;
const CENTRE_NOT_PLACE = /^\s*(commercial|aquatique|equestre|hospitalier|sportif|culturel|medical|d'affaires|des congres|de loisirs|d'exposition)/;
const NEAR_BEFORE = /(proche|pres|pas|loin|portes|proximite|cote|minutes?|min|metres?|km|\dm)\s*(du|de la|de l'|des|de|d'|a|au)?\s*(l')?$/;
// "au / en plein / dans le centre", or right after punctuation (", centre de Brive"); not "Brive Exhibition Centre".
const IN_BEFORE = /((^|[\s(])(au|en|en plein|plein|dans le|le|du|l')\s*|(^|[,:(–-])\s*)$/;

/** How a text places the property relative to the town centre: near it, in it, both or not at all. */
export function centreMentions(folded: string): { near: boolean; inside: boolean } {
  let near = false, inside = false;
  for (const m of folded.matchAll(CENTRE_RE)) {
    const start = (m.index ?? 0) + (/^[^a-z]/.test(m[0]) ? 1 : 0); // the separator caught before a bare "centre"
    const before = folded.slice(Math.max(0, start - 40), start);
    if (CENTRE_NOT_PLACE.test(folded.slice(start + m[0].trim().length))) continue;
    if (NEAR_BEFORE.test(before.trimEnd())) near = true;
    else if (IN_BEFORE.test(before)) inside = true;
  }
  return { near, inside };
}

/** A proposal placing the property IN the centre when the owner's text only says NEAR it (or nothing). */
function centreClaim(foldedProposal: string, foldedSource: string): string | null {
  if (!centreMentions(foldedProposal).inside) return null;
  const s = centreMentions(foldedSource);
  if (s.inside) return null;
  return s.near ? "au centre (ton texte dit « proche du centre »)" : "centre-ville";
}

// ---------------------------------------------------------------------------
// Distances: the same place must keep the same distance

const DIST_STOP = new Set(["de", "du", "des", "la", "le", "les", "un", "une", "ces", "lieux", "interet", "est", "sont", "se", "vous", "plus", "proche", "situe", "situee", "trouve", "environ", "attend", "dans", "pour", "avec", "son", "sa", "ses", "au", "aux", "et", "pied"]);
const NUM_UNIT = /(\d+(?:[.,]\d+)?)\s*(kilometres?|km|metres?|m)(?![a-z0-9²])/g;
const meters = (n: string, unit: string) => Math.round(Number(n.replace(",", ".")) * (unit.startsWith("k") ? 1000 : 1));
const fmtDist = (m: number) => (m >= 1000 ? `${String(m / 1000).replace(".", ",")} km` : `${m} m`);

function placeKey(name: string): string | null {
  return name.split(/[\s'’-]+/).map((t) => t.replace(/[^a-z0-9]/g, "")).find((t) => t.length >= 3 && !DIST_STOP.has(t) && !/^\d/.test(t)) ?? null;
}

/** Place -> distances (metres) stated by a text: "à 2,2 km du X, du Y et de la Z", "X à 900 m", "à respectivement 2 km et 5 km de : X et Y". */
export function distancePairs(text: string): Map<string, { name: string; values: Set<number> }> {
  const out = new Map<string, { name: string; values: Set<number> }>();
  const add = (name: string, m: number) => {
    const key = placeKey(name.trim());
    if (!key) return;
    const e = out.get(key) ?? { name: name.trim(), values: new Set<number>() };
    e.values.add(m);
    out.set(key, e);
  };
  // Same-length blanks: positions stay those of the original text (names are shown with their accents).
  let f = fold(text).replace(/\([^)]*\)/g, (x) => " ".repeat(x.length));
  // "à respectivement 2,2 km, 2,2 km et 2,4 km de ces lieux d'intérêt : A, B et C."
  f = f.replace(/respectivement ((?:\d+(?:[.,]\d+)?\s*(?:km|m)(?:\s*,\s*|\s+et\s+)?)+)\s*(?:de|du|des|d')?\s*:?\s*(?:ces lieux d'interet\s*:?)?\s*([^.;]+)/g, (_all, nums: string, names: string) => {
    const values = [...nums.matchAll(NUM_UNIT)].map((x) => meters(x[1], x[2]));
    const places = names.split(/\s*,\s*|\s+et\s+/).filter(Boolean);
    if (values.length === places.length) places.forEach((p, i) => add(p, values[i]));
    return " ".repeat(_all.length);
  });
  const nums = [...f.matchAll(NUM_UNIT)];
  nums.forEach((m, i) => {
    const value = meters(m[1], m[2]);
    const start = m.index ?? 0, end = start + m[0].length;
    const nextNum = nums[i + 1]?.index ?? f.length;
    const after = f.slice(end, nextNum).split(/[.;:]/)[0];
    if (/^\s*(du|de la|de l'|des|de|d')/.test(after)) {
      // "à 2,2 km du X, du Y et de la Z, à 2,5 km de …": every part introduced by de / du / des.
      for (const part of after.split(/\s*,\s*|\s+et\s+/)) {
        const p = part.trim();
        if (!/^(du|de la|de l'|des|de|d')/.test(p)) break;
        add(p.replace(/^(du|de la|de l'|des|de|d')\s*/, ""), value);
      }
      return;
    }
    const before = f.slice(0, start);
    if (/\sa\s*$/.test(before)) {
      // "Halles à 900 m, gare à 1,3 km et Stadium à 1,7 km"
      const seg = before.replace(/\s*a\s*$/, "").split(/[,.;:]|\s+et\s+/).pop() ?? "";
      add(seg, value);
    }
  });
  return out;
}

/** Distances of the proposal that contradict the owner's text for the same place. */
export function distanceMismatches(proposed: string, sourceTextRaw: string): string[] {
  const src = distancePairs(sourceTextRaw);
  const out: string[] = [];
  for (const [key, p] of distancePairs(proposed)) {
    const s = src.get(key);
    if (!s) continue;
    // The place as the owner wrote it (fold() keeps the length of the text).
    const at = fold(sourceTextRaw).indexOf(s.name);
    const name = at >= 0 ? sourceTextRaw.slice(at, at + s.name.length) : s.name;
    for (const v of p.values) {
      if (![...s.values].some((x) => Math.abs(x - v) <= 10)) out.push(`${name} : ${fmtDist(v)} (ton texte : ${[...s.values].map(fmtDist).join(" / ")})`);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Capacity: beds and double rooms announced for more travellers than declared

const NUM_WORD: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6 };
export function capacityNote(sources: ProSources): string | null {
  const cap = Number(String(sources.guestCapacity ?? "").match(/\d+/)?.[0] ?? NaN);
  if (!Number.isFinite(cap) || cap <= 0) return null;
  const f = fold(`${sources.title ?? ""}\n${sources.description ?? ""}`);
  let implied = 0;
  const found: string[] = [];
  for (const m of f.matchAll(/(^|[^a-z0-9])(\d+|une?|deux|trois|quatre|cinq|six) (chambres? doubles?|lits? doubles?|lits? (?:queen|king)(?: size)?|lits? simples?|lits? superposes?)(?![a-z])/g)) {
    const n = /^\d+$/.test(m[2]) ? Number(m[2]) : NUM_WORD[m[2]];
    const per = /simple/.test(m[3]) ? 1 : 2;
    implied += n * per;
    found.push(`${m[2]} ${m[3]}`);
  }
  if (implied <= cap) return null;
  return `Le texte annonce ${found.join(", ")} (jusqu'à ${implied} personnes) alors que la capacité indiquée est de ${cap} voyageur${cap > 1 ? "s" : ""} : précise le couchage de chaque pièce ou corrige la capacité.`;
}

const TU = /(^|[^a-zà-ÿ'])(tu|toi|ton|ta|tes|te)(?=[^a-zà-ÿ]|$)|(^|[^a-zà-ÿ])t'[a-zà-ÿ]|-toi\b/i;
const VOUS = /(^|[^a-zà-ÿ])(vous|votre|vos)(?=[^a-zà-ÿ]|$)/i;

export function reviewDescription(proposed: string, sources: ProSources, visible: string[] = []): DescriptionReview {
  const { terms, numbers, visualOnly } = unverified(proposed, sourceText(sources, visible));
  const text = fold(proposed);
  const tu = TU.test(text);
  const vous = VOUS.test(text);
  return {
    unverifiedTerms: terms,
    unverifiedNumbers: numbers,
    register: tu && vous ? "mixed" : tu ? "tutoiement" : "ok",
    visualOnlyTerms: visualOnly,
    distanceMismatches: distanceMismatches(proposed, `${sources.title ?? ""}\n${sources.description ?? ""}`),
  };
}

// ---------------------------------------------------------------------------
// Placeholder sentences in the proposed description

// "Merci de nous contacter pour toute précision sur la surface, les horaires…": a missing
// information turned into a sentence to publish. It belongs in missing_information.
const PLACEHOLDER = /(contacte[rz]?|nous ecrire|ecrivez|n'hesitez pas)[^.!?]{0,80}(precisions?|informations?|renseignements?|questions?)[^.!?]{0,120}(surface|superficie|horaires?|arrivee|depart|equipements?|etage|ascenseur|literie|lits?|couchages?|exterieurs?)/;

/** The proposed description without placeholder sentences, and what was removed. */
export function removePlaceholderSentences(text: string): { text: string; removed: string[] } {
  const removed: string[] = [];
  const paragraphs = text.split("\n").map((para) =>
    sentences(para)
      .filter((s) => {
        if (!PLACEHOLDER.test(fold(s))) return true;
        removed.push(s.trim());
        return false;
      })
      .join(" ")
      .trimEnd(),
  );
  if (removed.length === 0) return { text, removed };
  return { text: paragraphs.join("\n").replace(/\n{3,}/g, "\n\n").trim(), removed };
}

// ---------------------------------------------------------------------------
// "Absent from the text" while the text says it

const ABSENCE_CLAIM = /(ne (mentionne|precise|indique|parle|cite|evoque|dit|donne)|n'(indique|evoque)|n'appara(it|issent))( pas| nulle part| jamais| aucun)|absente?s? (du|de la) (texte|description)|aucune mention/;
const QUALIFIED = /clairement|explicitement|assez|suffisamment|en detail|en debut|des le debut|precisement|pas toujours|seulement|que dans|qu'en|qu'une|corps du texte|exacte?s?|preci(s|se)e?s? /;
const TOPICS: [string, RegExp, RegExp][] = [
  ["surface", /surface|superficie|m2|m²|metres carres/, /\d+\s?(m2|m²)|surface|superficie|metres carres/],
  ["horaires", /horaires?|heure d'arrivee|heures? d'arrivee|check-?in/, /(arrivee|depart|check-?in|check-?out)[^.]{0,40}\d{1,2}\s?(h|:\d\d)/],
  ["ascenseur", /ascenseur/, /ascenseur/],
  ["étage", /etage/, /\d+(e|eme|er) etage|rez-de-chaussee|plain-pied|etage/],
  ["parking", /parking|stationnement|se garer/, /parking|stationnement|se garer|garage/],
  ["wifi", /wi-?fi|internet/, /wi-?fi|internet|fibre|box/],
  ["climatisation", /climatis/, /climatis/],
  ["canapé-lit", /canape-?lit|convertible/, /canape-?lit|convertible/],
  ["linge", /linge|draps|serviettes/, /linge (de lit|de maison|de toilette)|draps|serviettes|linge fourni/],
];

/** An issue saying the text lacks something the owner's text does give (unqualified claims only). */
export function claimsAbsentButPresent(issue: string, sources: ProSources): boolean {
  const f = fold(issue);
  if (!ABSENCE_CLAIM.test(f) || QUALIFIED.test(f)) return false;
  const src = fold(`${sources.title ?? ""}\n${sources.description ?? ""}`);
  const named = TOPICS.filter(([, inIssue]) => inIssue.test(f));
  return named.length > 0 && named.every(([, , inSource]) => inSource.test(src));
}

/** A "missing information" item (noun phrase, no action) whose every topic is in the owner's text. */
function missingButPresent(item: string, sources: ProSources): boolean {
  const f = fold(item);
  // A sentence ("X n'est pas indiqué…") is judged like an issue; only a short noun phrase ("Étage et ascenseur") here.
  if (ABSENCE_CLAIM.test(f) || /\bn'|\bne /.test(f)) return claimsAbsentButPresent(item, sources);
  if (f.length > 80 || /(confirm|verifi|precis|indiquer|ajout|clarif|mettre|reprendre|completer|detaill|harmonis|nombre|capacite)/.test(f)) return false;
  const src = fold(`${sources.title ?? ""}\n${sources.description ?? ""}`);
  const named = TOPICS.filter(([, inIssue]) => inIssue.test(f));
  return named.length > 0 && named.every(([, , inSource]) => inSource.test(src));
}

// ---------------------------------------------------------------------------
// Platform rules stated as facts

// "Booking.com favorise / impose / pénalise…", "l'algorithme de Booking…", "règle Booking.com : …":
// GuestMirror only presents as a platform rule what lib/platformCriteria.ts confirms.
const RULE_CLAIM = /(booking(\.com)?|airbnb|abritel|vrbo)\s+(impose|exige|interdit|penalise|sanctionne|favorise|privilegie|avantage|met en avant|recommande|conseille|limite|oblige|n'autorise|refuse|declasse|classe|mise sur|valorise)|l'algorithme|algorithme (de|d') ?(booking|airbnb|abritel)|regle (officielle )?(de |d')?(booking|airbnb|abritel)(\.com)?\s*:/;
const RULE_HEDGE = /d'apres|selon (l'aide|la page|booking|airbnb|abritel)|a verifier|non confirme|peut-etre|il semble|probablement|verifie dans/;

export function platformRuleClaim(text: string, platform: AnalysisPlatform): boolean {
  const confirmedTitleRule = PLATFORM_CRITERIA[platform].titleRule.kind !== "editorial";
  return sentences(fold(text)).some((s) => RULE_CLAIM.test(s) && !RULE_HEDGE.test(s) && !(confirmedTitleRule && /caracteres?/.test(s)));
}

// ---------------------------------------------------------------------------
// Photo numbers: the report may only cite the photos the model received

const PHOTO_LIST = /((?:photos?|images?)\s+(?:n[°º]\s*)?|n[°º]\s*)(\d{1,2}(?:\s*,\s*(?:n[°º]\s*)?\d{1,2}|\s+(?:et|ou|à|a)\s+(?:n[°º]\s*)?\d{1,2}|\s*-\s*(?:n[°º]\s*)?\d{1,2})*)(?!\d|[.,]\d)(?!\s*(?:km|m\b|min|%|€))/gi;
const NOT_ANALYSED = /non analysee?s?|pas (ete )?analysee?s?|non recue?s?|pas (ete )?recue?s?|pas (ete )?vue?s?|non vue?s?/;

/** `text` without the numbers of photos not analysed; `orphan` when a mention only cited such photos (or a range across them). */
export function cleanPhotoRefs(text: string, max: number, galleryTotal?: number | null): { text: string; removed: number[]; orphan: boolean } {
  const removed: number[] = [];
  let orphan = false;
  const allowedMeta = (n: number, whole: string) => !!galleryTotal && n <= galleryTotal && NOT_ANALYSED.test(fold(whole));
  const out = sentences(text)
    .map((s) =>
      s.replace(PHOTO_LIST, (all, prefix: string, list: string) => {
        const nums = [...list.matchAll(/\d{1,2}/g)].map((x) => Number(x[0]));
        const bad = nums.filter((n) => n < 1 || n > max);
        if (bad.length === 0 || bad.every((n) => allowedMeta(n, s))) return all;
        removed.push(...bad);
        const keep = nums.filter((n) => n >= 1 && n <= max);
        if (/\s(à|a)\s|-/.test(list) || keep.length === 0) {
          orphan = true;
          return all;
        }
        const each = /n[°º]\s*\d+\s*(,|et|ou)\s*n[°º]/i.test(list);
        const fmt = keep.map((n, i) => (each && i > 0 ? `n°${n}` : String(n)));
        return prefix + (fmt.length === 1 ? fmt[0] : `${fmt.slice(0, -1).join(", ")} et ${fmt[fmt.length - 1]}`);
      }),
    )
    .join(" ");
  return { text: removed.length && !orphan ? out : text, removed: [...new Set(removed)], orphan };
}

/** Suggested titles that state something absent from the owner's text (and not seen on the photos). */
export function reviewTitles(titles: string[], sources: ProSources, visible: string[] = []): { title: string; terms: string[]; numbers: string[] }[] {
  const src = sourceText(sources, visible);
  return titles.map((title) => { const { terms, numbers } = unverified(title, src); return { title, terms, numbers }; }).filter((r) => r.terms.length > 0 || r.numbers.length > 0);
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
  // What a photo SHOWS: its strengths, and its weaknesses unless they describe an absence. Never its
  // recommendation ("remplace-la par une photo de la salle de bains" says the bathroom is NOT there).
  const NOT_SHOWN = /(absente?s?|pas visibles?|non visibles?|aucune?|manque|non montree?s?|pas montree?s?|n'appara|non encore|pas encore)/;
  const photos = (result.photo_analysis ?? []).map((p) => ({
    index: p.image_index,
    text: fold([...(p.strengths ?? []), ...(p.weaknesses ?? []).filter((w) => !NOT_SHOWN.test(fold(w)))].join(" ")),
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
const DOUBT = /(authenticit|appartien|appartenance|meme logement|autre (bien|logement)|d'illustration|generee?s?|generique|corresponde? (bien )?(a|au|aux) (ton|ta|tes|ce|cette|la|le)|correspond (bien )?(a|au) (ton|ce|la|le)|vraiment partie du logement|montre(nt)? bien (ce|ton|le) logement|rattachee?s? (a|au) (ce|ton|l')|associee?s? (a|au) (l'appartement|ce logement|ton logement))/;

export function doubtfulPhotos(result: Partial<AnalysisResult>): number[] {
  return (result.photo_analysis ?? [])
    .filter((p) => DOUBT.test(fold([...(p.weaknesses ?? []), p.recommendation ?? ""].join(" "))))
    .map((p) => p.image_index);
}

const quoted = (cs: { element: string }[]) => cs.map((c) => `« ${c.element} »`).join(", ");
// "utilise / mets la photo n°K en couverture / en premier" (not conditional): K, else null.
const COVER_REC = /photo (n°|no |numero |n° )?(\d{1,2})(?![0-9])[^.]{0,90}(en premier|en premiere position|en 1re position|en couverture|comme couverture|comme photo de couverture|en tete)|(en premier|en premiere position|en couverture|comme (photo de )?couverture)[^.]{0,40}photo (n°|no |numero )?(\d{1,2})(?![0-9])/;
export function unconditionalCoverPhoto(text: string): number | null {
  for (const s of sentences(fold(text))) {
    const m = COVER_REC.exec(s);
    if (m && !CONDITIONAL.test(s)) return Number(m[2] ?? m[8]);
  }
  return null;
}

const WHAT = (cs: { element: string; photo: number }[]) =>
  `elle dit que ${quoted(cs)} n'apparai${cs.length > 1 ? "ssent" : "t"} sur aucune photo, alors que la photo n°${cs[0].photo} en montre`;

// ---------------------------------------------------------------------------

/** The B2B report as stored: titles, issues and unreliable recommendations filtered, checks attached. Idempotent. */
export function applyProQuality<T extends Partial<AnalysisResult>>(result: T, sources: ProSources): { result: T & { pro_checks: ProChecks }; checks: ProChecks } {
  // 1. Photo numbers the model could not have seen: removed from lists, items citing only them dropped or masked.
  const refs = cleanPhotoReferences(result, sources);
  const r = refs.result;
  const doubtful = doubtfulPhotos(r);
  // What a photo whose link to the property is in doubt shows never supports a claim (a terrace maybe not part of the flat).
  const visible = visibleForClaims(r.information_sources?.visible ?? [], doubtful);
  const ta = r.title_analysis;
  const current = ta?.current_title ?? sources.title;
  const titles = filterProTitles(ta?.suggested_titles ?? [], sources.platform, current);
  const unverifiedTitles = reviewTitles(titles.titles, sources, visible);
  const aiTitles = titles.titles.filter((t) => !unverifiedTitles.some((x) => x.title === t));
  // Fewer than 3 usable AI titles: complete with titles composed from the owner's own words only.
  const fallbackTitles: string[] = [];
  if (aiTitles.length < 3) {
    const taken = new Set(aiTitles.map(titleKey));
    // Shortest-risk first: candidates within the margin asked to the model (e.g. 35 for Abritel's 40), then the rest.
    const target = titleTarget(PLATFORM_CRITERIA[sources.platform].titleMaxLength);
    const valid = filterProTitles(factualTitleCandidates(sources), sources.platform, current).titles;
    const candidates = [...valid.filter((c) => titleCharCount(c) <= target), ...valid.filter((c) => titleCharCount(c) > target)];
    for (const c of candidates) {
      if (aiTitles.length + fallbackTitles.length >= 3) break;
      if (taken.has(titleKey(c)) || reviewTitles([c], sources).length > 0) continue;
      taken.add(titleKey(c));
      fallbackTitles.push(c);
    }
  }
  const platform = sources.platform;
  const keepIssue = (i: unknown): i is string => typeof i === "string" && !isNonIssue(i) && !claimsAbsentButPresent(i, sources) && !platformRuleClaim(i, platform);
  const titleIssues = (ta?.issues ?? []).filter(keepIssue);
  const da = r.description_analysis;
  const descIssues = (da?.issues ?? []).filter(keepIssue);
  const missing = (da?.missing_information ?? []).filter((m) => typeof m === "string" && !missingButPresent(m, sources));
  const droppedIssues = (ta?.issues?.length ?? 0) - titleIssues.length + (da?.issues?.length ?? 0) - descIssues.length + (da?.missing_information?.length ?? 0) - missing.length;
  const placeholder = removePlaceholderSentences(da?.improved_description ?? "");
  const description = reviewDescription(placeholder.text, sources, visible);

  const contradictions = findContradictions(r);
  const doubtfulCover = (text: string) => {
    const k = unconditionalCoverPhoto(text);
    return k !== null && doubtful.includes(k) ? k : null;
  };
  const DOUBT_REASON = (k: number) => `elle recommande sans condition la photo n°${k} en couverture, alors que son appartenance au logement reste à confirmer`;
  const RULE_REASON = `elle présente comme une règle de ${PLATFORM_CRITERIA[platform].label} un point que GuestMirror n'a pas confirmé`;
  const PHOTO1_REASON = "elle demande de mettre en premier la photo n°1, déjà la première des photos importées";
  const masked: MaskedItem[] = [...refs.masked];
  const warnings: ProWarning[] = [...refs.warnings];
  const contradicted = (field: string) => {
    const cs = contradictions.filter((c) => c.field === field);
    return cs.length ? cs : null;
  };
  const why = (field: string, text: string, coverText: string): string | null => {
    const c = contradicted(field);
    if (c) return WHAT(c);
    const dc = doubtfulCover(coverText);
    if (dc !== null) return DOUBT_REASON(dc);
    if (isRedundantPhoto1First(text)) return PHOTO1_REASON;
    if (platformRuleClaim(text, platform)) return RULE_REASON;
    return null;
  };

  const top = (r.top_priorities ?? []).filter((p, i) => {
    const reason = why(`top_priorities[${i}]`, `${p.title}. ${p.current_issue}. ${p.recommended_change}`, p.recommended_change);
    if (reason) masked.push({ section: "top_priorities", title: p.title, reason, text: `${p.current_issue} ${p.recommended_change}` });
    return !reason;
  }).map((p, i) => ({ ...p, rank: i + 1 }));
  const weaknesses = (r.weaknesses ?? []).filter((w, i) => {
    const reason = why(`weaknesses[${i}]`, `${w.explanation}. ${w.recommendation}`, w.recommendation);
    if (reason) masked.push({ section: "weaknesses", title: w.title, reason, text: `${w.explanation} ${w.recommendation}` });
    return !reason;
  });
  const actions = (r.action_plan ?? []).filter((a, i) => {
    const reason = why(`action_plan[${i}]`, a, a);
    if (reason) masked.push({ section: "action_plan", title: a.length > 90 ? `${a.slice(0, 87)}…` : a, reason, text: a });
    return !reason;
  });
  for (const field of ["summary", "first_hesitation"] as const) {
    const c = contradicted(field);
    const label = field === "summary" ? "Le résumé" : "La première impression";
    if (c) warnings.push({ kind: "contradiction", target: field, message: `${label} dit que ${quoted(c)} n'apparai${c.length > 1 ? "ssent" : "t"} pas sur les photos, alors que la photo n°${c[0].photo} en montre : à lire avec prudence.` });
    if (platformRuleClaim(r[field] ?? "", platform)) warnings.push({ kind: "platform_rule", target: field, message: `${label} présente comme une règle de ${PLATFORM_CRITERIA[platform].label} un point que GuestMirror n'a pas confirmé : à vérifier.` });
  }
  const cover = r.recommended_photo_order?.[0];
  // The advice that stays must agree with the proposed order.
  for (const text of [...top.map((p) => p.recommended_change), ...actions]) {
    const k = unconditionalCoverPhoto(text);
    if (k !== null && cover !== undefined && k !== cover && !warnings.some((w) => w.kind === "order_mismatch")) {
      warnings.push({ kind: "order_mismatch", target: "photo_order", message: `Une recommandation propose la photo n°${k} en couverture, alors que l'ordre recommandé commence par la photo n°${cover} : choisis l'une des deux après vérification.` });
    }
  }
  if (cover !== undefined && doubtful.includes(cover)) {
    warnings.push({ kind: "doubtful_cover", target: "photo_order", message: `L'ordre proposé place la photo n°${cover} en couverture, mais l'analyse doute qu'elle montre bien ce logement : ne l'utilise en couverture qu'après l'avoir vérifiée.` });
  }

  // Guest questions stating what the text does not ("en plein centre" for "proche du centre").
  const srcFolded = fold(`${sources.title ?? ""}\n${sources.description ?? ""}`);
  const questions = r.guest_questions ? r.guest_questions.filter((q) => typeof q === "string" && !centreClaim(fold(q), srcFolded)) : undefined;
  const droppedQuestions = (r.guest_questions?.length ?? 0) - (questions?.length ?? 0);

  const capacity = capacityNote(sources);
  const src = r.information_sources;
  const movedToConfirm = src ? src.declared.filter((d) => reviewTitles([d], sources).length > 0) : [];
  const informationSources = src
    ? {
        ...src,
        declared: src.declared.filter((d) => !movedToConfirm.includes(d)),
        to_confirm: [...src.to_confirm, ...movedToConfirm, ...(capacity && !src.to_confirm.includes(capacity) ? [capacity] : [])],
      }
    : undefined;

  const checks: ProChecks = {
    version: 3,
    droppedTitles: titles.dropped + unverifiedTitles.length,
    droppedTitleList: [...titles.rejected, ...unverifiedTitles.map((x) => ({ title: x.title, length: titleCharCount(x.title), reason: "unverified" }))],
    fallbackTitles,
    droppedIssues,
    description,
    descriptionReady:
      description.unverifiedTerms.length === 0 &&
      description.unverifiedNumbers.length === 0 &&
      description.register === "ok" &&
      (description.visualOnlyTerms ?? []).length === 0 &&
      (description.distanceMismatches ?? []).length === 0,
    titleReviews: unverifiedTitles,
    contradictions,
    masked,
    warnings,
    assertiveAiImageClaims: countAssertiveAiImageClaims(r),
    movedToConfirm,
    photoRefs: { removed: refs.removed, droppedItems: refs.droppedItems },
    removedSentences: placeholder.removed,
    capacityNote: capacity,
    droppedQuestions,
  };
  const out = {
    ...r,
    ...(ta ? { title_analysis: { ...ta, issues: titleIssues, suggested_titles: [...aiTitles, ...fallbackTitles] } } : {}),
    ...(da ? { description_analysis: { ...da, issues: descIssues, missing_information: missing, improved_description: placeholder.text } } : {}),
    ...(r.top_priorities ? { top_priorities: top } : {}),
    ...(r.weaknesses ? { weaknesses } : {}),
    ...(r.action_plan ? { action_plan: actions } : {}),
    ...(questions ? { guest_questions: questions } : {}),
    ...(informationSources ? { information_sources: informationSources } : {}),
    pro_checks: checks,
  };
  return { result: out as T & { pro_checks: ProChecks }, checks };
}

/** "Visible" items usable as evidence: not those citing only photos whose link to the property is in doubt. */
function visibleForClaims(visible: string[], doubtful: number[]): string[] {
  if (doubtful.length === 0) return visible;
  return visible.filter((v) => {
    const ns = [...v.matchAll(/n[°º]\s*(\d{1,2})|photos?\s+(\d{1,2})/gi)].map((m) => Number(m[1] ?? m[2]));
    return ns.length === 0 || ns.some((n) => !doubtful.includes(n));
  });
}

/** Every text of the report cleaned of photo numbers beyond the photos the model received. */
function cleanPhotoReferences<T extends Partial<AnalysisResult>>(result: T, sources: ProSources): { result: T; masked: MaskedItem[]; warnings: ProWarning[]; removed: number[]; droppedItems: number } {
  const max = sources.photoCount ?? (result.photo_analysis?.length || 0);
  if (!max) return { result, masked: [], warnings: [], removed: [], droppedItems: 0 };
  const removed = new Set<number>();
  let droppedItems = 0;
  const masked: MaskedItem[] = [];
  const warnings: ProWarning[] = [];
  const c = (t: string | null | undefined) => {
    const x = cleanPhotoRefs(t ?? "", max, sources.galleryTotal);
    x.removed.forEach((n) => removed.add(n));
    return x;
  };
  const list = (xs: string[] | undefined) =>
    xs?.flatMap((s) => {
      if (typeof s !== "string") return [];
      const x = c(s);
      if (x.orphan) {
        droppedItems++;
        return [];
      }
      return [x.text];
    });
  const REASON = (ns: number[]) => `elle cite la photo n°${ns.join(", ")}, qui ne fait pas partie des ${max} photos analysées`;
  /** All fields cleaned, or null when one of them only cites photos not analysed. */
  const obj = <O extends object>(o: O, keys: (keyof O)[]): { o: O; bad: number[] } | null => {
    const out = { ...o };
    const bad: number[] = [];
    for (const k of keys) {
      if (typeof o[k] !== "string") continue;
      const x = c(o[k] as string);
      if (x.orphan) return null;
      bad.push(...x.removed);
      (out as Record<keyof O, unknown>)[k] = x.text;
    }
    return { o: out, bad };
  };
  const r: Record<string, unknown> = { ...result };
  if (result.strengths) r.strengths = result.strengths.flatMap((s) => obj(s, ["title", "explanation"])?.o ?? (droppedItems++, []));
  if (result.weaknesses) {
    r.weaknesses = result.weaknesses.flatMap((w) => {
      const x = obj(w, ["title", "explanation", "recommendation"]);
      if (x) return [x.o];
      masked.push({ section: "weaknesses", title: w.title, reason: REASON(c(`${w.title} ${w.explanation} ${w.recommendation}`).removed), text: `${w.explanation} ${w.recommendation}` });
      return [];
    });
  }
  if (result.top_priorities) {
    r.top_priorities = result.top_priorities.flatMap((p) => {
      const x = obj(p, ["title", "current_issue", "recommended_change", "expected_benefit"]);
      if (x) return [x.o];
      masked.push({ section: "top_priorities", title: p.title, reason: REASON(c(`${p.title} ${p.current_issue} ${p.recommended_change}`).removed), text: `${p.current_issue} ${p.recommended_change}` });
      return [];
    });
  }
  if (result.action_plan) {
    r.action_plan = result.action_plan.flatMap((a) => {
      const x = c(a);
      if (!x.orphan) return [x.text];
      masked.push({ section: "action_plan", title: a.length > 90 ? `${a.slice(0, 87)}…` : a, reason: REASON(x.removed), text: a });
      return [];
    });
  }
  if (result.photo_analysis) {
    r.photo_analysis = result.photo_analysis
      .filter((p) => (p.image_index >= 1 && p.image_index <= max) || (removed.add(p.image_index), droppedItems++, false))
      .map((p) => ({ ...p, strengths: list(p.strengths) ?? [], weaknesses: list(p.weaknesses) ?? [], recommendation: c(p.recommendation).text }));
  }
  if (result.recommended_photo_order) r.recommended_photo_order = result.recommended_photo_order.filter((n) => n >= 1 && n <= max);
  if (result.description_analysis) r.description_analysis = { ...result.description_analysis, issues: list(result.description_analysis.issues) ?? [], missing_information: list(result.description_analysis.missing_information) ?? [] };
  if (result.title_analysis) r.title_analysis = { ...result.title_analysis, issues: list(result.title_analysis.issues) ?? [] };
  if (result.guest_questions) r.guest_questions = list(result.guest_questions);
  if (result.information_sources) {
    const s = result.information_sources;
    r.information_sources = { ...s, declared: list(s.declared) ?? [], visible: list(s.visible) ?? [], to_confirm: list(s.to_confirm) ?? [] };
  }
  for (const field of ["summary", "first_hesitation"] as const) {
    if (typeof result[field] !== "string") continue;
    const x = c(result[field]);
    if (x.orphan) warnings.push({ kind: "photo_ref", target: field, message: `${field === "summary" ? "Le résumé" : "La première impression"} cite une photo qui ne fait pas partie des ${max} photos analysées : à lire avec prudence.` });
    else r[field] = x.text;
  }
  return { result: r as T, masked, warnings, removed: [...removed].sort((a, b) => a - b), droppedItems };
}
