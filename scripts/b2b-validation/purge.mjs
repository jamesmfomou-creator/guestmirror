// Deletes everything a validation test account left in the TEST project: its properties and their photos,
// its reports and their photos, batches, grant, beta access, verification codes and analytics events.
// Honours the retention commitment made to a beta-tester (deletion at the latest 30 days after the reports).
//
//   node scripts/b2b-validation/purge.mjs <manifest.imported.json>            dry run: lists what would go
//   node scripts/b2b-validation/purge.mjs <manifest.imported.json> --delete   deletes
//
// TEST project only (refuses any other). Storage files go through the Storage API (deleting rows alone would
// leave the files). Requires: npm i --no-save pg.
import fs from "fs";
const [importedPath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const DELETE = process.argv.includes("--delete");
const imp = JSON.parse(fs.readFileSync(importedPath, "utf8"));
const env = Object.fromEntries(fs.readFileSync(new URL("../../.env.local", import.meta.url), "utf8").split("\n").filter((x) => /^[A-Z_]+=/.test(x)).map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1).replace(/^"|"$/g, "")]; }));
const u = new URL(env.TEST_SUPABASE_DB_URL);
if (!u.hostname.includes("brascwgzqaxrpkdrlbji") || !env.TEST_SUPABASE_URL.includes("brascwgzqaxrpkdrlbji")) throw new Error("not the TEST project: refusing");
const { default: pg } = await import("pg");
const { createClient } = await import("@supabase/supabase-js");
const db = new pg.Client({ connectionString: `postgresql://postgres.brascwgzqaxrpkdrlbji:${u.password}@aws-1-eu-north-1.pooler.supabase.com:5432/postgres`, ssl: { rejectUnauthorized: false } }); await db.connect();
const q = async (s, p = []) => (await db.query(s, p)).rows;
const storage = createClient(env.TEST_SUPABASE_URL, env.TEST_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }).storage.from("listing-screenshots");

const email = imp.email;
if (!email || !email.endsWith("@example.com")) throw new Error("only validation test accounts (@example.com) can be purged");
const props = await q(`select id, image_paths from properties where owner_email=$1`, [email]);
const analyses = await q(`select a.id, coalesce(array_agg(i.storage_path) filter (where i.storage_path is not null), '{}') paths from analyses a left join analysis_images i on i.analysis_id = a.id where a.email=$1 group by a.id`, [email]);
const files = [...props.flatMap((p) => p.image_paths ?? []), ...analyses.flatMap((a) => a.paths)];
const batches = await q(`select id from batch_runs where owner_email=$1`, [email]);
const events = (await q(`select count(*)::int n from analytics_events where email=$1`, [email]))[0].n;
console.log(JSON.stringify({ email, properties: props.length, reports: analyses.length, storageFiles: files.length, batches: batches.length, analyticsEvents: events }, null, 1));
if (!DELETE) { console.log("Dry run: nothing deleted. Re-run with --delete."); await db.end(); process.exit(0); }

// Files shared with a report of another account are never removed (content-addressed photos are per owner,
// but the check costs nothing): only files no other analysis references.
const sharedRows = await q(`select distinct i.storage_path from analysis_images i join analyses a on a.id = i.analysis_id where i.storage_path = any($1) and a.email <> $2`, [files, email]);
const shared = new Set(sharedRows.map((r) => r.storage_path));
const removable = [...new Set(files)].filter((f) => f && !f.startsWith("data:") && !shared.has(f));
for (let i = 0; i < removable.length; i += 100) {
  const { error } = await storage.remove(removable.slice(i, i + 100));
  if (error) throw new Error(`storage: ${error.message}`);
}
await q("begin");
try {
  const ids = analyses.map((a) => a.id), bids = batches.map((b) => b.id);
  // batch_items.analysis_id <-> analyses.batch_item_id reference each other: unlink first.
  await q(`update batch_items set analysis_id = null where batch_id = any($1)`, [bids]);
  await q(`update analyses set batch_item_id = null, property_id = null where id = any($1)`, [ids]);
  await q(`delete from credit_usages where analysis_id = any($1)`, [ids]);
  await q(`delete from analysis_images where analysis_id = any($1)`, [ids]);
  await q(`delete from analyses where id = any($1)`, [ids]);
  await q(`delete from batch_items where batch_id = any($1)`, [bids]);
  await q(`delete from batch_runs where id = any($1)`, [bids]);
  await q(`delete from properties where owner_email=$1`, [email]);
  await q(`delete from analytics_events where email=$1`, [email]);
  await q(`delete from email_verifications where email=$1`, [email]);
  await q(`delete from b2b_beta_access where email=$1`, [email]);
  await q(`delete from access_grants where email=$1`, [email]);
  await q("commit");
} catch (e) { await q("rollback"); throw e; }
const left = (await q(`select (select count(*) from properties where owner_email=$1)::int + (select count(*) from analyses where email=$1)::int n`, [email]))[0].n;
console.log(left === 0 ? `Deleted. Nothing left for ${email}.` : `WARNING: ${left} row(s) left`);
await db.end();
