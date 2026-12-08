// One-off storage clean-up of the "listing-screenshots" bucket (audit 2026-12-08).
//
//   node scripts/storage/cleanup.mjs <test|prod> plan      read-only: exact lists + expected savings
//   node scripts/storage/cleanup.mjs <test|prod> backup    downloads every file to be removed, checks bytes, snapshots references
//   node scripts/storage/cleanup.mjs <test|prod> apply     re-checks everything, repoints duplicates, deletes (prod needs --confirm-prod)
//   node scripts/storage/cleanup.mjs <test|prod> verify    every reference resolves, signed URLs work, new totals
//   node scripts/storage/cleanup.mjs <test|prod> rollback  re-uploads the backed-up files and restores the original references
//
// Two kinds of files are removed, nothing else:
//  - orphans: no row of analysis_images nor properties.image_paths points to them, last written > 24 h ago
//    (photos of analyses that failed; an analysis in progress is minutes old, never 24 h);
//  - exact duplicates: same MD5 and same size as another referenced file. The rows pointing to the copy are
//    repointed to one kept file (the oldest), then the copy, referenced by nobody any more, is deleted.
// Strict isolation between accounts: duplicates are only merged within the reports of one owner (same
// e-mail); identical photos of two different accounts stay two files.
// Manual-import photos of Pro properties (properties/...) are never touched: not deduplicated, and only
// listed as orphans when no property references them.
// Uses the official Supabase SDK (Storage list/download/remove, PostgREST). Prints aggregates only:
// no e-mail, no key. Output: ~/Desktop/guestmirror-stockage/<target>/.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const [target, mode] = process.argv.slice(2);
if (!["test", "prod"].includes(target) || !["plan", "backup", "apply", "verify", "rollback"].includes(mode)) {
  console.error("usage: cleanup.mjs <test|prod> <plan|backup|apply|verify|rollback> [--confirm-prod]");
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
const url = target === "test" ? env.TEST_SUPABASE_URL : env.NEXT_PUBLIC_SUPABASE_URL;
const key = target === "test" ? env.TEST_SUPABASE_SERVICE_ROLE_KEY : env.SUPABASE_SERVICE_ROLE_KEY;
const sb = createClient(url, key, { auth: { persistSession: false } });
const BUCKET = "listing-screenshots";
const bucket = sb.storage.from(BUCKET);
const OUT = path.join(os.homedir(), "Desktop", "guestmirror-stockage", target);
fs.mkdirSync(OUT, { recursive: true });
const DAY = 864e5;
const MB = (b) => (b / 1e6).toFixed(1) + " Mo";
const writeJson = (name, data) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(data, null, 1));
const readJson = (name) => JSON.parse(fs.readFileSync(path.join(OUT, name), "utf8"));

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
        else out.push({ path: p, size: Number(it.metadata.size ?? 0), etag: String(it.metadata.eTag ?? "").replace(/"/g, ""), created: it.created_at, updated: it.updated_at ?? it.created_at });
      }
      for (let i = 0; i < dirs.length; i += 8) await Promise.all(dirs.slice(i, i + 8).map(walk));
      if (data.length < 1000) break;
    }
  }
  await walk("");
  return out;
}

async function selectAll(table, columns, filter) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from(table).select(columns).order("id").range(from, from + 999);
    if (filter) q = filter(q);
    const { data, error } = await q;
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

async function references() {
  const images = await selectAll("analysis_images", "id, analysis_id, storage_path, position");
  let properties = [];
  try { properties = await selectAll("properties", "id, image_paths"); } catch { /* table absent before 0016 */ }
  const analyses = await selectAll("analyses", "id, email");
  const used = new Map(); // path -> number of references
  for (const r of images) used.set(r.storage_path, (used.get(r.storage_path) ?? 0) + 1);
  const propertyPaths = new Set(properties.flatMap((p) => p.image_paths ?? []));
  for (const p of propertyPaths) used.set(p, (used.get(p) ?? 0) + 1);
  return { images, properties, analyses, used, propertyPaths };
}

