// style.js
// Deterministic enforcement of the BeOdianose house style. This runs on every
// output, whether the text came from the LLM or the local heuristic pass, so the
// mechanical rules hold even when a language model ignores them.
//
// Rules enforced here:
//  - no em-dashes or double hyphens anywhere in prose;
//  - en-dash kept only for bare numeric ranges, converted from hyphen ranges;
//  - British spelling for a curated set of common technical and academic words;
//  - tidy spacing and no punctuation artefacts left by the substitutions.

// American to British spellings. Lower-case keys; capitalisation of the match is
// restored on replacement. Kept deliberately curated rather than a broad -ize
// rule so that words such as "size", "prize" and "seize" are never corrupted.
const BRITISH_MAP = {
  // colour family
  color: "colour", colors: "colours", colored: "coloured", coloring: "colouring", colorful: "colourful",
  favor: "favour", favors: "favours", favored: "favoured", favoring: "favouring", favorite: "favourite", favorites: "favourites",
  behavior: "behaviour", behaviors: "behaviours", behavioral: "behavioural",
  honor: "honour", honors: "honours", honored: "honoured", honorable: "honourable",
  labor: "labour", labors: "labours", labored: "laboured",
  neighbor: "neighbour", neighbors: "neighbours", neighborhood: "neighbourhood",
  flavor: "flavour", flavors: "flavours", flavored: "flavoured",
  humor: "humour", humored: "humoured", humorous: "humorous",
  rumor: "rumour", rumors: "rumours",
  vapor: "vapour", vapors: "vapours",
  odor: "odour", odors: "odours",
  savior: "saviour",
  endeavor: "endeavour", endeavors: "endeavours",
  // -re endings
  center: "centre", centers: "centres", centered: "centred", centering: "centring",
  meter: "metre", meters: "metres",
  liter: "litre", liters: "litres",
  fiber: "fibre", fibers: "fibres",
  theater: "theatre", theaters: "theatres",
  caliber: "calibre",
  // -ise family (curated verbs and derivatives)
  organize: "organise", organizes: "organises", organized: "organised", organizing: "organising", organization: "organisation", organizations: "organisations", organizational: "organisational",
  realize: "realise", realizes: "realises", realized: "realised", realizing: "realising",
  recognize: "recognise", recognizes: "recognises", recognized: "recognised", recognizing: "recognising",
  analyze: "analyse", analyzes: "analyses", analyzed: "analysed", analyzing: "analysing",
  minimize: "minimise", minimizes: "minimises", minimized: "minimised", minimizing: "minimising", minimization: "minimisation",
  maximize: "maximise", maximizes: "maximises", maximized: "maximised", maximizing: "maximising", maximization: "maximisation",
  optimize: "optimise", optimizes: "optimises", optimized: "optimised", optimizing: "optimising", optimization: "optimisation",
  emphasize: "emphasise", emphasizes: "emphasises", emphasized: "emphasised", emphasizing: "emphasising",
  summarize: "summarise", summarizes: "summarises", summarized: "summarised", summarizing: "summarising",
  categorize: "categorise", categorizes: "categorises", categorized: "categorised", categorizing: "categorising",
  characterize: "characterise", characterized: "characterised", characterizing: "characterising",
  prioritize: "prioritise", prioritized: "prioritised", prioritizing: "prioritising",
  utilize: "utilise", utilized: "utilised", utilizing: "utilising",
  standardize: "standardise", standardized: "standardised", standardizing: "standardising",
  normalize: "normalise", normalized: "normalised", normalizing: "normalising", normalization: "normalisation",
  generalize: "generalise", generalized: "generalised", generalizing: "generalising",
  specialize: "specialise", specialized: "specialised", specializing: "specialising",
  hypothesize: "hypothesise", hypothesized: "hypothesised",
  criticize: "criticise", criticized: "criticised", criticizing: "criticising",
  apologize: "apologise", apologized: "apologised", apologizing: "apologising",
  memorize: "memorise", memorized: "memorised",
  colonize: "colonise", colonized: "colonised",
  civilize: "civilise", civilized: "civilised",
  // -yse
  paralyze: "paralyse", paralyzed: "paralysed",
  catalyze: "catalyse", catalyzed: "catalysed",
  // -ogue
  catalog: "catalogue", catalogs: "catalogues", cataloged: "catalogued",
  dialog: "dialogue", dialogs: "dialogues",
  analog: "analogue",
  // -ce / -se noun-verb pairs (nouns take -ce)
  defense: "defence", defenses: "defences",
  offense: "offence", offenses: "offences",
  license: "licence", licenses: "licences",
  pretense: "pretence",
  // doubled consonants
  traveler: "traveller", travelers: "travellers", traveled: "travelled", traveling: "travelling",
  modeling: "modelling", modeled: "modelled",
  labeling: "labelling", labeled: "labelled", labels: "labels",
  canceled: "cancelled", canceling: "cancelling",
  fueled: "fuelled", fueling: "fuelling",
  signaled: "signalled", signaling: "signalling",
  counselor: "counsellor", counseling: "counselling",
  jewelry: "jewellery",
  // miscellaneous technical / academic
  program: "programme", programs: "programmes",
  gray: "grey",
  aluminum: "aluminium",
  sulfur: "sulphur", sulfate: "sulphate", sulfide: "sulphide", sulfuric: "sulphuric",
  aging: "ageing",
  mold: "mould", molds: "moulds",
  plow: "plough",
  draft: "draught",
  skeptical: "sceptical", skeptic: "sceptic", skepticism: "scepticism",
  artifact: "artefact", artifacts: "artefacts",
  encyclopedia: "encyclopaedia",
  maneuver: "manoeuvre", maneuvers: "manoeuvres",
  fetus: "foetus",
  esthetic: "aesthetic", esthetics: "aesthetics",
  aluminized: "aluminised",
  practicing: "practising", practiced: "practised",
  fulfill: "fulfil", fulfills: "fulfils", fulfillment: "fulfilment",
  enrollment: "enrolment",
  installment: "instalment",
  skillful: "skilful",
  willful: "wilful",
  judgment: "judgement",
  acknowledgment: "acknowledgement",
  toward: "towards", forward: "forwards",
};

