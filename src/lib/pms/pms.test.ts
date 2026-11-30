import { describe, expect, it } from "vitest";
import { createFixtureConnector } from "./fixtureConnector";
import { connectorFor, PMS_CONNECTORS, PMS_PROVIDERS, PmsError } from "./types";

const PIXEL = { base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==", mediaType: "image/png" };

const connector = createFixtureConnector([
  {
    id: "L1",
    name: "Studio Vieux-Port (simulé)",
    city: "Marseille",
    title: "Studio lumineux vue mer",
    description: "Description simulée.",
    channelUrls: ["https://www.booking.com/hotel/fr/x.html", "https://www.airbnb.fr/rooms/1"],
    photos: [PIXEL, PIXEL],
    bedrooms: 1,
    beds: 1,
    bathrooms: 1,
    personCapacity: 2,
  },
]);

describe("PMS connector contract (simulated data)", () => {
  it("lists and converts a listing to the common format", async () => {
    const list = await connector.listListings({ apiKey: "fixture-key" });
    expect(list).toEqual([{ externalRef: "L1", name: "Studio Vieux-Port (simulé)", city: "Marseille", channelUrls: expect.any(Array) }]);
    const content = await connector.fetchListing({ apiKey: "fixture-key" }, "L1");
    expect(content.source).toBe("pms");
    expect(content.platform).toBe("booking");
    expect(content.images).toHaveLength(2);
    expect(content.facts.guestCapacity).toBe("2");
  });

  it("maps errors to PmsError codes", async () => {
    await expect(connector.listListings({ apiKey: "wrong" })).rejects.toMatchObject({ code: "invalid_credentials" });
    await expect(connector.fetchListing({ apiKey: "fixture-key" }, "nope")).rejects.toMatchObject({ code: "not_found" });
  });

  it("ships no live connector in v1", () => {
    expect(Object.keys(PMS_CONNECTORS)).toEqual([]);
    expect(() => connectorFor("hostaway")).toThrow(PmsError);
    expect(Object.values(PMS_PROVIDERS).every((p) => p.status === "planned")).toBe(true);
  });
});
