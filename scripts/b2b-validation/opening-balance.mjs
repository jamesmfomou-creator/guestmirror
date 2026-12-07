// Records, in the TEST database ledger, the AI spending already made on the staging Anthropic workspace before the
// guard existed (the amount read in the Anthropic console by the owner), so the cap counts it.
//   node scripts/b2b-validation/opening-balance.mjs <usd> <scope=b2b> --approved
// The staging cap then reads: AI_BUDGET_USD = workspace total allowed for B2B, AI_BUDGET_WINDOW = month.
import fs from "fs";
const [usdArg, scope = "b2b"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!process.argv.includes("--approved")) { console.log("Not run: needs --approved and the amount read in the Anthropic console."); process.exit(0); }
const usd = Number(usdArg); if (!Number.isFinite(usd) || usd <= 0) throw new Error("amount");
const { default: pg } = await import("pg");
const env = Object.fromEntries(fs.readFileSync(new URL("../../.env.local", import.meta.url), "utf8").split("\n").filter((x) => /^[A-Z_]+=/.test(x)).map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1).replace(/^"|"$/g, "")]; }));
const u = new URL(env.TEST_SUPABASE_DB_URL); if (!u.hostname.includes("brascwgzqaxrpkdrlbji")) throw new Error("not the TEST database");
const db = new pg.Client({ connectionString: `postgresql://postgres.brascwgzqaxrpkdrlbji:${u.password}@aws-1-eu-north-1.pooler.supabase.com:5432/postgres`, ssl: { rejectUnauthorized: false } }); await db.connect();
const r = await db.query(`insert into ai_budget_ledger (scope, attempt_id, reserved_usd, actual_usd, status, outcome, settled_at) values ($1, 'opening-balance', $2, $2, 'settled', 'opening_balance_console', now()) returning id, created_at`, [scope, usd]);
console.log("recorded", scope, usd, r.rows[0]);
await db.end();
