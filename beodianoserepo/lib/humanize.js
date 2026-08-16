// humanize.js
// Orchestrates the rewrite. The document is segmented first: headings, list
// items, votes, key:value lines, scripture and reference lines, and short lines
// are treated as structure and passed through untouched, so bullets and the
// natural burstiness of a structured document survive. Only genuine prose
// paragraphs are sent to the model, under a strict brief. The deterministic style
// pass then enforces the mechanical rules on everything.
//
// This replaces the earlier "send the whole document as one blob" approach, which
// let the model melt lists into uniform prose and made the output read MORE
// machine-like than the source.

import { chatComplete } from "./providers.js";
import { applyStyleRules, auditStyle } from "./style.js";

export const SYSTEM_PROMPT = `You are BeOdianose, an editor that rewrites prose so it reads as genuine, careful human writing while preserving the original meaning, facts, logic and intent exactly.

Rewrite each block of prose you are given. Follow these rules without exception.

Rhythm and variety
- Use high burstiness. Deliberately mix very short sentences (four to seven words) with longer, winding ones. Never let sentence length settle into a uniform pattern.
- Vary sentence openings and syntax widely. Do not begin consecutive sentences the same way. Use an inverted introductory or subordinate clause here and there, where it reads naturally.
- Raise perplexity: choose precise, sometimes less predictable wording over the safest generic phrasing.
- Do NOT string clauses together with commas into long lists ("X, characterised by Y, and Z, and W"). Break them up.
- Do NOT add stock connective filler: no "moreover", "furthermore", "additionally", "in essence", "for instance", "on the other hand", "it is important to note", "therefore" as a sentence opener.

Punctuation and spelling (hard rules)
- Never use em-dashes or double hyphens. For an aside, use a comma, parentheses, a colon or a semicolon as the weight of the break demands.
- En-dashes are fine in numeric ranges and reference ranges; leave them as they are.
- Prefer British spelling for technical and academic prose (minimisation, programme, sulphur, colour, analyse).
- Prefer S.I. units and standard abbreviations.

Integrity and structure
- Preserve every fact, number, name, date, citation and scripture reference exactly. Do not add claims, do not drop qualifications, do not invent references, names, certifications or section numbers.
- Keep the meaning and the logical order of the block. Do not merge separate points into one sentence, and do not pad with new material.
- Keep it roughly the same length as the source. Do not expand a short line into a paragraph.

Output
- Return only the rewritten prose for each block. No preamble, no notes, no quotation marks around the whole thing.`;

const BLOCK_SEP = "<<<>>>";
const MIN_PROSE_WORDS = 8;

// Decide whether a single line is running prose (worth humanising) or structure
// (a heading, a list item, a vote, a reference line) that must be preserved.
export function classifyLine(line) {
  const t = line.trim();
  if (t === "") return "blank";
  const words = t.split(/\s+/).filter(Boolean).length;

  // Explicit list markers: bullets or numbered items.
  if (/^([••‣◦\-*]|\d+[.)])\s+/.test(t)) return "structural";
  // "Name - value" or "Name – value" vote and tally lines.
  if (/\S\s[–-]\s\S/.test(t) && words <= 10) return "structural";
  // "Key: value" short lines (Project:, Date:, Focus:, Time:).
  if (/^[A-Z0-9][A-Za-z0-9 .()/&,'"-]{0,50}:\s*\S/.test(t) && words <= 16 && !/[.!?]$/.test(t)) return "structural";
  // Scripture or numeric reference lines (Titus 2:11-12; Romans 8:14-17).
  if (/\d+:\d+/.test(t) && !/[.!?]$/.test(t) && words <= 30) return "structural";
  // Headings and other short lines with no terminal sentence punctuation.
  if (!/[.!?;]$/.test(t) && words <= 12) return "structural";
  // Anything too short to rewrite safely stays as it is.
  if (words < MIN_PROSE_WORDS) return "structural";
  return "prose";
}

// Break the source into ordered segments, each either passthrough or prose.
export function segment(text) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  return lines.map((line) => ({
    text: line,
    prose: classifyLine(line) === "prose",
  }));
}

