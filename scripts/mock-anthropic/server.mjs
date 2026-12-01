// Usage: MOCK_RESULT=<demo result json> node scripts/mock-anthropic/server.mjs, then run the app with
// DEMO_MODE=false ANTHROPIC_API_KEY=sk-ant-mock-not-a-real-key ANTHROPIC_BASE_URL=http://localhost:4010 (local only).
// Local stand-in for the Anthropic Messages API (no network, no cost). Returns a valid tool_use answer after a
// random delay; injects 429 (rate limited) and 529 (overloaded) errors. Records every call for the report.
import http from "http"; import fs from "fs";
const PORT = Number(process.env.MOCK_PORT ?? 4010);
const OUT = process.env.MOCK_LOG ?? "/tmp/claude-501/mock-calls.jsonl";
const P429 = Number(process.env.MOCK_P429 ?? 0.15), P529 = Number(process.env.MOCK_P529 ?? 0.05);
const DMIN = Number(process.env.MOCK_DELAY_MIN ?? 10000), DMAX = Number(process.env.MOCK_DELAY_MAX ?? 20000);
const demo = JSON.parse(fs.readFileSync(process.env.MOCK_RESULT, "utf8"));
let inflight = 0, maxInflight = 0, n = 0;
fs.writeFileSync(OUT, "");
http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const id = ++n; const t0 = Date.now();
    let parsed = {}; try { parsed = JSON.parse(body); } catch {}
    const pro = JSON.stringify(parsed.system ?? "").includes("RAPPORT PROFESSIONNEL");
    const kind = pro ? "b2b" : "b2c";
    const r = Math.random();
    const rec = (status, extra = {}) => fs.appendFileSync(OUT, JSON.stringify({ id, kind, status, t0, ms: Date.now() - t0, inflight, ...extra }) + "\n");
    if (req.url !== "/v1/messages" || req.headers["x-api-key"] !== "sk-ant-mock-not-a-real-key") { res.writeHead(401); res.end("{}"); rec(401); return; }
    if (r < P429) { res.writeHead(429, { "content-type": "application/json", "retry-after": "1" }); res.end(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "mock 429" } })); rec(429); return; }
    if (r < P429 + P529) { res.writeHead(529, { "content-type": "application/json" }); res.end(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "mock 529" } })); rec(529); return; }
    inflight++; maxInflight = Math.max(maxInflight, inflight);
    await new Promise((x) => setTimeout(x, DMIN + Math.random() * (DMAX - DMIN)));
    const input = { ...demo }; delete input.disclaimer;
    if (pro) input.information_sources = { declared: ["Texte fourni par le propriétaire"], visible: ["Photo n°1 : pièce principale"], to_confirm: [] };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: `msg_mock_${id}`, type: "message", role: "assistant", model: "claude-sonnet-5", stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 16000, output_tokens: 5000 }, content: [{ type: "tool_use", id: `tu_${id}`, name: "submit_guestmirror_analysis", input }] }));
    inflight--; rec(200, { maxInflight });
  });
}).listen(PORT, () => console.log("mock anthropic on", PORT));
