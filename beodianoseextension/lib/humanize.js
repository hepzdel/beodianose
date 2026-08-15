// humanize.js
// Orchestrates the rewrite. The language model does the heavy lifting of
// perplexity and burstiness under a strict style brief; the deterministic style
// pass then enforces the mechanical rules the model cannot be trusted to keep.
// When no API key is set, a conservative local pass still enforces the rules and
// trims the most obvious machine tells, without inventing or distorting meaning.

import { chatComplete } from "./providers.js";
import { applyStyleRules, auditStyle } from "./style.js";

export const SYSTEM_PROMPT = `You are BeOdianose, an editor that rewrites text so it reads as genuine, careful human prose while preserving the original meaning, facts, logic and intent exactly.

Rewrite the user's text following these rules without exception:

Structure and rhythm
- Deliberately raise human-like perplexity: choose precise, sometimes less predictable wording over the safest generic phrasing.
- Use high burstiness: mix short, punchy sentences with longer, winding ones. Never let sentence length settle into a uniform pattern.
- Vary sentence openings and syntax widely. Do not start consecutive sentences the same way.
- Use inverted structures in some introductory or subordinate clauses, where natural.
- Use varied, diverse expressions and natural speech patterns, including the occasional aside.
- Reach for varied punctuation: commas, parentheses, colons and semicolons, all carrying their proper weight.

Punctuation and spelling (hard rules)
- Never use em-dashes or double hyphens anywhere. For an aside or insertion, use a comma, parentheses, a colon or a semicolon as the weight of the break demands.
- Use the en-dash only for bare numeric ranges (for example 45-59 becomes 45 to 59 en-dashed, and pp. 12-18). For spelled-out ranges use "from ... to" or "between ... and", never "from ... to" with a dash.
- Prefer British spelling for technical and academic prose (minimisation, programme, sulphur, colour, analyse).
- Prefer S.I. units, scientific notation and standard abbreviations.

Integrity
- Preserve every fact, number, name, citation and logical relationship in the source. Do not add claims, do not drop qualifications.
- Check the science, philosophy or logic so the rewrite stays aligned with the original thought and intent.
- Never invent a reference, a name, a certification, a section number or a statistic.
- Where the source explains why something exists or matters, keep that reasoning; do not reduce it to a bare description.

Output
- Return only the rewritten text. No preamble, no notes, no explanation, no surrounding quotation marks.
- Keep the paragraph structure of the source unless merging or splitting clearly improves the human rhythm.`;

// Split into chunks on paragraph boundaries so the model always sees whole
// paragraphs. maxChars keeps each request comfortably within model limits.
export function chunkText(text, maxChars = 6000) {
  const paras = text.split(/\n{2,}/);
  const chunks = [];
  let current = "";
  for (const p of paras) {
    if (p.length > maxChars) {
      // A single very long paragraph: flush and split it on sentence bounds.
      if (current) { chunks.push(current); current = ""; }
      const sentences = p.match(/[^.!?]+[.!?]+(\s|$)|\S[^.!?]*$/g) || [p];
      let buf = "";
      for (const s of sentences) {
        if ((buf + s).length > maxChars && buf) { chunks.push(buf.trim()); buf = ""; }
        buf += s;
      }
      if (buf.trim()) chunks.push(buf.trim());
      continue;
    }
    if ((current + "\n\n" + p).length > maxChars && current) {
      chunks.push(current);
      current = p;
    } else {
      current = current ? current + "\n\n" + p : p;
    }
  }
  if (current.trim()) chunks.push(current);
  return chunks.length ? chunks : [text];
}

// The main entry point. onProgress({done, total}) is optional.
export async function humanize(text, settings, onProgress) {
  const source = (text || "").trim();
  if (!source) throw new Error("There is nothing to humanise.");

  const hasKey = settings && settings.provider &&
    (settings.provider === "custom" || (settings.apiKey && settings.apiKey.trim()));

  if (!hasKey) {
    // No model available: enforce style and trim obvious tells locally.
    const local = localHumanize(source);
    const out = applyStyleRules(local, settings || {});
    if (onProgress) onProgress({ done: 1, total: 1 });
    return { text: out, mode: "local", audit: auditStyle(out) };
  }

  const chunks = chunkText(source);
  const results = [];
  for (let i = 0; i < chunks.length; i++) {
    const user = `Rewrite the following text according to your rules. Return only the rewritten text.\n\n---\n${chunks[i]}\n---`;
    let rewritten;
    try {
      rewritten = await chatComplete(settings, {
        system: SYSTEM_PROMPT,
        user,
        temperature: settings.temperature ?? 0.9,
      });
    } catch (err) {
      throw new Error(`Model request failed on part ${i + 1} of ${chunks.length}: ${err.message}`);
    }
    rewritten = stripWrappers(rewritten);
    results.push(applyStyleRules(rewritten, settings));
    if (onProgress) onProgress({ done: i + 1, total: chunks.length });
  }

  const joined = results.join("\n\n");
  return { text: joined, mode: "model", audit: auditStyle(joined) };
}

// Models sometimes wrap output in quotation marks or a "Here is..." preamble.
function stripWrappers(text) {
  let t = text.trim();
  t = t.replace(/^(here (is|are)|sure[,!]?|certainly[,!]?|rewritten text:|output:)\b.*?\n+/i, "");
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    t = t.slice(1, -1).trim();
  }
  t = t.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "");
  return t.trim();
}

// Conservative local rewrite used only when no model is configured. It never
// invents content; it trims the most common machine tells and lets the style
// pass do the rest.
function localHumanize(text) {
  let t = text;

  // Drop or soften stock sentence-opening transitions that read mechanical.
  const openers = [
    [/(^|\n|(?<=[.!?]\s))Moreover,\s*/g, ""],
    [/(^|\n|(?<=[.!?]\s))Furthermore,\s*/g, ""],
    [/(^|\n|(?<=[.!?]\s))Additionally,\s*/g, ""],
    [/(^|\n|(?<=[.!?]\s))In addition,\s*/g, ""],
    [/(^|\n|(?<=[.!?]\s))Overall,\s*/g, ""],
    [/(^|\n|(?<=[.!?]\s))Notably,\s*/g, ""],
    [/(^|\n|(?<=[.!?]\s))Importantly,\s*/g, ""],
  ];
  for (const [re, rep] of openers) t = t.replace(re, rep);

  // Recapitalise a sentence whose leading transition was removed.
  t = t.replace(/([.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase());
  t = t.replace(/^([a-z])/, (m, c) => c.toUpperCase());

  return t;
}
