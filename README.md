# ServerOps Copilot

**Turn a 3 a.m. server alert into a plain-English diagnosis and a safe fix checklist — powered by Step 5.**

Built for the **StepFun StepUp Hackathon** (Dec 29 – Jan 8, Agents track) with **Step Code** and **Step 5** from [platform.stepfun.ai](https://platform.stepfun.ai).

## The problem

Indie developers and small teams run their own Linux servers (nginx, MySQL, systemd, fail2ban, Docker, Cloudflare tunnels) without a sysadmin on call. When something breaks at night, they get a cryptic alert, a wall of logs, and a search engine. One wrong command can make it worse.

## What it does

Give ServerOps Copilot one input:

- an alert (from Telegram, email, or uptime monitor),
- a log excerpt (nginx error log, `journalctl`, auth log, fail2ban log), or
- a question like "why is my site timing out?" or "why can't I SSH in?"

Step 5 powers the core reasoning and returns:

1. **Diagnosis** — the most likely root cause in plain English (Khmer support planned), with the evidence quoted from the logs.
2. **Impact** — what is down, what is still working, and how urgent it is.
3. **Fix checklist** — prioritized, copy-ready commands with a warning for anything destructive, plus a verification step for each.
4. **Incident report** — a shareable summary of what happened and what was changed.

## Why Step 5

Multi-step log reasoning, command generation and safety checks need a strong agentic model. ServerOps Copilot sends every diagnosis turn to Step 5 through the StepFun API (`https://api.stepfun.ai/v1`, OpenAI-compatible) and uses Step Code to build and iterate on the app.

## First 48 hours

- Feed Step 5 real alert and log samples from a live Ubuntu server (nginx, systemd, fail2ban, MySQL, Cloudflare tunnel).
- Measure how accurately it identifies the root cause and whether its commands are safe and correct.
- Ship the web UI: paste logs or an alert → diagnosis + fix checklist.

## Roadmap to Jan 6

- Telegram bot and webhook input (alerts arrive, diagnosis comes back in chat).
- One-click fixes for the safe, reversible cases.
- Khmer output for local small businesses.

## Status

Hackathon build in progress (Dec 29 – Jan 8).
