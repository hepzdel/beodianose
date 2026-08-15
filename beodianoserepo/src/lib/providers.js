// providers.js
// A thin client for chat-style language model APIs. The default providers all
// offer a free tier and serve open-weight models, so BeOdianose can humanise
// text without any paid account. Bring your own free key.
//
// Groq and OpenRouter speak the OpenAI chat-completions dialect. Google Gemini
// uses its own request shape, handled by a small adapter. A "custom" provider
// lets you point at any OpenAI-compatible endpoint, including a local Ollama or
// LM Studio server.

export const PROVIDERS = {
  groq: {
    label: "Groq (free, open models)",
    endpoint: "https://api.groq.com/openai/v1/chat/completions",
    dialect: "openai",
    defaultModel: "llama-3.3-70b-versatile",
    models: [
      "llama-3.3-70b-versatile",
      "llama-3.1-8b-instant",
      "openai/gpt-oss-120b",
      "openai/gpt-oss-20b",
      "gemma2-9b-it",
      "moonshotai/kimi-k2-instruct",
    ],
    keyUrl: "https://console.groq.com/keys",
    keyHint: "Free key from console.groq.com/keys. Serves open-weight Llama, Gemma and GPT-OSS models.",
  },
  openrouter: {
    label: "OpenRouter (free open models)",
    endpoint: "https://openrouter.ai/api/v1/chat/completions",
    dialect: "openai",
    defaultModel: "meta-llama/llama-3.3-70b-instruct:free",
    models: [
      "meta-llama/llama-3.3-70b-instruct:free",
      "deepseek/deepseek-chat-v3.1:free",
      "qwen/qwen-2.5-72b-instruct:free",
      "google/gemma-3-27b-it:free",
      "mistralai/mistral-small-3.2-24b-instruct:free",
    ],
    keyUrl: "https://openrouter.ai/keys",
    keyHint: "Free key from openrouter.ai/keys. Models ending in :free cost nothing.",
    extraHeaders: {
      "HTTP-Referer": "https://github.com/beodianose",
      "X-Title": "BeOdianose",
    },
  },
  huggingface: {
    label: "Hugging Face (router)",
    endpoint: "https://router.huggingface.co/v1/chat/completions",
    dialect: "openai",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct",
    models: [
      "meta-llama/Llama-3.3-70B-Instruct",
      "Qwen/Qwen2.5-72B-Instruct",
      "mistralai/Mistral-Small-24B-Instruct-2501",
    ],
    keyUrl: "https://huggingface.co/settings/tokens",
    keyHint: "Free access token from huggingface.co/settings/tokens (a free tier with monthly credits).",
  },
  gemini: {
    label: "Google Gemini (free tier)",
    endpoint: "https://generativelanguage.googleapis.com/v1beta/models",
    dialect: "gemini",
    defaultModel: "gemini-2.0-flash",
    models: ["gemini-2.0-flash", "gemini-2.5-flash", "gemini-1.5-flash"],
    keyUrl: "https://aistudio.google.com/app/apikey",
    keyHint: "Free key from aistudio.google.com/app/apikey. Not open-weight, but a strong free option.",
  },
  custom: {
    label: "Custom / local (OpenAI-compatible)",
    endpoint: "",
    dialect: "openai",
    defaultModel: "",
    models: [],
    keyUrl: "",
    keyHint: "Any OpenAI-compatible endpoint, e.g. a local Ollama at http://localhost:11434/v1/chat/completions.",
  },
};

async function readError(res) {
  let detail = "";
  try {
    const body = await res.json();
    detail = body?.error?.message || body?.message || JSON.stringify(body);
  } catch (_) {
    try { detail = await res.text(); } catch (_) { /* ignore */ }
  }
  return detail ? `${res.status} ${res.statusText}: ${detail}` : `${res.status} ${res.statusText}`;
}

async function callOpenAiDialect(cfg, { system, user, temperature, model, apiKey, endpoint }) {
  const headers = {
    "Content-Type": "application/json",
    ...(cfg.extraHeaders || {}),
  };
  if (apiKey) headers["Authorization"] = "Bearer " + apiKey;

  const res = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      temperature,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });

  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== "string") throw new Error("Unexpected response shape from provider.");
  return text.trim();
}

async function callGeminiDialect(cfg, { system, user, temperature, model, apiKey, endpoint }) {
  const url = `${endpoint}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { temperature },
    }),
  });
  if (!res.ok) throw new Error(await readError(res));
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p.text || "").join("");
  if (!text) throw new Error("Empty response from Gemini.");
  return text.trim();
}

// settings: { provider, apiKey, model, endpoint (custom only) }
export async function chatComplete(settings, { system, user, temperature = 0.9 }) {
  const cfg = PROVIDERS[settings.provider];
  if (!cfg) throw new Error("Unknown provider: " + settings.provider);

  const endpoint = settings.provider === "custom" ? settings.endpoint : cfg.endpoint;
  if (!endpoint) throw new Error("No endpoint configured for this provider.");
  const model = settings.model || cfg.defaultModel;
  if (!model) throw new Error("No model configured for this provider.");

  const args = { system, user, temperature, model, apiKey: settings.apiKey, endpoint };
  if (cfg.dialect === "gemini") return callGeminiDialect(cfg, args);
  return callOpenAiDialect(cfg, args);
}
