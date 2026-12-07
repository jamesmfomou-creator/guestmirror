import type { ListingContent } from "@/lib/listingContent";

// PMS / channel-manager connectors (architecture only in B2B v1).
//
// A connector reads a conciergerie's OWN listings through the access the
// conciergerie grants in its PMS (an API key or an OAuth client it creates),
// read-only, and turns each listing into the common ListingContent. No
// provider is implemented yet: the first one is chosen from the owner's
// survey and the real API access available (see PMS_PROVIDERS).
//
// Rules every implementation must follow:
//  - read-only calls only, even when the key allows writes;
//  - credentials stored encrypted, never logged, never sent to the browser;
//  - only listing presentation data (title, description, photos, facts):
//    never reservations or guest data, even if the API exposes them;
//  - errors mapped to PmsErrorCode, never the provider's raw message.

export type PmsProviderId = "hostaway" | "guesty" | "smoobu" | "lodgify" | "beds24";

export type PmsErrorCode = "invalid_credentials" | "rate_limited" | "not_found" | "provider_unavailable" | "unsupported";

export class PmsError extends Error {
  constructor(
    public readonly code: PmsErrorCode,
    message?: string
  ) {
    super(message ?? code);
    this.name = "PmsError";
  }
}

export interface PmsListingSummary {
  externalRef: string;
  name: string;
  city: string | null;
  /** The listing's channel links when the PMS exposes them (to detect the platform). */
  channelUrls: string[];
}

export interface PmsCredentials {
  /** Opaque, provider-specific (API key, client id + secret...). Decrypted only in memory. */
  [key: string]: string;
}

export interface PmsConnector {
  id: PmsProviderId;
  /** Every listing the credentials can read (paginated by the connector itself). */
  listListings(credentials: PmsCredentials): Promise<PmsListingSummary[]>;
  /** One listing's presentation content, in the common format (source "pms"). */
  fetchListing(credentials: PmsCredentials, externalRef: string): Promise<ListingContent>;
}

export interface PmsProviderInfo {
  id: PmsProviderId;
  label: string;
  /** How a conciergerie grants access. */
  auth: "api_key" | "oauth_client";
  /** What the public API offers for listing presentation (from the 26/11 audit). */
  contentSupport: "full" | "partial" | "none";
  /** No provider is live in v1. */
  status: "planned";
  note: string;
}

export const PMS_PROVIDERS: Record<PmsProviderId, PmsProviderInfo> = {
  hostaway: { id: "hostaway", label: "Hostaway", auth: "api_key", contentSupport: "full", status: "planned", note: "Annonces, photos, descriptions, équipements. Clé créée par le client (portée complète : à n'utiliser qu'en lecture)." },
  guesty: { id: "guesty", label: "Guesty", auth: "oauth_client", contentSupport: "full", status: "planned", note: "Open API : photos, description, équipements. Client OAuth créé par le client." },
  lodgify: { id: "lodgify", label: "Lodgify", auth: "api_key", contentSupport: "partial", status: "planned", note: "Images des chambres ; description à vérifier." },
  smoobu: { id: "smoobu", label: "Smoobu", auth: "api_key", contentSupport: "none", status: "planned", note: "Pas de description ni de photos dans l'API publique (à revérifier)." },
  beds24: { id: "beds24", label: "Beds24", auth: "api_key", contentSupport: "partial", status: "planned", note: "API V2 : pas encore de photos (à revérifier)." },
};

/** Live connectors, by provider. Empty in v1: nothing reads a PMS yet. */
export const PMS_CONNECTORS: Partial<Record<PmsProviderId, PmsConnector>> = {};

export function connectorFor(id: PmsProviderId): PmsConnector {
  const c = PMS_CONNECTORS[id];
  if (!c) throw new PmsError("unsupported", `${id} connector not available yet`);
  return c;
}
