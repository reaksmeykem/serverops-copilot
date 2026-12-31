import { buildMessages, REPORT_SCHEMA } from "./prompt.mjs";

export function providerConfig(env = process.env) {
  return {
    baseUrl: (env.STEPFUN_BASE_URL || "https://api.stepfun.ai/v1").replace(/\/+$/, ""),
    apiKey: env.STEPFUN_API_KEY || env.OPENAI_API_KEY || "",
    model: env.STEPFUN_MODEL || "step-5",
    maxTokens: Number(env.STEPFUN_MAX_TOKENS || 16000),
    reasoningEffort: env.STEPFUN_REASONING_EFFORT || "medium",
    jsonSchema: env.STEPFUN_JSON_SCHEMA !== "0",
    timeoutMs: Number(env.STEPFUN_TIMEOUT_MS || 240000),
  };
}

export class ProviderError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}

function friendlyError(status, detail) {
  if (status === 401) return "StepFun rejected the API key (401). Check STEPFUN_API_KEY.";
  if (status === 402) return "StepFun says the account quota is exhausted (402). The hackathon credits may not be on this account yet, or the free quota ran out.";
  if (status === 429) return "StepFun rate-limited the request (429). Try again in a moment.";
  if (status === 400) return `StepFun rejected the request (400): ${detail}`;
  if (status >= 500) return `StepFun had a server error (${status}). Try again in a moment.`;
  return `StepFun request failed (${status})${detail ? ": " + detail : ""}`;
}

function buildBody(params, config, stream) {
  const body = {
    model: config.model,
    messages: buildMessages(params),
    stream,
    max_tokens: config.maxTokens,
  };
  if (config.reasoningEffort && config.reasoningEffort !== "off") body.reasoning_effort = config.reasoningEffort;
  if (config.jsonSchema) {
    body.response_format = {
      type: "json_schema",
      json_schema: { name: "incident_report", strict: true, schema: REPORT_SCHEMA },
    };
  }
  return body;
}

/**
 * Calls an OpenAI-compatible chat completions endpoint.
 * Yields {type:"reasoning"|"content", text} as tokens arrive, then returns
 * {content, reasoning, usage, model, finishReason} via the async generator's return value.
 */
export async function* streamDiagnosis(params, config = providerConfig()) {
  if (!config.apiKey) throw new ProviderError("No API key configured. Set STEPFUN_API_KEY.", 401);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  let res;
  try {
    res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey}`,
        Accept: "text/event-stream",
      },
      body: JSON.stringify(buildBody(params, config, true)),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    if (err.name === "AbortError") throw new ProviderError("Step 5 timed out. Try a shorter log excerpt.", 0);
    throw new ProviderError(`Could not reach StepFun: ${err.message}`, 0);
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    clearTimeout(timer);
    let detail = text.slice(0, 200);
    try {
      const j = JSON.parse(text);
      detail = j?.error?.message || detail;
    } catch {}
    throw new ProviderError(friendlyError(res.status, detail), res.status);
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const j = await res.json().catch(() => null);
    clearTimeout(timer);
    if (!j) throw new ProviderError("StepFun returned an unreadable response.", 0);
    const choice = j.choices?.[0] || {};
    const msg = choice.message || {};
    const content = msg.content || "";
    const reasoning = msg.reasoning_content || msg.reasoning || "";
    if (reasoning) yield { type: "reasoning", text: reasoning };
    if (content) yield { type: "content", text: content };
    return { content, reasoning, usage: j.usage || null, model: j.model || config.model, finishReason: choice.finish_reason || null };
  }

  let content = "";
  let reasoning = "";
  let usage = null;
  let model = config.model;
  let finishReason = null;
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let idx;
      while ((idx = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let j;
        try {
          j = JSON.parse(payload);
        } catch {
          continue;
        }
        if (j.error) throw new ProviderError(friendlyError(j.error.code || 0, j.error.message || ""), 0);
        if (j.model) model = j.model;
        if (j.usage) usage = j.usage;
        const choice = j.choices?.[0] || {};
        if (choice.finish_reason) finishReason = choice.finish_reason;
        const delta = choice.delta || choice.message || {};
        const r = delta.reasoning_content || delta.reasoning;
        if (r) {
          reasoning += r;
          yield { type: "reasoning", text: r };
        }
        if (delta.content) {
          content += delta.content;
          yield { type: "content", text: delta.content };
        }
      }
    }
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    if (err.name === "AbortError") throw new ProviderError("Step 5 timed out mid-answer.", 0);
    throw new ProviderError(`Step 5 stream interrupted: ${err.message}`, 0);
  } finally {
    clearTimeout(timer);
  }
  return { content, reasoning, usage, model, finishReason };
}
