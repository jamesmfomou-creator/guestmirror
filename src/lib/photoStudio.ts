// GuestMirror photo studio (prototype, PHOTO_STUDIO=1): non-generative
// enhancement of the host's own listing photos.
//
// Only global, measurable corrections -- the same ones a photographer does
// in Lightroom before delivering: white balance, exposure, contrast,
// shadows/highlights, colour saturation, levelling of a tilted horizon and
// a light sharpening. Nothing is added, removed or invented: every output
// pixel is a function of the same input pixel (plus a rotation/crop for
// levelling). No AI model, no external service: sharp (libvips), already a
// dependency of the app.
//
// Every correction is bounded so a well-made photo comes out (almost)
// unchanged: `adjustments` says what was done, and `changed` is false when
// nothing worth showing was needed.

import sharp from "sharp";

export interface StudioAdjustments {
  /** Channel gains applied for white balance, [r, g, b] (1 = none). */
  whiteBalance: [number, number, number];
  /** Exposure gain in stops (+ = brighter). */
  exposureStops: number;
  /** Black / white points used to stretch the tones (0..255). */
  levels: [number, number];
  /** Shadow lift amount (0..1). */
  shadows: number;
  /** Highlight recovery amount (0..1). */
  highlights: number;
  /** Saturation factor (1 = none). */
  saturation: number;
  /** Rotation applied to level verticals, in degrees (0 = none). */
  rotation: number;
}

export interface StudioResult {
  jpeg: Buffer;
  width: number;
  height: number;
  adjustments: StudioAdjustments;
  /** Whether the result differs enough from the original to be worth showing. */
  changed: boolean;
  /** Human-readable list of what was corrected, in French, for the UI. */
  notes: string[];
  durationMs: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Rec. 709 luma of an 8-bit RGB triplet. */
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

function percentile(hist: Uint32Array, total: number, p: number): number {
  const target = total * p;
  let acc = 0;
  for (let i = 0; i < 256; i++) {
    acc += hist[i];
    if (acc >= target) return i;
  }
  return 255;
}

/**
 * Dominant tilt of near-vertical lines (door frames, walls, windows), in
 * degrees, from a gradient-orientation histogram on a small grayscale copy.
 * Interiors are full of verticals: a camera held slightly crooked shows as a
 * consistent offset. Returns 0 when there is no clear, small tilt (outdoor
 * shots, curved subjects): levelling must never be a guess.
 */
export async function verticalTilt(input: Buffer): Promise<number> {
  const W = 320;
  const { data, info } = await sharp(input).rotate().resize({ width: W }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const bins = new Float64Array(121); // -6..+6 degrees, 0.1 deg steps
  let considered = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = data[i - w + 1] + 2 * data[i + 1] + data[i + w + 1] - data[i - w - 1] - 2 * data[i - 1] - data[i + w - 1];
      const gy = data[i + w - 1] + 2 * data[i + w] + data[i + w + 1] - data[i - w - 1] - 2 * data[i - w] - data[i - w + 1];
      const mag = Math.hypot(gx, gy);
      if (mag < 120) continue;
      // A vertical edge has a horizontal gradient: its angle from the x axis is the line's tilt.
      const angle = (Math.atan2(gy, gx) * 180) / Math.PI;
      let tilt = angle;
      if (tilt > 90) tilt -= 180;
      if (tilt < -90) tilt += 180;
      if (Math.abs(tilt) > 6) continue;
      considered++;
      bins[Math.round((tilt + 6) * 10)] += mag;
    }
  }
  if (considered < w * h * 0.01) return 0;
  // Smooth, then take the peak.
  let best = 60;
  let bestV = -1;
  let total = 0;
  for (let i = 0; i < bins.length; i++) {
    total += bins[i];
    let s = 0;
    for (let k = -3; k <= 3; k++) s += bins[clamp(i + k, 0, 120)];
    if (s > bestV) {
      bestV = s;
      best = i;
    }
  }
  const tilt = best / 10 - 6;
  // The peak must stand out (a real family of parallel lines), and be a small correction.
  if (bestV < total * 0.18 || Math.abs(tilt) < 0.4 || Math.abs(tilt) > 4) return 0;
  return Math.round(tilt * 10) / 10;
}