function matchCase(source, replacement) {
  if (source === source.toUpperCase() && source !== source.toLowerCase()) {
    return replacement.toUpperCase();
  }
  if (source[0] === source[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

let britishRegex = null;
function buildBritishRegex() {
  const keys = Object.keys(BRITISH_MAP).sort((a, b) => b.length - a.length);
  britishRegex = new RegExp("\\b(" + keys.join("|") + ")\\b", "gi");
}

export function toBritish(text) {
  if (!britishRegex) buildBritishRegex();
  return text.replace(britishRegex, (m) => {
    const rep = BRITISH_MAP[m.toLowerCase()];
    return rep ? matchCase(m, rep) : m;
  });
}

// Replace em-dashes, horizontal bars and double hyphens with weight-appropriate
// punctuation. A comma is the safe default for an aside in running prose.
export function normaliseDashes(text) {
  let t = text;

  // Non-breaking hyphen and figure dash normalised to ordinary characters first.
  t = t.replace(/‑/g, "-");
  t = t.replace(/‒/g, "–");

  // Em-dash (U+2014) and horizontal bar (U+2015): treat as a break in prose.
  // A spaced em-dash becomes a comma; an unspaced one (word—word) too.
  t = t.replace(/\s*[—―]\s*/g, ", ");

  // Double hyphen used as an em-dash substitute.
  t = t.replace(/\s*--\s*/g, ", ");

  // En-dash (U+2013): keep only when it sits between digits (a numeric range).
  // Anywhere else in prose, fall back to a comma.
  t = t.replace(/\s*–\s*/g, (m, offset, str) => {
    const before = str[offset - 1];
    const after = str[offset + m.length];
    if (/\d/.test(before || "") && /\d/.test(after || "")) {
      return "–";
    }
    return ", ";
  });

  // Convert bare hyphen numeric ranges to en-dashes (e.g. 45-59 -> 45–59),
  // guarding against dates, ISBNs and negative numbers by requiring the range to
  // stand free of any adjacent digit or hyphen.
  t = t.replace(/(?<![\d\-–])(\d{1,4})\s*-\s*(\d{1,4})(?![\d\-–])/g, "$1–$2");

  return t;
}

// Clean up artefacts left by the substitutions above.
export function cleanupSpacing(text) {
  let t = text;
  // Collapse a comma that now abuts terminal punctuation.
  t = t.replace(/,\s*([.;:!?])/g, "$1");
  // Remove a space that ended up before punctuation.
  t = t.replace(/[ \t]+([,.;:!?])/g, "$1");
  // Collapse repeated commas.
  t = t.replace(/,(\s*,)+/g, ",");
  // A comma immediately after an opening bracket is redundant.
  t = t.replace(/([(\[])\s*,\s*/g, "$1");
  // A comma immediately before a closing bracket is redundant.
  t = t.replace(/,\s*([)\]])/g, "$1");
  // Collapse runs of spaces and tabs, but never touch newlines.
  t = t.replace(/[ \t]{2,}/g, " ");
  // Trim trailing whitespace on each line.
  t = t.replace(/[ \t]+(\r?\n)/g, "$1");
  // A leading comma on a line or after a sentence break is noise.
  t = t.replace(/([.!?]\s+),\s*/g, "$1");
  t = t.replace(/(^|\n)\s*,\s*/g, "$1");
  return t;
}

// The full deterministic pass.
export function applyStyleRules(text, options = {}) {
  const opts = { british: true, dashes: true, ...options };
  let t = text;
  if (opts.dashes) t = normaliseDashes(t);
  if (opts.british) t = toBritish(t);
  t = cleanupSpacing(t);
  return t;
}

// Report any residual banned characters so the UI can flag a problem honestly
// rather than claim success it cannot verify.
export function auditStyle(text) {
  const issues = [];
  if (/[—―]/.test(text)) issues.push("em-dash present");
  if (/--/.test(text)) issues.push("double hyphen present");
  // A word–word en-dash (not a numeric range) is out of place.
  if (/[A-Za-z]\s*–\s*[A-Za-z]/.test(text)) issues.push("en-dash used outside a numeric range");
  return issues;
}
