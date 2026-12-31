const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const inputEl = $("input");
const contextEl = $("context");
const charCount = $("char-count");
const clearInput = $("clear-input");
const analyzeBtn = $("analyze");
const btnLabel = analyzeBtn.querySelector(".btn-label");
const btnArrow = analyzeBtn.querySelector(".btn-arrow");
const btnSpinner = analyzeBtn.querySelector(".btn-spinner");
const emptyState = $("empty-state");
const runningEl = $("running");
const runningLabel = $("running-label");
const runningTime = $("running-time");
const progressFill = $("progress-fill");
const thinkingEl = $("thinking");
const thinkingDetails = $("thinking-details");
const answerPreview = $("answer-preview");
const answerText = $("answer-text");
const errorBox = $("error-box");
const errorText = $("error-text");
const reportEl = $("report");
const sampleList = $("sample-list");
const providerPill = $("provider-status");
const providerText = $("provider-status-text");
const themeToggle = $("theme-toggle");
const themeColor = $("theme-color");
const howDialog = $("how-dialog");
const MAX_INPUT_CHARS = 60000;

const ICONS = {
  spark: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  evidence: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/>',
  impact: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 2.6 17.2A2 2 0 0 0 4.3 20h15.4a2 2 0 0 0 1.7-2.8L13.7 3.9a2 2 0 0 0-3.4 0Z"/>',
  fix: '<path d="M14.7 6.3a4 4 0 0 0-5-5L12 3.6 9.6 6 7.3 3.7a4 4 0 0 0 5 5L20 16.3a2.4 2.4 0 0 1-3.4 3.4l-7.6-7.6"/>',
  next: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};

let language = "en";
let running = false;
let providerChecking = false;
let currentMarkdown = "";
let currentReport = null;
let timerId = null;
let startTime = 0;
let currentStage = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function icon(name) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name] || ICONS.spark;
  return svg;
}

