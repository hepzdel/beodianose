// detector.js
// A local, heuristic estimate of how "AI-like" a passage reads. This is NOT a
// real detector and does not call any detection service. It scores well-known
// proxies that detectors and readers both notice: uniform sentence length, low
// lexical variety, heavy reliance on stock transitions, and repeated phrasing.
//
// The score runs from 0 (reads very human) to 100 (reads very machine-like).
// Treat it as directional guidance for editing, never as a verdict.

const STOCK_TRANSITIONS = [
  "moreover", "furthermore", "additionally", "in addition", "consequently",
  "therefore", "thus", "hence", "notably", "importantly", "significantly",
  "overall", "in conclusion", "to summarize", "to summarise", "in summary",
  "it is important to note", "it is worth noting", "as a result",
  "on the other hand", "in today's world", "in the realm of", "delve",
  "delves", "delving", "tapestry", "landscape of", "navigating",
  "when it comes to", "plays a crucial role", "plays a vital role",
  "a testament to", "underscores", "leverage", "leveraging", "robust",
  "seamless", "seamlessly", "furthermore,", "firstly", "secondly", "thirdly",
];

function splitSentences(text) {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  // Split on sentence terminators followed by a space and a capital or digit.
  const parts = cleaned.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) || [cleaned];
  return parts.map((s) => s.trim()).filter(Boolean);
}

function words(text) {
  return (text.toLowerCase().match(/[a-z']+/g) || []);
}

function mean(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}

function stdev(arr) {
  if (arr.length < 2) return 0;
  const m = mean(arr);
  return Math.sqrt(mean(arr.map((x) => (x - m) ** 2)));
}

// Map a raw metric onto a 0..1 contribution using a soft ramp between lo and hi.
function ramp(value, lo, hi) {
  if (hi === lo) return 0;
  return Math.max(0, Math.min(1, (value - lo) / (hi - lo)));
}

export function analyseText(text) {
  const sentences = splitSentences(text);
  const allWords = words(text);
  const wordCount = allWords.length;

  if (wordCount < 25) {
    return {
      score: null,
      label: "Too short to estimate",
      confidence: "low",
      metrics: {},
      notes: ["Add more text (roughly 40 words or more) for a meaningful estimate."],
    };
  }

  // Sentence-length burstiness: humans vary a lot; models tend to level out.
  const lengths = sentences.map((s) => words(s).length).filter((n) => n > 0);
  const meanLen = mean(lengths);
  const sdLen = stdev(lengths);
  const burstiness = meanLen > 0 ? sdLen / meanLen : 0; // coefficient of variation

  // Lexical variety: unique words over total (type-token ratio), length-adjusted.
  const unique = new Set(allWords).size;
  const ttr = unique / wordCount;
  const adjustedTtr = ttr * Math.sqrt(wordCount) / 6; // dampen length effect

  // Stock transition density per 100 words.
  const lower = " " + text.toLowerCase() + " ";
  let transitionHits = 0;
  for (const t of STOCK_TRANSITIONS) {
    const re = new RegExp("(^|[^a-z])" + t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "([^a-z]|$)", "g");
    transitionHits += (lower.match(re) || []).length;
  }
  const transitionDensity = (transitionHits / wordCount) * 100;

  // Repeated trigrams: models loop on the same phrasing.
  const trigrams = {};
  for (let i = 0; i < allWords.length - 2; i++) {
    const g = allWords[i] + " " + allWords[i + 1] + " " + allWords[i + 2];
    trigrams[g] = (trigrams[g] || 0) + 1;
  }
  const repeatedTrigrams = Object.values(trigrams).filter((c) => c > 1).length;
  const repetitionRate = trigrams ? repeatedTrigrams / Math.max(1, allWords.length - 2) : 0;

  // Punctuation variety: humans reach for colons, semicolons, brackets, question
  // marks. A flat diet of full stops and commas reads mechanical.
  const punctSet = new Set((text.match(/[;:()?!]/g) || []));
  const punctVariety = punctSet.size; // 0..5

  // Contractions and first or second person lend a human register.
  const informalHits = (text.match(/\b(I|we|you|don't|can't|it's|that's|I'm|we're|you're|isn't|didn't)\b/gi) || []).length;
  const informalDensity = (informalHits / wordCount) * 100;

  // Compose a machine-likelihood in 0..100. Each term pushes toward "AI".
  const uniformity = 1 - ramp(burstiness, 0.25, 0.8);      // low burstiness -> AI
  const lowVariety = 1 - ramp(adjustedTtr, 0.55, 0.95);    // low variety -> AI
  const stockTalk = ramp(transitionDensity, 0.6, 3.0);     // many transitions -> AI
  const looping = ramp(repetitionRate, 0.005, 0.05);       // repeated phrasing -> AI
  const flatPunct = 1 - ramp(punctVariety, 1, 4);          // few punctuation kinds -> AI
  const formalOnly = 1 - ramp(informalDensity, 0.3, 3.0);  // no informal register -> AI

  const weighted =
    uniformity * 0.30 +
    lowVariety * 0.22 +
    stockTalk * 0.20 +
    looping * 0.12 +
    flatPunct * 0.08 +
    formalOnly * 0.08;

  const score = Math.round(Math.max(0, Math.min(100, weighted * 100)));

  let label;
  if (score < 30) label = "Reads human";
  else if (score < 55) label = "Mixed signals";
  else if (score < 75) label = "Leans AI-like";
  else label = "Reads AI-generated";

  const notes = [];
  if (uniformity > 0.6) notes.push("Sentence lengths are too uniform; vary them.");
  if (lowVariety > 0.6) notes.push("Word choice repeats; broaden the vocabulary.");
  if (stockTalk > 0.5) notes.push("Heavy use of stock transitions; cut or replace them.");
  if (looping > 0.5) notes.push("Repeated phrasing detected; rework looping phrases.");
  if (flatPunct > 0.6) notes.push("Punctuation is monotonous; use colons, semicolons, brackets.");
  if (formalOnly > 0.7) notes.push("Register is uniformly formal; a human aside would help.");

  return {
    score,
    label,
    confidence: wordCount > 120 ? "moderate" : "low",
    metrics: {
      words: wordCount,
      sentences: sentences.length,
      meanSentenceLength: Math.round(meanLen * 10) / 10,
      burstiness: Math.round(burstiness * 100) / 100,
      lexicalVariety: Math.round(ttr * 100) / 100,
      transitionsPer100w: Math.round(transitionDensity * 100) / 100,
      punctuationVariety: punctVariety,
    },
    notes,
  };
}
