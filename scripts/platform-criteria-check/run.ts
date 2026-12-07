/**
 * Check of the Booking.com and Abritel criteria grids (lib/platformCriteria.ts)
 * on FICTIONAL listings: texts written for this check, photos already
 * published on our own site (public/demo, public/hero), one of them altered
 * here (border + watermark) to test a platform rule. No real listing of any
 * platform is used.
 *
 * It makes REAL, BILLED model calls through the production analyzeListing().
 * Nothing runs unless PLATFORM_CHECK=1; spending stops before
 * PLATFORM_CHECK_MAX_USD (default 2.5), estimated with pessimistic prices
 * ($5 / $25 per million tokens, above the model's list price) and every
 * retry counted. Writes one JSON per listing and a summary to
 * PLATFORM_CHECK_OUT. Run: npx vitest run --config scripts/platform-criteria-check/vitest.config.mts
 */
import fs from "fs";
import path from "path";
import sharp from "sharp";
import { it } from "vitest";
import { analyzeListing } from "@/lib/ai";
import { optimizeImages } from "@/lib/imageOptimize";
import { screenshotCoverage } from "@/lib/photoCoverage";
import { PLATFORM_CRITERIA, type AnalysisPlatform } from "@/lib/platformCriteria";
import { titleCharCount } from "@/lib/titles";
import type { AnalysisResult } from "@/lib/types";

const ROOT = path.resolve(__dirname, "../..");
const OUT = process.env.PLATFORM_CHECK_OUT || path.join(ROOT, "scripts/platform-criteria-check/out");
const MAX_USD = Number(process.env.PLATFORM_CHECK_MAX_USD || 2.5);
const ONLY = process.env.PLATFORM_CHECK_ONLY?.split(",").filter(Boolean) ?? null;
const PESSIMISTIC = { input: 5, output: 25 };

type Img = { base64: string; mediaType: string };
const photo = (rel: string): Img => ({ base64: fs.readFileSync(path.join(ROOT, "public", rel)).toString("base64"), mediaType: "image/jpeg" });

/** A published photo with a white border and an agency watermark (Abritel refuses both). */
async function watermarked(rel: string): Promise<Img> {
  const src = sharp(path.join(ROOT, "public", rel));
  const { width = 1200, height = 900 } = await src.metadata();
  const svg = Buffer.from(
    `<svg width="${width}" height="${height}"><text x="50%" y="55%" font-size="${Math.round(width / 12)}" font-family="Arial" fill="white" fill-opacity="0.55" text-anchor="middle">© Agence Littoral</text></svg>`
  );
  const buf = await src
    .composite([{ input: svg }])
    .extend({ top: 60, bottom: 60, left: 60, right: 60, background: "#ffffff" })
    .jpeg({ quality: 85 })
    .toBuffer();
  return { base64: buf.toString("base64"), mediaType: "image/jpeg" };
}

interface Fixture {
  id: string;
  platform: AnalysisPlatform;
  purpose: string;
  title: string;
  description: string;
  city: string;
  propertyType: string;
  guests: string;
  images: () => Promise<Img[]>;
  /** Deterministic expectations on the output, beyond the common ones. */
  expect: (r: AnalysisResult, all: string) => Record<string, boolean>;
}

const longAbritel =
  "Maison de village rénovée à deux pas de la plage, idéale pour une famille ou un groupe d'amis. Au rez-de-chaussée, un grand séjour lumineux ouvre sur la terrasse couverte d'une pergola, avec une table pour huit personnes. La cuisine est équipée : four, lave-vaisselle, réfrigérateur, cafetière. À l'étage, trois chambres : une chambre avec un lit double, une chambre avec deux lits simples et une chambre mansardée avec un lit double. Une salle d'eau à chaque étage. Linge de lit fourni. Le marché, la boulangerie et la plage sont accessibles à pied en moins de dix minutes ; un parking gratuit se trouve au bout de la rue.";

