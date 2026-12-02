// Authentic-listing validation, step 1: check the data, then (on request) import it as properties of a test
// Conciergerie account. NEVER launches an analysis.
//
//   node scripts/b2b-validation/import.mjs <manifest.json>             check only (default, nothing written)
//   node scripts/b2b-validation/import.mjs <manifest.json> --import    create the test account + properties + photos
//
// Import goes through a LOCAL server in demo mode (B2B_MODE=all, DEMO_MODE=true, TEST database), so the
// properties land in the TEST database the staging project reads. Requires (not project dependencies):
//   npm i --no-save pg playwright   and TEST_SUPABASE_DB_URL in .env.local.
import fs from "fs"; import path from "path"; import crypto from "crypto";

const [manifestPath, ...flags] = process.argv.slice(2);
if (!manifestPath) { console.log("usage: import.mjs <manifest.json> [--import]"); process.exit(1); }
const IMPORT = flags.includes("--import");
const LOCAL = process.env.B2B_IMPORT_URL ?? "http://localhost:3100";
const m = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const LIMITS = { airbnb: [1, 50], booking: [1, 60], abritel: [20, 40] }; // titles: platform limits used by the report
const MAX_PHOTOS = 10, MIN_PHOTOS = 4, MAX_B64 = 3_000_000;
const problems = [], notes = [];
const err = (k, s) => problems.push(`${k}: ${s}`);

