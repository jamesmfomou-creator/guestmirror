import type { PlatformId } from "@/lib/platforms";

// The common format every source is turned into before an analysis
// (B2B v1): a link read automatically, a manual import, or a PMS connector
// (lib/pms). The analysis engine (lib/b2b/engine.ts) only ever sees this
// shape, so adding a source never touches the analysis itself.

export type ContentSource = "link" | "manual" | "pms";

export interface ListingImage {
  base64: string;
  mediaType: string;
}

export interface ListingContent {
  platform: PlatformId;
  source: ContentSource;
  listingUrl: string | null;
  title: string | null;
  description: string | null;
  images: ListingImage[];
  /** Structured facts from the source itself (never guessed from photos). */
  facts: {
    city: string | null;
    propertyType: string | null;
    guestCapacity: string | null;
    nightlyPrice: string | null;
    bedroomCount: number | null;
    bedCount: number | null;
    bathroomCount: number | null;
  };
  /** Photo gallery size at the source, when known (photo coverage). */
  galleryImageCount: number | null;
}

export const EMPTY_FACTS: ListingContent["facts"] = {
  city: null,
  propertyType: null,
  guestCapacity: null,
  nightlyPrice: null,
  bedroomCount: null,
  bedCount: null,
  bathroomCount: null,
};

export const MAX_LISTING_IMAGES = 10;

const clean = (s: string | null | undefined, max: number): string | null => {
  if (typeof s !== "string") return null;
  const t = s.replace(/\s+\n/g, "\n").trim();
  return t ? t.slice(0, max) : null;
};

/** Why a content cannot be analysed yet, or null when it can. */
export function contentGap(content: ListingContent): "no_images" | null {
  return content.images.length === 0 ? "no_images" : null;
}

export function normalizeContent(content: ListingContent): ListingContent {
  return {
    ...content,
    title: clean(content.title, 300),
    description: clean(content.description, 8000),
    images: content.images.slice(0, MAX_LISTING_IMAGES),
  };
}
