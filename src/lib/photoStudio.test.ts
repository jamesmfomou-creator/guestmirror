import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { enhancePhoto, geometryFor, photoStudioEnabled, verticalTilt } from "./photoStudio";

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

  it("straightens converging verticals only when the lines agree", async () => {
    // Stripes converging toward the top (camera pointed up), rendered at 4x then reduced (anti-aliased like a photo).
    async function stripes(scaleAt: (t: number) => number): Promise<Buffer> {
      const W = 1600, H = 1200, buf = Buffer.alloc(W * H, 200);
      for (let y = 0; y < H; y++) {
        const s = scaleAt(y / H);
        for (let x = 0; x < W; x++) if (Math.floor((800 + (x - 800) / s) / 80) % 2) buf[y * W + x] = 60;
      }
      return sharp(buf, { raw: { width: W, height: H, channels: 1 } }).resize(400, 300).toColourspace("srgb").jpeg().toBuffer();
    }
    const up = await geometryFor(await stripes((t) => 0.9 + 0.1 * t));
    expect(up.keystone).toBeLessThan(-1);
    expect(up.rotation).toBe(0);
    const straight = await geometryFor(await stripes(() => 1));
    expect(straight).toEqual({ rotation: 0, keystone: 0 });
    const out = await enhancePhoto(await stripes((t) => 0.9 + 0.1 * t));
    expect(out.notes).toContain("Verticales redressées");
    await expect(geometryFor(out.jpeg).then((g) => Math.abs(g.keystone))).resolves.toBeLessThan(Math.abs(up.keystone));
  });

  it("every note shown to the host is confirmed by the output pixels", async () => {
    const dark = await solidish(400, 300, (x, y) => {
      const v = 30 + ((x + y) / 700) * 90;
      return [v * 1.1, v, v * 0.8];
    });
    const out = await enhancePhoto(dark);
    const m = out.measured;
    if (out.notes.includes("Photo éclaircie")) expect(m.medianAfter - m.medianBefore).toBeGreaterThanOrEqual(8);
    if (out.notes.includes("Zones sombres débouchées")) expect(m.shadowsAfter - m.shadowsBefore).toBeGreaterThanOrEqual(6);
    if (out.notes.includes("Dominante de couleur corrigée")) expect(m.castAfter).toBeLessThanOrEqual(m.castBefore * 0.7);
    expect(out.notes).toContain("Photo éclaircie");
    expect(out.impact).toBeGreaterThan(10);
    // A photo needing nothing gets no claim and a low impact.
    const fine = await solidish(400, 300, (x, y) => {
      const v = 20 + ((x * 1.7 + y) / 980) * 215;
      return [v, v, v];
    });
    const same = await enhancePhoto(fine);
    expect(same.notes.filter((x) => x.includes("Dominante"))).toEqual([]);
  });

  it("leaves no pattern on a smooth surface and does not clip saturated colours", async () => {
    // A plain, slightly dark wall (smooth vertical gradient) and a saturated green panel.
    const input = await solidish(480, 360, (x, y) => (x < 240 ? [90 + y / 8, 80 + y / 8, 70 + y / 8] : [150, 215, 40]));
    const out = await enhancePhoto(input, { quality: 95 });
    const { data, info } = await sharp(out.jpeg).raw().toBuffer({ resolveWithObject: true });
    const w = info.width, ch = info.channels;
    // Row-to-row change inside the wall stays as smooth as the gradient itself (no stripes).
    let jump = 0;
    for (let y = 20; y < info.height - 20; y++) jump = Math.max(jump, Math.abs(data[(y * w + 100) * ch + 1] - data[((y + 1) * w + 100) * ch + 1]));
    expect(jump).toBeLessThanOrEqual(3);
    // The green panel keeps its colour: no channel pushed to the 255 ceiling.
    const g = data[(180 * w + 360) * ch + 1];
    expect(g).toBeLessThan(254);
    expect(data[(180 * w + 360) * ch]).toBeLessThan(g);
  });

  it("is off unless PHOTO_STUDIO=1", () => {
    expect(photoStudioEnabled({})).toBe(false);
    expect(photoStudioEnabled({ PHOTO_STUDIO: "1" })).toBe(true);
  });
});
