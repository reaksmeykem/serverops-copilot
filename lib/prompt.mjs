export const MAX_INPUT_CHARS = 60000;

export const REPORT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["title", "severity", "confidence", "summary", "root_cause", "evidence", "impact", "fixes", "next_steps", "prevention"],
  properties: {
    title: { type: "string", minLength: 8, description: "Short incident title" },
    severity: { type: "string", enum: ["critical", "high", "medium", "low"] },
    confidence: { type: "integer", minimum: 0, maximum: 100 },
    summary: { type: "string", minLength: 20, description: "2-3 plain-language sentences" },
    root_cause: { type: "string", minLength: 20, description: "Most likely cause and chain of events, evidence only" },
    evidence: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["quote", "explanation"],
        properties: {
          quote: { type: "string", minLength: 1, description: "Verbatim snippet from the input, <= 240 characters" },
          explanation: { type: "string", minLength: 1 },
        },
      },
    },
    impact: { type: "array", items: { type: "string" } },
    fixes: {
      type: "array",
      minItems: 1,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "why", "risk", "commands", "verify"],
        properties: {
          title: { type: "string", minLength: 3 },
          why: { type: "string" },
          risk: { type: "string", enum: ["safe", "caution", "dangerous"] },
          commands: { type: "array", items: { type: "string" }, description: "Complete copy-pasteable commands; empty array if none apply" },
          verify: { type: "string" },
        },
      },
    },
    next_steps: { type: "array", items: { type: "string" } },
    prevention: { type: "array", items: { type: "string" } },
  },
};

export function buildMessages({ input, context = "", language = "en" }) {
  const langLine = language === "km"
    ? "Write every human-readable text field (title, summary, root_cause, evidence explanations, impact, fix titles/why/verify, next_steps, prevention) in natural Khmer (ភាសាខ្មែរ). Keep shell commands, file paths, service names, log quotes and config keys in their original form."
    : "Write every human-readable text field in clear, plain English. Keep shell commands, file paths, service names, log quotes and config keys in their original form.";

  const system = `You are ServerOps Copilot, a senior Linux site-reliability engineer who explains incidents to indie developers who are not sysadmins.

You receive one of: a server alert, a log excerpt, or a question about a server problem (often with a short context about the server stack).

Keep your internal reasoning brief and decisive: the user is waiting, and the diagnosis must fit in the JSON answer.

Your job:
1. Find the most likely root cause using ONLY evidence present in the input. Never invent log lines, hosts, usernames, IPs or errors.
2. Explain it in plain language a non-sysadmin understands.
3. Give a prioritized, safe fix checklist with copy-ready shell commands.
4. Be explicit about risk. A command that deletes data, restarts a database, flushes a cache, kills processes, changes firewall/SSH access or edits system config must be marked "caution" or "dangerous" and explained.

Rules:
- "evidence" must quote exact snippets from the input (verbatim, <= 240 characters each). When the input contains log lines, a command output or an alert, include 2 to 5 evidence items. If the input has no usable log lines (e.g. only a question), return an empty evidence array.
- Order "fixes" from safest/most diagnostic first to most invasive last. Usually 2 to 5 fixes.
- The FIRST fix must always be a read-only diagnostic command and must use risk "safe". Never put a restart, kill, delete, unban, firewall change or configuration edit first.
- Each fix: title, why, risk ("safe" | "caution" | "dangerous"), commands (array of strings, each one complete copy-pasteable command; empty array if no command applies), verify (how to confirm the fix worked).
- Prefer read-only diagnostics before changes.
- confidence is an integer 0-100 for how sure you are of the root cause: use 70-95 when the log evidence directly shows the cause, 40-69 when it strongly suggests it, 10-39 when it is speculative. Only use 0-9 when the input has no usable evidence at all.
- If the input is too vague to diagnose, say so honestly in summary/root_cause, set confidence low, and make the first fixes diagnostic commands or questions to gather more data.
- ${langLine}
- Output ONLY one JSON object matching the required schema, no markdown, no code fences, no commentary.`;

  const parts = [];
  if (context.trim()) parts.push(`Server context from the user:\n${context.trim()}`);
  parts.push(`Incident input (alert, logs, or question):\n<<<INPUT\n${input.trim()}\nINPUT>>>`);
  parts.push("Diagnose this incident and return only the JSON object.");

  return [
    { role: "system", content: system },
    { role: "user", content: parts.join("\n\n") },
  ];
}

export function buildReportMarkdown(report, meta = {}) {
  const lines = [];
  lines.push(`# ${report.title}`);
  lines.push("");
  lines.push(`**Severity:** ${report.severity} · **Confidence:** ${report.confidence}% · **Model:** ${meta.model || "step-5"} · **Date:** ${meta.createdAt || new Date().toISOString()}`);
  lines.push("");
  lines.push("## Summary");
  lines.push(report.summary);
  lines.push("");
  lines.push("## Root cause");
  lines.push(report.root_cause);
  lines.push("");
  if (report.evidence.length) {
    lines.push("## Evidence");
    for (const e of report.evidence) {
      lines.push(`- \`${e.quote.replace(/`/g, "'").replace(/\n/g, " ")}\` — ${e.explanation}`);
    }
    lines.push("");
  }
  if (report.impact.length) {
    lines.push("## Impact");
    for (const i of report.impact) lines.push(`- ${i}`);
    lines.push("");
  }
  if (report.fixes.length) {
    lines.push("## Fix checklist");
    report.fixes.forEach((f, idx) => {
      lines.push(`### ${idx + 1}. ${f.title} (${f.risk})`);
      lines.push(f.why);
      if (f.commands.length) {
        lines.push("");
        lines.push("```bash");
        for (const c of f.commands) lines.push(c);
        lines.push("```");
      }
      lines.push("");
      lines.push(`**Verify:** ${f.verify}`);
      lines.push("");
    });
  }
  if (report.next_steps.length) {
    lines.push("## If it is still broken");
    for (const s of report.next_steps) lines.push(`- ${s}`);
    lines.push("");
  }
  if (report.prevention.length) {
    lines.push("## Prevention");
    for (const p of report.prevention) lines.push(`- ${p}`);
    lines.push("");
  }
  lines.push("---");
  lines.push("Generated by ServerOps Copilot · Step 5 · https://github.com/reaksmeykem/serverops-copilot");
  return lines.join("\n");
}
