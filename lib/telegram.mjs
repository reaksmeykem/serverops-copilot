import { providerConfig, ProviderError } from "./stepfun.mjs";
import { runDiagnosis } from "./diagnose.mjs";
import { MAX_INPUT_CHARS } from "./prompt.mjs";

const HELP_TEXT = `ServerOps Copilot — server incidents, explained by Step 5.

Send me any of these and I'll diagnose it with Step 5:
• an alert or error message
• a log excerpt (nginx, journalctl, fail2ban, df -h…)
• a question like "why is my site timing out?"

Optional: start with /diagnose, add context with "— context: Ubuntu 24.04, nginx + Node on 8080".
Commands: /help, /status, /id`;

function apiBase(token, base) {
  return `${(base || "https://api.telegram.org").replace(/\/+$/, "")}/bot${token}`;
}

async function call(botUrl, method, payload, signal) {
  const res = await fetch(`${botUrl}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  const json = await res.json().catch(() => null);
  if (!json || !json.ok) {
    throw new Error(`Telegram ${method} failed: ${json?.description || res.status}`);
  }
  return json.result;
}

export function splitMessage(text, limit = 3900) {
  const chunks = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit);
    if (cut < limit * 0.5) cut = limit;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n+/, "");
  }
  if (rest) chunks.push(rest);
  return chunks;
}

export function formatReportForTelegram(report, meta = {}) {
  const lines = [];
  lines.push(`🛠 ${report.title}`);
  lines.push(`Severity: ${report.severity} · Confidence: ${report.confidence}%${meta.model ? " · " + meta.model : ""}`);
  lines.push("");
  if (report.summary) lines.push(report.summary);
  if (report.root_cause) {
    lines.push("");
    lines.push("Likely cause:");
    lines.push(report.root_cause);
  }
  if (report.fixes?.length) {
    lines.push("");
    lines.push("Fix checklist:");
    report.fixes.forEach((f, i) => {
      lines.push(`${i + 1}. ${f.title} [${f.risk}]`);
      if (f.why) lines.push(`   ${f.why}`);
      for (const c of f.commands || []) lines.push(`   $ ${c}`);
      if (f.verify) lines.push(`   Verify: ${f.verify}`);
    });
  }
  if (report.next_steps?.length) {
    lines.push("");
    lines.push("If it is still broken:");
    for (const s of report.next_steps) lines.push(`• ${s}`);
  }
  lines.push("");
  lines.push("— ServerOps Copilot · Step 5");
  return lines.join("\n");
}

export function parseTelegramInput(text) {
  let t = (text || "").trim();
  if (t.startsWith("/diagnose")) t = t.replace(/^\/diagnose(@\S+)?\s*/i, "").trim();
  let context = "";
  const m = t.match(/\n?—\s*context:\s*([^\n]+)/i) || t.match(/\n?--context:\s*([^\n]+)/i);
  if (m) {
    context = m[1].trim().slice(0, 500);
    t = t.replace(m[0], "").trim();
  }
  return { input: t.slice(0, MAX_INPUT_CHARS), context };
}

export function startTelegramBot(options = {}) {
  const token = options.token || process.env.TELEGRAM_BOT_TOKEN;
  const ownerChat = String(options.chatId || process.env.TELEGRAM_CHAT_ID || "");
  const base = options.base || process.env.TELEGRAM_API_BASE;
  const config = options.config || providerConfig();
  const log = options.log || ((...a) => console.log("[telegram]", ...a));
  if (!token || !ownerChat) return null;
  const botUrl = apiBase(token, base);
  let stopped = false;
  let offset = 0;
  const controller = new AbortController();

  const stop = () => {
    stopped = true;
    controller.abort();
  };

  async function handleMessage(msg) {
    const chatId = String(msg.chat?.id ?? "");
    if (chatId !== ownerChat) return;
    const text = (msg.text || "").trim();
    if (!text) return;
    const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@\S+$/, "");
    if (cmd === "/start" || cmd === "/help") {
      await call(botUrl, "sendMessage", { chat_id: ownerChat, text: HELP_TEXT }, controller.signal);
      return;
    }
    if (cmd === "/id") {
      await call(botUrl, "sendMessage", { chat_id: ownerChat, text: `chat id: ${ownerChat}` }, controller.signal);
      return;
    }
    if (cmd === "/status") {
      let ok = false;
      let detail = "unreachable";
      try {
        const r = await fetch(`${config.baseUrl}/models`, { headers: { Authorization: `Bearer ${config.apiKey}` } });
        ok = r.ok;
        detail = `HTTP ${r.status}`;
      } catch (e) {
        detail = e.message;
      }
      await call(botUrl, "sendMessage", { chat_id: ownerChat, text: `ServerOps Copilot is running.\nModel: ${config.model}\nStepFun: ${ok ? "reachable" : "problem"} (${detail})` }, controller.signal);
      return;
    }
    const { input, context } = parseTelegramInput(text);
    if (input.length < 8) {
      await call(botUrl, "sendMessage", { chat_id: ownerChat, text: HELP_TEXT }, controller.signal);
      return;
    }
    const placeholder = await call(botUrl, "sendMessage", { chat_id: ownerChat, text: "🔍 Step 5 is diagnosing your incident…" }, controller.signal).catch(() => null);
    try {
      const { result, report } = await runDiagnosis({ input, context, language: "en" }, config);
      if (!report) throw new ProviderError("Step 5 returned an answer that could not be parsed as an incident report. Try again.", 0);
      const meta = { model: result.model || config.model, usage: result.usage };
      const chunks = splitMessage(formatReportForTelegram(report, meta));
      if (placeholder?.message_id) {
        await call(botUrl, "editMessageText", { chat_id: ownerChat, message_id: placeholder.message_id, text: chunks[0] }, controller.signal).catch(async () => {
          await call(botUrl, "sendMessage", { chat_id: ownerChat, text: chunks[0] }, controller.signal);
        });
        for (const chunk of chunks.slice(1)) await call(botUrl, "sendMessage", { chat_id: ownerChat, text: chunk }, controller.signal);
      } else {
        for (const chunk of chunks) await call(botUrl, "sendMessage", { chat_id: ownerChat, text: chunk }, controller.signal);
      }
    } catch (err) {
      const msg = err instanceof ProviderError ? err.message : `Unexpected error: ${err.message}`;
      const text = `❌ ${msg}`;
      if (placeholder?.message_id) {
        await call(botUrl, "editMessageText", { chat_id: ownerChat, message_id: placeholder.message_id, text }, controller.signal).catch(() => {});
      } else {
        await call(botUrl, "sendMessage", { chat_id: ownerChat, text }, controller.signal).catch(() => {});
      }
    }
  }

  async function loop() {
    // Skip any backlog so old messages are not answered on restart.
    try {
      const latest = await call(botUrl, "getUpdates", { offset: -1, limit: 1, timeout: 0 }, AbortSignal.timeout(15000));
      if (Array.isArray(latest) && latest.length) offset = latest[latest.length - 1].update_id + 1;
    } catch (e) {
      log("startup getUpdates failed:", e.message);
    }
    while (!stopped) {
      try {
        const updates = await call(botUrl, "getUpdates", { offset, timeout: 45, allowed_updates: ["message"] }, controller.signal);
        for (const u of updates || []) {
          offset = u.update_id + 1;
          if (u.message) {
            await handleMessage(u.message).catch((e) => log("handle error:", e.message));
          }
        }
      } catch (err) {
        if (stopped || err.name === "AbortError") break;
        log("poll error:", err.message);
        await new Promise((r) => setTimeout(r, /conflict/i.test(err.message) ? 15000 : 3000));
      }
    }
  }

  const ready = loop();
  return { stop, ready };
}
