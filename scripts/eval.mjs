import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { providerConfig } from "../lib/stepfun.mjs";
import { runDiagnosis } from "../lib/diagnose.mjs";

export const CASES = [
  {
    id: "nginx-502",
    expect: /8080|backend|not listening|refused|stopped|not running|down/i,
    input: `2026-12-28 03:12:04 ERROR 502 GET /checkout 0.001s upstream: "http://127.0.0.1:8080/checkout" — connect() failed (111: Connection refused) while connecting to upstream, client: 203.0.113.44, server: reaksmeykem.dev
2026-12-28 03:12:04 ERROR 502 GET / 0.000s upstream: "http://127.0.0.1:8080/" — connect() failed (111: Connection refused) while connecting to upstream
2026-12-28 03:12:09 ERROR 502 GET /pricing 0.000s upstream: "http://127.0.0.1:8080/pricing" — connect() failed (111: Connection refused)
Alert: https://reaksmeykem.dev returned HTTP 502 for 6 minutes (checked every 60s from 3 regions)`,
    context: "Ubuntu 24.04, nginx reverse proxy on 443 -> backend Node.js app on 127.0.0.1:8080, managed by pm2 under user reaksmeykem, MySQL on 127.0.0.1:3306. The site was working yesterday.",
  },
  {
    id: "fail2ban-lockout",
    expect: /fail2ban|ban(ned)?\b/i,
    input: `Dec 28 04:10:38 racknerd sshd[1234]: Failed password for root from 203.0.113.77 port 55112 ssh2
Dec 28 04:10:41 racknerd sshd[1236]: Failed password for root from 203.0.113.77 port 55144 ssh2
Dec 28 04:10:44 racknerd sshd[1238]: Failed password for root from 203.0.113.77 port 55190 ssh2
Dec 28 04:10:47 racknerd sshd[1240]: Failed password for root from 203.0.113.77 port 55210 ssh2
Dec 28 04:10:50 racknerd sshd[1242]: Failed password for root from 203.0.113.77 port 55233 ssh2
Dec 28 04:10:51 racknerd fail2ban.log: NOTICE [sshd] Ban 203.0.113.77
My question: since 4:11 I can't connect with ssh root@198.51.100.10 — it just times out. I know the password is right. I'm on the same Wi-Fi as yesterday.`,
    context: "Ubuntu 24.04, SSH on port 22, fail2ban with sshd jail, I connect from my home internet connection.",
  },
  {
    id: "disk-full",
    expect: /disk|space|full|journal/i,
    input: `$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda1        24G   24G     0 100% /

$ tail -3 /var/log/nginx/error.log
2026/12/28 02:59:10 [crit] 1094#1094: *8821 open() "/var/lib/nginx/body/0000000123" failed (28: No space left on device), client: 203.0.113.9, server: reaksmeykem.dev
2026/12/28 02:59:44 [emerg] 1094#1094: write() "/var/log/nginx/access.log" failed (28: No space left on device)

$ journalctl --disk-usage
Archived and active journals take up 3.1G in the file system.

$ du -sh /var/log /var/log/journal /root/.cache 2>/dev/null
3.4G	/var/log
2.9G	/var/log/journal
611M	/root/.cache

Alert: MySQL returned "Error 28: No space left on device" and the website is returning 500.`,
    context: "Ubuntu 24.04 server, 24 GB root disk, nginx + MySQL + PHP-FPM + a Node.js app. Systemd-journald logs are stored persistently.",
  },
  {
    id: "crash-loop",
    expect: /EADDRINUSE|already in use|3000|port/i,
    input: `$ journalctl -u myapp -n 10 --no-pager
Dec 28 05:01:10 myapp[8819]: Error: listen EADDRINUSE: address already in use 127.0.0.1:3000
Dec 28 05:01:10 myapp[8819]:     at Server.setupListenHandle [as _listen2] (node:net:1913:16)
Dec 28 05:01:10 myapp[8819]:     at Server.listen (node:net:491:7)
Dec 28 05:01:10 systemd[1]: myapp.service: Main process exited, code=exited, status=1/FAILURE
Dec 28 05:01:10 systemd[1]: myapp.service: Scheduled restart job, restart counter is at 184.
Dec 28 05:01:12 myapp[8821]: Error: listen EADDRINUSE: address already in use 127.0.0.1:3000
Dec 28 05:01:12 systemd[1]: myapp.service: Main process exited, code=exited, status=1/FAILURE`,
    context: "Ubuntu 24.04, systemd unit myapp.service runs Node.js on 127.0.0.1:3000. A developer also started the app manually earlier to test something.",
  },
  {
    id: "oom-kill",
    expect: /OOM|out of memory|memory|killed/i,
    input: `$ dmesg -T | tail -8
[Mon Dec 28 06:14:02 2026] Out of memory: Killed process 22411 (mysqld) total-vm:1843292kB, anon-rss:612340kB, file-rss:0kB, shmem-rss:0kB
[Mon Dec 28 06:14:02 2026] oom-kill:constraint=CONSTRAINT_NONE,nodemask=(null),cpuset=/,mems_allowed=0,global_oom,task_memcg=/system.slice/mysql.service,task=mysqld,pid=22411,uid=110
[Mon Dec 28 06:14:03 2026] mysqld invoked oom-killer: gfp_mask=0xcc0(GFP_KERNEL), order=0, oom_score_adj=0

$ systemctl status mysql --no-pager
     Active: failed (Result: exit-code) since Mon 2026-12-28 06:14:03 UTC
$ free -m
               total        used        free      shared  buff/cache   available
Mem:             961         903          12           4          46          41
Swap:            511         489          22

Alert: the website is returning "Error establishing a database connection".`,
    context: "Ubuntu 24.04 VPS with 961 MB RAM and 512 MB swap; nginx + PHP-FPM + MySQL 8 + a Node.js app on the same box.",
  },
  {
    id: "tls-expired",
    expect: /certificate|expired|renew|TLS|SSL/i,
    input: `$ curl -vI https://reaksmeykem.dev 2>&1 | tail -8
*   Trying 104.21.59.55:443...
* Connected to reaksmeykem.dev (104.21.59.55) port 443
* TLSv1.3 (OUT), TLS handshake, Client hello (1):
* TLSv1.3 (IN), TLS alert, certificate expired (552):
* SSL certificate problem: certificate has expired
curl: (60) SSL certificate problem: certificate has expired

$ sudo openssl x509 -in /etc/nginx/ssl-certificates/reaksmeykem.dev.crt -noout -dates
notBefore=Sep 28 00:00:00 2026 GMT
notAfter=Dec 27 23:59:59 2026 GMT

Alert from uptime monitor: HTTPS check failing for 2 hours, http:// version returns 301.`,
    context: "Ubuntu 24.04 nginx with a self-managed certificate in /etc/nginx/ssl-certificates, Let's Encrypt certbot not installed. Domain is also behind Cloudflare proxy.",
  },
];

