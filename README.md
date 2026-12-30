# ServerOps Copilot

**Turn a 3 a.m. server alert into a plain-English diagnosis and a safe fix checklist — powered by Step 5.**

Built for the **StepFun StepUp Hackathon** (Dec 29 – Jan 8, Agents track) with **Step Code** and **Step 5** from [platform.stepfun.ai](https://platform.stepfun.ai).

**Live demo:** https://magpie.reaksmeykem.dev/serverops/ — runs on a real Ubuntu server with Step 5. (Hackathon credits are granted after application approval; until they land on the StepFun account the app shows a clear "quota exhausted" message.)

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
3. **Fix checklist** — prioritized, copy-ready shell commands with `safe` / `caution` / `dangerous` risk labels and a verification step for each fix.
4. **Report** — copy as Markdown or download `report.md` to share with a teammate or host support.

![Incident report](docs/screenshots/report.png)

> Screenshot captured during development while the StepFun hackathon credits were still pending; production calls `step-5` at `https://api.stepfun.ai/v1`.

## How Step 5 is used

Every diagnosis is one chat completion to the StepFun OpenAI-compatible API (`https://api.stepfun.ai/v1/chat/completions`, `model: "step-5"`), streamed:

- **System prompt** (`lib/prompt.mjs`) gives Step 5 a strict incident-responder role: evidence-only root cause, plain-language explanation, verbatim evidence quotes, prioritized fixes, explicit risk labels, read-only diagnostics before changes, and an honest "not enough information" path when the input is vague.
- **Structured output**: Step 5 answers with one JSON object (title, severity, confidence, summary, root cause, evidence, impact, fixes, next steps, prevention). `lib/report.mjs` extracts and validates it, so a malformed answer never reaches the UI.
- **Streaming**: the server pipes Step 5's reasoning and answer tokens to the browser over SSE (`lib/stepfun.mjs` → `server.mjs`), so long log analyses show live progress instead of a blank spinner.
- **Khmer output**: the answer-language switch makes Step 5 write the diagnosis in Khmer while keeping commands and log quotes verbatim — for local small businesses.

## Features

- Zero npm dependencies — Node.js 20+ (built and tested on Node 22) and a StepFun API key are all you need.
- 5 built-in sample incidents (nginx 502, fail2ban SSH lockout, disk full, service crash loop) to demo without hunting for logs.
- Streaming report with severity, confidence bar, evidence cards, risk-badged fix cards and per-fix copy buttons.
- Markdown report export.
- English and Khmer answers.
- Safe by default: input capped at 60k chars, per-IP rate limit, server binds to `127.0.0.1`, no logs or reports stored on the server.

## Quick start

```bash
# 1. Get a StepFun API key: https://platform.stepfun.ai/interface-key
export STEPFUN_API_KEY="sk-..."

# 2. Start ServerOps Copilot (Node.js 20+)
npm start
# ServerOps Copilot listening on http://127.0.0.1:4180

# 3. Open http://127.0.0.1:4180, pick a sample incident, press "Diagnose with Step 5"
```

Tests (no network needed — uses a mock StepFun upstream):

```bash
npm test
```

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `STEPFUN_API_KEY` | — | StepFun API key (required) |
| `STEPFUN_BASE_URL` | `https://api.stepfun.ai/v1` | OpenAI-compatible endpoint |
| `STEPFUN_MODEL` | `step-5` | Model that powers the diagnosis |
| `STEPFUN_MAX_TOKENS` | `6000` | Max answer tokens |
| `STEPFUN_TIMEOUT_MS` | `180000` | Upstream timeout |
| `HOST` / `PORT` | `127.0.0.1` / `4180` | Listen address |
| `RATE_LIMIT` | `12` | Diagnoses per IP per 10 minutes |

## API

- `GET /api/health` → `{ ok, model, provider, hasKey }`
- `GET /api/samples` → list of sample incidents
- `GET /api/sample?id=<id>` → one sample `{ id, label, input, context }`
- `POST /api/diagnose` → body `{ input, context?, language?: "en"|"km", stream?: boolean }`
  - With `Accept: text/event-stream` (the UI default) it streams SSE events: `stage`, `reasoning`, `content`, then `report` (with the normalized report and Markdown) and `done`, or `error`.
  - Without streaming it returns `{ report, meta, markdown }` JSON.

```bash
curl -s http://127.0.0.1:4180/api/diagnose \
  -H "Content-Type: application/json" \
  -d '{"input":"nginx: connect() failed (111: Connection refused) while connecting to upstream","context":"Ubuntu 24.04, nginx -> Node app on 127.0.0.1:8080"}'
```

## Architecture

```mermaid
flowchart LR
    U[Browser UI<br/>public/] -->|POST /api/diagnose<br/>SSE stream| S[Node server<br/>server.mjs]
    S -->|prompt + logs| P[Step 5<br/>api.stepfun.ai/v1]
    P -->|reasoning + JSON tokens| S
    S -->|validate + normalize<br/>lib/report.mjs| S
    S -->|report + markdown| U
```

```
server.mjs          HTTP server, static files, SSE, rate limit
lib/prompt.mjs      system prompt, message builder, Markdown export
lib/report.mjs      JSON extraction, validation, normalization
lib/stepfun.mjs     streaming StepFun client + friendly errors
lib/samples.mjs     demo incidents
public/             single-page UI (HTML/CSS/JS, no build step)
test/               node:test unit + end-to-end tests with a mock upstream
scripts/live-test.mjs  CLI live check against any OpenAI-compatible endpoint
```

## Deployment

The live demo runs on Ubuntu 24.04 under systemd (`serverops.service`, `MemoryMax=256M`, `ProtectSystem=full`), listening on `127.0.0.1:4180` and proxied under `/serverops/` by nginx through a Cloudflare tunnel. The StepFun key lives in `/etc/serverops.env` (mode 600).

## First 48 hours (hackathon log)

- Built the app end to end: Step 5 prompt, streaming client, JSON validation, UI, tests, deployment.
- Fed it real alert and log samples from a live Ubuntu server (nginx 502, fail2ban lockout, disk full, systemd crash loop) and checked the diagnosis quality and command safety.

## Roadmap to Jan 8

- Telegram bot / webhook input: alerts arrive, the diagnosis comes back in chat.
- One-click fixes for the safe, reversible cases (restart service, vacuum journal, clear cache) with confirmation.
- Khmer output polish and a shareable incident page.
- Step 5 evaluation set: score root-cause accuracy and command safety across 30 synthetic incidents.

## Team

Solo entrant: Reaksmey Dev ([github.com/reaksmeykem](https://github.com/reaksmeykem)).
