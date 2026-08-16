import { PROVIDERS } from "./lib/providers.js";
import { loadSettings, saveSettings } from "./lib/settings.js";

const $ = (id) => document.getElementById(id);

function fillProviders(selected) {
  const sel = $("provider");
  sel.innerHTML = "";
  for (const [key, cfg] of Object.entries(PROVIDERS)) {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = cfg.label;
    sel.appendChild(opt);
  }
  sel.value = selected;
}

function applyProviderUI(providerKey, currentModel) {
  const cfg = PROVIDERS[providerKey];
  $("providerHint").textContent = cfg.keyHint || "";
  const link = $("keyLink");
  if (cfg.keyUrl) { link.href = cfg.keyUrl; link.style.display = ""; }
  else { link.style.display = "none"; }

  const list = $("modelList");
  list.innerHTML = "";
  for (const m of cfg.models) {
    const o = document.createElement("option");
    o.value = m;
    list.appendChild(o);
  }
  $("model").placeholder = cfg.defaultModel || "model name";

  $("endpointField").hidden = providerKey !== "custom";
}

async function init() {
  const s = await loadSettings();
  fillProviders(s.provider);
  applyProviderUI(s.provider, s.model);

  $("model").value = s.model || "";
  $("endpoint").value = s.endpoint || "";
  $("apiKey").value = s.apiKey || "";
  $("temperature").value = s.temperature;
  $("tempVal").textContent = s.temperature;
  $("british").checked = s.british;
  $("dashes").checked = s.dashes;
  $("preserveStructure").checked = s.preserveStructure;
  $("hyphenRanges").checked = s.hyphenRanges;
  $("autoRun").checked = s.autoRun;

  $("provider").addEventListener("change", (e) => {
    applyProviderUI(e.target.value);
    $("model").value = "";
  });
  $("temperature").addEventListener("input", (e) => {
    $("tempVal").textContent = e.target.value;
  });

  $("save").addEventListener("click", async () => {
    await saveSettings({
      provider: $("provider").value,
      model: $("model").value.trim(),
      endpoint: $("endpoint").value.trim(),
      apiKey: $("apiKey").value.trim(),
      temperature: parseFloat($("temperature").value),
      british: $("british").checked,
      dashes: $("dashes").checked,
      preserveStructure: $("preserveStructure").checked,
      hyphenRanges: $("hyphenRanges").checked,
      autoRun: $("autoRun").checked,
    });
    const st = $("status");
    st.textContent = "Saved.";
    setTimeout(() => (st.textContent = ""), 2000);
  });
}

init();
