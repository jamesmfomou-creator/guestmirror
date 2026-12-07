import { describe, expect, it } from "vitest";
import { BULK_MAX, listingKey, planBulkLinks } from "./bulkLinks";

describe("bulk Airbnb links", () => {
  it("classifies every line", () => {
    const text = [
      "https://www.airbnb.fr/rooms/12345678?adults=2",
      "",
      "pas un lien",
      "https://www.booking.com/hotel/fr/x.html",
      "https://www.airbnb.com/rooms/12345678", // same listing, other domain
      "https://www.airbnb.fr/s/Paris/homes",
      "https://www.airbnb.fr/rooms/87654321",
      "https://www.airbnb.fr/rooms/11111111",
    ].join("\n");
    const r = planBulkLinks(text, ["https://www.airbnb.fr/rooms/11111111"]);
    expect(r.map((l) => [l.line, l.status])).toEqual([
      [1, "new"],
      [3, "invalid"],
      [4, "not_airbnb"],
      [5, "duplicate_in_paste"],
      [6, "not_listing"],
      [7, "new"],
      [8, "already_added"],
    ]);
    expect(r[0].url).toBe("https://www.airbnb.fr/rooms/12345678");
  });

  it(`accepts at most ${BULK_MAX} new links`, () => {
    const text = Array.from({ length: 25 }, (_, i) => `https://www.airbnb.fr/rooms/${10_000_000 + i}`).join("\n");
    const r = planBulkLinks(text, []);
    expect(r.filter((l) => l.status === "new")).toHaveLength(BULK_MAX);
    expect(r.filter((l) => l.status === "over_limit")).toHaveLength(5);
  });

  it("one listing key across domains and parameters", () => {
    expect(listingKey("https://airbnb.fr/rooms/12345678?check_in=x")).toBe(listingKey("https://www.airbnb.com/rooms/12345678"));
  });
});