function buildPlan(objects, refs, now) {
  const orphans = objects.filter((o) => !refs.used.has(o.path) && now - Date.parse(o.updated) > DAY);
  const recentUnreferenced = objects.filter((o) => !refs.used.has(o.path) && now - Date.parse(o.updated) <= DAY);
  const emailOf = new Map(refs.analyses.map((a) => [a.id, a.email ? crypto.createHash("sha256").update(a.email.toLowerCase()).digest("hex") : `anon:${a.id}`]));
  const rowsByPath = new Map();
  for (const r of refs.images) { if (!rowsByPath.has(r.storage_path)) rowsByPath.set(r.storage_path, []); rowsByPath.get(r.storage_path).push(r); }
  const groups = new Map();
  for (const o of objects) {
    if (!rowsByPath.has(o.path) || refs.propertyPaths.has(o.path) || o.path.startsWith("properties/")) continue;
    if (!/^[0-9a-f]{32}$/.test(o.etag)) continue; // multipart or unknown eTag: not a plain MD5, left alone
    // Strict isolation: a file is only ever shared between reports of the SAME owner (e-mail).
    const owners = new Set(rowsByPath.get(o.path).map((r) => emailOf.get(r.analysis_id)));
    if (owners.size !== 1) continue;
    const k = `${o.etag}|${o.size}|${[...owners][0]}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  }
  const dedupe = [];
  let crossAccount = 0;
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    g.sort((a, b) => Date.parse(a.created) - Date.parse(b.created) || a.path.localeCompare(b.path));
    const [keeper, ...copies] = g;
    const owners = new Set(g.flatMap((o) => rowsByPath.get(o.path).map((r) => emailOf.get(r.analysis_id))));
    if (owners.size > 1) crossAccount++; // must stay 0: checked below
    dedupe.push({
      md5: keeper.etag, size: keeper.size, keeper: keeper.path, owners: owners.size,
      copies: copies.map((c) => ({ path: c.path, size: c.size, rows: rowsByPath.get(c.path).map((r) => ({ id: r.id, analysis_id: r.analysis_id })) })),
    });
  }
  const sum = (a) => a.reduce((s, o) => s + o.size, 0);
  const copySize = dedupe.reduce((s, g) => s + g.copies.reduce((t, c) => t + c.size, 0), 0);
  const copyCount = dedupe.reduce((s, g) => s + g.copies.length, 0);
  return {
    orphans, dedupe, recentUnreferenced,
    summary: {
      target, generated_at: new Date(now).toISOString(),
      bucket_files: objects.length, bucket_bytes: sum(objects),
      orphans: orphans.length, orphan_bytes: sum(orphans),
      orphans_in_properties: orphans.filter((o) => o.path.startsWith("properties/")).length,
      recent_unreferenced_kept: recentUnreferenced.length,
      duplicate_groups: dedupe.length, duplicate_copies: copyCount, duplicate_bytes: copySize,
      rows_to_repoint: dedupe.reduce((s, g) => s + g.copies.reduce((t, c) => t + c.rows.length, 0), 0),
      groups_spanning_accounts: crossAccount,
      rows_without_file: refs.images.filter((r) => !objects.some((o) => o.path === r.storage_path)).length,
      expected_bytes_after: sum(objects) - sum(orphans) - copySize,
    },
  };
}

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const md5 = (buf) => crypto.createHash("md5").update(buf).digest("hex");
async function download(p) {
  for (let i = 0; i < 3; i++) {
    const { data, error } = await bucket.download(p);
    if (!error && data) return Buffer.from(await data.arrayBuffer());
    await new Promise((r) => setTimeout(r, 500 * (i + 1)));
  }
  throw new Error(`download failed: ${p}`);
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const it = items[i++]; await fn(it); } }));
}

const now = Date.now();

if (mode === "plan") {
  const objects = await listAll();
  const refs = await references();
  const plan = buildPlan(objects, refs, now);
  writeJson("plan-orphans.json", plan.orphans);
  writeJson("plan-dedupe.json", plan.dedupe);
  writeJson("plan-summary.json", plan.summary);
  fs.writeFileSync(path.join(OUT, "liste-fichiers.csv"), "action;fichier;taille_octets;conserve_a_la_place\n" +
    plan.orphans.map((o) => `orphelin;${o.path};${o.size};`).join("\n") + "\n" +
    plan.dedupe.flatMap((g) => g.copies.map((c) => `doublon;${c.path};${c.size};${g.keeper}`)).join("\n") + "\n");
  const s = plan.summary;
  console.log(`[${target}] bucket ${s.bucket_files} fichiers ${MB(s.bucket_bytes)}`);
  console.log(`  orphelins > 24 h : ${s.orphans} (${MB(s.orphan_bytes)}), dont properties/ : ${s.orphans_in_properties}; non référencés < 24 h laissés : ${s.recent_unreferenced_kept}`);
  console.log(`  doublons exacts : ${s.duplicate_copies} copies (${MB(s.duplicate_bytes)}) en ${s.duplicate_groups} groupes, ${s.rows_to_repoint} références à repointer, groupes partagés entre comptes : ${s.groups_spanning_accounts}`);
  console.log(`  références sans fichier (déjà cassées, inchangées) : ${s.rows_without_file}`);
  console.log(`  après : ${MB(s.expected_bytes_after)} (−${MB(s.bucket_bytes - s.expected_bytes_after)})`);
  console.log(`  listes : ${OUT}`);
}

if (mode === "backup") {
  const orphans = readJson("plan-orphans.json");
  const dedupe = readJson("plan-dedupe.json");
  const refs = await references();
  writeJson("backup-analysis_images.json", refs.images);
  writeJson("backup-properties-image_paths.json", refs.properties);
  const dir = path.join(OUT, "fichiers");
  const problems = [];
  const save = async (p, expectedMd5) => {
    const buf = await download(p);
    if (expectedMd5 && md5(buf) !== expectedMd5) problems.push(`md5 ${p}`);
    fs.mkdirSync(path.dirname(path.join(dir, p)), { recursive: true });
    fs.writeFileSync(path.join(dir, p), buf);
    return buf;
  };
  await pool(orphans, 6, (o) => save(o.path, /^[0-9a-f]{32}$/.test(o.etag) ? o.etag : null));
  let compared = 0;
  await pool(dedupe, 6, async (g) => {
    const keeperHash = sha(await download(g.keeper));
    for (const c of g.copies) {
      const buf = await save(c.path, g.md5);
      if (sha(buf) !== keeperHash) problems.push(`bytes differ ${c.path} vs ${g.keeper}`);
      compared++;
    }
  });
  writeJson("backup-report.json", { at: new Date().toISOString(), orphans: orphans.length, copies: compared, problems });
  console.log(`[${target}] sauvegarde : ${orphans.length} orphelins + ${compared} copies dans ${dir}; copies identiques octet par octet au fichier conservé : ${compared - problems.filter((p) => p.startsWith("bytes")).length}/${compared}; problèmes : ${problems.length}`);
  if (problems.length) { console.log(problems.slice(0, 20)); process.exit(2); }
}

if (mode === "apply") {
  const report = readJson("backup-report.json");
  if (report.problems.length) throw new Error("backup has problems: nothing applied");
  const orphans = readJson("plan-orphans.json");
  const dedupe = readJson("plan-dedupe.json");
  const dir = path.join(OUT, "fichiers");
  const log = { started_at: new Date().toISOString(), repointed_rows: 0, deleted_orphans: [], deleted_copies: [], skipped: [] };
  // Fresh state: anything that changed since the plan is skipped, never forced.
  const objects = new Map((await listAll()).map((o) => [o.path, o]));
  let refs = await references();
  const removable = [];
  for (const o of orphans) {
    const cur = objects.get(o.path);
    if (!cur) { log.skipped.push({ path: o.path, why: "already gone" }); continue; }
    if (refs.used.has(o.path)) { log.skipped.push({ path: o.path, why: "now referenced" }); continue; }
    if (Date.now() - Date.parse(cur.updated) <= DAY) { log.skipped.push({ path: o.path, why: "rewritten < 24 h" }); continue; }
    if (!fs.existsSync(path.join(dir, o.path))) { log.skipped.push({ path: o.path, why: "no backup" }); continue; }
    removable.push(o.path);
  }
  for (let i = 0; i < removable.length; i += 100) {
    const batch = removable.slice(i, i + 100);
    const { error } = await bucket.remove(batch);
    if (error) throw new Error(`remove orphans: ${error.message}`);
    log.deleted_orphans.push(...batch);
  }
  for (const g of dedupe) {
    const keeper = objects.get(g.keeper);
    if (!keeper || keeper.etag !== g.md5 || keeper.size !== g.size) { log.skipped.push({ path: g.keeper, why: "keeper changed" }); continue; }
    for (const c of g.copies) {
      const cur = objects.get(c.path);
      if (!cur || cur.etag !== g.md5 || !fs.existsSync(path.join(dir, c.path))) { log.skipped.push({ path: c.path, why: "copy changed or no backup" }); continue; }
      if (refs.propertyPaths.has(c.path)) { log.skipped.push({ path: c.path, why: "used by a property" }); continue; }
      // Repoint by path (also catches a row added since the plan), then check nothing points to the copy.
      const { data, error } = await sb.from("analysis_images").update({ storage_path: g.keeper }).eq("storage_path", c.path).select("id");
      if (error) throw new Error(`repoint ${c.path}: ${error.message}`);
      log.repointed_rows += data.length;
      const { count, error: e2 } = await sb.from("analysis_images").select("id", { count: "exact", head: true }).eq("storage_path", c.path);
      if (e2 || count !== 0) { log.skipped.push({ path: c.path, why: "still referenced after repoint" }); continue; }
      const { error: e3 } = await bucket.remove([c.path]);
      if (e3) throw new Error(`remove copy ${c.path}: ${e3.message}`);
      log.deleted_copies.push(c.path);
    }
  }
  log.finished_at = new Date().toISOString();
  writeJson("apply-log.json", log);
  console.log(`[${target}] appliqué : ${log.deleted_orphans.length} orphelins supprimés, ${log.repointed_rows} références repointées, ${log.deleted_copies.length} copies supprimées, ${log.skipped.length} ignorés`);
}

if (mode === "verify") {
  const objects = await listAll();
  const byPath = new Set(objects.map((o) => o.path));
  const refs = await references();
  const before = fs.existsSync(path.join(OUT, "plan-summary.json")) ? readJson("plan-summary.json") : null;
  const broken = refs.images.filter((r) => !byPath.has(r.storage_path));
  const brokenProps = [...refs.propertyPaths].filter((p) => !p.startsWith("data:") && !p.startsWith("http") && !byPath.has(p));
  // Signed URL + real fetch on every repointed reference (or a sample of 300).
  const log = fs.existsSync(path.join(OUT, "apply-log.json")) ? readJson("apply-log.json") : null;
  const keepers = fs.existsSync(path.join(OUT, "plan-dedupe.json")) ? readJson("plan-dedupe.json").map((g) => g.keeper) : [];
  const sample = keepers.slice(0, 300);
  let ok = 0;
  await pool(sample, 6, async (p) => {
    const { data } = await bucket.createSignedUrl(p, 60);
    if (data?.signedUrl) { const r = await fetch(data.signedUrl, { method: "GET" }); if (r.ok) ok++; await r.arrayBuffer().catch(() => {}); }
  });
  const total = objects.reduce((s, o) => s + o.size, 0);
  const result = {
    at: new Date().toISOString(), bucket_files: objects.length, bucket_bytes: total,
    rows_without_file: broken.length, rows_without_file_before: before?.rows_without_file ?? null,
    property_paths_without_file: brokenProps.length,
    keepers_checked: sample.length, keepers_served: ok, applied: log ? { orphans: log.deleted_orphans.length, copies: log.deleted_copies.length, repointed: log.repointed_rows } : null,
  };
  writeJson("verify.json", result);
  console.log(`[${target}] bucket ${objects.length} fichiers ${MB(total)}; références sans fichier : ${broken.length} (avant : ${before?.rows_without_file ?? "?"}); photos Pro sans fichier : ${brokenProps.length}; fichiers conservés servis par URL signée : ${ok}/${sample.length}`);
  if (before && broken.length > before.rows_without_file) process.exit(2);
}

if (mode === "rollback") {
  const log = readJson("apply-log.json");
  const rows = readJson("backup-analysis_images.json");
  const dir = path.join(OUT, "fichiers");
  let uploaded = 0, restored = 0;
  await pool([...log.deleted_orphans, ...log.deleted_copies], 6, async (p) => {
    const { error } = await bucket.upload(p, fs.readFileSync(path.join(dir, p)), { contentType: p.endsWith(".png") ? "image/png" : p.endsWith(".webp") ? "image/webp" : "image/jpeg", upsert: true });
    if (error) throw new Error(`re-upload ${p}: ${error.message}`);
    uploaded++;
  });
  const copies = new Set(log.deleted_copies);
  for (const r of rows.filter((x) => copies.has(x.storage_path))) {
    const { error } = await sb.from("analysis_images").update({ storage_path: r.storage_path }).eq("id", r.id);
    if (error) throw new Error(`restore row ${r.id}: ${error.message}`);
    restored++;
  }
  console.log(`[${target}] retour arrière : ${uploaded} fichiers ré-envoyés, ${restored} références restaurées`);
}
