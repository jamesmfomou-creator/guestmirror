// Analysis criteria per platform. Airbnb's are the historical prompt in
// lib/ai.ts, used unchanged (B2C and B2B). Booking.com and Abritel/Vrbo get
// their own grid, appended to a version of that prompt whose Airbnb-specific
// sentences are rewritten for the platform -- never Airbnb's rules
// transposed.
//
// What these grids may say: how a traveller meets the listing on that
// platform (what the page shows, what they compare), and the platform's
// PUBLISHED content rules. What they never say: anything about ranking,
// search visibility or an algorithm, which no one outside the platform
// knows. Published rules used, checked 30/11/2026:
//  - Abritel/Vrbo help centre ("What are the listing guidelines"): headline
//    20 to 80 characters, description 400 to 10,000 characters, listing
//    must portray the rental accurately; photos rejected with watermarks,
//    logos or borders, landscape orientation expected (Vrbo / Expedia
//    partner guides). Vrbo lists entire homes only.
//  - Booking.com Partner Help ("Understanding photo requirements"): show the
//    property's most relevant features to set accurate expectations, avoid
//    grainy, blurry or over-processed images, show inside and outside.
//    The property name is subject to Booking.com's rules (special
//    characters and emojis removed, some words refused) and is not a free
//    marketing headline; contact details are not allowed in the content.

export type AnalysisPlatform = "airbnb" | "booking" | "abritel";

export interface PlatformCriteria {
  id: AnalysisPlatform;
  /** As written in the report ("Airbnb", "Booking.com", "Abritel"). */
  label: string;
  /** Hard limit applied to suggested titles (schema + sanitizer + display). */
  titleMaxLength: number;
}

export const PLATFORM_CRITERIA: Record<AnalysisPlatform, PlatformCriteria> = {
  airbnb: { id: "airbnb", label: "Airbnb", titleMaxLength: 50 },
  // No published length for a Booking.com property name: 60 keeps the
  // suggestions readable in a results list; this is our own cap.
  booking: { id: "booking", label: "Booking.com", titleMaxLength: 60 },
  abritel: { id: "abritel", label: "Abritel", titleMaxLength: 80 },
};

/** The criteria grid of a B2B platform id (Vrbo = Abritel's grid), or null. */
export function analysisPlatformFor(platform: string | null | undefined): AnalysisPlatform | null {
  if (platform === "airbnb" || platform === "unknown") return "airbnb";
  if (platform === "booking") return "booking";
  if (platform === "abritel" || platform === "vrbo") return "abritel";
  return null;
}

/** The platform stored on a report (absent = Airbnb, every B2C report). */
export function reportPlatform(stored: unknown): PlatformCriteria {
  return stored === "booking" || stored === "abritel" ? PLATFORM_CRITERIA[stored] : PLATFORM_CRITERIA.airbnb;
}

/**
 * Airbnb-specific sentences of the historical prompt, and what they become
 * for another platform. Each "from" must exist verbatim in the prompt
 * (checked by platformSystemPrompt and its test), so a prompt edit can never
 * silently leave an Airbnb rule in a Booking.com analysis.
 */
export function promptRewrites(p: PlatformCriteria): { from: string; to: string }[] {
  return [
    { from: "(type Airbnb)", to: `(publiée ici sur ${p.label})` },
    {
      from: "de classement dans les résultats de recherche, ou de connaissance de l'algorithme secret d'Airbnb.",
      to: `de classement dans les résultats de recherche, ou de connaissance de l'algorithme de ${p.label}.`,
    },
    { from: "à n'importe quelle autre annonce Airbnb.", to: `à n'importe quelle autre annonce ${p.label}.` },
    {
      from: "tu n'es pas un outil de SEO Airbnb, ni un expert de l'algorithme de recherche, ni un revenue manager. Ne mentionne JAMAIS le ranking Airbnb,",
      to: `tu n'es pas un outil de référencement ${p.label}, ni un expert de l'algorithme de recherche, ni un revenue manager. Ne mentionne JAMAIS le classement ${p.label}, un programme de visibilité ou de fidélité de la plateforme,`,
    },
  ];
}

/** The last instruction of the prompt (Airbnb titles), replaced per platform. */
export const AIRBNB_TITLE_INSTRUCTION_START = `- "title_analysis.suggested_titles" : propose plusieurs titres Airbnb`;

function titleInstruction(p: PlatformCriteria): string {
  if (p.id === "booking") {
    return `- "title_analysis" porte sur le NOM DE L'ÉTABLISSEMENT tel qu'il apparaît sur Booking.com ("current_title" = ce nom). Sur Booking.com, ce nom n'est pas un slogan : il doit rester descriptif et exact. "suggested_titles" : propose 2 à 3 noms descriptifs, sobres et spécifiques à CE logement (type de logement + élément distinctif réel + lieu), d'au maximum ${p.titleMaxLength} caractères, sans emoji, sans symbole décoratif (★, ♥, !!!), sans majuscules continues (les accents et la ponctuation simple du français restent normaux), sans superlatif promotionnel ("le meilleur", "incroyable", "parfait") et sans promesse ("propre", "sûr"). Dans "title_analysis.issues", précise que Booking.com applique ses propres règles au nom de l'établissement et qu'un changement de nom se vérifie dans l'extranet : ne promets jamais qu'un nom sera accepté.`;
  }
  return `- "title_analysis.suggested_titles" : propose plusieurs titres d'annonce Abritel directement utilisables, naturels et spécifiques à CE logement (jamais une formulation générique, jamais de bourrage de mots-clés). Abritel impose un titre de 20 à ${p.titleMaxLength} caractères espaces compris : chaque titre proposé doit respecter ces deux bornes. Mets en avant ce qui compte pour un groupe ou une famille quand c'est réellement visible ou écrit (capacité, nombre de chambres, extérieur, atout principal), sans rien inventer.`;
}

