import type { StudioResult } from "@/lib/photoStudio";
import { normalizedOrder } from "@/lib/transformation";

// The one retouched photo a LOCKED report shows full size (free page, owner's
// briefs 2026-12-11), decided on the server (api/photo-studio) from the same
// light measurements the page shows, so the free page and the files it may
// load always agree. The other photos are only served as small tiles until
// the report is unlocked.
//
// Choice: an INTERIOR photo whose retouch is clearly visible, the most
// visible first. A facade or a street often has the biggest light change,
// but it says little about the stay -- it is only chosen when no interior
// photo was improved enough. Then any improved photo, then the cover.

/** Below this impact (0..100) a retouch is real but too subtle to sell the studio on its own. */
export const SHOWCASE_MIN_IMPACT = 8;
/** Share of blue sky in the top third above which a photo is treated as an exterior. */
const SKY_EXTERIOR = 0.12;

const EXTERIOR_WORDS =
  /\b(fa[cç]ade|ext[eé]rieure?s?|rue|ruelle|immeuble|b[aâ]timent|jardin|piscine|parking|entr[eé]e de l['’]immeuble|quartier|plage|ciel|depuis la rue|devanture|passants|enseigne|touristique|ne montre (rien|pas) (du|le) logement|aucune vue du logement|aucun lien( visuel)?( direct)? avec (l['’]appartement|le logement))\b/gi;
const INTERIOR_WORDS =
  /\b(salon|s[eé]jour|chambres?|cuisine|salle de bains?|salle d['’]eau|lits?|canap[eé]|pi[eè]ce|int[eé]rieure?s?|coin repas|bureau|douche|literie|d[eé]co(ration)?)\b/gi;

/** The report's own words about a photo say it is an exterior (more exterior words than interior ones). */
export function describedAsExterior(text: string): boolean {
  // "à placer après les photos d'intérieur" talks about the OTHER photos: not a word about this one.
  const own = text.replace(/photos? d['’]int[eé]rieur/gi, " ");
  const ext = own.match(EXTERIOR_WORDS)?.length ?? 0;
  const int = own.match(INTERIOR_WORDS)?.length ?? 0;
  return ext > int;
}

export async function showcasePhotoNumber(
  recommendedOrder: unknown,
  images: string[],
  measure: (n: number) => Promise<StudioResult | null>,
  /** The report's words about photo n (strengths, weaknesses, advice), or "". */
  describe: (n: number) => string = () => ""
): Promise<number | null> {
  const order = normalizedOrder(recommendedOrder, images.length).filter((n) => Boolean(images[n - 1]));
  if (order.length === 0) return null;
  const measured = await Promise.all(order.map(async (n) => ({ n, r: await measure(n).catch(() => null) })));
  const improved = measured.filter((m) => m.r?.changed);
  const exterior = (m: (typeof measured)[number]) => (m.r?.measured.skyShare ?? 0) >= SKY_EXTERIOR || describedAsExterior(describe(m.n));
  const byImpact = (list: typeof measured) => [...list].sort((a, b) => (b.r?.impact ?? 0) - (a.r?.impact ?? 0))[0]?.n ?? null;
  const interiors = improved.filter((m) => !exterior(m));
  return (
    byImpact(interiors.filter((m) => (m.r?.impact ?? 0) >= SHOWCASE_MIN_IMPACT)) ??
    byImpact(improved.filter((m) => (m.r?.impact ?? 0) >= SHOWCASE_MIN_IMPACT)) ??
    byImpact(interiors) ??
    byImpact(improved) ??
    order[0]
  );
}
