// GuestMirror photo studio (prototype, PHOTO_STUDIO=1): non-generative
// enhancement of the host's own listing photos.
//
// The corrections a photographer makes in Lightroom before delivering, and
// only those. Nothing is added, removed or invented. Every output pixel comes
// from the same place in the input: tone and colour are changed, and the
// geometry may be levelled or have its converging verticals straightened.
// No AI model, no external service: sharp (libvips), already a dependency.
//
// v3 (iteration 3), adaptive:
//  - colour cast measured on near-grey surfaces (walls, ceilings, linen), not
//    on the whole frame, so a red sofa is not "corrected";
//  - global exposure and levels;
//  - local tone mapping: dark areas of the room are lifted more than bright
//    ones, and window highlights are held back (a smooth luminance base,
//    halo-limited);
//  - local contrast ("clarity") on mid-tones only;
//  - levelling of a slightly crooked camera, and correction of converging
//    verticals (camera pointed up/down) when both sides of the frame agree;
//  - light sharpening of the luminance.
// Every correction is bounded and scaled down on photos that are already
// crafted (professional work), and every note shown to the host is checked
// against what the output pixels actually show.

import sharp from "sharp";

export interface StudioAdjustments {
  /** Channel gains applied for white balance, [r, g, b] (1 = none). */
  whiteBalance: [number, number, number];
  /** Global exposure gain in stops (+ = brighter). */
  exposureStops: number;
  /** Black / white points used to stretch the tones (0..255). */
  levels: [number, number];
  /** Local shadow lift, in stops at the darkest areas (0 = none). */
  shadows: number;
  /** Local highlight compression, in stops at the brightest areas (0 = none). */
  highlights: number;
  /** Local contrast amount (0 = none). */
  clarity: number;
  /** Saturation factor (1 = none). */
  saturation: number;
  /** Rotation applied to level verticals, in degrees (0 = none). */
  rotation: number;
  /** Converging verticals corrected, in degrees of lean at the frame edges (0 = none). */
  keystone: number;
}

/** What the output pixels show compared with the input (same framing, before geometry). */
export interface StudioMeasured {
  medianBefore: number;
  medianAfter: number;
  /** 10th percentile of luma: the room's shadows. */
  shadowsBefore: number;
  shadowsAfter: number;
  /** Share of near-white pixels (blown windows, lamps). */
  clippedBefore: number;
  clippedAfter: number;
  /** Colour cast of near-grey surfaces, Euclidean distance from neutral in 8-bit units. */
  castBefore: number;
  castAfter: number;
  /** Mean local contrast (absolute luma difference to a 3 px blur). */
  detailBefore: number;
  detailAfter: number;
  /** Share of blue-sky pixels in the top third of the original: an exterior shot (facade, street, terrace view). */
  skyShare: number;
}