/** The platform-specific grid appended to the prompt. */
function criteriaBlock(p: PlatformCriteria): string {
  if (p.id === "booking") {
    return `GRILLE BOOKING.COM (prioritaire sur toute habitude propre à d'autres plateformes) :
- Contexte : sur Booking.com, le voyageur compare dans une même liste des hôtels, des appartements et des maisons. Il juge vite sur la photo principale, le nom de l'établissement, puis sur des informations pratiques. Évalue l'annonce de ce point de vue, sans supposer de fonctionnement interne de la plateforme.
- Photos : Booking.com demande de montrer les éléments les plus importants du logement pour donner des attentes exactes, d'éviter les photos floues, granuleuses ou trop retouchées, et de montrer l'intérieur comme l'extérieur. Juge si la première photo permet de comprendre immédiatement le type de logement (appartement, maison, studio) dans une liste qui contient aussi des hôtels, et signale toute photo floue, sombre ou trop retouchée.
- Description : le voyageur Booking.com cherche surtout des informations concrètes. Vérifie si le texte fourni dit clairement : le type de logement et sa configuration (pièces, couchages), ce qui le distingue réellement, l'emplacement et l'accès (transports, stationnement) s'ils sont mentionnés, et le déroulé de l'arrivée s'il est mentionné. Si une de ces informations manque dans le texte fourni, dis qu'elle n'apparaît pas dans le texte reçu (elle peut figurer ailleurs sur la page, par exemple dans la liste des équipements), sans affirmer qu'elle manque sur Booking.com.
- Coordonnées : le contenu Booking.com ne doit contenir ni téléphone, ni e-mail, ni site web, ni lien externe. Si tu en vois dans le texte fourni, signale-le comme une priorité ; s'il n'y en a pas, n'en parle pas.
- N'écris jamais qu'une règle de la plateforme est respectée : ne signale que ce qui pose problème.
- "description_analysis.improved_description" : une description factuelle et structurée en courts paragraphes, sans coordonnées, sans promesse non vérifiable, sans rien inventer.
- Ne mentionne JAMAIS : Genius, Partenaire Préféré, programme de visibilité, commission, taux de conversion, classement ou "algorithme" de Booking.com.`;
  }
  return `GRILLE ABRITEL (prioritaire sur toute habitude propre à d'autres plateformes) :
- Contexte : Abritel ne propose que des logements entiers ; le voyageur y cherche souvent un logement pour une famille ou un groupe, parfois pour un séjour de plusieurs jours. Évalue l'annonce de ce point de vue, sans supposer de fonctionnement interne de la plateforme.
- Couchages et espaces : le voyageur veut comprendre qui dort où. Vérifie si les photos et le texte fournis permettent de compter les chambres et les couchages, et si les espaces communs (séjour, cuisine, extérieur) paraissent adaptés au nombre de voyageurs annoncé. Une capacité annoncée qui n'est pas lisible dans les photos ou le texte est une hésitation à signaler, jamais une incohérence affirmée sans deux éléments contradictoires écrits.
- Photos : Abritel refuse les photos avec filigrane, logo ou bordure et attend des photos au format paysage. Signale toute photo reçue qui présente un filigrane, un logo, une bordure ou un format portrait. Juge aussi si la galerie reçue montre l'extérieur et les chambres assez tôt pour un voyageur en famille ou en groupe.
- Description : Abritel exige une description de 400 à 10 000 caractères. Si le texte fourni fait moins de 400 caractères, signale-le ; sinon, ne parle pas de sa longueur. Vérifie si elle couvre la répartition des couchages, les équipements utiles à un séjour (cuisine, extérieur, équipements pour enfants) seulement s'ils sont écrits ou visibles, et l'environnement proche s'il est mentionné.
- N'écris jamais qu'une règle de la plateforme est respectée : ne signale que ce qui pose problème.
- "description_analysis.improved_description" : entre 400 et 1 500 caractères, structurée (le logement, les couchages, les espaces, les alentours), exacte et sans rien inventer.
- Ne mentionne JAMAIS : un score de qualité d'annonce, un statut d'hôte de la plateforme, un classement ou un "algorithme" d'Abritel ou de Vrbo.`;
}

/**
 * The system prompt for a platform: the historical Airbnb prompt as is, or
 * that prompt with its Airbnb sentences rewritten and the platform grid
 * appended. Throws if an expected sentence is missing (a prompt edit that
 * would break the rewrite fails the tests instead of shipping silently).
 */
export function platformSystemPrompt(airbnbPrompt: string, platform: AnalysisPlatform): string {
  if (platform === "airbnb") return airbnbPrompt;
  const p = PLATFORM_CRITERIA[platform];
  let out = airbnbPrompt;
  for (const r of promptRewrites(p)) {
    if (!out.includes(r.from)) throw new Error(`platform prompt rewrite missing: ${r.from}`);
    out = out.replace(r.from, r.to);
  }
  const i = out.indexOf(AIRBNB_TITLE_INSTRUCTION_START);
  if (i < 0) throw new Error("platform prompt: title instruction not found");
  out = `${out.slice(0, i)}${titleInstruction(p)}`;
  return `${out}\n\n${criteriaBlock(p)}`;
}
