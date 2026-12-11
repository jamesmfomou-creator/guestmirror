import { describe, expect, it } from "vitest";
import type { StudioResult } from "./photoStudio";
import { describedAsExterior, showcasePhotoNumber } from "./studioShowcase";

const IMAGES = ["a", "b", "c", "d", "e"];
const res = (impact: number, changed = impact >= 6, skyShare = 0) => ({ impact, changed, measured: { skyShare } }) as unknown as StudioResult;

describe("showcasePhotoNumber", () => {
  it("prefers a clearly improved interior over a facade with a bigger light change", async () => {
    const m: Record<number, StudioResult> = { 1: res(40, true, 0.35), 2: res(18), 3: res(25) };
    expect(await showcasePhotoNumber([1, 2, 3, 4, 5], IMAGES, async (n) => m[n] ?? res(0))).toBe(3);
  });

  it("an exterior told by the report's words, even without blue sky", async () => {
    const m: Record<number, StudioResult> = { 1: res(40), 2: res(20) };
    const words: Record<number, string> = { 1: "Façade de l'immeuble prise depuis la rue", 2: "Salon lumineux" };
    expect(await showcasePhotoNumber([1, 2, 3], IMAGES, async (n) => m[n] ?? res(0), (n) => words[n] ?? "")).toBe(2);
  });

  it("no interior improved enough: the most visible improvement", async () => {
    const m: Record<number, StudioResult> = { 1: res(40, true, 0.4), 2: res(7) };
    expect(await showcasePhotoNumber([2, 1, 3], IMAGES, async (n) => m[n] ?? res(0))).toBe(1);
  });

  it("nothing improved: the new cover; a failed measure is skipped", async () => {
    expect(await showcasePhotoNumber([4, 1, 2], IMAGES, async (n) => (n === 1 ? Promise.reject(new Error("x")) : res(0)))).toBe(4);
  });
});

describe("describedAsExterior", () => {
  it("more exterior words than interior ones", () => {
    expect(describedAsExterior("Vue sur la rue et la façade")).toBe(true);
    expect(describedAsExterior("Salon et cuisine ouverte, vue sur la rue")).toBe(false);
    expect(describedAsExterior("")).toBe(false);
    // Real report wording (TEST, Paris): a street at dusk, and the living room.
    expect(describedAsExterior("Ambiance de fin de journée chaleureuse. Donne une impression de quartier vivant. Aucun lien visuel direct avec l'appartement. Très chargée en passants, à placer après les photos d'intérieur")).toBe(true);
    expect(describedAsExterior("Salon lumineux grâce aux deux fenêtres. Parquet en bon état et déco simple et propre")).toBe(false);
  });
});
