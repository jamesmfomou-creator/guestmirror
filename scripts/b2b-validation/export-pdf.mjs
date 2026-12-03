// Client-ready PDF of a Conciergerie report (GuestMirror look), from the report page itself on staging, read as
// its owner (reports are private). Read-only: no AI, no credit. Internal blocks are left out of the client copy:
// site header and footer, back link, "Contrôles automatiques" (internal audit), "Mes logements" update block,
// subscription badge. A cover page gives the property, the platform and the date.
//   node scripts/b2b-validation/export-pdf.mjs <ownerEmail> <reportId> <out.pdf> [--property "Nom"] [--limits "a|b|c"]
// Requires: npm i --no-save pg playwright.
import fs from "fs"; import os from "os"; import crypto from "crypto";
const [email, reportId, out] = process.argv.slice(2);
const pi = process.argv.indexOf("--property"); const propertyName = pi > 0 ? process.argv[pi + 1] : null;
// --limits "point 1|point 2": what was (and was not) analysed, printed on the cover.
const li = process.argv.indexOf("--limits"); const limits = li > 0 ? process.argv[li + 1].split("|").map((s) => s.trim()).filter(Boolean) : [];
const U = "https://guestmirror-staging.vercel.app";
const BY = fs.readFileSync(os.homedir() + "/.guestmirror-staging-bypass", "utf8").trim();
const { default: pg } = await import("pg"); const { chromium } = await import("playwright");
const env = Object.fromEntries(fs.readFileSync(new URL("../../.env.local", import.meta.url), "utf8").split("\n").filter((x) => /^[A-Z_]+=/.test(x)).map((x) => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1).replace(/^"|"$/g, "")]; }));
const u = new URL(env.TEST_SUPABASE_DB_URL); if (!u.hostname.includes("brascwgzqaxrpkdrlbji")) throw new Error("not the TEST database");
const db = new pg.Client({ connectionString: `postgresql://postgres.brascwgzqaxrpkdrlbji:${u.password}@aws-1-eu-north-1.pooler.supabase.com:5432/postgres`, ssl: { rejectUnauthorized: false } }); await db.connect();
const row = (await db.query(`select platform, created_at, overall_score from analyses where id=$1 and email=$2`, [reportId, email])).rows[0];
if (!row) throw new Error("report not found for this owner");
const code = String(crypto.randomInt(0, 1e6)).padStart(6, "0"), salt = crypto.randomBytes(8).toString("hex");
await db.query(`insert into email_verifications (id, email, code_hash, expires_at, attempts, created_at) values ($1,$2,$3, now() + interval '10 minutes', 0, now())`, [crypto.randomUUID(), email, `${salt}:${crypto.createHash("sha256").update(`${salt}:${email}:${code}`).digest("hex")}`]);
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: 840, height: 1200 }, deviceScaleFactor: 2 });
await ctx.request.get(`${U}/?x-vercel-protection-bypass=${BY}&x-vercel-set-bypass-cookie=true`);
if (!(await ctx.request.post(`${U}/api/access/verify`, { data: { email, code } })).ok()) throw new Error("login");
const p = await ctx.newPage();
await p.goto(`${U}/result/${reportId}`, { waitUntil: "networkidle", timeout: 120000 }); await p.waitForTimeout(1500);
for (const el of await p.locator('button[aria-expanded="false"]').all()) await el.click({ timeout: 1500 }).catch(() => {});
const platformLabel = { airbnb: "Airbnb", booking: "Booking.com", abritel: "Abritel" }[row.platform ?? "airbnb"] ?? "Airbnb";
const date = new Date(row.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
await p.evaluate(({ propertyName, platformLabel, date, limits }) => {
  const hide = ["header", "footer", "[data-portfolio-back]", "[data-pro-checks]", "[data-pro-update]", "nextjs-portal"];
  for (const s of hide) document.querySelectorAll(s).forEach((n) => n.remove());
  // subscription badge at the very end of the page
  document.querySelectorAll("p, div").forEach((n) => { if (/analyses mensuelles restantes/.test(n.textContent ?? "") && n.children.length < 4) n.remove(); });
  const cover = document.createElement("section");
  cover.setAttribute("style", "height:1100px;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:0 90px;background:linear-gradient(160deg,#fff7f1 0%,#ffffff 55%);page-break-after:always;font-family:inherit");
  cover.innerHTML = `<p style="font-size:15px;letter-spacing:.14em;text-transform:uppercase;color:#b8522d;font-weight:700;margin:0">GuestMirror · Rapport d'optimisation</p>
    <h1 style="font-size:54px;line-height:1.1;margin:22px 0 0;color:#1c1a17;font-weight:700">${propertyName ?? "Votre annonce"}</h1>
    <p style="font-size:22px;color:#6a625c;margin:18px 0 0">Annonce ${platformLabel} · analyse du ${date}</p>
    <p style="font-size:16px;color:#6a625c;margin:60px 0 0;max-width:640px;line-height:1.6">Ce rapport analyse la présentation de l'annonce telle qu'un voyageur la découvre : photos, titre, description. Il ne prédit ni ne garantit les réservations. Les propositions de textes sont à relire avant toute publication.</p>`;
  if (limits.length) {
    const box = document.createElement("div");
    box.setAttribute("style", "margin:36px 0 0;max-width:640px;border:1px solid #ead9cc;border-radius:16px;background:#fff;padding:20px 24px");
    const h = document.createElement("p"); h.textContent = "Données analysées et limites";
    h.setAttribute("style", "margin:0 0 10px;font-size:15px;font-weight:700;color:#1c1a17");
    const ul = document.createElement("ul"); ul.setAttribute("style", "margin:0;padding-left:18px;font-size:14.5px;line-height:1.55;color:#4a433d");
    for (const t of limits) { const item = document.createElement("li"); item.textContent = t; item.setAttribute("style", "margin:4px 0"); ul.appendChild(item); }
    box.append(h, ul); cover.appendChild(box);
  }
  document.body.prepend(cover);
  // PDF: no interactive controls, no card cut across two pages
  document.querySelectorAll("button").forEach((n) => n.remove());
  const st = document.createElement("style");
  // A section title (and its subtitle) never ends a page alone: it moves with the first card that follows.
  st.textContent = "*{-webkit-print-color-adjust:exact;print-color-adjust:exact} .card,[class*='rounded-'],li{break-inside:avoid;page-break-inside:avoid} h2,h3,section>h2+p{break-after:avoid;page-break-after:avoid}";
  document.head.appendChild(st);
}, { propertyName, platformLabel, date, limits });
await p.emulateMedia({ media: "screen" });
await p.pdf({ path: out, format: "A4", printBackground: true, margin: { top: "12mm", bottom: "14mm", left: "10mm", right: "10mm" }, scale: 0.9 });
console.log("pdf", out, fs.statSync(out).size, "bytes");
await b.close(); await db.end();