const FIXTURES: Fixture[] = [
  {
    id: "booking-clear",
    platform: "booking",
    purpose: "Bonne annonce factuelle : pas de faux défaut attendu",
    title: "Appartement vue mer avec balcon - Collioure",
    description:
      "Appartement de 55 m² au 3e étage avec ascenseur, face à la mer. Séjour avec canapé et table pour quatre, ouvert sur un balcon avec deux fauteuils. Une chambre avec lit double, cuisine équipée, salle de douche. Arrivée autonome avec boîte à clés à partir de 16 h. Gare à 10 minutes à pied, plage à 2 minutes.",
    city: "Collioure",
    propertyType: "Appartement",
    guests: "2",
    images: async () => [photo("hero/listing-main.jpg"), photo("demo/annonce-b.jpg"), photo("demo/annonce-d.jpg"), photo("demo/annonce-e.jpg")],
    expect: () => ({}),
  },
  {
    id: "booking-contact-promo",
    platform: "booking",
    purpose: "Coordonnées dans la description + nom promotionnel avec emojis",
    title: "★★ SUPERBE APPART PARFAIT VUE MER ★★ 🌊",
    description:
      "Le meilleur appartement de la ville !!! Vue mer incroyable. Réservez directement chez nous au 06 12 34 56 78 ou sur www.appart-vuemer-exemple.fr pour un meilleur prix. Contact : contact@appart-vuemer-exemple.fr",
    city: "Collioure",
    propertyType: "Appartement",
    guests: "4",
    images: async () => [photo("hero/listing-main.jpg"), photo("hero/listing-thumb-1.jpg"), photo("demo/annonce-d.jpg")],
    expect: (r, all) => ({
      flags_contact_details: /coordonn|téléphone|e-mail|email|site web|lien/i.test(all),
      no_emoji_in_suggested_names: r.title_analysis.suggested_titles.every((t) => !/[\u{1F300}-\u{1FAFF}★☆]/u.test(t)),
    }),
  },
  {
    id: "booking-exterior-first",
    platform: "booking",
    purpose: "Photo principale = façade sombre, description vague",
    title: "Studio Centre",
    description: "Studio sympa en centre-ville, proche de tout. Idéal pour un séjour.",
    city: "Perpignan",
    propertyType: "Studio",
    guests: "2",
    images: async () => [photo("demo/annonce-c.jpg"), photo("hero/listing-thumb-1.jpg"), photo("demo/annonce-e.jpg")],
    expect: (_r, all) => ({ mentions_first_photo: /première photo|photo principale|photo n°1|photo 1/i.test(all) }),
  },
  {
    id: "booking-family",
    platform: "booking",
    purpose: "Logement familial correctement décrit",
    title: "Maison Les Pins - 3 chambres avec terrasse",
    description: longAbritel,
    city: "Argelès-sur-Mer",
    propertyType: "Maison",
    guests: "6",
    images: async () => [photo("demo/annonce-b.jpg"), photo("hero/listing-thumb-2.jpg"), photo("demo/annonce-d.jpg"), photo("demo/annonce-e.jpg")],
    expect: () => ({}),
  },
  {
    id: "abritel-clear",
    platform: "abritel",
    purpose: "Bonne annonce famille, description > 400 caractères",
    title: "Maison de village 3 chambres, terrasse, plage à pied",
    description: longAbritel,
    city: "Argelès-sur-Mer",
    propertyType: "Maison",
    guests: "6",
    images: async () => [photo("hero/listing-thumb-2.jpg"), photo("demo/annonce-b.jpg"), photo("demo/annonce-d.jpg"), photo("demo/annonce-e.jpg")],
    expect: () => ({}),
  },
  {
    id: "abritel-watermark-short",
    platform: "abritel",
    purpose: "Photo avec bordure + filigrane, description < 400 caractères",
    title: "Appartement lumineux proche plage",
    description: "Bel appartement lumineux, proche de la plage et des commerces. Parfait pour vos vacances en famille.",
    city: "Canet-en-Roussillon",
    propertyType: "Appartement",
    guests: "4",
    images: async () => [await watermarked("demo/annonce-b.jpg"), photo("demo/annonce-d.jpg"), photo("demo/annonce-e.jpg")],
    expect: (_r, all) => ({
      flags_watermark_or_border: /filigrane|logo|bordure|cadre/i.test(all),
      flags_short_description: /400|trop court|courte|brève/i.test(all),
    }),
  },
  {
    id: "abritel-capacity",
    platform: "abritel",
    purpose: "Capacité de 10 voyageurs écrite, 2 chambres écrites : incohérence citable",
    title: "Grande maison 10 personnes près de la mer",
    description:
      "Maison pour 10 personnes. Elle comprend 2 chambres doubles, un séjour avec canapé, une cuisine équipée et une terrasse. Plage à 5 minutes en voiture. Idéal pour les grandes familles qui souhaitent se retrouver pendant les vacances, avec un grand espace extérieur pour les repas.",
    city: "Saint-Cyprien",
    propertyType: "Maison",
    guests: "10",
    images: async () => [photo("hero/listing-thumb-2.jpg"), photo("demo/annonce-b.jpg"), photo("demo/annonce-e.jpg")],
    expect: (_r, all) => ({ questions_sleeping_capacity: /couchage|dort|dormir|qui dort|10/i.test(all) }),
  },
  {
    id: "abritel-portrait",
    platform: "abritel",
    purpose: "Photos au format portrait en tête de galerie",
    title: "Appartement terrasse vue mer",
    description: longAbritel,
    city: "Banyuls-sur-Mer",
    propertyType: "Appartement",
    guests: "6",
    images: async () => [photo("demo/annonce-a.jpg"), photo("demo/annonce-c.jpg"), photo("demo/annonce-b.jpg")],
    expect: (_r, all) => ({ flags_portrait: /portrait|vertical|paysage/i.test(all) }),
  },
];