if (!Array.isArray(m.listings) || m.listings.length < 1 || m.listings.length > 3) err("manifest", "1 to 3 listings expected");
const platforms = (m.listings ?? []).map((l) => l.platform);
if (new Set(platforms).size !== platforms.length) err("manifest", `one listing per platform (got ${platforms.join(",")})`);
const seenHashes = new Map();
for (const l of m.listings ?? []) {
  const k = l.key ?? "?";
  l.kind = l.kind ?? "manual";
  if (l.kind === "link") {
    // Real dashboard path: the page is read by GuestMirror at analysis time (Airbnb only, public data, first 5 photos).
    if (l.platform !== "airbnb" || !/^https:\/\/www\.airbnb\.[a-z.]+\/rooms\/\d+$/.test(l.url ?? "")) err(k, "link import: Airbnb room URL without tracking parameters expected");
    if (!l.authorization || l.authorization.includes("…") || l.authorization.includes("<")) err(k, "written authorization reference missing");
    if (!["excellente", "moyenne", "problemes", "inconnu"].includes(l.expected_tier)) err(k, "expected_tier must be excellente | moyenne | problemes | inconnu");
    l._files = [];
    continue;
  }
  if (!l.authorization || l.authorization.includes("…") || l.authorization.includes("<")) err(k, "written authorization reference missing");
  if (!["excellente", "moyenne", "problemes", "inconnu"].includes(l.expected_tier)) err(k, "expected_tier must be excellente | moyenne | problemes | inconnu");
  if (!l.name?.trim()) err(k, "name missing");
  if (!l.title?.trim()) err(k, "title missing");
  if (!l.description?.trim() || l.description.trim().length < 50) err(k, "description missing or shorter than 50 characters");
  if ((l.title ?? "").length > 300) err(k, "title longer than 300 characters (form limit)");
  if ((l.description ?? "").length > 8000) err(k, "description longer than 8,000 characters (form limit)");
  const [lo, hi] = LIMITS[l.platform] ?? [1, 999];
  const n = [...(l.title ?? "").trim()].length;
  if (n < lo || n > hi) notes.push(`${k}: current title is ${n} characters, outside the ${l.platform} limit ${lo}-${hi} (a finding for the report, not an error)`);
  let files = [];
  try { files = fs.readdirSync(l.photos_dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort(); } catch { err(k, `photos_dir not readable: ${l.photos_dir}`); }
  if (files.length < MIN_PHOTOS || files.length > MAX_PHOTOS) err(k, `${files.length} photos (expected ${MIN_PHOTOS} to ${MAX_PHOTOS}, in publication order: files are sorted by name)`);
  for (const f of files) {
    const buf = fs.readFileSync(path.join(l.photos_dir, f));
    if (buf.toString("base64").length > MAX_B64) err(k, `${f} too large (max ~2.2 MB)`);
    const h = crypto.createHash("sha256").update(buf).digest("hex");
    if (seenHashes.has(h) && seenHashes.get(h) !== k) err(k, `${f} is also a photo of ${seenHashes.get(h)}: never mix photos of different properties`);
    seenHashes.set(h, k);
  }
  l._files = files;
}
for (const n of notes) console.log("NOTE ", n);
for (const p of problems) console.log("ERROR", p);
if (problems.length) { console.log(`\n${problems.length} problem(s): nothing imported.`); process.exit(1); }
console.log(`\nManifest OK: ${m.listings.map((l) => `${l.key} (${l.platform}, ${l.kind === "link" ? "link import" : `${l._files.length} photos`})`).join(", ")}.`);
if (!IMPORT) { console.log("Check only. Re-run with --import to create the properties (no analysis is ever launched)."); process.exit(0); }

const { default: pg } = await import("pg"); const { chromium } = await import("playwright");
const env = Object.fromEntries(fs.readFileSync(new URL("../../.env.local", import.meta.url), "utf8").split("\n").filter((x) => /^[A-Z_]+=/.test(x)).map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1).replace(/^"|"$/g, "")]; }));
const u = new URL(env.TEST_SUPABASE_DB_URL); if (!u.hostname.includes("brascwgzqaxrpkdrlbji")) throw new Error("not the TEST database");
const db = new pg.Client({ connectionString: `postgresql://postgres.brascwgzqaxrpkdrlbji:${u.password}@aws-1-eu-north-1.pooler.supabase.com:5432/postgres`, ssl: { rejectUnauthorized: false } }); await db.connect();
const email = `staging+${m.account_tag ?? "authentic"}-${Date.now()}@example.com`;
await db.query(`insert into access_grants (email, kind, status, quota_per_period, paid_period_start, paid_period_end) values ($1,'conciergerie','active',6, now() - interval '1 day', now() + interval '29 days')`, [email]);
await db.query(`insert into b2b_beta_access (email, note) values ($1, 'authentic listings validation')`, [email]);
const b = await chromium.launch(); const ctx = await b.newContext();
const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0"), salt = crypto.randomBytes(8).toString("hex");
await db.query(`insert into email_verifications (id, email, code_hash, expires_at, attempts, created_at) values ($1,$2,$3, now() + interval '10 minutes', 0, now())`, [crypto.randomUUID(), email, `${salt}:${crypto.createHash("sha256").update(`${salt}:${email}:${code}`).digest("hex")}`]);
if (!(await ctx.request.post(`${LOCAL}/api/access/verify`, { data: { email, code } })).ok()) throw new Error("login on the local server failed");
const out = { email, importedAt: new Date().toISOString(), listings: [] };
for (const l of m.listings) {
  const f = l.facts ?? {};
  if (l.kind === "link") {
    const r = await ctx.request.post(`${LOCAL}/api/pro/properties`, { data: { kind: "link", url: l.url, name: l.name } });
    if (!r.ok()) throw new Error(`${l.key}: property ${r.status()} ${await r.text()}`);
    const { property } = await r.json();
    out.listings.push({ key: l.key, platform: l.platform, kind: "link", url: l.url, propertyId: property.id, expected_tier: l.expected_tier, expected_issues: l.expected_issues ?? [] });
    console.log("imported (link)", l.key, property.id);
    continue;
  }
  const res = await ctx.request.post(`${LOCAL}/api/pro/properties`, { data: { kind: "manual", name: l.name, platform: l.platform, title: l.title, description: l.description, city: f.city ?? null, propertyType: f.propertyType ?? null, guestCapacity: f.guestCapacity ? String(f.guestCapacity) : null } });
  if (!res.ok()) throw new Error(`${l.key}: property ${res.status()} ${await res.text()}`);
  const { property } = await res.json();
  for (const file of l._files) {
    const buf = fs.readFileSync(path.join(l.photos_dir, file));
    const mediaType = /\.png$/i.test(file) ? "image/png" : /\.webp$/i.test(file) ? "image/webp" : "image/jpeg";
    const up = await ctx.request.post(`${LOCAL}/api/pro/properties/${property.id}/images`, { data: { base64: buf.toString("base64"), mediaType }, timeout: 120000 });
    if (!up.ok()) throw new Error(`${l.key}: photo ${file} ${up.status()}`);
  }
  out.listings.push({ key: l.key, platform: l.platform, propertyId: property.id, photos: l._files.length, expected_tier: l.expected_tier, expected_issues: l.expected_issues ?? [], title: l.title, description: l.description, facts: f });
  console.log("imported", l.key, property.id, `${l._files.length} photos`);
}
fs.writeFileSync(manifestPath.replace(/\.json$/, ".imported.json"), JSON.stringify(out, null, 2));
console.log(`\nImported for ${email}. No analysis launched. Saved: ${manifestPath.replace(/\.json$/, ".imported.json")}`);
await b.close(); await db.end();
