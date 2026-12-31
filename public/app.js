const $ = (id) => document.getElementById(id);
const inputEl = $("input");
const contextEl = $("context");
const analyzeBtn = $("analyze");
const btnLabel = analyzeBtn.querySelector(".btn-label");
const btnSpinner = analyzeBtn.querySelector(".btn-spinner");
const emptyState = $("empty-state");
const runningEl = $("running");
const runningLabel = $("running-label");
const runningTime = $("running-time");
const thinkingEl = $("thinking");
const thinkingDetails = $("thinking-details");
const answerPreview = $("answer-preview");
const answerText = $("answer-text");
const errorBox = $("error-box");
const errorText = $("error-text");
const reportEl = $("report");
const sampleList = $("sample-list");

let language = "en";
let running = false;
let currentMarkdown = "";
let currentReport = null;
let timerId = null;
let startTime = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function copyText(text, btn) {
  const done = () => {
    const old = btn.textContent;
    btn.textContent = "Copied!";
    setTimeout(() => (btn.textContent = old), 1400);
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else fallbackCopy(text, done);
}

function fallbackCopy(text, done) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try {
    document.execCommand("copy");
    done();
  } catch {}
  ta.remove();
}

function setLanguage(lang) {
  language = lang;
  document.querySelectorAll(".seg").forEach((b) => b.classList.toggle("active", b.dataset.lang === lang));
}

document.querySelectorAll(".seg").forEach((b) => b.addEventListener("click", () => setLanguage(b.dataset.lang)));

async function loadSamples() {
  try {
    const res = await fetch("api/samples");
    const data = await res.json();
    for (const s of data.samples || []) {
      const chip = el("button", "sample-chip", s.label);
      chip.type = "button";
      chip.addEventListener("click", async () => {
        const r = await fetch(`api/sample?id=${encodeURIComponent(s.id)}`);
        const sample = await r.json();
        inputEl.value = sample.input || "";
        contextEl.value = sample.context || "";
        inputEl.focus();
      });
      sampleList.appendChild(chip);
    }
  } catch {}
}

async function checkProvider() {
  const pill = document.getElementById("provider-status");
  if (!pill) return;
  try {
    const res = await fetch("api/provider-check");
    const data = await res.json();
    if (data.ok && data.modelAvailable) {
      pill.textContent = "⚡ Step 5 ready";
      pill.title = `StepFun reachable · ${data.models} models · ${data.latencyMs} ms`;
      pill.classList.remove("pill-error");
    } else {
      pill.textContent = "⚡ StepFun issue";
      pill.title = data.error || `StepFun HTTP ${data.status}`;
      pill.classList.add("pill-error");
    }
  } catch (err) {
    pill.textContent = "⚡ StepFun issue";
    pill.title = err.message;
    pill.classList.add("pill-error");
  }
}

function resetView() {
  emptyState.hidden = false;
  reportEl.hidden = true;
  errorBox.hidden = true;
  runningEl.hidden = true;
  reportEl.replaceChildren();
  currentReport = null;
  currentMarkdown = "";
}

function startRunning() {
  running = true;
  analyzeBtn.disabled = true;
  btnLabel.textContent = "Diagnosing…";
  btnSpinner.hidden = false;
  emptyState.hidden = true;
  errorBox.hidden = true;
  reportEl.hidden = true;
  reportEl.replaceChildren();
  runningEl.hidden = false;
  thinkingEl.textContent = "";
  answerText.textContent = "";
  answerPreview.hidden = true;
  thinkingDetails.open = true;
  runningLabel.textContent = "Step 5 is reading your logs…";
  startTime = Date.now();
  runningTime.textContent = "0s";
  clearInterval(timerId);
  timerId = setInterval(() => {
    runningTime.textContent = Math.round((Date.now() - startTime) / 1000) + "s";
  }, 500);
}

function stopRunning() {
  running = false;
  analyzeBtn.disabled = false;
  btnLabel.textContent = "Diagnose with Step 5";
  btnSpinner.hidden = true;
  clearInterval(timerId);
  runningEl.hidden = true;
}

function showError(message) {
  stopRunning();
  errorBox.hidden = false;
  errorText.textContent = message;
}

function badge(text, cls) {
  return el("span", `badge ${cls}`, text);
}

function section(title, child) {
  const s = el("div", "section");
  s.appendChild(el("h3", null, title));
  s.appendChild(child);
  return s;
}

