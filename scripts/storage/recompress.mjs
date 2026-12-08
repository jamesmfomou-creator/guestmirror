// One-off recompression of the photos stored before 2026-12-08 (same settings as new photos:
// 1280 px long edge, JPEG q75, lib/imageOptimize.ts optimizeForStorage).
//
//   node scripts/storage/recompress.mjs <test|prod> plan      read-only: candidates
//   node scripts/storage/recompress.mjs <test|prod> backup    downloads every original (MD5 checked)
//   node scripts/storage/recompress.mjs <test|prod> apply     re-encodes from the backup, overwrites IN PLACE (prod: --confirm-prod)
//   node scripts/storage/recompress.mjs <test|prod> verify    every reference resolves, served by signed URL, new totals
//   node scripts/storage/recompress.mjs <test|prod> rollback  puts every original back, byte for byte
//
// Same path, same references: no row changes, nothing moves between accounts. Only photos of analyses are
// candidates: never Pro property photos (properties/..., sent again to the AI at full quality) and never the
// new content-addressed photos (u/..., already at these settings; their name is the hash of their bytes).
// A file is only rewritten when the new version is at least 15 % smaller. Output: ~/Desktop/guestmirror-stockage/<target>/recompression/.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";

const [target, mode] = process.argv.slice(2);
if (!["test", "prod"].includes(target) || !["plan", "backup", "apply", "verify", "rollback"].includes(mode)) {
  console.error("usage: recompress.mjs <test|prod> <plan|backup|apply|verify|rollback> [--confirm-prod]");
  process.exit(1);
}
if (target === "prod" && ["apply", "rollback"].includes(mode) && !process.argv.includes("--confirm-prod")) {
  console.error("Production: --confirm-prod required (owner's go).");
  process.exit(1);
}
const env = Object.fromEntries(
  fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split("\n").filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => { const i = l.indexOf("="); return [l.slice(0, i), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")]; })
);
const sb = createClient(target === "test" ? env.TEST_SUPABASE_URL : env.NEXT_PUBLIC_SUPABASE_URL, target === "test" ? env.TEST_SUPABASE_SERVICE_ROLE_KEY : env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const bucket = sb.storage.from("listing-screenshots");
const OUT = path.join(os.homedir(), "Desktop", "guestmirror-stockage", target, "recompression");
const ORIG = path.join(OUT, "originaux");
fs.mkdirSync(ORIG, { recursive: true });
const MB = (b) => (b / 1e6).toFixed(1) + " Mo";
const writeJson = (n, d) => fs.writeFileSync(path.join(OUT, n), JSON.stringify(d, null, 1));
const readJson = (n) => JSON.parse(fs.readFileSync(path.join(OUT, n), "utf8"));
const md5 = (b) => crypto.createHash("md5").update(b).digest("hex");
const MIN_GAIN = 0.15;

async function listAll() {
  const out = [];
  async function walk(prefix) {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await bucket.list(prefix, { limit: 1000, offset, sortBy: { column: "name", order: "asc" } });
      if (error) throw new Error(`list ${prefix}: ${error.message}`);
      const dirs = [];
      for (const it of data) {
        const p = prefix ? `${prefix}/${it.name}` : it.name;
        if (it.id === null || !it.metadata) dirs.push(p);
        else out.push({ path: p, size: Number(it.metadata.size ?? 0), etag: String(it.metadata.eTag ?? "").replace(/"/g, ""), mime: it.metadata.mimetype });
      }
      for (let i = 0; i < dirs.length; i += 8) await Promise.all(dirs.slice(i, i + 8).map(walk));
      if (data.length < 1000) break;
    }
  }
  await walk("");
  return out;
}
async function referencedPaths() {
  const set = new Set();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("analysis_images").select("storage_path").order("id").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const r of data) set.add(r.storage_path);
    if (data.length < 1000) break;
  }
  return set;
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await fn(items[i++]); }));
}
async function download(p) {
  for (let i = 0; i < 3; i++) {
    const { data, error } = await bucket.download(p);
    if (!error && data) return Buffer.from(await data.arrayBuffer());
    await new Promise((r) => setTimeout(r, 500 * (i + 1)));
  }
  throw new Error(`download failed: ${p}`);
}
export const encode = (buf) => sharp(buf).rotate().resize({ width: 1280, height: 1280, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 75, mozjpeg: true }).toBuffer();

