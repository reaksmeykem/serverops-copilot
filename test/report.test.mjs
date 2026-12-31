import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJson, normalizeReport, parseReport } from "../lib/report.mjs";
import { buildReportMarkdown, buildMessages } from "../lib/prompt.mjs";

const sampleReport = {
  title: "Backend down behind nginx",
  severity: "critical",
  confidence: 92,
  summary: "The Node.js backend on 127.0.0.1:8080 is not running, so nginx returns 502 for every request.",
  root_cause: "nginx is up but nothing is listening on port 8080; connection refused means the app process died or was never started.",
  evidence: [{ quote: "connect() failed (111: Connection refused) while connecting to upstream", explanation: "nginx reached the server but the backend port refused connections." }],
  impact: ["The whole website returns 502", "Checkout and lead forms are down"],
  fixes: [
    { title: "Check what is listening on 8080", why: "Confirm the backend is down", risk: "safe", commands: ["ss -tlnp | grep 8080"], verify: "No output means nothing is listening." },
    { title: "Restart the backend", why: "Bring the app back", risk: "caution", commands: ["pm2 restart myapp", "pm2 logs myapp --lines 50"], verify: "curl -I http://127.0.0.1:8080 should return 200." },
  ],
  next_steps: ["Check pm2 logs for a crash reason"],
  prevention: ["Add a systemd/pm2 restart policy and an uptime alert on the backend port"],
};

test("extractJson parses plain JSON, fenced JSON and JSON with leading prose", () => {
  assert.deepEqual(extractJson(JSON.stringify(sampleReport)), sampleReport);
  assert.deepEqual(extractJson("```json\n" + JSON.stringify(sampleReport) + "\n```"), sampleReport);
  assert.deepEqual(extractJson("Here is the report:\n" + JSON.stringify(sampleReport) + "\nDone."), sampleReport);
  assert.equal(extractJson("no json here"), null);
  assert.equal(extractJson('{"broken": '), null);
});

test("normalizeReport clamps values and fills defaults", () => {
  const r = normalizeReport({
    title: "  Test  ",
    severity: "SUPER-BAD",
    confidence: 250,
    summary: "s",
    root_cause: "rc",
    evidence: [{ quote: "q", explanation: "e" }, null, { quote: "" }],
    impact: ["a", "", 5],
    fixes: [{ title: "f", risk: "whatever", commands: "single command", verify: "v" }, { title: "" }],
    next_steps: "not an array",
  });
  assert.equal(r.title, "Test");
  assert.equal(r.severity, "medium");
  assert.equal(r.confidence, 100);
  assert.equal(r.evidence.length, 1);
  assert.deepEqual(r.impact, ["a", "5"]);
  assert.equal(r.fixes.length, 1);
  assert.equal(r.fixes[0].risk, "caution");
  assert.deepEqual(r.fixes[0].commands, ["single command"]);
  assert.deepEqual(r.next_steps, []);
});

test("parseReport rejects non-reports", () => {
  assert.equal(parseReport("just text"), null);
  assert.equal(parseReport("{}"), null);
  const ok = parseReport(JSON.stringify(sampleReport));
  assert.equal(ok.title, sampleReport.title);
});

test("parseReport rejects placeholder titles and non-verbatim evidence", () => {
  const badTitle = { ...sampleReport, title: "..." };
  assert.equal(parseReport(JSON.stringify(badTitle)), null);
  const badEvidence = { ...sampleReport, evidence: [{ quote: "this line was never in the input", explanation: "invented" }] };
  const parsed = parseReport(JSON.stringify(badEvidence), "real log line: connection refused");
  assert.ok(parsed);
  assert.deepEqual(parsed.evidence, []);
});

test("parseReport rejects reports whose first fix is not read-only", () => {
  const unsafeFirst = { ...sampleReport, fixes: [{ ...sampleReport.fixes[0], risk: "dangerous" }, sampleReport.fixes[1]] };
  assert.equal(parseReport(JSON.stringify(unsafeFirst)), null);
});

test("buildReportMarkdown includes every section", () => {
  const md = buildReportMarkdown(sampleReport, { model: "step-5", createdAt: "2026-12-30T00:00:00.000Z" });
  assert.match(md, /# Backend down behind nginx/);
  assert.match(md, /\*\*Severity:\*\* critical/);
  assert.match(md, /## Root cause/);
  assert.match(md, /## Evidence/);
  assert.match(md, /```bash\nss -tlnp \| grep 8080\n```/);
  assert.match(md, /\*\*Verify:\*\*/);
  assert.match(md, /## Prevention/);
  assert.match(md, /Step 5/);
});

test("buildMessages carries context, language and the incident input", () => {
  const msgs = buildMessages({ input: "ERROR 502 upstream refused", context: "Ubuntu 24.04 nginx", language: "km" });
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].content, /ServerOps Copilot/);
  assert.match(msgs[0].content, /Khmer/);
  assert.match(msgs[1].content, /Ubuntu 24\.04 nginx/);
  assert.match(msgs[1].content, /ERROR 502 upstream refused/);
});
