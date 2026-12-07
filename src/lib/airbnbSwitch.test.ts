import { afterEach, describe, expect, it, vi } from "vitest";
import { extractAirbnbListing } from "./airbnbExtract";
import { airbnbAutoFetchEnabled } from "./airbnbSwitch";

// The Airbnb kill switch stops every automatic read at its single entry
// point, and changes nothing while it is not set (the default).

const URL_OK = "https://www.airbnb.fr/rooms/12345678";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Airbnb kill switch", () => {
  it("is off by default (automatic reads allowed)", () => {
    vi.stubEnv("AIRBNB_AUTO_FETCH_DISABLED", "");
    expect(airbnbAutoFetchEnabled()).toBe(true);
  });

  it("only '1' turns it on", () => {
    vi.stubEnv("AIRBNB_AUTO_FETCH_DISABLED", "true");
    expect(airbnbAutoFetchEnabled()).toBe(true);
    vi.stubEnv("AIRBNB_AUTO_FETCH_DISABLED", "1");
    expect(airbnbAutoFetchEnabled()).toBe(false);
  });

  it("when on, extraction fails cleanly without any network request", async () => {
    vi.stubEnv("AIRBNB_AUTO_FETCH_DISABLED", "1");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const r = await extractAirbnbListing(URL_OK);
    expect(r).toMatchObject({ ok: false, errorCode: "auto_fetch_disabled" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("when off, extraction still fetches the page as before", async () => {
    vi.stubEnv("AIRBNB_AUTO_FETCH_DISABLED", "");
    const fetchSpy = vi.fn(async () => new Response("<html></html>", { status: 200 }));
    vi.stubGlobal("fetch", fetchSpy);
    const r = await extractAirbnbListing(URL_OK);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(r.ok).toBe(false); // empty page: parse_failed, as before
    if (!r.ok) expect(r.errorCode).not.toBe("auto_fetch_disabled");
  });
});