function renderReport(report, meta, markdown) {
  stopRunning();
  currentReport = report;
  currentMarkdown = markdown || "";
  emptyState.hidden = true;
  errorBox.hidden = true;
  runningEl.hidden = true;
  reportEl.hidden = false;
  reportEl.replaceChildren();

  const top = el("div", "report-top");
  const titleWrap = el("div", "report-title-wrap");
  const badges = el("div", "badges");
  badges.appendChild(badge(report.severity, `badge-${report.severity}`));
  badges.appendChild(badge(`${report.confidence}% confidence`, "badge-ghost"));
  if (meta?.model) badges.appendChild(badge(meta.model, "badge-ghost"));
  titleWrap.appendChild(badges);
  titleWrap.appendChild(el("h2", "report-title", report.title));

  const toolbar = el("div", "report-toolbar");
  const copyMd = el("button", "tool-btn", "Copy Markdown");
  copyMd.type = "button";
  copyMd.addEventListener("click", () => copyText(currentMarkdown, copyMd));
  const dl = el("button", "tool-btn", "Download report.md");
  dl.type = "button";
  dl.addEventListener("click", () => {
    const blob = new Blob([currentMarkdown], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `incident-report-${meta?.id || "report"}.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  const reset = el("button", "tool-btn", "New analysis");
  reset.type = "button";
  reset.addEventListener("click", () => {
    resetView();
    inputEl.focus();
  });
  toolbar.append(copyMd, dl, reset);
  top.append(titleWrap, toolbar);
  reportEl.appendChild(top);

  if (report.summary) {
    const wrap = el("div");
    wrap.appendChild(el("p", "lead", report.summary));
    const bar = el("div", "confidence-bar");
    const fill = el("div", "confidence-fill");
    fill.style.width = `${Math.max(2, report.confidence)}%`;
    bar.appendChild(fill);
    wrap.appendChild(bar);
    reportEl.appendChild(section("Summary", wrap));
  }

  if (report.root_cause) {
    reportEl.appendChild(section("Root cause", el("p", null, report.root_cause)));
  }

  if (report.evidence?.length) {
    const list = el("div", "evidence-list");
    for (const e of report.evidence) {
      const item = el("div", "evidence-item");
      if (e.quote) item.appendChild(el("code", "evidence-quote", e.quote));
      if (e.explanation) item.appendChild(el("div", "evidence-why", e.explanation));
      list.appendChild(item);
    }
    reportEl.appendChild(section("Evidence from your logs", list));
  }

  if (report.impact?.length) {
    const ul = el("ul", "bullet-list");
    for (const i of report.impact) ul.appendChild(el("li", null, i));
    reportEl.appendChild(section("Impact", ul));
  }

  if (report.fixes?.length) {
    const list = el("div", "fix-list");
    report.fixes.forEach((f, idx) => {
      const card = el("div", "fix-card");
      const head = el("div", "fix-head");
      head.appendChild(el("span", "fix-num", String(idx + 1)));
      head.appendChild(el("span", "fix-title", f.title));
      head.appendChild(el("span", `risk risk-${f.risk}`, f.risk));
      card.appendChild(head);
      if (f.why) card.appendChild(el("p", "fix-why", f.why));
      if (f.commands?.length) {
        const block = el("div", "cmd-block");
        const pre = el("pre");
        pre.textContent = f.commands.join("\n");
        block.appendChild(pre);
        const copy = el("button", "cmd-copy", "Copy");
        copy.type = "button";
        copy.addEventListener("click", () => copyText(f.commands.join("\n"), copy));
        block.appendChild(copy);
        card.appendChild(block);
      }
      if (f.verify) {
        const v = el("div", "fix-verify");
        v.appendChild(el("strong", null, "Verify: "));
        v.appendChild(document.createTextNode(f.verify));
        card.appendChild(v);
      }
      list.appendChild(card);
    });
    reportEl.appendChild(section("Fix checklist", list));
  }

  if (report.next_steps?.length) {
    const ul = el("ul", "bullet-list");
    for (const s of report.next_steps) ul.appendChild(el("li", null, s));
    reportEl.appendChild(section("If it is still broken", ul));
  }

  if (report.prevention?.length) {
    const ul = el("ul", "bullet-list");
    for (const p of report.prevention) ul.appendChild(el("li", null, p));
    reportEl.appendChild(section("Prevention", ul));
  }
}

async function analyze() {
  if (running) return;
  const text = inputEl.value.trim();
  if (!text) {
    inputEl.focus();
    showError("Paste an alert, log excerpt or question first — or pick a sample incident.");
    return;
  }
  startRunning();
  try {
    const res = await fetch("api/diagnose", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ input: text, context: contextEl.value.trim(), language, stream: true }),
    });
    if (!res.ok) {
      let msg = `Request failed (${res.status})`;
      try {
        const j = await res.json();
        if (j.error) msg = j.error;
      } catch {}
      showError(msg);
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let gotReport = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep;
      while ((sep = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        for (const line of frame.split("\n")) {
          if (!line.startsWith("data:")) continue;
          let ev;
          try {
            ev = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }
          if (ev.type === "stage") {
            runningLabel.textContent = "Connected to Step 5…";
          } else if (ev.type === "reset") {
            runningLabel.textContent = "Step 5 is double-checking its answer…";
            thinkingEl.textContent = "";
            answerText.textContent = "";
            answerPreview.hidden = true;
          } else if (ev.type === "reasoning") {
            runningLabel.textContent = "Step 5 is thinking through the logs…";
            thinkingEl.textContent += ev.text;
            thinkingEl.scrollTop = thinkingEl.scrollHeight;
          } else if (ev.type === "content") {
            runningLabel.textContent = "Writing the diagnosis and fix checklist…";
            answerPreview.hidden = false;
            answerText.textContent += ev.text;
            answerText.scrollTop = answerText.scrollHeight;
          } else if (ev.type === "report") {
            gotReport = true;
            renderReport(ev.report, ev.meta, ev.markdown);
          } else if (ev.type === "error") {
            showError(ev.message || "Something went wrong.");
          }
        }
      }
    }
    if (!gotReport && running) showError("The stream ended before a report arrived. Please try again.");
  } catch (err) {
    showError(`Network error: ${err.message}`);
  } finally {
    if (running) stopRunning();
  }
}

analyzeBtn.addEventListener("click", analyze);
inputEl.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === "Enter") analyze();
});

loadSamples();
checkProvider();
