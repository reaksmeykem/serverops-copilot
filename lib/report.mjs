const SEVERITIES = new Set(["critical", "high", "medium", "low"]);
const RISKS = new Set(["safe", "caution", "dangerous"]);

function str(v, fallback = "") {
  return typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : fallback;
}

function strList(v, max = 12) {
  if (!Array.isArray(v)) return [];
  return v.map((x) => str(x)).filter(Boolean).slice(0, max);
}

export function extractJson(text) {
  if (typeof text !== "string") return null;
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = t.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(t.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function normalizeReport(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const severity = str(raw.severity).toLowerCase();
  const confidenceNum = Number(raw.confidence);
  const evidence = Array.isArray(raw.evidence)
    ? raw.evidence
        .map((e) => (e && typeof e === "object" ? { quote: str(e.quote).slice(0, 300), explanation: str(e.explanation) } : null))
        .filter((e) => e && (e.quote || e.explanation))
        .slice(0, 8)
    : [];
  const fixes = Array.isArray(raw.fixes)
    ? raw.fixes
        .map((f) => {
          if (!f || typeof f !== "object") return null;
          const risk = str(f.risk).toLowerCase();
          return {
            title: str(f.title, "Fix step"),
            why: str(f.why),
            risk: RISKS.has(risk) ? risk : "caution",
            commands: Array.isArray(f.commands) ? f.commands.map((c) => str(c)).filter(Boolean).slice(0, 10) : str(f.commands) ? [str(f.commands)] : [],
            verify: str(f.verify),
          };
        })
        .filter((f) => f && f.title)
        .slice(0, 8)
    : [];

  const report = {
    title: str(raw.title, "Server incident"),
    severity: SEVERITIES.has(severity) ? severity : "medium",
    confidence: Number.isFinite(confidenceNum) ? Math.max(0, Math.min(100, Math.round(confidenceNum))) : 50,
    summary: str(raw.summary),
    root_cause: str(raw.root_cause),
    evidence,
    impact: strList(raw.impact),
    fixes,
    next_steps: strList(raw.next_steps),
    prevention: strList(raw.prevention),
  };
  if (!report.summary && !report.root_cause && !report.fixes.length) return null;
  return report;
}

export function isUsableReport(report, input = "") {
  if (!report || !Array.isArray(report.fixes) || report.fixes.length === 0) return false;
  if (!report.summary && !report.root_cause) return false;
  if (!report.title || report.title.length < 8 || /^[.\s…]+$/.test(report.title)) return false;
  if (!report.fixes.some((f) => f.title && (f.commands.length || f.verify))) return false;
  if (input) {
    const normalizedInput = input.replace(/\s+/g, " ").toLowerCase();
    report.evidence = report.evidence.filter((e) => {
      const quote = e.quote.replace(/\s+/g, " ").trim().toLowerCase();
      return quote.length > 0 && normalizedInput.includes(quote.slice(0, 240));
    });
  }
  const first = report.fixes[0];
  if (first && first.risk !== "safe") return false;
  return true;
}

export function parseReport(text, input = "") {
  const raw = extractJson(text);
  if (!raw) return null;
  const report = normalizeReport(raw);
  return isUsableReport(report, input) ? report : null;
}
