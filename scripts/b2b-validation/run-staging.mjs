// Authentic-listing validation, step 2: the approved real model calls on guestmirror-staging.
//   node scripts/b2b-validation/run-staging.mjs <manifest.imported.json> --approved [--stability=<platform>] [--b2c=0|2]
// 1) one batch with every imported property (2 at a time);  2) meanwhile N B2C analyses (default 2) made with
// GuestMirror's own licensed test photos (never the client's: their authorisation covers the B2B test only);
// 3) then a second, identical analysis of one property (stability, default: the first listing).
// B2B spending is capped by the database ledger (AI_BUDGET_USD on staging); B2C is not guarded by the ledger
// (B2C is unchanged) and is limited here to exactly 2 analyses. Progress and cost are read from the database.
// Prerequisites on staging (see docs/b2b-beta-validation.md): DEMO_MODE=false, B2B_MODE=beta, AI_BUDGET_USD,
// EMAIL_DELIVERY_DISABLED=1, AIRBNB_AUTO_FETCH_DISABLED=1, redeployed. No local test may run meanwhile.
// Requires: npm i --no-save pg playwright.
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
const [importedPath] = process.argv.slice(2);
if (!process.argv.includes("--approved")) { console.log("Not run: needs --approved (owner's final go). Nothing billed."); process.exit(0); }
const imp = JSON.parse(fs.readFileSync(importedPath, "utf8"));
const manifest = JSON.parse(fs.readFileSync(importedPath.replace(/\.imported\.json$/, ".json"), "utf8"));
const U = "https://guestmirror-staging.vercel.app";
const BY = fs.readFileSync(os.homedir() + "/.guestmirror-staging-bypass", "utf8").trim();
const { default: pg } = await import("pg"); const { chromium } = await import("playwright");
const env = Object.fromEntries(fs.readFileSync(new URL("../../.env.local", import.meta.url), "utf8").split("\n").filter((x) => /^[A-Z_]+=/.test(x)).map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1).replace(/^"|"$/g, "")]; }));
const u = new URL(env.TEST_SUPABASE_DB_URL); if (!u.hostname.includes("brascwgzqaxrpkdrlbji")) throw new Error("not the TEST database");
const db = new pg.Client({ connectionString: `postgresql://postgres.brascwgzqaxrpkdrlbji:${u.password}@aws-1-eu-north-1.pooler.supabase.com:5432/postgres`, ssl: { rejectUnauthorized: false } }); await db.connect();
const q = async (s, p = []) => (await db.query(s, p)).rows;
const t0 = Date.now(); const log = (...a) => console.log(`[${Math.round((Date.now() - t0) / 1000)}s]`, ...a);
const by = (p) => `${U}${p}${p.includes("?") ? "&" : "?"}x-vercel-protection-bypass=${BY}`;
// Safety: staging must answer in real mode only for what we send; the queue must hold nothing else.
const foreign = (await q(`select count(*)::int n from batch_items where status in ('queued','running')`))[0].n;
if (foreign) throw new Error(`${foreign} item(s) already queued in the TEST database: refusing to start`);

const b = await chromium.launch(); const ctx = await b.newContext();
await ctx.request.get(`${U}/?x-vercel-protection-bypass=${BY}&x-vercel-set-bypass-cookie=true`);
const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0"), salt = crypto.randomBytes(8).toString("hex");
await q(`insert into email_verifications (id, email, code_hash, expires_at, attempts, created_at) values ($1,$2,$3, now() + interval '10 minutes', 0, now())`, [crypto.randomUUID(), imp.email, `${salt}:${crypto.createHash("sha256").update(`${salt}:${imp.email}:${code}`).digest("hex")}`]);
if (!(await ctx.request.post(`${U}/api/access/verify`, { data: { email: imp.email, code } })).ok()) throw new Error("login");
const ids = Object.fromEntries(imp.listings.map((l) => [l.platform, l.propertyId]));
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) ?? `=${d}`).split("=")[1];
const stabilityPlatform = arg("stability", imp.listings[0].platform);
const b2cCount = Number(arg("b2c", 2));

async function waitBatch(batchId) {
  for (let i = 0; i < 90; i++) {
    await new Promise((x) => setTimeout(x, 20000));
    const items = await q(`select status, attempts, error_code from batch_items where batch_id=$1`, [batchId]);
    const led = (await q(`select coalesce(sum(case when status='settled' then actual_usd else reserved_usd end),0)::float used from ai_budget_ledger where scope='b2b' and created_at > $1`, [new Date(t0)]))[0].used;
    log(`B2B ledger since start ~$${led.toFixed(3)}`, JSON.stringify(items.map((x) => `${x.status}/${x.attempts}${x.error_code ? "/" + x.error_code : ""}`)));
    if (!items.some((x) => ["queued", "running"].includes(x.status))) return;
  }
  await ctx.request.post(by(`/api/pro/batches/${batchId}/cancel`)); log("timeout: batch cancelled");
}
// 1 + 2
const r1 = await (await ctx.request.post(`${U}/api/pro/batches`, { data: { propertyIds: imp.listings.map((l) => l.propertyId) } })).json();
if (!r1.batch) throw new Error("batch: " + JSON.stringify(r1).slice(0, 200));
log("batch 1", r1.batch.id);
// B2C probe photos: GuestMirror's own Unsplash-licensed test set (manifest.b2c_photos_dir), never the client's.
const b2cDir = manifest.b2c_photos_dir;
const photos = b2cCount ? fs.readdirSync(b2cDir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).sort().slice(0, 4).map((f) => ({ base64: fs.readFileSync(path.join(b2cDir, f)).toString("base64"), mediaType: /\.png$/i.test(f) ? "image/png" : "image/jpeg" })) : [];
const b2c = await Promise.all(Array.from({ length: b2cCount }, (_, i) => i).map(async (i) => {
  await new Promise((x) => setTimeout(x, 5000 + i * 3000));
  const s = Date.now();
  const r = await fetch(by("/api/analyze"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: `staging+b2c-conc-${Date.now()}-${i}@example.com`, images: photos }) });
  const j = await r.json().catch(() => ({}));
  return { i, status: r.status, id: j.id ?? null, error: j.error_code ?? null, ms: Date.now() - s, startS: Math.round((s - t0) / 1000) };
}));
log("B2C", JSON.stringify(b2c));
await waitBatch(r1.batch.id);
// 3 (stability): only if the first report of that property exists
const stabilityId = ids[stabilityPlatform];
const firstDone = stabilityId ? (await q(`select count(*)::int n from analyses where property_id=$1`, [stabilityId]))[0].n : 0;
let r2 = null;
if (firstDone) {
  r2 = await (await ctx.request.post(`${U}/api/pro/batches`, { data: { propertyIds: [stabilityId] } })).json();
  log(`batch 2 (stability, ${stabilityPlatform})`, r2.batch?.id); if (r2.batch) await waitBatch(r2.batch.id);
} else log(`stability run skipped: no first ${stabilityPlatform} report`);
const b2cEvents = await q(`select metadata from analytics_events where event_name like 'analysis_server_%' and created_at > $1 order by created_at`, [new Date(t0)]);
fs.writeFileSync(importedPath.replace(/\.imported\.json$/, ".run.json"), JSON.stringify({ startedAt: new Date(t0), batches: [r1.batch.id, r2?.batch?.id].filter(Boolean), b2c, b2cEvents }, null, 2));
log("done: now run report.mjs, then put staging back to DEMO_MODE=true and B2B_MODE=off and redeploy");
await b.close(); await db.end();
