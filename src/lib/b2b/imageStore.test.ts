import { describe, expect, it, vi } from "vitest";
import { StorageUnavailableError, UPLOAD_ATTEMPTS, storeAnalysisImages } from "./imageStore";

const imgs = [0, 1, 2].map((i) => ({ base64: `b${i}`, mediaType: "image/jpeg" }));
const noSleep = async () => {};

describe("photo storage of a B2B analysis (Booking.com staging failure, 2026-12-01)", () => {
  it("a transient upload error is retried and the analysis goes on", async () => {
    let fails = 1;
    const store = vi.fn(async (_id: string, i: number) => {
      if (i === 1 && fails-- > 0) throw new Error("fetch failed");
      return `p${i}`;
    });
    const remove = vi.fn(async () => {});
    await expect(storeAnalysisImages({ store, remove, sleep: noSleep }, "t", imgs)).resolves.toEqual(["p0", "p1", "p2"]);
    expect(store).toHaveBeenCalledTimes(4);
    expect(remove).not.toHaveBeenCalled();
  });

  it("a lasting failure removes what this attempt uploaded and is transient for the engine", async () => {
    const store = vi.fn(async (_id: string, i: number) => {
      if (i === 1) throw new Error("upstream timeout");
      return `p${i}`;
    });
    const remove = vi.fn(async () => {});
    const err = await storeAnalysisImages({ store, remove, sleep: noSleep }, "t", imgs).catch((e) => e);
    expect(err).toBeInstanceOf(StorageUnavailableError);
    expect(err.code).toBe("storage_unavailable");
    expect(store.mock.calls.filter((c) => c[1] === 1)).toHaveLength(UPLOAD_ATTEMPTS);
    expect(remove).toHaveBeenCalledWith(["p0", "p2"]); // no orphan files (2 were left on staging)
  });

  it("a failing clean-up never hides the upload error", async () => {
    const store = vi.fn(async () => {
      throw new Error("down");
    });
    const remove = vi.fn(async () => {
      throw new Error("also down");
    });
    await expect(storeAnalysisImages({ store, remove, sleep: noSleep }, "t", imgs)).rejects.toBeInstanceOf(StorageUnavailableError);
  });
});
