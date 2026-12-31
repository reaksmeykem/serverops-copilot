import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const key = process.env.STEPFUN_API_KEY || process.env.OPENAI_API_KEY;
if (!key) {
  console.error("Set STEPFUN_API_KEY (or OPENAI_API_KEY) before running the live check.");
  process.exit(1);
}
const sampleId = process.argv[2] || "nginx-502";
const model = process.argv[3] || process.env.STEPFUN_MODEL || "step-5";
const baseUrl = process.env.STEPFUN_BASE_URL || "https://api.stepfun.ai/v1";
const port = Number(process.env.LIVE_CHECK_PORT || 4187);

const child = spawn(process.execPath, ["server.mjs"], {
  cwd: ROOT,
  env: {
    ...process.env,
    PORT: String(port),
    STEPFUN_BASE_URL: baseUrl,
    STEPFUN_API_KEY: key,
    STEPFUN_MODEL: model,
    STEPFUN_MAX_TOKENS: process.env.STEPFUN_MAX_TOKENS || "16000",
    STEPFUN_TIMEOUT_MS: process.env.STEPFUN_TIMEOUT_MS || "240000",
    STEPFUN_JSON_SCHEMA: process.env.STEPFUN_JSON_SCHEMA || "1",
    STEPFUN_REASONING_EFFORT: process.env.STEPFUN_REASONING_EFFORT || "medium",
    TELEGRAM_POLLING: "0",
  },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stderr.on("data", (d) => process.stderr.write("[server] " + d));
await new Promise((resolve) => child.stdout.once("data", resolve));

try {
  const sample = await (await fetch(`http://127.0.0.1:${port}/api/sample?id=${sampleId}`)).json();
  console.log("sample:", sampleId, "model:", model, "provider:", baseUrl);
  const t0 = Date.now();
  const res = await fetch(`http://127.0.0.1:${port}/api/diagnose`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ input: sample.input, context: sample.context, language: "en", stream: true }),
  });
  if (!res.ok) {
    console.log("http", res.status, await res.text());
    process.exitCode = 1;
  } else {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let report = null;
    let markdown = "";
    let reasoningChars = 0;
    let contentChars = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const frame = buf.slice(0, i);
        buf = buf.slice(i + 2);
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data:")) continue;
          const ev = JSON.parse(line.slice(5).trim());
          if (ev.type === "reasoning") reasoningChars += ev.text.length;
          else if (ev.type === "content") contentChars += ev.text.length;
          else if (ev.type === "report") { report = ev.report; markdown = ev.markdown; }
          else if (ev.type === "error") console.log("ERROR EVENT:", ev.message);
        }
      }
    }
    console.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)}s · reasoning ${reasoningChars} chars · content ${contentChars} chars`);
    if (report) {
      console.log("\n=== REPORT ===");
      console.log(JSON.stringify(report, null, 2).slice(0, 4000));
      const outDir = process.env.REPORT_DIR || process.cwd();
      fs.mkdirSync(outDir, { recursive: true });
      const outFile = path.join(outDir, `report-${sampleId}.md`);
      fs.writeFileSync(outFile, markdown);
      console.log("\nmarkdown saved:", outFile, markdown.length, "chars");
    } else {
      console.log("no report event received");
      process.exitCode = 1;
    }
  }
} finally {
  child.kill();
}
