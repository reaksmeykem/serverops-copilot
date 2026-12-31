import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { providerConfig, ProviderError } from "./lib/stepfun.mjs";
import { runDiagnosis } from "./lib/diagnose.mjs";
import { parseReport } from "./lib/report.mjs";
import { buildReportMarkdown, MAX_INPUT_CHARS } from "./lib/prompt.mjs";
import { SAMPLES } from "./lib/samples.mjs";
import { startTelegramBot } from "./lib/telegram.mjs";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, "public");
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4180);
const RATE_LIMIT = Number(process.env.RATE_LIMIT || 12);
const RATE_WINDOW_MS = 10 * 60 * 1000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (list.length >= RATE_LIMIT) {
    hits.set(ip, list);
    return true;
  }
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) {
    for (const [k, v] of hits) if (!v.some((t) => now - t < RATE_WINDOW_MS)) hits.delete(k);
  }
  return false;
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("Request body too large"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function clientIp(req) {
  const cf = req.headers["cf-connecting-ip"];
  if (cf) return String(cf);
  const xff = req.headers["x-forwarded-for"];
  if (xff) return String(xff).split(",")[0].trim();
  return req.socket.remoteAddress || "unknown";
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath);
  if (rel === "/" || rel === "") rel = "/index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== path.join(PUBLIC_DIR, "index.html")) {
    return sendJson(res, 403, { error: "Forbidden" });
  }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": st.size,
      "Cache-Control": file.endsWith("index.html") ? "no-cache" : "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    fs.createReadStream(file).pipe(res);
  });
}


function parseFailureMessage(result) {
  if (result.finishReason === "length") {
    return "Step 5 ran out of output tokens before finishing the report. Raise STEPFUN_MAX_TOKENS or lower STEPFUN_REASONING_EFFORT, or shorten the log excerpt.";
  }
  if (!result.content && result.reasoning) {
    return "Step 5 spent its whole answer on reasoning and produced no JSON report. Lower STEPFUN_REASONING_EFFORT or raise STEPFUN_MAX_TOKENS.";
  }
  return "Step 5 returned an answer that could not be parsed as an incident report. Try again.";
}

function sseWrite(res, obj) {
  res.write(`data: ${JSON.stringify(obj)}\n\n`);
}

