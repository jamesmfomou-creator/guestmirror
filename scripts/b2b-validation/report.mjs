// Authentic-listing validation, step 3 (read-only): one comparison file per property, from the TEST database.
//   node scripts/b2b-validation/report.mjs <manifest.imported.json> [outDir]
// For each property: the original data, every report made for it (score, sub-scores, priorities, weaknesses,
// action plan), the titles (AI kept / composed fallback / dropped with reason), possibly invented details,
// contradictions, masked advice and warnings, the real cost and reservations from ai_budget_ledger, durations
// and attempts. With two reports for the same property: the stability gaps. Requires: npm i --no-save pg.
import fs from "fs"; import path from "path";
const [importedPath, outDir = path.dirname(importedPath)] = process.argv.slice(2);
const imp = JSON.parse(fs.readFileSync(importedPath, "utf8"));
const { default: pg } = await import("pg");
const env = Object.fromEntries(fs.readFileSync(new URL("../../.env.local", import.meta.url), "utf8").split("\n").filter((x) => /^[A-Z_]+=/.test(x)).map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1).replace(/^"|"$/g, "")]; }));
const u = new URL(env.TEST_SUPABASE_DB_URL); if (!u.hostname.includes("brascwgzqaxrpkdrlbji")) throw new Error("not the TEST database");
const db = new pg.Client({ connectionString: `postgresql://postgres.brascwgzqaxrpkdrlbji:${u.password}@aws-1-eu-north-1.pooler.supabase.com:5432/postgres`, ssl: { rejectUnauthorized: false } }); await db.connect();
const q = async (s, p = []) => (await db.query(s, p)).rows;
const summary = [];
for (const l of imp.listings) {
  const reports = await q(`select id, overall_score, attempt_id, batch_item_id, created_at, result_json from analyses where property_id=$1 order by created_at`, [l.propertyId]);
  const rows = [];
  for (const a of reports) {
    const r = a.result_json, pc = r.pro_checks ?? {};
    const item = a.batch_item_id ? (await q(`select attempts, started_at, finished_at, error_code from batch_items where id=$1`, [a.batch_item_id]))[0] : null;
    const ledger = await q(`select status, outcome, reserved_usd::float reserved, actual_usd::float actual, input_tokens, output_tokens from ai_budget_ledger where attempt_id=$1 order by created_at`, [a.attempt_id]);
    const ev = (await q(`select metadata from analytics_events where event_name='b2b_analysis_completed' and metadata->>'analysis_id'=$1`, [a.id]))[0]?.metadata ?? {};
    rows.push({
      reportId: a.id, createdAt: a.created_at, score: a.overall_score, scores: r.scores,
      summary: r.summary, firstHesitation: r.first_hesitation,
      priorities: (r.top_priorities ?? []).map((p) => ({ rank: p.rank, title: p.title, change: p.recommended_change })),
      weaknesses: (r.weaknesses ?? []).map((w) => ({ severity: w.severity, title: w.title })),
      actionPlan: r.action_plan, photoOrder: r.recommended_photo_order,
      sources: r.information_sources ?? null,
      titles: { proposed: r.title_analysis?.suggested_titles ?? [], composedFallback: pc.fallbackTitles ?? [], dropped: pc.droppedTitleList ?? [], unverified: pc.titleReviews ?? [] },
      description: { proposed: r.description_analysis?.improved_description, check: pc.description, noInconsistencyFound: pc.descriptionReady },
      contradictions: pc.contradictions ?? [], masked: pc.masked ?? [], warnings: pc.warnings ?? [], movedToConfirm: pc.movedToConfirm ?? [],
      originalAiAnswerKept: Boolean(r.pro_original),
      cost: { calls: ledger.length, actualUsd: Number(ledger.reduce((s, x) => s + (x.status === "settled" ? x.actual : x.reserved), 0).toFixed(4)), reservedUsd: Number(ledger.reduce((s, x) => s + x.reserved, 0).toFixed(4)), ledger },
      attempts: item?.attempts ?? null, durationS: item ? Math.round((new Date(item.finished_at) - new Date(item.started_at)) / 1000) : null, aiMs: ev.total_duration_ms ?? null, aiOutcomes: ev.ai_attempt_outcomes ?? null,
    });
  }
  let stability = null;
  if (rows.length >= 2) {
    const [x, y] = rows.slice(-2);
    stability = {
      overallGap: Math.abs(x.score - y.score),
      maxSubScoreGap: Math.max(...Object.keys(x.scores ?? {}).map((k) => Math.abs((x.scores[k] ?? 0) - (y.scores?.[k] ?? 0)))),
      topPriorityA: x.priorities[0]?.title ?? null, topPriorityB: y.priorities[0]?.title ?? null,
    };
  }
  const file = { listing: { key: l.key, platform: l.platform, expected_tier: l.expected_tier, expected_issues: l.expected_issues, title: l.title, description: l.description, facts: l.facts, photos: l.photos }, reports: rows, stability };
  fs.writeFileSync(path.join(outDir, `${l.key}.report.json`), JSON.stringify(file, null, 2));
  summary.push({ key: l.key, reports: rows.length, scores: rows.map((r) => r.score), costUsd: rows.reduce((s, r) => s + r.cost.actualUsd, 0).toFixed(4), titles: rows.map((r) => `${r.titles.proposed.length} (${r.titles.composedFallback.length} composed)`), masked: rows.map((r) => r.masked.length), unverifiedTerms: rows.map((r) => r.description.check?.unverifiedTerms ?? []), stability });
}
console.log(JSON.stringify(summary, null, 2));
await db.end();