export interface StudioResult {
  jpeg: Buffer;
  width: number;
  height: number;
  adjustments: StudioAdjustments;
  measured: StudioMeasured;
  /** Whether the result differs enough from the original to be worth showing. */
  changed: boolean;
  /** 0..100, how visible the improvement is: used to put the most striking photo forward. */
  impact: number;
  /** Human-readable list of what was corrected, in French, for the UI. Each is verified on the output. */
  notes: string[];
  durationMs: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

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

// ---------------------------------------------------------------------------
// Geometry: lean of near-vertical lines (door frames, walls, windows) as a
// function of their horizontal position. A crooked camera leans every line
// the same way (rotation); a camera pointed up or down leans lines more the
// closer they are to the edges, in opposite directions (keystone). A robust
// weighted line fit, lean = rotation + keystone * u, u = -1 (left) .. +1
// (right), says which.

interface LineFit {
  rotation: number;
  /** Lean at the right edge due to perspective, in degrees (left edge: the opposite). */
  keystone: number;
  /** Share of edge strength the fit explains within 1 degree. */
  agreement: number;
  /** Share of edge strength in the outer thirds (keystone needs lines there). */
  outer: number;
  /** Enough near-vertical edges to say anything. */
  enough: boolean;
}

async function fitLines(input: Buffer): Promise<LineFit> {
  const W = 320;
  const { data, info } = await sharp(input).rotate().resize({ width: W }).greyscale().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const us: number[] = [];
  const ts: number[] = [];
  const ws: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = data[i - w + 1] + 2 * data[i + 1] + data[i + w + 1] - data[i - w - 1] - 2 * data[i - 1] - data[i + w - 1];
      const gy = data[i + w - 1] + 2 * data[i + w] + data[i + w + 1] - data[i - w - 1] - 2 * data[i - w] - data[i - w + 1];
      const mag = Math.hypot(gx, gy);
      if (mag < 120) continue;
      // A vertical edge has a horizontal gradient: its angle from the x axis is the line's lean.
      let tilt = (Math.atan2(gy, gx) * 180) / Math.PI;
      if (tilt > 90) tilt -= 180;
      if (tilt < -90) tilt += 180;
      if (Math.abs(tilt) > 8) continue;
      us.push((x - (w - 1) / 2) / ((w - 1) / 2));
      ts.push(tilt);
      ws.push(mag);
    }
  }
  const none: LineFit = { rotation: 0, keystone: 0, agreement: 0, outer: 0, enough: false };
  if (us.length < w * h * 0.01) return none;
  // Weighted least squares, then refit without the outliers (curved objects, foliage, diagonals).
  let a = 0, b = 0;
  for (let pass = 0; pass < 3; pass++) {
    let sw = 0, su = 0, st = 0, suu = 0, sut = 0;
    for (let k = 0; k < us.length; k++) {
      if (pass > 0 && Math.abs(ts[k] - (a + b * us[k])) > (pass === 1 ? 2.5 : 1.2)) continue;
      const wt = ws[k];
      sw += wt; su += wt * us[k]; st += wt * ts[k]; suu += wt * us[k] * us[k]; sut += wt * us[k] * ts[k];
    }
    if (sw === 0) return none;
    const den = sw * suu - su * su;
    b = den > 1e-9 ? (sw * sut - su * st) / den : 0;
    a = (st - b * su) / sw;
  }
  let total = 0, good = 0, outer = 0;
  for (let k = 0; k < us.length; k++) {
    total += ws[k];
    if (Math.abs(ts[k] - (a + b * us[k])) <= 1) {
      good += ws[k];
      if (Math.abs(us[k]) > 0.33) outer += ws[k];
    }
  }
  return { rotation: Math.round(a * 10) / 10, keystone: Math.round(b * 10) / 10, agreement: good / total, outer: good > 0 ? outer / good : 0, enough: true };
}

/**
 * Dominant tilt of near-vertical lines, in degrees. 0 when there is no clear,
 * small tilt (outdoor shots, curved subjects): levelling must never be a guess.
 */
export async function verticalTilt(input: Buffer): Promise<number> {
  return (await geometryFor(input)).rotation;
}

/**
 * Geometry to apply: a rotation (whole frame leans one way) and/or a keystone
 * (verticals converge: camera pointed up or down). Only when most of the
 * frame's vertical lines agree with the fit and the correction is small.
 */
export async function geometryFor(input: Buffer): Promise<{ rotation: number; keystone: number }> {
  const f = await fitLines(input);
  if (!f.enough || f.agreement < 0.4) return { rotation: 0, keystone: 0 };
  const rotation = Math.abs(f.rotation) >= 0.4 && Math.abs(f.rotation) <= 4 ? f.rotation : 0;
  const keystone = f.outer >= 0.35 && Math.abs(f.keystone) >= 1 && Math.abs(f.keystone) <= 6 ? f.keystone : 0;
  return { rotation, keystone };
}

/**
 * Straighten converging verticals: each row is scaled horizontally around the
 * centre, by an amount that grows toward the edge where lines converge. Only
 * a magnification (never a shrink), so no empty corner is created, and 75 %
 * of the measured lean is corrected: architectural photographers keep a hint
 * of perspective, a fully "corrected" room looks top-heavy.
 */
