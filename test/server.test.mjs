import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

const REPORT = {
  title: "Backend down behind nginx",
  severity: "critical",
  confidence: 92,
  summary: "The Node.js backend on 127.0.0.1:8080 is not running, so nginx returns 502.",
  root_cause: "Connection refused means nothing is listening on 8080.",
  evidence: [{ quote: "connect() failed (111: Connection refused)", explanation: "Backend port refuses connections." }],
  impact: ["Website returns 502"],
  fixes: [{ title: "Check the port", why: "Confirm backend is down", risk: "safe", commands: ["ss -tlnp | grep 8080"], verify: "No output means nothing listening." }],
  next_steps: ["Check pm2 logs"],
  prevention: ["Add a process supervisor"],
};

let upstream;
let upstreamMode = "ok";
let lastUpstreamBody = null;
let upstreamCalls = [];
let truncateRemaining = 0;

function startUpstream() {
  return new Promise((resolve) => {
    upstream = http.createServer((req, res) => {
      if (req.method === "GET" && req.url === "/v1/models") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ data: [{ id: "step-5" }, { id: "step-3.7-flash" }] }));
        return;
      }
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        lastUpstreamBody = JSON.parse(body);
        upstreamCalls.push(lastUpstreamBody);
        if (truncateRemaining > 0) {
          truncateRemaining--;
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          res.write(`data: ${JSON.stringify({ model: "step-5", choices: [{ delta: { reasoning_content: "Thinking too long about the port..." }, finish_reason: "length" }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ model: "step-5", choices: [], usage: { total_tokens: 16000 } })}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }
        if (upstreamMode === "quota") {
          res.writeHead(402, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: { message: "You exceeded your current quota", type: "quota_exceeded" } }));
          return;
        }
        if (lastUpstreamBody.stream) {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          const text = "```json\n" + JSON.stringify(REPORT) + "\n```";
          const chunks = [text.slice(0, 40), text.slice(40, 90), text.slice(90)];
          res.write(`data: ${JSON.stringify({ model: "step-5", choices: [{ delta: { reasoning_content: "Looking at the 502 lines. " } }] })}\n\n`);
          for (const c of chunks) {
            res.write(`data: ${JSON.stringify({ model: "step-5", choices: [{ delta: { content: c } }] })}\n\n`);
          }
          res.write(`data: ${JSON.stringify({ model: "step-5", choices: [], usage: { total_tokens: 123 } })}\n\n`);
          res.write("data: [DONE]\n\n");
          res.end();
          return;
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ model: "step-5", choices: [{ message: { content: JSON.stringify(REPORT) } }], usage: { total_tokens: 99 } }));
      });
    });
    upstream.listen(0, "127.0.0.1", () => resolve(upstream.address().port));
  });
}

let app;
let base;

before(async () => {
  const upPort = await startUpstream();
  process.env.SERVEROPS_NO_LISTEN = "1";
  process.env.TELEGRAM_POLLING = "0";
  process.env.STEPFUN_API_KEY = "test-key";
  process.env.STEPFUN_BASE_URL = `http://127.0.0.1:${upPort}/v1`;
  process.env.STEPFUN_MODEL = "step-5";
  process.env.STEPFUN_REASONING_EFFORT = "medium";
  process.env.RATE_LIMIT = "100";
  const mod = await import("../server.mjs");
  app = mod.server;
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${app.address().port}`;
});

after(() => {
  app?.close();
  upstream?.close();
});

test("health endpoint reports model and key state", async () => {
  const res = await fetch(`${base}/api/health`);
  const j = await res.json();
  assert.equal(res.status, 200);
  assert.equal(j.ok, true);
  assert.equal(j.model, "step-5");
  assert.equal(j.hasKey, true);
});

test("provider-check reports StepFun reachability and model availability", async () => {
  const res = await fetch(`${base}/api/provider-check`);
  const j = await res.json();
  assert.equal(res.status, 200);
  assert.equal(j.ok, true);
  assert.equal(j.model, "step-5");
  assert.equal(j.modelAvailable, true);
  assert.equal(j.models, 2);
  assert.equal(typeof j.latencyMs, "number");
});

test("serves the UI and blocks path traversal", async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /ServerOps Copilot/);
  const trav = await fetch(`${base}/..%2fserver.mjs`);
  assert.notEqual(trav.status, 200);
});

test("rejects empty and oversized input", async () => {
  const empty = await fetch(`${base}/api/diagnose`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: "  " }) });
  assert.equal(empty.status, 400);
  const big = await fetch(`${base}/api/diagnose`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: "x".repeat(60001) }) });
  assert.equal(big.status, 413);
});

test("non-streaming diagnosis returns a normalized report and markdown", async () => {
  upstreamMode = "ok";
  const res = await fetch(`${base}/api/diagnose`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: "ERROR 502 connect() failed (111: Connection refused)", context: "Ubuntu nginx", language: "en" }),
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.report.title, REPORT.title);
  assert.equal(j.report.severity, "critical");
  assert.equal(j.meta.model, "step-5");
  assert.match(j.markdown, /## Fix checklist/);
  assert.equal(lastUpstreamBody.model, "step-5");
  assert.match(lastUpstreamBody.messages[1].content, /Connection refused/);
});

test("streaming diagnosis emits reasoning, content and a final report event", async () => {
  upstreamMode = "ok";
  const res = await fetch(`${base}/api/diagnose`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ input: "502 errors", language: "km" }),
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/event-stream/);
  const text = await res.text();
  const events = text
    .split("\n\n")
    .map((f) => f.trim())
    .filter((f) => f.startsWith("data:"))
    .map((f) => JSON.parse(f.slice(5).trim()));
  const types = events.map((e) => e.type);
  assert.ok(types.includes("stage"));
  assert.ok(types.includes("reasoning"));
  assert.ok(types.includes("content"));
  assert.ok(types.includes("report"));
  assert.equal(types.at(-1), "done");
  const reportEv = events.find((e) => e.type === "report");
  assert.equal(reportEv.report.title, REPORT.title);
  assert.equal(reportEv.meta.language, "km");
  assert.match(lastUpstreamBody.messages[0].content, /Khmer/);
});

test("provider quota errors surface as a friendly 402", async () => {
  upstreamMode = "quota";
  const res = await fetch(`${base}/api/diagnose`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ input: "502 errors" }) });
  assert.equal(res.status, 402);
  const j = await res.json();
  assert.match(j.error, /quota/i);
  upstreamMode = "ok";
});

test("retries once with low reasoning effort when Step 5 burns its output tokens on reasoning", async () => {
  upstreamMode = "ok";
  upstreamCalls = [];
  truncateRemaining = 1;
  const res = await fetch(`${base}/api/diagnose`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input: "myapp EADDRINUSE 127.0.0.1:3000 restart counter 184" }),
  });
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.equal(j.report.title, REPORT.title);
  assert.equal(upstreamCalls.length, 2);
  assert.equal(upstreamCalls[0].reasoning_effort, "medium");
  assert.equal(upstreamCalls[1].reasoning_effort, "low");
  assert.ok(upstreamCalls[1].max_tokens >= 24000);
});

test("streaming retry emits a reset event before the second attempt", async () => {
  upstreamMode = "ok";
  upstreamCalls = [];
  truncateRemaining = 1;
  const res = await fetch(`${base}/api/diagnose`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ input: "myapp crash loop on port 3000" }),
  });
  const text = await res.text();
  const events = text.split("\n\n").map((f) => f.trim()).filter((f) => f.startsWith("data:")).map((f) => JSON.parse(f.slice(5).trim()));
  const types = events.map((e) => e.type);
  assert.ok(types.includes("reset"));
  assert.ok(types.includes("report"));
  assert.equal(upstreamCalls.length, 2);
});
