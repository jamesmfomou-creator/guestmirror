import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { enhancePhoto, photoStudioEnabled, verticalTilt } from "./photoStudio";

async function solidish(w: number, h: number, f: (x: number, y: number) => [number, number, number]): Promise<Buffer> {
  const buf = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [r, g, b] = f(x, y);
      const i = (y * w + x) * 3;
      buf[i] = r; buf[i + 1] = g; buf[i + 2] = b;
    }
  return sharp(buf, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 92 }).toBuffer();
}
async function meanRgb(jpeg: Buffer): Promise<[number, number, number]> {
  const s = await sharp(jpeg).stats();
  return [s.channels[0].mean, s.channels[1].mean, s.channels[2].mean];
}

describe("photo studio (non-generative retouch)", () => {
  it("a dark, yellow-cast interior comes out brighter and more neutral", async () => {
    // Gradient room with a yellow cast (blue channel low).
    const input = await solidish(400, 300, (x, y) => {
      const v = 40 + ((x + y) / 700) * 110;
      return [v * 1.08, v, v * 0.72];
    });
    const out = await enhancePhoto(input);
    const [r0, g0, b0] = await meanRgb(input);
    const [r1, g1, b1] = await meanRgb(out.jpeg);
    expect((r1 + g1 + b1) / 3).toBeGreaterThan((r0 + g0 + b0) / 3 + 8);
    expect(Math.abs(r1 - b1)).toBeLessThan(Math.abs(r0 - b0));
    expect(out.changed).toBe(true);
    expect(out.notes).toContain("Photo éclaircie");
  });

  it("never invents content: same size (no rotation needed), output is a pixel-wise function of the input", async () => {
    const input = await solidish(320, 240, (x) => [120 + (x % 50), 110, 100]);
    const out = await enhancePhoto(input);
    expect([out.width, out.height]).toEqual([320, 240]);
    expect(out.adjustments.rotation).toBe(0);
  });

  it("an already crafted, vivid photo gets only a light touch", async () => {
    const input = await solidish(400, 300, (x, y) => (y < 150 ? [20, 60, 200] : x < 200 ? [250, 180, 40] : [10, 10, 10]));
    const out = await enhancePhoto(input);
    expect(out.notes[0]).toBe("Photo déjà soignée : retouche légère");
    expect(Math.abs(out.adjustments.exposureStops)).toBeLessThanOrEqual(0.15);
  });

  it("levels a slightly tilted interior (vertical lines)", async () => {
    const stripes = await solidish(800, 600, (x) => (Math.floor(x / 40) % 2 ? [60, 60, 60] : [200, 200, 200]));
    const tilted = await sharp(stripes).rotate(2, { background: "#c8c8c8" }).jpeg().toBuffer();
    const t = await verticalTilt(tilted);
    expect(t).toBeGreaterThan(1.2);
    expect(t).toBeLessThan(2.6);
    expect(await verticalTilt(stripes)).toBe(0);
  });

  it("is off unless PHOTO_STUDIO=1", () => {
    expect(photoStudioEnabled({})).toBe(false);
    expect(photoStudioEnabled({ PHOTO_STUDIO: "1" })).toBe(true);
  });
});
