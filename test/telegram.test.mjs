import { test } from "node:test";
import assert from "node:assert/strict";
import { splitMessage, formatReportForTelegram, parseTelegramInput } from "../lib/telegram.mjs";

const report = {
  title: "Disk full on /",
  severity: "critical",
  confidence: 90,
  summary: "The root disk is 100% full, so nginx and MySQL cannot write.",
  root_cause: "Journald logs grew to 3.1 GB on a 24 GB disk.",
  evidence: [{ quote: "No space left on device", explanation: "The disk is full." }],
  impact: ["Website returns 500"],
  fixes: [
    { title: "Trim the journal", why: "Free space quickly", risk: "safe", commands: ["sudo journalctl --vacuum-size=300M"], verify: "df -h / shows free space" },
    { title: "Restart nginx", why: "Recover the site", risk: "caution", commands: ["sudo systemctl restart nginx"], verify: "curl -I https://example.com returns 200" },
  ],
  next_steps: ["Check for a runaway log file"],
  prevention: ["Cap journald size"],
};

test("splitMessage breaks long reports into Telegram-sized chunks", () => {
  const text = Array.from({ length: 300 }, (_, i) => `line ${i}`).join("\n");
  const chunks = splitMessage(text, 200);
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.ok(c.length <= 200);
  assert.equal(chunks.join("\n").replace(/\n+/g, "\n"), text.replace(/\n+/g, "\n"));
  assert.deepEqual(splitMessage("short", 200), ["short"]);
});

test("formatReportForTelegram includes title, fixes, risk and commands", () => {
  const text = formatReportForTelegram(report, { model: "step-5" });
  assert.match(text, /Disk full on \//);
  assert.match(text, /Severity: critical · Confidence: 90% · step-5/);
  assert.match(text, /Likely cause:/);
  assert.match(text, /1\. Trim the journal \[safe\]/);
  assert.match(text, /\$ sudo journalctl --vacuum-size=300M/);
  assert.match(text, /Verify: curl -I/);
  assert.match(text, /If it is still broken:/);
});

test("parseTelegramInput strips /diagnose and extracts context", () => {
  const a = parseTelegramInput("/diagnose ERROR 502 upstream refused\n— context: Ubuntu 24.04, nginx + Node");
  assert.equal(a.input, "ERROR 502 upstream refused");
  assert.equal(a.context, "Ubuntu 24.04, nginx + Node");
  const b = parseTelegramInput("why is my site timing out?");
  assert.equal(b.input, "why is my site timing out?");
  assert.equal(b.context, "");
  assert.ok(parseTelegramInput("x".repeat(70000)).input.length <= 60000);
});
