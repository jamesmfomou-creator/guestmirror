// Kill switch for reading Airbnb listing pages automatically (server only).
//
// AIRBNB_AUTO_FETCH_DISABLED=1 stops every automatic read of an Airbnb page,
// B2C and B2B alike, at the single place that does it (extractAirbnbListing):
//  - B2C /api/analyze answers with its existing fallback ("importe une
//    capture d'écran"), before any AI call or stored analysis;
//  - /api/listing-preview reports "unavailable" (the loader shows its
//    no-photo state, as for any unreadable page);
//  - the B2B dashboard asks for a manual import.
// Unset (the default, and production today): nothing changes.
export function airbnbAutoFetchEnabled(): boolean {
  return process.env.AIRBNB_AUTO_FETCH_DISABLED !== "1";
}
