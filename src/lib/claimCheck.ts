// "Nothing invented": a factual claim in a rewritten title or description
// must be backed by what the listing itself says or what its photos show.
//
// Deterministic, no AI call. The evidence is the host's own material only:
// current title, description, listing facts, and the photo analysis (what
// was seen on the photos) -- never the model's own suggestions. A claim
// without evidence is reported by its label; callers drop a title that
// carries one and flag a description that does ("à vérifier").
//
// Subjective words ("cosy", "charmant", "idéal") are not claims. Factual
// ones are: equipment, private bathroom, view, quiet, city centre, surfaces,
// capacity, rooms, distances.

export interface ClaimEvidence {
  /** Host's title, description, city and listing facts, plus photo observations. */
  text: string;
  guests?: number | null;
  bedrooms?: number | null;
  beds?: number | null;
  baths?: number | null;
}

interface Claim {
  label: string;
  /** In the rewritten text. */
  says: RegExp;
  /** In the evidence. */
  backedBy: RegExp;
}

const CLAIMS: Claim[] = [
  { label: "salle de bain privative", says: /\b(sdb|salles? de bains?|salles? d'eau|toilettes?|wc)\s+(privati\w*|priv[ée]e?s?)\b|\bprivati(f|ve)s?\b/i, backedBy: /privati|priv[ée]e?s?\b|attenante|en suite|ensuite|individuel/i },
  { label: "piscine", says: /piscine/i, backedBy: /piscine/i },
  { label: "parking", says: /parking|stationnement|garage|place de parc/i, backedBy: /parking|stationnement|garage|place de parc/i },
  { label: "climatisation", says: /climatis|\bclim\b/i, backedBy: /climatis|\bclim\b/i },
  { label: "jacuzzi / spa", says: /jacuzzi|\bspa\b|bain à remous|sauna|hammam/i, backedBy: /jacuzzi|\bspa\b|bain à remous|sauna|hammam/i },
  { label: "vue mer", says: /vue (sur (la )?)?mer|vue océan/i, backedBy: /vue (sur (la )?)?mer|vue océan|face (à la )?mer/i },
  { label: "vue", says: /\bvue\b/i, backedBy: /\bvue|panoram|donnant sur/i },
  { label: "terrasse", says: /terrasse/i, backedBy: /terrasse/i },
  { label: "balcon", says: /balcon/i, backedBy: /balcon/i },
  { label: "jardin", says: /jardin/i, backedBy: /jardin/i },
  { label: "cheminée", says: /chemin[ée]e/i, backedBy: /chemin[ée]e/i },
  { label: "ascenseur", says: /ascenseur/i, backedBy: /ascenseur/i },
  { label: "lave-vaisselle", says: /lave-vaisselle/i, backedBy: /lave-vaisselle/i },
  { label: "lave-linge", says: /lave-linge|machine à laver/i, backedBy: /lave-linge|machine à laver/i },
  { label: "wifi / fibre", says: /wi-?fi|fibre/i, backedBy: /wi-?fi|fibre|internet/i },
  { label: "calme", says: /\bcalmes?\b|au calme|tranquille/i, backedBy: /calme|tranquill|silencieu|paisible/i },
  { label: "centre-ville", says: /\bcentre\b|hyper-?centre|cœur de|coeur de/i, backedBy: /centre|cœur|coeur/i },
  { label: "plage", says: /plages?\b/i, backedBy: /plage/i },
  { label: "petit-déjeuner", says: /petit[- ]d[ée]jeuner (inclus|offert|compris)/i, backedBy: /petit[- ]d[ée]jeuner (inclus|offert|compris)/i },
  { label: "rénové", says: /r[ée]nov[ée]|refait à neuf|\bneuf\b|neuve/i, backedBy: /r[ée]nov|refait|neuf|neuve/i },
  // An audience the listing never mentions ("idéal pour les familles avec enfants"): stairs, a balcony or a
  // single double bed can make it untrue. "En famille" alone stays (a way of travelling, not a promise).
  { label: "adapté aux enfants", says: /\benfants?\b|\bb[ée]b[ée]s?\b/i, backedBy: /enfant|b[ée]b[ée]|lit parapluie|lit (pour )?b[ée]b[ée]|chaise haute/i },
  { label: "animaux acceptés", says: /animaux (accept|bienvenus|admis)/i, backedBy: /animaux/i },
];

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ");

function numbersNear(text: string, unit: RegExp): number[] {
  const out: number[] = [];
  const re = new RegExp(`(\\d{1,4})\\s*(?:${unit.source})`, "gi");
  for (const m of text.matchAll(re)) out.push(Number(m[1]));
  return out;
}

/** Labels of the factual claims in `text` that the evidence does not back. */
export function unsupportedClaims(text: string, ev: ClaimEvidence): string[] {
  const said = norm(text);
  const known = norm(ev.text);
  const missing: string[] = [];
  for (const c of CLAIMS) if (c.says.test(said) && !c.backedBy.test(known)) missing.push(c.label);
  // Numbers: a surface, a capacity, a count of rooms or a walking time must appear in the evidence or the facts.
  const checks: { label: string; unit: RegExp; fact?: number | null }[] = [
    { label: "surface", unit: /m²|m2|mètres? carrés/ },
    { label: "capacité", unit: /pers\.?|personnes|voyageurs|couchages/, fact: ev.guests },
    { label: "nombre de chambres", unit: /ch\.|chambres?/, fact: ev.bedrooms },
    { label: "nombre de salles de bain", unit: /sdb|salles? de bains?|salles? d'eau/, fact: ev.baths },
    { label: "nombre de lits", unit: /lits?\b/, fact: ev.beds },
    { label: "distance", unit: /min(?:utes?)?\b|km\b|mètres?\b/ },
  ];
  for (const k of checks) {
    const inText = numbersNear(said, k.unit);
    if (!inText.length) continue;
    const backed = new Set(numbersNear(known, k.unit));
    if (k.fact != null) backed.add(k.fact);
    // Number words in the host's text ("dix minutes") count too.
    const words: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, quinze: 15, vingt: 20, trente: 30 };
    for (const [w, v] of Object.entries(words)) if (new RegExp(`\\b${w}\\s*(?:${k.unit.source})`, "i").test(known)) backed.add(v);
    if (inText.some((v) => !backed.has(v)) && !missing.includes(k.label)) missing.push(k.label);
  }
  return missing;
}
