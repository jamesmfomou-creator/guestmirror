import { EMPTY_FACTS, type ListingContent } from "@/lib/listingContent";
import { detectPlatform } from "@/lib/platforms";
import { PmsError, type PmsConnector, type PmsCredentials, type PmsListingSummary } from "./types";

// SIMULATED connector, for tests and local development only. It serves
// fixed, invented listings in a PMS-like shape and is never registered in
// PMS_CONNECTORS: it proves the connector contract and the conversion to
// ListingContent, not any real PMS integration.

interface FixtureListing {
  id: string;
  name: string;
  city: string;
  title: string;
  description: string;
  channelUrls: string[];
  photos: { base64: string; mediaType: string }[];
  bedrooms: number;
  beds: number;
  bathrooms: number;
  personCapacity: number;
}

export function createFixtureConnector(listings: FixtureListing[], validKey = "fixture-key"): PmsConnector {
  const check = (credentials: PmsCredentials) => {
    if (credentials.apiKey !== validKey) throw new PmsError("invalid_credentials");
  };
  return {
    id: "hostaway",
    async listListings(credentials): Promise<PmsListingSummary[]> {
      check(credentials);
      return listings.map((l) => ({ externalRef: l.id, name: l.name, city: l.city, channelUrls: l.channelUrls }));
    },
    async fetchListing(credentials, externalRef): Promise<ListingContent> {
      check(credentials);
      const l = listings.find((x) => x.id === externalRef);
      if (!l) throw new PmsError("not_found");
      const platform = l.channelUrls.map(detectPlatform).find((p) => p && p !== "other") ?? "unknown";
      return {
        platform,
        source: "pms",
        listingUrl: l.channelUrls[0] ?? null,
        title: l.title,
        description: l.description,
        images: l.photos,
        facts: {
          ...EMPTY_FACTS,
          city: l.city,
          guestCapacity: String(l.personCapacity),
          bedroomCount: l.bedrooms,
          bedCount: l.beds,
          bathroomCount: l.bathrooms,
        },
        galleryImageCount: l.photos.length,
      };
    },
  };
}
