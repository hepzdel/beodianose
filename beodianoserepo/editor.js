import { loadSettings } from "./lib/settings.js";
import { extractText } from "./lib/extract.js";
import { humanize } from "./lib/humanize.js";
import { analyseText } from "./lib/detector.js";
import { downloadText } from "./lib/export.js";
import { auditStyle } from "./lib/style.js";

const $ = (id) => document.getElementById(id);
let settings = null;
let running = false;
let lastBaseName = "beodianose-humanised";

function countWords(t) {
  const m = (t || "").trim().match(/\S+/g);
  return m ? m.length : 0;
}

function scoreClass(score) {
  if (score == null) return "";
  if (score < 30) return "s-good";
  if (score < 55) return "s-mid";
  return "s-bad";
}

function renderChip(el, analysis) {
  if (!analysis || analysis.score == null) {
    el.textContent = analysis?.label || "";
    el.className = "scorechip";
    return;
  }
  el.textContent = `AI-likelihood ${analysis.score}/100 . ${analysis.label}`;
  el.className = "scorechip " + scoreClass(analysis.score);
}

function metricRows(m) {
  const label = {
    words: "Words", sentences: "Sentences", meanSentenceLength: "Mean sentence length",
    burstiness: "Burstiness (variation)", lexicalVariety: "Lexical variety",
    transitionsPer100w: "Stock transitions / 100w", punctuationVariety: "Punctuation variety",
  };
  return Object.entries(m).map(([k, v]) => `<li><span>${label[k] || k}</span><b>${v}</b></li>`).join("");
}

function renderDetail(inputA, outputA) {
  const detail = $("detail");
  const box = (title, a) => {
    if (!a || a.score == null) {
      return `<div class="metricbox"><h4>${title}</h4><p class="muted small">${a?.label || "Nothing to score yet."}</p></div>`;
    }
    const cls = scoreClass(a.score).replace("s-", "");
    const colour = cls === "good" ? "var(--good)" : cls === "mid" ? "var(--warn)" : "var(--danger)";
    const notes = a.notes.length ? `<ul class="notes">${a.notes.map((n) => `<li>${n}</li>`).join("")}</ul>` : "";
    return `<div class="metricbox">
      <h4>${title}</h4>
      <div class="bigscore" style="color:${colour}">${a.score}<small>/100 . ${a.label}</small></div>
      <ul class="metrics">${metricRows(a.metrics)}</ul>
      ${notes}
    </div>`;
  };
  detail.innerHTML = box("Input", inputA) + box("Humanised output", outputA);
}

let inputScoreTimer = null;
function refreshInput() {
  const text = $("input").value;
  $("inWords").textContent = `${countWords(text)} words`;
  clearTimeout(inputScoreTimer);
  inputScoreTimer = setTimeout(() => {
    const a = analyseText(text);
    renderChip($("inScore"), a);
    const outA = $("output").value.trim() ? analyseText($("output").value) : null;
    renderDetail(a, outA);
  }, 300);
}

function refreshOutput() {
  const text = $("output").value;
  $("outWords").textContent = `${countWords(text)} words`;
  const a = text.trim() ? analyseText(text) : null;
  renderChip($("outScore"), a);
  const inA = $("input").value.trim() ? analyseText($("input").value) : null;
  renderDetail(inA, a);
  // Style audit
  const auditEl = $("audit");
  if (!text.trim()) { auditEl.hidden = true; return; }
  const issues = auditStyle(text);
  auditEl.hidden = false;
  if (issues.length === 0) {
    auditEl.className = "audit ok";
    auditEl.textContent = "Style check passed: no em-dashes or stray en-dashes.";
  } else {
    auditEl.className = "audit";
    auditEl.textContent = "Style check: " + issues.join("; ") + ".";
  }
}

function setMode() {
  const badge = $("modeBadge");
  const notice = $("notice");
  const hasKey = settings.provider === "custom"
    ? !!settings.endpoint
    : !!(settings.apiKey && settings.apiKey.trim());
  if (hasKey) {
    badge.textContent = "Model: " + (settings.model || settings.provider);
    badge.className = "badge model";
    notice.hidden = true;
  } else {
    badge.textContent = "Local rules only";
    badge.className = "badge local";
    notice.hidden = false;
    notice.innerHTML = 'No model key set, so BeOdianose can only enforce the style rules locally. ' +
      'For a full humanising rewrite, add a free key in <a href="#" id="noticeSettings">Settings</a>.';
    const link = $("noticeSettings");
    if (link) link.addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
  }
}