/** Enhance one photo. `input` is any image sharp reads (the stored JPEG). */
export async function enhancePhoto(input: Buffer, opts: { maxDimension?: number; quality?: number } = {}): Promise<StudioResult> {
  const started = Date.now();
  const maxDimension = opts.maxDimension ?? 1280;

  const base = sharp(input).rotate().resize({ width: maxDimension, height: maxDimension, fit: "inside", withoutEnlargement: true }).removeAlpha();
  const { data, info } = await base.clone().raw().toBuffer({ resolveWithObject: true });
  const n = info.width * info.height;
  const ch = info.channels;

  // ---- Measure.
  const hist = new Uint32Array(256);
  let sr = 0, sg = 0, sb = 0, mids = 0, sy = 0, syy = 0, srg = 0, srg2 = 0, syb = 0, syb2 = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * ch], g = data[i * ch + 1], b = data[i * ch + 2];
    const y = luma(r, g, b);
    hist[Math.round(y)]++;
    sy += y;
    syy += y * y;
    // Colourfulness (Hasler & Süsstrunk opponent channels): vivid, deliberately graded photos score high.
    const rg = r - g, yb = 0.5 * (r + g) - b;
    srg += rg; srg2 += rg * rg; syb += yb; syb2 += yb * yb;
    // Grey-world on mid-tones only: blown windows and deep shadows say nothing about the light's colour.
    if (y > 40 && y < 220) {
      sr += r; sg += g; sb += b; mids++;
    }
  }
  const lo = percentile(hist, n, 0.004);
  const hi = percentile(hist, n, 0.996);
  const median = percentile(hist, n, 0.5);
  const lumaStdev = Math.sqrt(Math.max(0, syy / n - (sy / n) ** 2));
  // A photo that already uses the whole tonal range with real contrast was shot or edited with care (often by a
  // professional, e.g. a dusk exterior): it only gets a light touch, so the studio never "un-does" good work.
  const colourSpread = Math.sqrt(Math.max(0, srg2 / n - (srg / n) ** 2) + Math.max(0, syb2 / n - (syb / n) ** 2));
  const crafted = (lo <= 8 && hi >= 246 && lumaStdev >= 58 && median >= 60 && median <= 175) || colourSpread >= 80;

  // ---- White balance: pull the mid-tone average toward neutral, at most ±10 % per channel and only half way
  // (a warm evening light is part of the photo; a blue/green cast from a phone is not).
  let wb: [number, number, number] = [1, 1, 1];
  if (mids > n * 0.2) {
    const mr = sr / mids, mg = sg / mids, mb = sb / mids;
    const grey = (mr + mg + mb) / 3;
    const strength = crafted ? 0.2 : 0.5;
    wb = [mr, mg, mb].map((m) => clamp(1 + ((grey / m) - 1) * strength, 0.9, 1.1)) as [number, number, number];
    // Keep a slight warmth: interiors look better a touch warm than clinical.
    wb[2] = Math.min(wb[2], 1.04);
  }

  // ---- Levels: stretch to the used range, never by more than 25 black / 20 white levels.
  const black = clamp(lo, 0, 25);
  const white = clamp(hi, 235, 255);

  // ---- Shares of deep shadows / near-white highlights (also used to recognise night shots).
  const darkShare = (() => { let s = 0; for (let i = 0; i < 50; i++) s += hist[i]; return s / n; })();
  const brightShare = (() => { let s = 0; for (let i = 235; i < 256; i++) s += hist[i]; return s / n; })();

  // ---- Exposure: listing photos sell light. Bring the median luma toward 140 (bright, airy, not washed out).
  // Never darken a normal photo -- only a genuinely over-exposed one (median above 185) -- and keep a night
  // shot a night shot (dark median with lit points): at most +0.3 stop.
  const stretchedMedian = ((median - black) / Math.max(1, white - black)) * 255;
  const targetMedian = 140;
  const night = median < 70 && brightShare > 0.01;
  let exposureStops = stretchedMedian > 4 ? Math.log2(targetMedian / stretchedMedian) : 0;
  exposureStops = stretchedMedian > 185 ? clamp(Math.log2(175 / stretchedMedian), -0.3, 0) : clamp(exposureStops, 0, night ? 0.3 : crafted ? 0.15 : 0.9);
  const shadows = clamp((darkShare - 0.08) * 2.2, 0, crafted ? 0.12 : 0.45);
  const highlights = clamp((brightShare - 0.04) * 3, 0, crafted ? 0.15 : 0.4);

  // ---- One tone LUT (levels -> exposure -> shadows/highlights -> gentle S contrast), applied to luminance ratio
  // so colours keep their hue.
  const gain = Math.pow(2, exposureStops);
  const lut = new Float64Array(256);
  for (let v = 0; v < 256; v++) {
    let x = clamp((v - black) / Math.max(1, white - black), 0, 1);
    // Exposure in a roll-off form (no hard clipping): 1 - (1-x)^gain-ish curve.
    x = 1 - Math.pow(1 - x, gain);
    // Shadow lift: raise the low end with a smooth weight that is 0 above mid-grey.
    x += shadows * 0.35 * x * Math.pow(1 - x, 3) * 4;
    // Highlight recovery: compress the top.
    x -= highlights * 0.25 * Math.pow(x, 4) * (1 - x) * 4;
    // Gentle S-curve for crispness.
    x = x + 0.06 * Math.sin(2 * Math.PI * x) * -0.5 * (x > 0.04 && x < 0.96 ? 1 : 0);
    lut[v] = clamp(x, 0, 1) * 255;
  }
  const saturation = crafted ? 1.03 : 1.08;

  const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    let r = data[i * ch] * wb[0], g = data[i * ch + 1] * wb[1], b = data[i * ch + 2] * wb[2];
    const y = luma(r, g, b);
    const yi = clamp(Math.round(y), 0, 255);
    const ratio = y > 0.5 ? lut[yi] / y : 1;
    r *= ratio; g *= ratio; b *= ratio;
    // Saturation around the new luma.
    const y2 = luma(r, g, b);
    r = y2 + (r - y2) * saturation;
    g = y2 + (g - y2) * saturation;
    b = y2 + (b - y2) * saturation;
    out[i * 3] = clamp(Math.round(r), 0, 255);
    out[i * 3 + 1] = clamp(Math.round(g), 0, 255);
    out[i * 3 + 2] = clamp(Math.round(b), 0, 255);
  }

  // ---- Levelling (rotation + crop of the empty corners), then a light sharpen for web display.
  const rotation = await verticalTilt(input).catch(() => 0);
  let img = sharp(out, { raw: { width: info.width, height: info.height, channels: 3 } });
  let width = info.width;
  let height = info.height;
  if (rotation !== 0) {
    const rad = (Math.abs(rotation) * Math.PI) / 180;
    const rotated = await img.rotate(-rotation, { background: "#000" }).toBuffer({ resolveWithObject: true });
    // Largest axis-aligned rectangle of the original aspect inside the rotated image.
    const scale = Math.min(width / (width * Math.cos(rad) + height * Math.sin(rad)), height / (width * Math.sin(rad) + height * Math.cos(rad))) * 0.995;
    const ew = Math.floor(width * scale), eh = Math.floor(height * scale);
    const left = Math.floor((rotated.info.width - ew) / 2), top = Math.floor((rotated.info.height - eh) / 2);
    img = sharp(rotated.data, { raw: { width: rotated.info.width, height: rotated.info.height, channels: rotated.info.channels as 3 } }).extract({ left, top, width: ew, height: eh });
    width = ew;
    height = eh;
  }
  const jpeg = await img.sharpen({ sigma: 0.7, m1: 0.6, m2: 1.2 }).jpeg({ quality: opts.quality ?? 86, mozjpeg: true }).toBuffer();

  const notes: string[] = [];
  if (crafted) notes.push("Photo déjà soignée : retouche légère");
  const wbShift = Math.max(...wb.map((g) => Math.abs(g - 1)));
  if (wbShift >= 0.025) notes.push("Balance des blancs corrigée");
  if (exposureStops >= 0.15) notes.push("Photo éclaircie");
  else if (exposureStops <= -0.15) notes.push("Surexposition réduite");
  if (black >= 8 || white <= 245) notes.push("Contraste rééquilibré");
  if (shadows >= 0.1) notes.push("Zones sombres débouchées");
  if (highlights >= 0.1) notes.push("Hautes lumières récupérées");
  if (rotation !== 0) notes.push(`Photo redressée (${rotation > 0 ? "+" : ""}${rotation.toString().replace(".", ",")}°)`);
  if (!crafted) notes.push("Couleurs ravivées, netteté optimisée");

  const changed = crafted ? notes.length > 1 : notes.length > 0 || wbShift >= 0.015 || Math.abs(exposureStops) >= 0.08;
  return {
    jpeg,
    width,
    height,
    adjustments: { whiteBalance: wb.map((g) => Math.round(g * 1000) / 1000) as [number, number, number], exposureStops: Math.round(exposureStops * 100) / 100, levels: [black, white], shadows: Math.round(shadows * 100) / 100, highlights: Math.round(highlights * 100) / 100, saturation, rotation },
    changed,
    notes,
    durationMs: Date.now() - started,
  };
}

/** Prototype switch (TEST/staging only until the owner decides): PHOTO_STUDIO=1. */
export function photoStudioEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.PHOTO_STUDIO === "1";
}

/** Free page: a screen-sized preview. Paid: the full stored size, downloadable. */
export const STUDIO_PREVIEW_MAX = 960;
export const STUDIO_FULL_MAX = 1280;
