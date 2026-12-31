# ServerOps Copilot

**Turn a 3 a.m. server alert into a plain-English diagnosis and a safe fix checklist — powered by Step 5.**

Built for the **StepFun StepUp Hackathon** (Dec 29 – Jan 8, Agents track) with **Step Code** and **Step 5** from [platform.stepfun.ai](https://platform.stepfun.ai).

**Live demo:** https://magpie.reaksmeykem.dev/serverops/ — runs on a real Ubuntu server with Step 5.

**Telegram:** [@magpieReaksmeyBot](https://t.me/magpieReaksmeyBot) — send `/status`, `/help`, or paste an alert/log. The bot answers only the owner chat.

![ServerOps Copilot landing page](docs/screenshots/landing.png)

## The problem

Indie developers and small teams run their own Linux servers (nginx, MySQL, systemd, fail2ban, Docker, Cloudflare tunnels) without a sysadmin on call. When something breaks at night they get a cryptic alert, a wall of logs and a search engine. One wrong command can make it worse.

## What it does

Give ServerOps Copilot one input:

- an **alert** (uptime monitor, Telegram, email),
- a **log excerpt** (`journalctl`, nginx error log, `auth.log`, fail2ban log, `df -h`), or
- a **question** like "why is my site timing out?" or "why can't I SSH in?"

Step 5 powers the core reasoning and returns:

1. **Diagnosis** — the most likely root cause in plain English (Khmer too), with the evidence quoted verbatim from your logs.
2. **Impact** — what is down, what is at risk, how severe it is.
3. **Fix checklist** — prioritized, copy-ready shell commands with `safe` / `caution` / `dangerous` risk labels and a verification step for each fix. The first step is always a read-only diagnostic.
4. **Report** — copy as Markdown or download `report.md` to share with a teammate or host support.

![Incident report](docs/screenshots/report.png)

![Khmer incident report](docs/screenshots/report-khmer.png)

## How Step 5 is used

Every diagnosis is a streamed chat completion to the StepFun OpenAI-compatible API (`https://api.stepfun.ai/v1/chat/completions`, `model: "step-5"`):

- **System prompt** (`lib/prompt.mjs`) gives Step 5 a strict incident-responder role: evidence-only root cause, plain-language explanation, verbatim evidence quotes, prioritized fixes, explicit risk labels, read-only diagnostics first, and an honest "not enough information" path when the input is vague.
- **Structured output**: the request sends `response_format: json_schema` with a strict schema (title, severity, confidence, summary, root cause, evidence, impact, fixes, next steps, prevention). `lib/report.mjs` extracts and validates it, drops non-verbatim evidence, and rejects placeholder or unsafe reports.
- **Reliability retry** (`lib/diagnose.mjs`): Step 5 sometimes spends its whole output budget on hidden reasoning and returns `finish_reason: "length"` with no JSON. The app automatically retries once with `reasoning_effort: "low"` and a larger output budget. The UI clears the abandoned draft and shows the retry.
- **Streaming**: the server pipes Step 5's reasoning and answer tokens to the browser over SSE (`lib/stepfun.mjs` → `server.mjs`), so long log analyses show live progress instead of a blank spinner.
- **Khmer output**: the answer-language switch makes Step 5 write the diagnosis in Khmer while keeping commands and log quotes verbatim — for local small businesses.

## Features

- Zero npm dependencies — Node.js 20+ (built and tested on Node 22) and a StepFun API key are all you need.
- 4 built-in sample incidents (nginx 502, fail2ban SSH lockout, disk full, service crash loop) to demo without hunting for logs.
- Responsive dark/light interface with a persistent theme, live progress, sample incidents and mobile-friendly reports.
- Streaming report with severity, confidence bar, evidence cards, risk-badged fix cards and per-fix copy buttons.
- Markdown report export.
- English and Khmer answers.
- Telegram bot input with `/status`, `/help`, `/id` and `/diagnose`.
- Live provider-status indicator: the header shows **Step 5 ready** only after `/v1/models` confirms the key can reach StepFun.
- Safe by default: input capped at 60k chars, per-IP rate limit, server binds to `127.0.0.1`, no logs or reports stored on the server, Telegram replies restricted to the owner chat.

## Quick start

```bash
# 1. Get a StepFun API key: https://platform.stepfun.ai/interface-key
export STEPFUN_API_KEY="sk-..."

# 2. Start ServerOps Copilot (Node.js 20+)
npm start
# ServerOps Copilot listening on http://127.0.0.1:4180

# 3. Open http://127.0.0.1:4180, pick a sample incident, press "Diagnose with Step 5"
```

Optional Telegram bot:

```bash
export TELEGRAM_BOT_TOKEN="123:token"
export TELEGRAM_CHAT_ID="1165985923"
npm start
```

Tests (no network needed — uses mock StepFun and Telegram upstreams):

```bash
npm test
```

Live check against the real provider:

```bash
npm run live -- nginx-502 step-5
# or: npm run eval
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `STEPFUN_API_KEY` | — | StepFun API key (required) |
| `STEPFUN_BASE_URL` | `https://api.stepfun.ai/v1` | OpenAI-compatible endpoint |
| `STEPFUN_MODEL` | `step-5` | Model that powers the diagnosis |
| `STEPFUN_MAX_TOKENS` | `16000` | Max answer tokens (Step 5 reasoning + JSON report) |
| `STEPFUN_REASONING_EFFORT` | `medium` | First attempt: `low`, `medium`, `high`, `xhigh`, `max`; invalid/truncated reports retry with `low` |
| `STEPFUN_JSON_SCHEMA` | `1` | Send `response_format: json_schema` so Step 5 returns strict JSON (set `0` for gateways that do not support it) |
| `STEPFUN_TIMEOUT_MS` | `240000` | Upstream timeout |
| `HOST` / `PORT` | `127.0.0.1` / `4180` | Listen address |
| `RATE_LIMIT` | `12` | Diagnoses per IP per 10 minutes |
| `TELEGRAM_BOT_TOKEN` | — | Enables the Telegram bot |
| `TELEGRAM_CHAT_ID` | — | Only this chat can use the bot |
| `TELEGRAM_POLLING` | `1` | Set `0` to disable bot polling (tests, local checks) |
| `TELEGRAM_API_BASE` | `https://api.telegram.org` | Override for tests |

## API

- `GET /api/health` → `{ ok, model, provider, hasKey, reasoningEffort, jsonSchema, telegram }`
- `GET /api/provider-check` → live StepFun reachability, HTTP status, whether `step-5` is listed, model count and latency
- `GET /api/samples` → list of sample incidents
- `GET /api/sample?id=<id>` → one sample `{ id, label, input, context }`
- `POST /api/diagnose` → body `{ input, context?, language?: "en"|"km", stream?: boolean }`
  - With `Accept: text/event-stream` (the UI default) it streams SSE events: `stage`, `reasoning`, `content`, optional `reset` (retry), then `report` (with the normalized report and Markdown) and `done`, or `error`.
  - Without streaming it returns `{ report, meta, markdown }` JSON.

```bash
curl -s http://127.0.0.1:4180/api/provider-check

curl -s http://127.0.0.1:4180/api/diagnose \
  -H "Content-Type: application/json" \
  -d '{"input":"nginx: connect() failed (111: Connection refused) while connecting to upstream","context":"Ubuntu 24.04, nginx -> Node app on 127.0.0.1:8080"}'
```

## Provider troubleshooting

The app reports provider problems separately from report-generation problems:

| Symptom | Meaning | Fix |
| --- | --- | --- |
| `401` | StepFun rejected the API key | Check `STEPFUN_API_KEY` |
| `402` | Account quota exhausted | Wait for hackathon credits or top up |
| `429` | Rate limit | Retry later |
| Header says **StepFun issue** | `/v1/models` failed or `step-5` is not listed | Check network, key and model access |
| `finish_reason: length`, no JSON | Step 5 spent the output budget reasoning | Automatic low-effort retry; raise `STEPFUN_MAX_TOKENS` if needed |
| Valid JSON but no report | Missing fixes, placeholder title, unsafe first step, or invented evidence | Rejected automatically and retried |

## Evaluation

`npm run eval` runs six real Step 5 diagnoses: nginx 502, fail2ban lockout, disk full, systemd crash loop, OOM kill and expired TLS certificate.

Latest run (`docs/eval.md`, `docs/eval.json`):

- **6/6 reports completed**
- **100% root-cause keyword match**
- **100% first fix is read-only**
- **100% verbatim evidence soundness**
- **7.9 s average latency**, 12,825 total tokens

```mermaid
flowchart LR
    U[Browser UI<br/>public/] -->|POST /api/diagnose<br/>SSE stream| S[Node server<br/>server.mjs]
    T[Telegram bot<br/>lib/telegram.mjs] -->|owner-only messages| S
    S -->|prompt + logs| P[Step 5<br/>api.stepfun.ai/v1]
    P -->|reasoning + JSON tokens| S
    S -->|validate + normalize<br/>lib/report.mjs| S
    S -->|report + markdown| U
    S -->|formatted report| T
```

```
server.mjs             HTTP server, static files, SSE, rate limit, provider check
lib/prompt.mjs         system prompt, strict JSON schema, Markdown export
lib/report.mjs         JSON extraction, validation, evidence filtering
lib/stepfun.mjs        streaming StepFun client + friendly errors
lib/diagnose.mjs       low-effort retry for truncated/invalid reports
lib/telegram.mjs       owner-only Telegram bot
lib/samples.mjs        demo incidents
public/                single-page UI (HTML/CSS/JS, no build step)
test/                  node:test unit + end-to-end tests with mock upstreams
scripts/live-check.mjs CLI live check against the configured provider
scripts/eval.mjs       six-case Step 5 evaluation
```

## Deployment

The live demo runs on Ubuntu 24.04 under systemd (`serverops.service`, `MemoryMax=256M`, `ProtectSystem=full`), listening on `127.0.0.1:4180` and proxied under `/serverops/` by nginx through a Cloudflare tunnel. The StepFun key lives in `/etc/serverops.env` (mode 600); Telegram credentials live in `/etc/telegram-alert.env` (mode 600).

## First 48 hours (hackathon log)

- Built the app end to end: Step 5 prompt, strict JSON schema, streaming client, validation, retry, UI, Telegram bot, tests and deployment.
- Fed it real alert and log samples from a live Ubuntu server (nginx 502, fail2ban lockout, disk full, systemd crash loop) plus OOM and TLS incidents.
- Found and fixed the main reliability issue: Step 5 occasionally exhausts its output budget on reasoning. The low-effort retry plus stricter validation now completes all six evaluation cases.

## Roadmap to Jan 8

- One-click fixes for a small allowlist of safe, reversible actions with explicit confirmation.
- Expand the evaluation set to 30 synthetic incidents.
- Shareable incident page and post-incident summary.
- Khmer output polish.

## Team

Solo entrant: Reaksmey Dev ([github.com/reaksmeykem](https://github.com/reaksmeykem)).