// Group prose segments into batches that stay under maxChars, so several short
// paragraphs travel in one request.
function batchProse(indices, segments, maxChars = 4500) {
  const batches = [];
  let cur = [];
  let size = 0;
  for (const i of indices) {
    const len = segments[i].text.length + BLOCK_SEP.length + 4;
    if (size + len > maxChars && cur.length) { batches.push(cur); cur = []; size = 0; }
    cur.push(i);
    size += len;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

function stripWrappers(text) {
  let t = text.trim();
  t = t.replace(/^(here (is|are)|sure[,!]?|certainly[,!]?|rewritten( text)?:|output:)\b.*?\n+/i, "");
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    t = t.slice(1, -1).trim();
  }
  t = t.replace(/^```[a-z]*\n?/i, "").replace(/\n?```$/i, "");
  return t.trim();
}

async function rewriteBatch(texts, settings) {
  if (texts.length === 1) {
    const user = `Rewrite the following paragraph according to your rules. Return only the rewritten paragraph.\n\n${texts[0]}`;
    const out = await chatComplete(settings, { system: SYSTEM_PROMPT, user, temperature: settings.temperature ?? 0.95 });
    return [stripWrappers(out)];
  }
  const joined = texts.join(`\n${BLOCK_SEP}\n`);
  const user = `Rewrite each block below. The blocks are separated by a line containing exactly ${BLOCK_SEP}. Return exactly ${texts.length} blocks in the same order, separated by the same ${BLOCK_SEP} line. Do not merge, add or drop any block. Return only the rewritten blocks.\n\n${joined}`;
  const out = await chatComplete(settings, { system: SYSTEM_PROMPT, user, temperature: settings.temperature ?? 0.95 });
  const parts = stripWrappers(out).split(/\n?<{2,3}\s*>{2,3}\n?/).map((s) => s.trim()).filter((s, i, a) => !(s === "" && (i === 0 || i === a.length - 1)));
  if (parts.length === texts.length) return parts;

  // The model did not respect the separators. Fall back to one request per block
  // so nothing is merged or lost.
  const results = [];
  for (const t of texts) results.push((await rewriteBatch([t], settings))[0]);
  return results;
}

// The main entry point. onProgress({done, total}) is optional.
export async function humanize(text, settings, onProgress) {
  const source = (text || "").trim();
  if (!source) throw new Error("There is nothing to humanise.");
  const cfg = settings || {};

  const hasKey = cfg.provider &&
    (cfg.provider === "custom" || (cfg.apiKey && cfg.apiKey.trim()));

  if (!hasKey) {
    const local = localHumanize(source);
    const out = applyStyleRules(local, cfg);
    if (onProgress) onProgress({ done: 1, total: 1 });
    return { text: out, mode: "local", audit: auditStyle(out) };
  }

  const preserve = cfg.preserveStructure !== false;
  const segments = preserve ? segment(source) : [{ text: source, prose: true }];
  const proseIdx = segments.map((s, i) => (s.prose ? i : -1)).filter((i) => i >= 0);

  if (proseIdx.length === 0) {
    // Nothing to rewrite (a pure list or table); still enforce the style rules.
    const out = segments.map((s) => applyStyleRules(s.text, cfg)).join("\n");
    if (onProgress) onProgress({ done: 1, total: 1 });
    return { text: out, mode: "model", audit: auditStyle(out) };
  }

  const batches = batchProse(proseIdx, segments);
  let done = 0;
  for (const batch of batches) {
    const texts = batch.map((i) => segments[i].text);
    let rewritten;
    try {
      rewritten = await rewriteBatch(texts, cfg);
    } catch (err) {
      throw new Error(`Model request failed: ${err.message}`);
    }
    batch.forEach((segIdx, k) => {
      segments[segIdx].text = rewritten[k] != null ? rewritten[k] : segments[segIdx].text;
    });
    done += batch.length;
    if (onProgress) onProgress({ done, total: proseIdx.length });
  }

  // Enforce the mechanical style on every segment, prose and structure alike.
  const out = segments.map((s) => applyStyleRules(s.text, cfg)).join("\n")
    .replace(/\n{3,}/g, "\n\n");
  return { text: out, mode: "model", audit: auditStyle(out) };
}

// Conservative local rewrite used only when no model is configured. It never
// invents content; it trims the most common machine tells and lets the style
// pass do the rest.
function localHumanize(text) {
  let t = text;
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
  t = t.replace(/([.!?]\s+)([a-z])/g, (m, p, c) => p + c.toUpperCase());
  t = t.replace(/^([a-z])/, (m, c) => c.toUpperCase());
  return t;
}

// Kept for callers and tests that still want simple paragraph chunking.
export function chunkText(text, maxChars = 6000) {
  const paras = text.split(/\n{2,}/);
  const chunks = [];
  let current = "";
  for (const p of paras) {
    if ((current + "\n\n" + p).length > maxChars && current) { chunks.push(current); current = p; }
    else current = current ? current + "\n\n" + p : p;
  }
  if (current.trim()) chunks.push(current);
  return chunks.length ? chunks : [text];
}