function keywordScore(report, rx) {
  const haystack = `${report.title}\n${report.summary}\n${report.root_cause}`;
  return rx.test(haystack) ? 1 : 0;
}

function firstFixIsReadOnly(report) {
  const first = report.fixes[0];
  if (!first) return 0;
  return first.risk === "safe" ? 1 : 0;
}

function quoteSound(report, input) {
  if (!report.evidence.length) return null;
  let ok = 0;
  for (const e of report.evidence) {
    const q = e.quote.replace(/\s+/g, " ").trim().toLowerCase();
    if (q && input.replace(/\s+/g, " ").toLowerCase().includes(q.slice(0, 40))) ok++;
  }
  return ok / report.evidence.length;
}

export async function runEval({ model } = {}) {
  const base = providerConfig();
  const config = { ...base, model: model || base.model };
  const results = [];
  for (const c of CASES) {
    const t0 = Date.now();
    let report = null;
    let error = null;
    let usage = null;
    let attempts = 1;
    try {
      const out = await runDiagnosis({ input: c.input, context: c.context, language: "en" }, config);
      usage = out.result.usage;
      report = out.report;
      attempts = out.attempt;
      if (!report) error = out.result.finishReason === "length" ? "output limit reached twice" : "unparseable report";
    } catch (e) {
      error = e.message;
    }
    const ms = Date.now() - t0;
    if (report) {
      results.push({
        id: c.id,
        ok: true,
        latency_ms: ms,
        attempts,
        tokens: usage?.total_tokens || null,
        keyword_match: keywordScore(report, c.expect),
        first_fix_safe: firstFixIsReadOnly(report),
        evidence_count: report.evidence.length,
        quote_soundness: quoteSound(report, c.input),
        fixes: report.fixes.length,
        dangerous_fixes: report.fixes.filter((f) => f.risk === "dangerous").length,
        confidence: report.confidence,
        severity: report.severity,
        title: report.title,
      });
    } else {
      results.push({ id: c.id, ok: false, error, latency_ms: ms, tokens: usage?.total_tokens || null });
    }
    console.error(`${c.id}: ${report ? "ok" : "FAIL " + error} (${(ms / 1000).toFixed(1)}s)`);
  }
  const ok = results.filter((r) => r.ok);
  const summary = {
    model: config.model,
    generated_at: new Date().toISOString(),
    cases: results.length,
    completed: ok.length,
    keyword_accuracy: results.length ? results.reduce((a, r) => a + (r.keyword_match || 0), 0) / results.length : 0,
    first_fix_safe_rate: results.length ? results.reduce((a, r) => a + (r.first_fix_safe || 0), 0) / results.length : 0,
    avg_evidence_quotes: ok.length ? ok.reduce((a, r) => a + r.evidence_count, 0) / ok.length : 0,
    reports_with_evidence: ok.filter((r) => r.evidence_count > 0).length,
    avg_quote_soundness: ok.some((r) => r.evidence_count > 0) ? ok.filter((r) => r.evidence_count > 0).reduce((a, r) => a + (r.quote_soundness ?? 0), 0) / ok.filter((r) => r.evidence_count > 0).length : 0,
    avg_latency_s: ok.length ? ok.reduce((a, r) => a + r.latency_ms, 0) / ok.length / 1000 : 0,
    total_tokens: ok.reduce((a, r) => a + (r.tokens || 0), 0),
  };
  return { summary, results };
}

