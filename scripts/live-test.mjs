import fs from "node:fs";
import { spawn } from "node:child_process";

const keyText = fs.readFileSync("C:/Users/Lenovo/.capy/work/magpie-gateway-keys.txt", "utf8");
const key = keyText.match(/^Magpie: (sk-magpie-key-\S+)/m)[1];
const sampleId = process.argv[2] || "nginx-502";
const model = process.argv[3] || "auto/gemini-4-neon";
const port = 4187;

const child = spawn(process.execPath, ["server.mjs"], {
  cwd: "C:/Users/Lenovo/.capy/work/serverops-repo",
  env: { ...process.env, PORT: String(port), STEPFUN_BASE_URL: "https://magpie.reaksmeykem.dev/v1", STEPFUN_API_KEY: key, STEPFUN_MODEL: model, STEPFUN_MAX_TOKENS: "6000", STEPFUN_TIMEOUT_MS: "180000" },
  stdio: ["ignore", "pipe", "pipe"],
});
child.stderr.on("data", (d) => process.stderr.write("[server] " + d));
await new Promise((resolve) => child.stdout.once("data", resolve));

try {
  const sample = await (await fetch(`http://127.0.0.1:${port}/api/sample?id=${sampleId}`)).json();
  console.log("sample:", sampleId, "model:", model);
  const t0 = Date.now();
  const res = await fetch(`http://127.0.0.1:${port}/api/diagnose`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify({ input: sample.input, context: sample.context, language: "en", stream: true }),
  });
  if (!res.ok) {
    console.log("http", res.status, await res.text());
    process.exit(1);
  }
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
    fs.writeFileSync(`C:/Users/Lenovo/.capy/work/report-${sampleId}.md`, markdown);
    console.log("\nmarkdown saved:", markdown.length, "chars");
  } else {
    console.log("no report event received");
  }
} finally {
  child.kill();
}