function copyText(text, btn) {
  const label = btn.querySelector("[data-copy-label]") || btn;
  const old = label.textContent;
  const done = () => {
    label.textContent = "Copied!";
    setTimeout(() => (label.textContent = old), 1400);
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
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

function updateCharCount() {
  const length = inputEl.value.length;
  charCount.textContent = `${length.toLocaleString("en-US")} / ${MAX_INPUT_CHARS.toLocaleString("en-US")}`;
  charCount.classList.toggle("near-limit", length > MAX_INPUT_CHARS * 0.9);
  clearInput.disabled = length === 0;
}

function setLanguage(lang) {
  language = lang === "km" ? "km" : "en";
  document.querySelectorAll(".seg").forEach((button) => {
    const active = button.dataset.lang === language;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function updateThemeButton() {
  const next = root.dataset.theme === "light" ? "dark" : "light";
  const label = `Switch to ${next} theme`;
  themeToggle.setAttribute("aria-label", label);
  themeToggle.title = label;
  themeToggle.setAttribute("aria-pressed", String(root.dataset.theme === "light"));
}

function applyTheme(theme, persist = false) {
  root.dataset.theme = theme;
  if (themeColor) themeColor.content = theme === "light" ? "#f3f6fb" : "#080c12";
  if (persist) {
    try {
      localStorage.setItem("serverops-theme", theme);
    } catch {}
  }
  updateThemeButton();
}

function openHowDialog() {
  if (!howDialog.open) howDialog.showModal();
}

function closeHowDialog() {
  if (howDialog.open) howDialog.close();
}

function setProviderState(state, text, title) {
  providerPill.classList.remove("is-checking", "is-ready", "is-error");
  providerPill.classList.add(`is-${state}`);
  providerText.textContent = text;
  providerPill.title = title || text;
  providerPill.setAttribute("aria-label", `${text}. ${title || "Click to check again"}`);
  providerPill.setAttribute("aria-busy", String(state === "checking"));
}

async function checkProvider() {
  if (providerChecking) return;
  providerChecking = true;
  setProviderState("checking", "Checking…", "Checking StepFun connectivity…");
  try {
    const res = await fetch("api/provider-check", { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok && data.modelAvailable) {
      const detail = `StepFun reachable · ${data.models || 0} models · ${data.latencyMs || 0} ms`;
      setProviderState("ready", "Step 5 ready", detail);
    } else {
      const detail = data.error || (data.modelAvailable === false ? "Step 5 is not available for this API key" : `StepFun returned HTTP ${data.status || res.status}`);
      setProviderState("error", "Step 5 issue", detail);
    }
  } catch (err) {
    setProviderState("error", "Step 5 issue", err.message || "Could not reach StepFun");
  } finally {
    providerChecking = false;
  }
}

async function loadSamples() {
  try {
    const res = await fetch("api/samples");
    const data = await res.json();
    for (const sample of data.samples || []) {
      const chip = el("button", "sample-chip");
      chip.type = "button";
      const codes = {
        "nginx-502": "502",
        "fail2ban-lockout": "SSH",
        "disk-full": "DISK",
        "crash-loop": "LOOP",
      };
      chip.append(el("span", "sample-code", codes[sample.id] || "LOG"), el("span", null, sample.label));
      chip.title = `Load the ${sample.label} sample`;
      chip.addEventListener("click", async () => {
        if (running) return;
        chip.disabled = true;
        try {
          const response = await fetch(`api/sample?id=${encodeURIComponent(sample.id)}`);
          if (!response.ok) throw new Error("Could not load sample");
          const loaded = await response.json();
          inputEl.value = loaded.input || "";
          contextEl.value = loaded.context || "";
          updateCharCount();
          inputEl.focus();
        } catch (err) {
          showError(err.message || "Could not load sample");
        } finally {
          chip.disabled = false;
        }
      });
      sampleList.appendChild(chip);
    }
  } catch {}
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

function setProgressStage(stage, force = false) {
  if (currentStage === stage && !force) return;
  currentStage = stage;
  const order = ["read", "think", "write"];
  const index = order.indexOf(stage);
  const widths = { read: 14, think: 52, write: 86 };
  progressFill.style.width = `${widths[stage] || 8}%`;
  document.querySelectorAll("[data-stage]").forEach((node) => {
    const nodeIndex = order.indexOf(node.dataset.stage);
    node.classList.toggle("active", node.dataset.stage === stage);
    node.classList.toggle("done", nodeIndex < index);
  });
}

function startRunning() {
  running = true;
  analyzeBtn.disabled = true;
  analyzeBtn.setAttribute("aria-busy", "true");
  btnLabel.textContent = "Diagnosing…";
  btnArrow.toggleAttribute("hidden", true);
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
  currentStage = null;
  setProgressStage("read");
  clearInterval(timerId);
  timerId = setInterval(() => {
    runningTime.textContent = `${Math.round((Date.now() - startTime) / 1000)}s`;
    const caps = { read: 38, think: 74, write: 95 };
    const increments = { read: 0.9, think: 0.55, write: 0.35 };
    const width = parseFloat(progressFill.style.width) || 0;
    progressFill.style.width = `${Math.min(caps[currentStage] || 90, width + (increments[currentStage] || 0.4))}%`;
  }, 500);
}

function stopRunning() {
  running = false;
  analyzeBtn.disabled = false;
  analyzeBtn.setAttribute("aria-busy", "false");
  btnLabel.textContent = "Diagnose with Step 5";
  btnArrow.toggleAttribute("hidden", false);
  btnSpinner.hidden = true;
  clearInterval(timerId);
  runningEl.hidden = true;
}

function showError(message) {
  stopRunning();
  emptyState.hidden = true;
  reportEl.hidden = true;
  runningEl.hidden = true;
  errorBox.hidden = false;
  errorText.textContent = message;
}

function badge(text, cls) {
  return el("span", `badge ${cls}`, text);
}

function section(title, child, iconName) {
  const node = el("section", "section");
  const heading = el("div", "section-heading");
  if (iconName) heading.appendChild(icon(iconName));
  heading.appendChild(el("h3", null, title));
  node.append(heading, child);
  return node;
}

function toolButton(label, iconName, onClick, primary = false) {
  const button = el("button", `tool-btn${primary ? " primary" : ""}`);
  button.type = "button";
  button.append(icon(iconName), el("span", null, label));
  if (label === "Copy Markdown") button.lastChild.dataset.copyLabel = "";
  button.addEventListener("click", onClick);
  return button;
}

function fallbackMarkdown(report, meta) {
  const lines = [`# ${report.title}`, "", `**Severity:** ${report.severity}  `, `**Confidence:** ${report.confidence}%  `, `**Model:** ${meta?.model || "step-5"}`, ""];
  if (report.summary) lines.push("## Summary", "", report.summary, "");
  if (report.root_cause) lines.push("## Root cause", "", report.root_cause, "");
  if (report.evidence?.length) {
    lines.push("## Evidence", "");
    for (const item of report.evidence) lines.push(`> ${item.quote || ""}`, "", item.explanation || "", "");
  }
  if (report.impact?.length) lines.push("## Impact", "", ...report.impact.map((item) => `- ${item}`), "");
  if (report.fixes?.length) {
    lines.push("## Fix checklist", "");
    report.fixes.forEach((fix, index) => {
      lines.push(`### ${index + 1}. ${fix.title} [${fix.risk}]`, "", fix.why || "", "");
      if (fix.commands?.length) lines.push("```bash", ...fix.commands, "```", "");
      if (fix.verify) lines.push(`**Verify:** ${fix.verify}`, "");
    });
  }
  if (report.next_steps?.length) lines.push("## If it is still broken", "", ...report.next_steps.map((item) => `- ${item}`), "");
  if (report.prevention?.length) lines.push("## Prevention", "", ...report.prevention.map((item) => `- ${item}`), "");
  return lines.join("\n");
}

function formatReportDate(value, lang) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(lang === "km" ? "km-KH" : undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function renderReport(report, meta, markdown) {
  stopRunning();
  currentReport = report;
  currentMarkdown = markdown || fallbackMarkdown(report, meta);
  emptyState.hidden = true;
  errorBox.hidden = true;
  runningEl.hidden = true;
  reportEl.hidden = false;
  reportEl.lang = meta?.language || language;
  reportEl.replaceChildren();

  const severity = ["critical", "high", "medium", "low"].includes(report.severity) ? report.severity : "medium";
  const confidence = Math.max(0, Math.min(100, Number(report.confidence) || 0));
  const hero = el("header", "report-hero");
  const top = el("div", "report-top");
  const titleWrap = el("div", "report-title-wrap");
  const badges = el("div", "badges");
  badges.append(badge(severity, `badge-${severity}`), badge(`${confidence}% confidence`, "badge-ghost"));
  titleWrap.append(badges, el("h2", "report-title", report.title || "Server incident"));

  const toolbar = el("div", "report-toolbar");
  const copyMd = toolButton("Copy Markdown", "copy", () => copyText(currentMarkdown, copyMd), true);
  const download = toolButton("Download report.md", "download", () => {
    const blob = new Blob([currentMarkdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `incident-report-${meta?.id || "report"}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  const reset = toolButton("New analysis", "plus", () => {
    resetView();
    inputEl.focus();
  });
  toolbar.append(copyMd, download, reset);
  top.append(titleWrap, toolbar);

  const reportMeta = el("div", "report-meta");
  const metaItems = [meta?.model || "Step 5", meta?.language === "km" || language === "km" ? "Khmer" : "English"];
  const formattedDate = formatReportDate(meta?.createdAt, meta?.language || language);
  if (formattedDate) metaItems.push(formattedDate);
  if (meta?.id) metaItems.push(`Incident ${meta.id}`);
  for (const item of metaItems) reportMeta.appendChild(el("span", null, item));
  hero.append(top, reportMeta);
  reportEl.appendChild(hero);

  if (report.summary) {
    const summary = el("div", "summary-card");
    const summaryIcon = el("span", "summary-icon");
    summaryIcon.appendChild(icon("spark"));
    const summaryBody = el("div");
    summaryBody.appendChild(el("h3", null, "Summary"));
    summaryBody.appendChild(el("p", null, report.summary));
    const confidenceRow = el("div", "confidence-row");
    const bar = el("div", "confidence-bar");
    const fill = el("div", "confidence-fill");
    fill.style.width = `${Math.max(2, confidence)}%`;
    bar.appendChild(fill);
    confidenceRow.append(el("span", null, "Confidence"), bar, el("span", null, `${confidence}%`));
    summaryBody.appendChild(confidenceRow);
    summary.append(summaryIcon, summaryBody);
    reportEl.appendChild(summary);
  }

  if (report.root_cause) {
    reportEl.appendChild(section("Root cause", el("p", null, report.root_cause), "search"));
  }

  if (report.evidence?.length) {
    const list = el("div", "evidence-list");
    for (const evidence of report.evidence) {
      const item = el("div", "evidence-item");
      if (evidence.quote) item.appendChild(el("code", "evidence-quote", evidence.quote));
      if (evidence.explanation) item.appendChild(el("div", "evidence-why", evidence.explanation));
      list.appendChild(item);
    }
    reportEl.appendChild(section("Evidence from your logs", list, "evidence"));
  }

  if (report.impact?.length) {
    const list = el("div", "impact-list");
    for (const impact of report.impact) list.appendChild(el("span", "impact-item", impact));
    reportEl.appendChild(section("Impact", list, "impact"));
  }

  if (report.fixes?.length) {
    const list = el("div", "fix-list");
    report.fixes.forEach((fix, index) => {
      const card = el("div", "fix-card");
      const head = el("div", "fix-head");
      const risk = ["safe", "caution", "dangerous"].includes(fix.risk) ? fix.risk : "caution";
      head.append(el("span", "fix-num", String(index + 1).padStart(2, "0")), el("span", "fix-title", fix.title || "Fix step"), el("span", `risk risk-${risk}`, risk));
      card.appendChild(head);
      if (fix.why) card.appendChild(el("p", "fix-why", fix.why));
      if (fix.commands?.length) {
        const block = el("div", "cmd-block");
        const cmdHead = el("div", "cmd-head");
        const copy = el("button", "cmd-copy", "Copy");
        copy.type = "button";
        copy.addEventListener("click", () => copyText(fix.commands.join("\n"), copy));
        cmdHead.append(el("span", null, fix.commands.length === 1 ? "Command" : "Commands"), copy);
        const pre = el("pre", null, fix.commands.join("\n"));
        block.append(cmdHead, pre);
        card.appendChild(block);
      }
      if (fix.verify) {
        const verify = el("div", "fix-verify");
        verify.append(el("strong", null, "Verify: "), document.createTextNode(fix.verify));
        card.appendChild(verify);
      }
      list.appendChild(card);
    });
    reportEl.appendChild(section("Fix checklist", list, "fix"));
  }

  const nextSteps = report.next_steps?.length
    ? section("If it is still broken", (() => {
        const list = el("ul", "bullet-list");
        for (const step of report.next_steps) list.appendChild(el("li", null, step));
        return list;
      })(), "next")
    : null;
  const prevention = report.prevention?.length
    ? section("Prevention", (() => {
        const list = el("ul", "bullet-list");
        for (const step of report.prevention) list.appendChild(el("li", null, step));
        return list;
      })(), "shield")
    : null;
  if (nextSteps && prevention) {
    const columns = el("div", "report-two-col");
    columns.append(nextSteps, prevention);
    reportEl.appendChild(columns);
  } else if (nextSteps || prevention) {
    reportEl.appendChild(nextSteps || prevention);
  }
}

function handleStreamEvent(event, state) {
  if (event.type === "stage") {
    runningLabel.textContent = "Connected to Step 5…";
    setProgressStage("read");
  } else if (event.type === "reset") {
    runningLabel.textContent = "Step 5 is double-checking its answer…";
    thinkingEl.textContent = "";
    answerText.textContent = "";
    answerPreview.hidden = true;
    setProgressStage("think", true);
  } else if (event.type === "reasoning") {
    runningLabel.textContent = "Step 5 is thinking through the logs…";
    setProgressStage("think");
    thinkingEl.textContent += event.text || "";
    thinkingEl.scrollTop = thinkingEl.scrollHeight;
  } else if (event.type === "content") {
    runningLabel.textContent = "Writing the diagnosis and fix checklist…";
    setProgressStage("write");
    answerPreview.hidden = false;
    answerText.textContent += event.text || "";
    answerText.scrollTop = answerText.scrollHeight;
  } else if (event.type === "report") {
    state.gotReport = true;
    renderReport(event.report, event.meta, event.markdown);
  } else if (event.type === "error") {
    showError(event.message || "Something went wrong.");
  }
}

function consumeFrame(frame, state) {
  for (const line of frame.split("\n")) {
    if (!line.startsWith("data:")) continue;
    let event;
    try {
      event = JSON.parse(line.slice(5).trim());
    } catch {
      continue;
    }
    handleStreamEvent(event, state);
  }
}

async function analyze() {
  if (running) return;
  const text = inputEl.value.trim();
  if (!text) {
    showError("Paste an alert, log excerpt or question first — or pick a sample incident.");
    inputEl.focus();
    return;
  }
  startRunning();
  const state = { gotReport: false };
  try {
    const res = await fetch("api/diagnose", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: JSON.stringify({ input: text, context: contextEl.value.trim(), language, stream: true }),
    });
    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const data = await res.json();
        if (data.error) message = data.error;
      } catch {}
      showError(message);
      if ([401, 402, 429].includes(res.status)) checkProvider();
      return;
    }
    if (!res.body) {
      showError("This browser could not open the diagnosis stream.");
      return;
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let separator;
      while ((separator = buffer.indexOf("\n\n")) >= 0) {
        const frame = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        consumeFrame(frame, state);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) consumeFrame(buffer, state);
    if (!state.gotReport && running) showError("The stream ended before a report arrived. Please try again.");
  } catch (err) {
    showError(`Network error: ${err.message}`);
  } finally {
    if (running) stopRunning();
  }
}

inputEl.maxLength = MAX_INPUT_CHARS;
inputEl.addEventListener("input", updateCharCount);
clearInput.addEventListener("click", () => {
  inputEl.value = "";
  updateCharCount();
  inputEl.focus();
});
document.querySelectorAll(".seg").forEach((button) => button.addEventListener("click", () => setLanguage(button.dataset.lang)));
analyzeBtn.addEventListener("click", analyze);
inputEl.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    analyze();
  }
});
themeToggle.addEventListener("click", () => applyTheme(root.dataset.theme === "light" ? "dark" : "light", true));
$("how-it-works-btn").addEventListener("click", openHowDialog);
$("how-it-works-mobile").addEventListener("click", openHowDialog);
$("close-how").addEventListener("click", closeHowDialog);
howDialog.addEventListener("click", (event) => {
  if (event.target !== howDialog) return;
  const rect = howDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeHowDialog();
});
providerPill.addEventListener("click", checkProvider);
providerPill.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    checkProvider();
  }
});

updateCharCount();
setLanguage("en");
updateThemeButton();
loadSamples();
checkProvider();