if (mode === "plan") {
  const [objects, refs] = await Promise.all([listAll(), referencedPaths()]);
  const candidates = objects.filter((o) => refs.has(o.path) && !o.path.startsWith("u/") && !o.path.startsWith("properties/"));
  writeJson("plan.json", candidates);
  console.log(`[${target}] ${candidates.length} photos candidates (${MB(candidates.reduce((s, o) => s + o.size, 0))}) sur ${objects.length} fichiers (${MB(objects.reduce((s, o) => s + o.size, 0))})`);
}

if (mode === "backup") {
  const plan = readJson("plan.json");
  const problems = [];
  await pool(plan, 6, async (o) => {
    const dest = path.join(ORIG, o.path);
    if (fs.existsSync(dest) && md5(fs.readFileSync(dest)) === o.etag) return;
    const buf = await download(o.path);
    if (/^[0-9a-f]{32}$/.test(o.etag) && md5(buf) !== o.etag) problems.push(o.path);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, buf);
  });
  writeJson("backup-report.json", { at: new Date().toISOString(), files: plan.length, problems });
  console.log(`[${target}] originaux sauvegardés : ${plan.length - problems.length}/${plan.length} (MD5 vérifié) dans ${ORIG}`);
  if (problems.length) process.exit(2);
}

if (mode === "apply") {
  if (readJson("backup-report.json").problems.length) throw new Error("backup has problems");
  const plan = readJson("plan.json");
  const live = new Map((await listAll()).map((o) => [o.path, o]));
  const log = { started_at: new Date().toISOString(), rewritten: [], kept: [], skipped: [] };
  await pool(plan, 4, async (o) => {
    const cur = live.get(o.path);
    const file = path.join(ORIG, o.path);
    if (!cur || cur.etag !== o.etag || !fs.existsSync(file)) { log.skipped.push({ path: o.path, why: "changed since backup or no backup" }); return; }
    const orig = fs.readFileSync(file);
    let next;
    try { next = await encode(orig); } catch { log.skipped.push({ path: o.path, why: "undecodable" }); return; }
    if (next.length > orig.length * (1 - MIN_GAIN)) { log.kept.push(o.path); return; }
    const { error } = await bucket.upload(o.path, next, { contentType: "image/jpeg", upsert: true, cacheControl: "3600" });
    if (error) { log.skipped.push({ path: o.path, why: error.message }); return; }
    log.rewritten.push({ path: o.path, before: orig.length, after: next.length, mime: o.mime });
  });
  log.finished_at = new Date().toISOString();
  writeJson("apply-log.json", log);
  const before = log.rewritten.reduce((s, r) => s + r.before, 0), after = log.rewritten.reduce((s, r) => s + r.after, 0);
  console.log(`[${target}] recompressées : ${log.rewritten.length} (${MB(before)} → ${MB(after)}, −${MB(before - after)}); gardées telles quelles (gain < 15 %) : ${log.kept.length}; ignorées : ${log.skipped.length}`);
}

if (mode === "verify") {
  const [objects, refs] = await Promise.all([listAll(), referencedPaths()]);
  const have = new Set(objects.map((o) => o.path));
  const missing = [...refs].filter((p) => p && !have.has(p));
  const log = fs.existsSync(path.join(OUT, "apply-log.json")) ? readJson("apply-log.json") : { rewritten: [] };
  const sample = log.rewritten.filter((_, i) => i % Math.max(1, Math.floor(log.rewritten.length / 200)) === 0).slice(0, 200);
  let ok = 0, decoded = 0;
  await pool(sample, 6, async (r) => {
    const { data } = await bucket.createSignedUrl(r.path, 60);
    if (!data?.signedUrl) return;
    const res = await fetch(data.signedUrl);
    if (!res.ok) return;
    ok++;
    const buf = Buffer.from(await res.arrayBuffer());
    const m = await sharp(buf).metadata().catch(() => null);
    if (m && m.width > 0) decoded++;
  });
  const total = objects.reduce((s, o) => s + o.size, 0);
  writeJson("verify.json", { at: new Date().toISOString(), files: objects.length, bytes: total, references_without_file: missing.length, sample: sample.length, served: ok, decoded });
  console.log(`[${target}] bucket ${objects.length} fichiers ${MB(total)}; références sans fichier : ${missing.length}; échantillon recompressé servi : ${ok}/${sample.length}, décodable : ${decoded}/${sample.length}`);
}

if (mode === "rollback") {
  const log = readJson("apply-log.json");
  let n = 0;
  await pool(log.rewritten, 6, async (r) => {
    const { error } = await bucket.upload(r.path, fs.readFileSync(path.join(ORIG, r.path)), { contentType: r.mime || "image/jpeg", upsert: true });
    if (error) throw new Error(`${r.path}: ${error.message}`);
    n++;
  });
  console.log(`[${target}] retour arrière : ${n} originaux remis en place`);
}