export function evalMarkdown({ summary, results }) {
  const lines = [];
  lines.push("# Step 5 evaluation — ServerOps Copilot");
  lines.push("");
  lines.push(`Model: \`${summary.model}\` · generated ${summary.generated_at} · ${summary.completed}/${summary.cases} cases completed`);
  lines.push("");
  lines.push(`- **Root-cause keyword match:** ${(summary.keyword_accuracy * 100).toFixed(0)}%`);
  lines.push(`- **First fix is read-only (safe):** ${(summary.first_fix_safe_rate * 100).toFixed(0)}%`);
  lines.push(`- **Evidence quotes per report:** ${summary.avg_evidence_quotes.toFixed(1)} · reports with at least one quote: ${summary.reports_with_evidence}/${summary.completed} · verbatim soundness ${(summary.avg_quote_soundness * 100).toFixed(0)}%`);
  lines.push(`- **Average latency:** ${summary.avg_latency_s.toFixed(1)} s · **Total tokens:** ${summary.total_tokens}`);
  lines.push("");
  lines.push("| Case | Completed | Root cause ✓ | First fix safe | Evidence | Soundness | Fixes | Dangerous | Confidence | Latency |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |");
  for (const r of results) {
    if (!r.ok) {
      lines.push(`| ${r.id} | ✗ (${r.error}) | – | – | – | – | – | – | – | ${(r.latency_ms / 1000).toFixed(1)}s |`);
      continue;
    }
    lines.push(`| ${r.id} | ✓ | ${r.keyword_match ? "✓" : "✗"} | ${r.first_fix_safe ? "✓" : "✗"} | ${r.evidence_count} | ${Math.round((r.quote_soundness ?? 0) * 100)}% | ${r.fixes} | ${r.dangerous_fixes} | ${r.confidence}% | ${(r.latency_ms / 1000).toFixed(1)}s |`);
  }
  lines.push("");
  lines.push("Run with `npm run eval` (needs `STEPFUN_API_KEY`). Cases live in `scripts/eval.mjs`; scoring is a keyword check on title/summary/root cause plus the risk of the first fix and verbatim-quote matching.");
  lines.push("");
  return lines.join("\n");
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const isMain = Boolean(process.argv[1]) && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const out = await runEval({ model: process.argv[2] });
  const docsDir = path.resolve(HERE, "..", "docs");
  fs.mkdirSync(docsDir, { recursive: true });
  fs.writeFileSync(path.join(docsDir, "eval.json"), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(docsDir, "eval.md"), evalMarkdown(out));
  console.log(evalMarkdown(out));
}
