import { describe, expect, it, vi } from "vitest";
import { UPLOAD_ATTEMPTS, storeAnalysisPhotos } from "./photoStore";

const imgs = [0, 1, 2].map((i) => ({ base64: `b${i}`, mediaType: "image/jpeg" }));
const noSleep = async () => {};

describe("photo storage of an analysis", () => {
  it("a transient upload error is retried and every photo is stored", async () => {
    let fails = 1;
    const store = vi.fn(async (i: number) => {
      if (i === 1 && fails-- > 0) throw new Error("fetch failed");
      return `p${i}`;
    });
    await expect(storeAnalysisPhotos({ store, sleep: noSleep }, imgs)).resolves.toEqual({ paths: ["p0", "p1", "p2"], failed: 0 });
    expect(store).toHaveBeenCalledTimes(4);
  });

  it("a lasting failure no longer fails the analysis: the slot stays empty so photo numbers still match", async () => {
    const store = vi.fn(async (i: number) => {
      if (i === 1) throw new Error("upstream timeout");
      return `p${i}`;
    });
    const out = await storeAnalysisPhotos({ store, sleep: noSleep }, imgs);
    expect(out).toEqual({ paths: ["p0", "", "p2"], failed: 1 });
    expect(out.paths).toHaveLength(imgs.length); // counts used by the paywall wording are unchanged
    expect(store.mock.calls.filter((c) => c[0] === 1)).toHaveLength(UPLOAD_ATTEMPTS);
  });

  it("storage completely down: the analysis still gets its report, with no photo to show", async () => {
    const store = vi.fn(async () => {
      throw new Error("down");
    });
    await expect(storeAnalysisPhotos({ store, sleep: noSleep }, imgs)).resolves.toEqual({ paths: ["", "", ""], failed: 3 });
  });
});
