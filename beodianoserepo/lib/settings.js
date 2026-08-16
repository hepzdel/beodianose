// settings.js
// Load and save extension settings. The API key is kept in chrome.storage.local
// (device-local) rather than sync storage, so a secret is never pushed to the
// cloud with your profile.

const DEFAULTS = {
  provider: "groq",
  apiKey: "",
  model: "",
  endpoint: "",       // custom provider only
  temperature: 0.9,
  british: true,
  dashes: true,             // strip em-dashes and double hyphens
  hyphenRanges: false,      // convert bare hyphen number ranges to en-dashes
  preserveStructure: true,  // keep headings, lists and short lines out of the rewrite
  autoRun: true,            // humanise automatically once text or a file arrives
};

export async function loadSettings() {
  const stored = await chrome.storage.local.get("settings");
  return { ...DEFAULTS, ...(stored.settings || {}) };
}

export async function saveSettings(patch) {
  const current = await loadSettings();
  const next = { ...current, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

export { DEFAULTS };