async function handleDiagnose(req, res) {
  const ip = clientIp(req);
  if (rateLimited(ip)) return sendJson(res, 429, { error: "Too many requests from this address. Wait a few minutes and try again." });

  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch (err) {
    return sendJson(res, err.status || 400, { error: err.status ? err.message : "Invalid JSON body" });
  }
  const input = typeof payload.input === "string" ? payload.input.trim() : "";
  const context = typeof payload.context === "string" ? payload.context.trim().slice(0, 2000) : "";
  const language = payload.language === "km" ? "km" : "en";
  const wantStream = req.headers.accept?.includes("text/event-stream") || payload.stream === true;
  if (!input) return sendJson(res, 400, { error: "Paste an alert, log excerpt or question first." });
  if (input.length > MAX_INPUT_CHARS) {
    return sendJson(res, 413, { error: `Input is too long (${input.length} chars). Keep it under ${MAX_INPUT_CHARS} characters.` });
  }

  const config = providerConfig();
  const meta = {
    id: crypto.randomUUID().slice(0, 8),
    model: config.model,
    createdAt: new Date().toISOString(),
    language,
  };
  const params = { input, context, language };

  if (!wantStream) {
    try {
      const { result, report } = await runDiagnosis(params, config);
      if (!report) return sendJson(res, 502, { error: parseFailureMessage(result), raw: result.content.slice(0, 2000) });
      const out = { report, meta: { ...meta, model: result.model || meta.model, usage: result.usage }, markdown: buildReportMarkdown(report, { ...meta, model: result.model || meta.model }) };
      return sendJson(res, 200, out);
    } catch (err) {
      if (err instanceof ProviderError) return sendJson(res, err.status === 429 ? 429 : err.status === 402 ? 402 : 502, { error: err.message });
      return sendJson(res, 500, { error: "Unexpected server error: " + err.message });
    }
  }

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-store, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  sseWrite(res, { type: "stage", stage: "connecting", meta });
  let closed = false;
  req.on("close", () => { closed = true; });
  try {
    const { result, report } = await runDiagnosis(params, config, (ev) => {
      if (closed) return;
      if (ev.type === "reasoning") sseWrite(res, { type: "reasoning", text: ev.text });
      else if (ev.type === "content") sseWrite(res, { type: "content", text: ev.text });
      else if (ev.type === "reset") sseWrite(res, { type: "reset", attempt: ev.attempt });
    });
    if (closed) return;
    if (!report) {
      sseWrite(res, { type: "error", message: parseFailureMessage(result) });
      res.end();
      return;
    }
    const fullMeta = { ...meta, model: result.model || meta.model, usage: result.usage };
    sseWrite(res, { type: "report", report, meta: fullMeta, markdown: buildReportMarkdown(report, fullMeta) });
    sseWrite(res, { type: "done" });
    res.end();
  } catch (err) {
    if (closed) return;
    const message = err instanceof ProviderError ? err.message : "Unexpected server error: " + err.message;
    sseWrite(res, { type: "error", message });
    res.end();
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
    if (req.method === "GET" && url.pathname === "/api/health") {
      const config = providerConfig();
      return sendJson(res, 200, { ok: true, model: config.model, provider: config.baseUrl, hasKey: Boolean(config.apiKey), reasoningEffort: config.reasoningEffort, jsonSchema: config.jsonSchema, telegram: Boolean(telegramBot) });
    }
    if (req.method === "GET" && url.pathname === "/api/provider-check") {
      const config = providerConfig();
      if (!config.apiKey) return sendJson(res, 200, { ok: false, model: config.model, error: "No API key configured" });
      const started = Date.now();
      try {
        const upstream = await fetch(`${config.baseUrl}/models`, {
          headers: { Authorization: `Bearer ${config.apiKey}` },
          signal: AbortSignal.timeout(10000),
        });
        const body = await upstream.json().catch(() => ({}));
        const models = Array.isArray(body.data) ? body.data.map((m) => m.id).filter(Boolean) : [];
        return sendJson(res, 200, {
          ok: upstream.ok,
          status: upstream.status,
          model: config.model,
          modelAvailable: models.includes(config.model),
          models: models.length,
          latencyMs: Date.now() - started,
          error: upstream.ok ? null : body?.error?.message || `StepFun returned HTTP ${upstream.status}`,
        });
      } catch (err) {
        return sendJson(res, 200, { ok: false, model: config.model, latencyMs: Date.now() - started, error: err.message });
      }
    }
    if (req.method === "GET" && url.pathname === "/api/samples") {
      return sendJson(res, 200, { samples: SAMPLES.map((s) => ({ id: s.id, label: s.label })) });
    }
    if (req.method === "POST" && url.pathname === "/api/diagnose") {
      return await handleDiagnose(req, res);
    }
    if (req.method === "GET" && url.pathname === "/api/sample") {
      const s = SAMPLES.find((x) => x.id === url.searchParams.get("id"));
      if (!s) return sendJson(res, 404, { error: "Unknown sample" });
      return sendJson(res, 200, s);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "Method not allowed" });
    if (url.pathname.startsWith("/api/")) return sendJson(res, 404, { error: "Unknown API route" });
    return serveStatic(req, res, url.pathname);
  } catch (err) {
    if (!res.headersSent) sendJson(res, 500, { error: "Server error" });
    else res.end();
  }
});

let telegramBot = null;
if (process.env.SERVEROPS_NO_LISTEN !== "1") {
  server.listen(PORT, HOST, () => {
    const config = providerConfig();
    console.log(`ServerOps Copilot listening on http://${HOST}:${PORT}`);
    console.log(`Model: ${config.model} · Provider: ${config.baseUrl} · Key: ${config.apiKey ? "set" : "MISSING"} · reasoning=${config.reasoningEffort || "default"} · jsonSchema=${config.jsonSchema ? "on" : "off"}`);
    if (process.env.TELEGRAM_POLLING !== "0" && process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) {
      telegramBot = startTelegramBot();
      if (telegramBot) console.log("Telegram bot polling enabled (answers only the owner chat)");
    }
  });
}

export { server };
