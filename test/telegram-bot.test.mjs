import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startTelegramBot } from "../lib/telegram.mjs";

const REPORT = {
  title: "Backend down behind nginx",
  severity: "critical",
  confidence: 91,
  summary: "Nothing is listening on 127.0.0.1:8080 so nginx returns 502.",
  root_cause: "The Node.js backend process is not running.",
  evidence: [{ quote: "connect() failed (111: Connection refused)", explanation: "Port 8080 refuses connections." }],
  impact: ["The site returns 502"],
  fixes: [{ title: "Check the port", why: "Confirm backend is down", risk: "safe", commands: ["ss -tlnp | grep 8080"], verify: "No output means nothing listening." }],
  next_steps: ["Check pm2 logs"],
  prevention: ["Run the app under systemd"],
};

function listen(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.listen(0, "127.0.0.1", () => resolve({ srv, port: srv.address().port }));
  });
}

test("telegram bot answers only the owner and replies with the Step 5 report", async () => {
  const owner = "1165985923";
  const sentTo = [];
  let getUpdatesCalls = 0;
  let finished;
  const done = new Promise((r) => (finished = r));

  const tg = await listen((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const payload = body ? JSON.parse(body) : {};
      const method = req.url.split("/").pop();
      res.writeHead(200, { "Content-Type": "application/json" });
      if (method === "getUpdates") {
        getUpdatesCalls++;
        if (payload.offset === -1) {
          res.end(JSON.stringify({ ok: true, result: [{ update_id: 1, message: { chat: { id: Number(owner) }, text: "/start" } }] }));
          return;
        }
        if (getUpdatesCalls === 2) {
          // stranger message (must be ignored) followed by the owner's incident
          res.end(JSON.stringify({
            ok: true,
            result: [
              { update_id: 2, message: { chat: { id: 999 }, text: "hello from a stranger" } },
              { update_id: 3, message: { chat: { id: Number(owner) }, text: "nginx: connect() failed (111: Connection refused) while connecting to upstream" } },
            ],
          }));
          return;
        }
        setTimeout(() => res.end(JSON.stringify({ ok: true, result: [] })), 120);
        return;
      }
      if (method === "sendMessage") {
        sentTo.push({ method, ...payload });
        if (payload.text?.startsWith("🔍")) {
          res.end(JSON.stringify({ ok: true, result: { message_id: 55 } }));
        } else {
          res.end(JSON.stringify({ ok: true, result: { message_id: 56 } }));
        }
        return;
      }
      if (method === "editMessageText") {
        sentTo.push({ method, ...payload });
        res.end(JSON.stringify({ ok: true, result: { message_id: payload.message_id } }));
        finished();
        return;
      }
      res.end(JSON.stringify({ ok: true, result: true }));
    });
  });

  const stepfun = await listen((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const payload = JSON.parse(body);
      assert.equal(payload.model, "step-5");
      assert.equal(payload.stream, true);
      assert.equal(payload.reasoning_effort, "medium");
      assert.equal(payload.response_format?.type, "json_schema");
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      const text = JSON.stringify(REPORT);
      res.write(`data: ${JSON.stringify({ model: "step-5", choices: [{ delta: { content: text.slice(0, 50) } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ model: "step-5", choices: [{ delta: { content: text.slice(50) }, finish_reason: "stop" }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ model: "step-5", choices: [], usage: { total_tokens: 50 } })}\n\n`);
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });

  const bot = startTelegramBot({
    token: "123:test",
    chatId: owner,
    base: `http://127.0.0.1:${tg.port}`,
    config: { baseUrl: `http://127.0.0.1:${stepfun.port}/v1`, apiKey: "k", model: "step-5", maxTokens: 4000, reasoningEffort: "medium", jsonSchema: true, timeoutMs: 30000 },
    log: () => {},
  });
  assert.ok(bot);

  let timer;
  try {
    await Promise.race([done, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error("timed out waiting for the bot reply")), 10000); })]);
  } finally {
    clearTimeout(timer);
  }
  bot.stop();
  tg.srv.close();
  stepfun.srv.close();

  // only the owner ever gets messages
  assert.ok(sentTo.every((m) => String(m.chat_id) === owner));
  const placeholder = sentTo.find((m) => m.method === "sendMessage" && m.text.startsWith("🔍"));
  assert.ok(placeholder);
  const edit = sentTo.find((m) => m.method === "editMessageText");
  assert.ok(edit);
  assert.equal(edit.message_id, 55);
  assert.notEqual(placeholder.text, edit.text);
  assert.match(edit.text, /Backend down behind nginx/);
  assert.match(edit.text, /Confidence: 91%/);
  assert.match(edit.text, /\$ ss -tlnp \| grep 8080/);
});
