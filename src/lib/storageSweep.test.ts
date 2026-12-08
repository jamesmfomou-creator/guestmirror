import { describe, expect, it, vi } from "vitest";
import { SWEEP_MIN_AGE_HOURS, isSweepMinute, sweepUnreferencedPhotos, type SweepDeps } from "./storageSweep";

const files = (...n: string[]) => n.map((name) => ({ name, size: 1000 }));

describe("storage sweep", () => {
  it("removes only what is still unreferenced and still old at the second look", async () => {
    const candidates = vi
      .fn<SweepDeps["candidates"]>()
      .mockResolvedValueOnce(files("a", "b", "c", "d"))
      .mockResolvedValueOnce(files("a", "b", "d")); // "c" was re-uploaded by a new analysis in between
    const stillUnreferenced = vi.fn(async (names: string[]) => names.filter((n) => n !== "b")); // "b" got a row in between
    const remove = vi.fn(async () => {});
    const r = await sweepUnreferencedPhotos({ candidates, stillUnreferenced, remove });
    expect(remove).toHaveBeenCalledWith(["a", "d"]);
    expect(r).toEqual({ removed: 2, bytes: 2000, skipped: 2 });
    expect(candidates).toHaveBeenCalledWith(SWEEP_MIN_AGE_HOURS, 200);
  });

  it("does nothing before migration 0022", async () => {
    const remove = vi.fn(async () => {});
    const r = await sweepUnreferencedPhotos({ candidates: async () => null, stillUnreferenced: async (n) => n, remove });
    expect(r.unavailable).toBe(true);
    expect(remove).not.toHaveBeenCalled();
  });

  it("deletes in batches of 100", async () => {
    const many = files(...Array.from({ length: 150 }, (_, i) => `f${i}`));
    const remove = vi.fn(async () => {});
    await sweepUnreferencedPhotos({ candidates: async () => many, stillUnreferenced: async (n) => n, remove });
    expect(remove).toHaveBeenCalledTimes(2);
  });

  it("runs once an hour", () => {
    expect(isSweepMinute(new Date("2026-12-08T10:17:30Z"))).toBe(true);
    expect(isSweepMinute(new Date("2026-12-08T10:18:00Z"))).toBe(false);
  });
});