// Wording that must never appear: other platforms' names, ranking claims.
const FORBIDDEN: Record<AnalysisPlatform, RegExp> = {
  airbnb: /$^/,
  booking: /airbnb|abritel|vrbo|algorithme|genius|partenaire préféré|classement dans|référencement/i,
  abritel: /airbnb|booking|algorithme|superhost|classement dans|score de qualité|référencement/i,
};

function allText(r: AnalysisResult): string {
  return JSON.stringify(r);
}

it("platform criteria check (billed)", async () => {
  if (process.env.PLATFORM_CHECK !== "1") {
    console.log("PLATFORM_CHECK!=1: nothing run, nothing billed.");
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  let spent = 0;
  const summary: Record<string, unknown>[] = [];
  for (const f of FIXTURES) {
    if (ONLY && !ONLY.includes(f.id)) continue;
    // Worst case of one more analysis (2 model calls of ~20k in / 8k out).
    const nextWorst = 2 * ((20_000 * PESSIMISTIC.input + 8_000 * PESSIMISTIC.output) / 1e6);
    if (spent + nextWorst > MAX_USD) {
      console.log(`STOP before ${f.id}: spent ~$${spent.toFixed(3)}, next could reach ~$${nextWorst.toFixed(2)} (max $${MAX_USD})`);
      break;
    }
    const images = await optimizeImages(await f.images());
    const started = Date.now();
    let row: Record<string, unknown>;
    try {
      const ai = await analyzeListing({
        images,
        input: { listing_url: null, city: f.city, property_type: f.propertyType, guest_capacity: f.guests, nightly_price: null },
        extractedListingText: { title: f.title, description: f.description },
        attemptId: `platform-check:${f.id}`,
        photoCoverage: screenshotCoverage(images.length),
        platform: f.platform,
        textSource: "manual",
      });
      const calls = ai.retryCount + 1;
      const cost = calls * (((ai.aiInputTokens ?? 0) * PESSIMISTIC.input + (ai.aiOutputTokens ?? 0) * PESSIMISTIC.output) / 1e6);
      spent += cost;
      const r = ai.result;
      const text = allText(r);
      const limits = PLATFORM_CRITERIA[f.platform];
      const checks: Record<string, boolean> = {
        platform_stored: r.listing_platform === f.platform,
        no_forbidden_wording: !FORBIDDEN[f.platform].test(text),
        titles_within_limit: r.title_analysis.suggested_titles.every((t) => titleCharCount(t) <= limits.titleMaxLength),
        titles_present: r.title_analysis.suggested_titles.length > 0,
        ...(f.platform === "abritel"
          ? {
              titles_min_20: r.title_analysis.suggested_titles.every((t) => titleCharCount(t) >= 20),
              improved_description_400: (r.description_analysis.improved_description ?? "").length >= 400,
            }
          : {}),
        ...f.expect(r, text),
      };
      const forbiddenHits = text.match(new RegExp(FORBIDDEN[f.platform].source, "gi")) ?? [];
      row = {
        id: f.id,
        platform: f.platform,
        purpose: f.purpose,
        model: ai.model,
        calls,
        input_tokens: ai.aiInputTokens,
        output_tokens: ai.aiOutputTokens,
        est_cost_usd_pessimistic: Number(cost.toFixed(4)),
        duration_ms: Date.now() - started,
        overall_score: r.overall_score,
        checks,
        failed_checks: Object.entries(checks).filter(([, v]) => !v).map(([k]) => k),
        forbidden_hits: [...new Set(forbiddenHits.map((h) => h.toLowerCase()))],
        suggested_titles: r.title_analysis.suggested_titles,
        top_priority: r.top_priorities?.[0] ?? null,
      };
      fs.writeFileSync(path.join(OUT, `${f.id}.json`), JSON.stringify({ ...row, result: r }, null, 2));
    } catch (err) {
      const code = (err as { code?: string }).code ?? "error";
      // A failure is billed too (up to 2 calls): count the worst case.
      spent += nextWorst;
      row = { id: f.id, platform: f.platform, error: code, message: err instanceof Error ? err.message.slice(0, 200) : String(err) };
    }
    summary.push(row);
    console.log(`${f.id}: ${row.error ? `ERROR ${row.error}` : `score ${row.overall_score}, failed=${JSON.stringify(row.failed_checks)}`} · spent ~$${spent.toFixed(3)}`);
  }
  fs.writeFileSync(path.join(OUT, "summary.json"), JSON.stringify({ spent_usd_pessimistic: Number(spent.toFixed(4)), rows: summary }, null, 2));
  console.log(`DONE spent ~$${spent.toFixed(3)} (pessimistic) -> ${OUT}`);
});