async function runHumanize() {
  if (running) return;
  const source = $("input").value.trim();
  if (!source) return;
  running = true;
  $("humanize").disabled = true;
  $("notice").hidden = settings.provider === "custom" ? !settings.endpoint : !!settings.apiKey;

  const progress = $("progress");
  const fill = $("barFill");
  const ptext = $("progressText");
  progress.hidden = false;
  fill.style.width = "5%";
  ptext.textContent = "Working...";

  try {
    const result = await humanize(source, settings, ({ done, total }) => {
      fill.style.width = Math.round((done / total) * 100) + "%";
      ptext.textContent = total > 1 ? `Part ${done} of ${total}` : "Working...";
    });
    $("output").value = result.text;
    refreshOutput();
    if (result.mode === "local") {
      const n = $("notice");
      n.hidden = false;
      n.innerHTML = 'Local rules applied (no model key set). Style is enforced, but this is not a full rewrite. ' +
        'Add a free key in <a href="#" id="noticeSettings">Settings</a> for stronger humanising.';
      const link = $("noticeSettings");
      if (link) link.addEventListener("click", (e) => { e.preventDefault(); chrome.runtime.openOptionsPage(); });
    }
  } catch (err) {
    const n = $("notice");
    n.hidden = false;
    n.textContent = "Could not humanise: " + err.message;
  } finally {
    running = false;
    $("humanize").disabled = false;
    setTimeout(() => { progress.hidden = true; fill.style.width = "0"; }, 600);
  }
}

async function handleFile(file) {
  if (!file) return;
  const fn = $("fileName");
  fn.hidden = false;
  fn.textContent = "Reading " + file.name + " ...";
  try {
    const text = await extractText(file);
    $("input").value = text;
    lastBaseName = file.name.replace(/\.[^.]+$/, "") + "-humanised";
    fn.textContent = file.name + " . " + countWords(text) + " words";
    refreshInput();
    if (settings.autoRun) runHumanize();
  } catch (err) {
    fn.textContent = "Could not read file: " + err.message;
  }
}

function wireEvents() {
  $("openSettings").addEventListener("click", () => chrome.runtime.openOptionsPage());

  $("input").addEventListener("input", refreshInput);
  $("output").addEventListener("input", refreshOutput);

  $("humanize").addEventListener("click", runHumanize);
  $("clearIn").addEventListener("click", () => {
    $("input").value = "";
    $("output").value = "";
    $("fileName").hidden = true;
    refreshInput(); refreshOutput();
  });

  // Auto-run on a substantial paste.
  $("input").addEventListener("paste", () => {
    if (!settings.autoRun) return;
    setTimeout(() => {
      if ($("input").value.trim().length > 40 && !$("output").value.trim()) runHumanize();
    }, 60);
  });

  // File input and drop zone.
  $("browse").addEventListener("click", () => $("fileInput").click());
  $("fileInput").addEventListener("change", (e) => handleFile(e.target.files[0]));

  const drop = $("drop");
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => {
    e.preventDefault(); drop.classList.add("drag");
  }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => {
    e.preventDefault(); drop.classList.remove("drag");
  }));
  drop.addEventListener("drop", (e) => {
    const file = e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  $("copy").addEventListener("click", async () => {
    const t = $("output").value;
    if (!t) return;
    await navigator.clipboard.writeText(t);
    const b = $("copy");
    const old = b.textContent; b.textContent = "Copied";
    setTimeout(() => (b.textContent = old), 1200);
  });

  document.querySelectorAll(".dlbtn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const text = $("output").value.trim();
      if (!text) return;
      downloadText(text, btn.dataset.fmt, lastBaseName);
    });
  });
}

async function init() {
  settings = await loadSettings();
  setMode();
  wireEvents();
  refreshInput();
  // Refresh settings when the user returns from the options page.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      settings = { ...settings, ...changes.settings.newValue };
      setMode();
    }
  });
}

init();