function unKeystone(rgb: Buffer, w: number, h: number, keystoneDeg: number): Buffer {
  const out = Buffer.alloc(w * h * 3);
  // A line at the frame edge moves by h*tan(lean) over the height, against a half-width of w/2.
  const lean = Math.tan((Math.abs(keystoneDeg) * Math.PI) / 180) * 0.75;
  const k = clamp((h * lean) / (0.5 * w), 0, 0.12);
  // keystone < 0: tops lean inward (left leans right, right leans left) = camera pointed up -> widen the top.
  const topNarrow = keystoneDeg < 0;
  const cx = (w - 1) / 2;
  for (let y = 0; y < h; y++) {
    const t = topNarrow ? 1 - y / (h - 1) : y / (h - 1);
    const s = 1 - k * t; // source scale (< 1 = magnify this row)
    for (let x = 0; x < w; x++) {
      const sx = cx + (x - cx) * s;
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      const a = (y * w + clamp(x0, 0, w - 1)) * 3;
      const b = (y * w + clamp(x0 + 1, 0, w - 1)) * 3;
      const o = (y * w + x) * 3;
      out[o] = rgb[a] + (rgb[b] - rgb[a]) * fx;
      out[o + 1] = rgb[a + 1] + (rgb[b + 1] - rgb[a + 1]) * fx;
      out[o + 2] = rgb[a + 2] + (rgb[b + 2] - rgb[a + 2]) * fx;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------

interface Stats {
  median: number;
  p10: number;
  clipped: number;
  cast: number;
  detail: number;
}

async function statsOf(rgb: Buffer, w: number, h: number): Promise<Stats> {
  const n = w * h;
  const hist = new Uint32Array(256);
  const y8 = Buffer.alloc(n);
  let gr = 0, gg = 0, gb = 0, greys = 0, clipped = 0;
  for (let i = 0; i < n; i++) {
    const r = rgb[i * 3], g = rgb[i * 3 + 1], b = rgb[i * 3 + 2];
    const y = luma(r, g, b);
    y8[i] = Math.round(y);
    hist[y8[i]]++;
    if (y >= 248) clipped++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (y > 50 && y < 230 && mx - mn < 0.22 * y + 10) {
      gr += r; gg += g; gb += b; greys++;
    }
  }
  let cast = 0;
  if (greys > n * 0.02) {
    const mr = gr / greys, mg = gg / greys, mb = gb / greys;
    const m = (mr + mg + mb) / 3;
    cast = Math.hypot(mr - m, mg - m, mb - m);
  }
  const blurred = await sharp(y8, { raw: { width: w, height: h, channels: 1 } }).blur(3).extractChannel(0).raw().toBuffer();
  let d = 0;
  for (let i = 0; i < n; i += 3) d += Math.abs(y8[i] - blurred[i]);
  return { median: percentile(hist, n, 0.5), p10: percentile(hist, n, 0.1), clipped: clipped / n, cast, detail: d / Math.ceil(n / 3) };
}

/** Enhance one photo. `input` is any image sharp reads (the stored JPEG). */
export async function enhancePhoto(
  input: Buffer,
  opts: { maxDimension?: number; quality?: number; /** Download: 4:4:4 chroma, no colour detail lost. */ fullChroma?: boolean } = {}
): Promise<StudioResult> {
  const started = Date.now();
  const maxDimension = opts.maxDimension ?? 1280;

  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: maxDimension, height: maxDimension, fit: "inside", withoutEnlargement: true })
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const n = w * h;
  const ch = info.channels;
  const src = ch === 3 ? data : (() => {
    const b = Buffer.alloc(n * 3);
    for (let i = 0; i < n; i++) {
      b[i * 3] = data[i * ch]; b[i * 3 + 1] = data[i * ch + 1]; b[i * 3 + 2] = data[i * ch + 2];
    }
    return b;
  })();

  // ---- Measure.
  const hist = new Uint32Array(256);
  let sy = 0, syy = 0, srg = 0, srg2 = 0, syb = 0, syb2 = 0;
  let gr = 0, gg = 0, gb = 0, greys = 0, mr0 = 0, mg0 = 0, mb0 = 0, mids = 0;
  for (let i = 0; i < n; i++) {
    const r = src[i * 3], g = src[i * 3 + 1], b = src[i * 3 + 2];
    const y = luma(r, g, b);
    hist[Math.round(y)]++;
    sy += y;
    syy += y * y;
    // Colourfulness (Hasler & Süsstrunk opponent channels): vivid, deliberately graded photos score high.
    const rg = r - g, yb = 0.5 * (r + g) - b;
    srg += rg; srg2 += rg * rg; syb += yb; syb2 += yb * yb;
    if (y > 40 && y < 225) {
      mr0 += r; mg0 += g; mb0 += b; mids++;
      // Near-grey surfaces (white walls, ceilings, linen) tell the colour of the light; a red sofa does not.
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx - mn < 0.22 * y + 10) {
        gr += r; gg += g; gb += b; greys++;
      }
    }
  }
  // Blue sky in the top third (facade, street, view): the free page prefers an interior to show the retouch.
  let sky = 0;
  const skyRows = Math.max(1, Math.floor(h / 3));
  for (let i = 0; i < w * skyRows; i++) {
    const r = src[i * 3], g = src[i * 3 + 1], b = src[i * 3 + 2];
    if (b > r + 18 && b >= g - 4 && luma(r, g, b) > 95) sky++;
  }
  const skyShare = sky / (w * skyRows);
  const lo = percentile(hist, n, 0.004);
  // White point from the 99.9th percentile: stretching to a lower one would burn the brightest surfaces.
  const hi = percentile(hist, n, 0.999);
  const median = percentile(hist, n, 0.5);
  const lumaStdev = Math.sqrt(Math.max(0, syy / n - (sy / n) ** 2));
  const colourSpread = Math.sqrt(Math.max(0, srg2 / n - (srg / n) ** 2) + Math.max(0, syb2 / n - (syb / n) ** 2));
  // A photo that already uses the whole tonal range with real contrast was shot or edited with care (often by a
  // professional, e.g. a dusk exterior): it only gets a light touch, so the studio never "un-does" good work.
  const crafted = (lo <= 8 && hi >= 246 && lumaStdev >= 58 && median >= 60 && median <= 175) || colourSpread >= 80;
  const darkShare = (() => { let s = 0; for (let i = 0; i < 50; i++) s += hist[i]; return s / n; })();
  const brightShare = (() => { let s = 0; for (let i = 235; i < 256; i++) s += hist[i]; return s / n; })();
  const clippedShare = (() => { let s = 0; for (let i = 250; i < 256; i++) s += hist[i]; return s / n; })();
  const night = median < 70 && brightShare > 0.01;

  // ---- White balance. Grey surfaces when there are enough of them (strong, reliable), otherwise the mid-tone
  // average (weaker: it is biased by coloured furniture). Bounded, and a touch of warmth is kept: a warm evening light
  // is part of the photo, a blue/green phone cast is not.
  let wb: [number, number, number] = [1, 1, 1];
  {
    const useGreys = greys > n * 0.04;
    const cnt = useGreys ? greys : mids;
    if (cnt > n * 0.15 || useGreys) {
      const mr = (useGreys ? gr : mr0) / cnt, mg = (useGreys ? gg : mg0) / cnt, mb = (useGreys ? gb : mb0) / cnt;
      const grey = (mr + mg + mb) / 3;
      const strength = crafted || night ? 0.2 : useGreys ? 0.75 : 0.45;
      wb = [mr, mg, mb].map((m) => clamp(1 + (grey / m - 1) * strength, 0.88, 1.12)) as [number, number, number];
      wb[2] = Math.min(wb[2], 1.05);
      // Keep the overall brightness: white balance moves colours, exposure is decided below.
      const k = luma(mr, mg, mb) / Math.max(1, luma(mr * wb[0], mg * wb[1], mb * wb[2]));
      wb = wb.map((g) => g * k) as [number, number, number];
    }
  }

  // ---- Levels: stretch to the used range, never by more than 25 black / 20 white levels.
  const black = clamp(lo, 0, 25);
  const white = clamp(hi, 235, 255);

  // ---- Global exposure: listing photos sell light. Median toward ~138, the local tone mapping below brings the
  // dark corners the rest of the way. Never darken a normal photo, only a genuinely over-exposed one; a night shot
  // stays a night shot.
  const stretchedMedian = ((median - black) / Math.max(1, white - black)) * 255;
  let exposureStops = stretchedMedian > 4 ? Math.log2(138 / stretchedMedian) : 0;
  exposureStops =
    stretchedMedian > 185 ? clamp(Math.log2(175 / stretchedMedian), -0.3, 0) : clamp(exposureStops, 0, night ? 0.25 : crafted ? 0.12 : 0.75);

  // ---- Local tone mapping amounts (stops at the darkest / brightest areas).
  const shadows = night ? clamp(darkShare * 0.8, 0, 0.25) : clamp(0.22 + (darkShare - 0.04) * 2.6, 0, crafted ? 0.2 : 0.9);
  // Highlights are only held back where they actually burn (windows, lamps): white walls must stay white.
  const highlights = clamp((clippedShare - 0.004) * 8, 0, crafted ? 0.15 : 0.45);
  const clarity = crafted ? 0.1 : night ? 0.15 : 0.35;
  // Global contrast after the local lift (a lifted room must not look flat), and vibrance: dull colours gain more than vivid ones.
  const contrast = crafted ? 0.12 : night ? 0.15 : 0.32;
  // Already colourful photos (bold walls, vivid textiles, sunsets) keep their colours as they are.
  const vivid = colourSpread >= 55;
  const vibrance = crafted || vivid ? 0.03 : 0.16;
  const saturation = crafted || vivid ? 1 : 1.04;

  // Global tone LUT: levels -> exposure (roll-off, no hard clipping) -> gentle S-curve.
  const gain = Math.pow(2, exposureStops);
  const lut = new Float64Array(256);
  for (let v = 0; v < 256; v++) {
    let x = clamp((v - black) / Math.max(1, white - black), 0, 1);
    x = 1 - Math.pow(1 - x, gain);
    lut[v] = clamp(x, 0, 1) * 255;
  }

  // ---- Pass 1: white balance + global tone, on luminance ratio so hues are kept.
  const rgb = new Float32Array(n * 3);
  const y1 = Buffer.alloc(n);
  for (let i = 0; i < n; i++) {
    const r = src[i * 3] * wb[0], g = src[i * 3 + 1] * wb[1], b = src[i * 3 + 2] * wb[2];
    const y = luma(r, g, b);
    const yi = clamp(Math.round(y), 0, 255);
    const ratio = y > 0.5 ? lut[yi] / y : 1;
    rgb[i * 3] = r * ratio; rgb[i * 3 + 1] = g * ratio; rgb[i * 3 + 2] = b * ratio;
    y1[i] = clamp(Math.round(lut[yi]), 0, 255);
  }

  // Smooth luminance base (the room's lighting, not its details): quarter size, blurred, back to full size.
  // sharp returns single-channel raw input as 3 channels: extractChannel(0) keeps one byte per pixel.
  const qw = Math.max(8, Math.round(w / 4)), qh = Math.max(8, Math.round(h / 4));
  const base = await sharp(y1, { raw: { width: w, height: h, channels: 1 } })
    .resize(qw, qh, { kernel: "linear" })
    .blur(Math.max(2, qw / 60))
    .resize(w, h, { kernel: "linear" })
    .extractChannel(0)
    .raw()
    .toBuffer();
  // Local contrast works at the scale of objects (a few dozen pixels), not of pixels: a small radius would only
  // amplify JPEG noise and grain on plain walls.
  const mid = await sharp(y1, { raw: { width: w, height: h, channels: 1 } }).blur(Math.max(4, w / 90)).extractChannel(0).raw().toBuffer();

  // ---- Pass 2: local tone mapping + clarity + saturation.
  const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const y = y1[i] / 255;
    // Halo limit: the base never strays far from the pixel itself (a dark wall next to a bright window is still lifted).
    const bRaw = base[i] / 255;
    const bse = clamp(bRaw, y - 0.25, y + 0.25);
    const yo = luma(src[i * 3], src[i * 3 + 1], src[i * 3 + 2]) / 255;
    // Highlights with detail are held back; a fully blown area (no detail to recover) stays white, not dirty grey.
    const ev = shadows * smooth(0.45, 0.05, bse) - highlights * smooth(0.82, 0.98, bse) * smooth(0.8, 0.95, y) * (1 - smooth(0.97, 0.995, yo));
    let y2 = y * Math.pow(2, ev);
    // Roll-off so lifted tones never clip (only the lift is compressed: whites stay white).
    if (ev > 0 && y2 > 0.85) y2 = Math.max(y, 0.85 + (1 - Math.exp(-(y2 - 0.85) / 0.15)) * 0.15);
    // Global S-curve.
    y2 = y2 - (contrast * Math.sin(2 * Math.PI * clamp(y2, 0, 1))) / (2 * Math.PI);
    // Clarity: a bounded share of local contrast, mid-tones only, with a dead zone so flat surfaces (noise) are left alone.
    const d = y - mid[i] / 255;
    const detail = clamp(Math.sign(d) * Math.max(0, Math.abs(d) - 0.012), -0.06, 0.06);
    y2 += clarity * detail * 4 * y2 * (1 - y2);
    // Highlight shoulder: a surface that was not white does not become white (texture of walls, linen, sky kept).
    if (yo < 0.975 && y2 > 0.93) y2 = 0.93 + (1 - Math.exp(-(y2 - 0.93) / 0.045)) * 0.045;
    y2 = clamp(y2, 0, 1);
    const ratio = y > 0.002 ? y2 / y : 1;
    let r = rgb[i * 3] * ratio, g = rgb[i * 3 + 1] * ratio, b = rgb[i * 3 + 2] * ratio;
    const yy = luma(r, g, b);
    const mx = Math.max(r, g, b);
    const sat = mx > 1 ? (mx - Math.min(r, g, b)) / mx : 0;
    const k = saturation * (1 + vibrance * (1 - sat));
    r = yy + (r - yy) * k;
    g = yy + (g - yy) * k;
    b = yy + (b - yy) * k;
    // Gamut protection: a channel pushed past white or black is not clipped (that flattens and shifts saturated
    // colours) -- the colour's chroma is reduced around its luminance until it fits.
    const hiCh = Math.max(r, g, b), loCh = Math.min(r, g, b);
    let f = 1;
    if (hiCh > 252) f = yy >= 252 ? 0 : Math.min(f, (252 - yy) / (hiCh - yy));
    if (loCh < 0) f = Math.min(f, yy / Math.max(1e-6, yy - loCh));
    if (f < 1) {
      r = yy + (r - yy) * f;
      g = yy + (g - yy) * f;
      b = yy + (b - yy) * f;
    }
    out[i * 3] = clamp(Math.round(r), 0, 255);
    out[i * 3 + 1] = clamp(Math.round(g), 0, 255);
    out[i * 3 + 2] = clamp(Math.round(b), 0, 255);
  }

  // ---- What actually changed, measured on the pixels (same framing).
  const [sIn, sOut] = await Promise.all([statsOf(src, w, h), statsOf(out, w, h)]);

  // ---- Geometry: keystone (JS warp, magnification only), then levelling (rotation + crop of the empty corners).
  const geo = crafted ? { rotation: 0, keystone: 0 } : await geometryFor(input).catch(() => ({ rotation: 0, keystone: 0 }));
  const warped = geo.keystone !== 0 ? unKeystone(out, w, h, geo.keystone) : out;
  let img = sharp(warped, { raw: { width: w, height: h, channels: 3 } });
  let width = w;
  let height = h;
  if (geo.rotation !== 0) {
    const rad = (Math.abs(geo.rotation) * Math.PI) / 180;
    const rotated = await img.rotate(-geo.rotation, { background: "#000" }).toBuffer({ resolveWithObject: true });
    // Largest axis-aligned rectangle of the original aspect inside the rotated image.
    const scale = Math.min(w / (w * Math.cos(rad) + h * Math.sin(rad)), h / (w * Math.sin(rad) + h * Math.cos(rad))) * 0.995;
    const ew = Math.floor(w * scale), eh = Math.floor(h * scale);
    const left = Math.floor((rotated.info.width - ew) / 2), top = Math.floor((rotated.info.height - eh) / 2);
    img = sharp(rotated.data, { raw: { width: rotated.info.width, height: rotated.info.height, channels: rotated.info.channels as 3 } }).extract({
      left,
      top,
      width: ew,
      height: eh,
    });
    width = ew;
    height = eh;
  }
  // Output sharpening only on soft photos: phone photos are already sharpened, a second pass makes halos.
  if (sIn.detail < 3) img = img.sharpen({ sigma: 0.5, m1: 0.35, m2: 0.7 });
  const jpeg = await img
    .jpeg({ quality: opts.quality ?? 86, mozjpeg: true, ...(opts.fullChroma ? { chromaSubsampling: "4:4:4" } : {}) })
    .toBuffer();

  // ---- Notes: only what the output pixels confirm.
  const notes: string[] = [];
  if (crafted) notes.push("Photo déjà soignée : retouche légère");
  if (sOut.median - sIn.median >= 8) notes.push("Photo éclaircie");
  else if (sIn.median - sOut.median >= 8) notes.push("Surexposition réduite");
  if (sOut.p10 - sIn.p10 >= 6) notes.push("Zones sombres débouchées");
  if (sIn.clipped >= 0.01 && sOut.clipped <= sIn.clipped * 0.7) notes.push("Fenêtres et lampes moins brûlées");
  if (sIn.cast >= 4 && sOut.cast <= sIn.cast * 0.7) notes.push("Dominante de couleur corrigée");
  if (sOut.detail >= sIn.detail * 1.08) notes.push("Contraste local renforcé");
  if (geo.keystone !== 0) notes.push("Verticales redressées");
  if (geo.rotation !== 0) notes.push(`Photo remise d'aplomb (${geo.rotation > 0 ? "+" : ""}${geo.rotation.toString().replace(".", ",")}°)`);

  // ---- Visible improvement (0..100): tonal change + cast removed + geometry, on what a viewer perceives.
  const impact = Math.round(
    clamp(
      Math.abs(sOut.median - sIn.median) * 0.9 +
        Math.max(0, sOut.p10 - sIn.p10) * 1.2 +
        Math.max(0, sIn.cast - sOut.cast) * 2.2 +
        Math.max(0, sIn.clipped - sOut.clipped) * 300 +
        Math.max(0, sOut.detail / Math.max(0.1, sIn.detail) - 1) * 40 +
        (geo.keystone !== 0 ? 12 : 0) +
        (geo.rotation !== 0 ? 8 : 0),
      0,
      100
    )
  );
  const verified = notes.filter((x) => !x.startsWith("Photo déjà soignée"));
  const changed = verified.length > 0 && impact >= 6;

  return {
    jpeg,
    width,
    height,
    adjustments: {
      whiteBalance: wb.map((g) => Math.round(g * 1000) / 1000) as [number, number, number],
      exposureStops: Math.round(exposureStops * 100) / 100,
      levels: [black, white],
      shadows: Math.round(shadows * 100) / 100,
      highlights: Math.round(highlights * 100) / 100,
      clarity,
      saturation,
      rotation: geo.rotation,
      keystone: geo.keystone,
    },
    measured: {
      medianBefore: sIn.median,
      medianAfter: sOut.median,
      shadowsBefore: sIn.p10,
      shadowsAfter: sOut.p10,
      clippedBefore: Math.round(sIn.clipped * 1000) / 1000,
      clippedAfter: Math.round(sOut.clipped * 1000) / 1000,
      castBefore: Math.round(sIn.cast * 10) / 10,
      castAfter: Math.round(sOut.cast * 10) / 10,
      detailBefore: Math.round(sIn.detail * 100) / 100,
      detailAfter: Math.round(sOut.detail * 100) / 100,
      skyShare: Math.round(skyShare * 1000) / 1000,
    },
    changed,
    impact,
    notes,
    durationMs: Date.now() - started,
  };
}

/** Prototype switch (TEST/staging only until the owner decides): PHOTO_STUDIO=1. */
export function photoStudioEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.PHOTO_STUDIO === "1";
}

/** Free page: a screen-sized preview. Paid: the full stored size (photos are stored at 1280 px max), downloadable. */
export const STUDIO_PREVIEW_MAX = 960;
/** Gallery tiles of the reveal: lighter, so the retouch step is ready quickly even on a cold server. */
export const STUDIO_SMALL_MAX = 640;
export const STUDIO_FULL_MAX = 1280;
/** Locked page: the other photos' retouched tiles (thumbnails only; 640 px and up are paid, the showcase aside). */
export const STUDIO_THUMB_MAX = 400;
