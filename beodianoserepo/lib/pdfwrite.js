// pdfwrite.js
// A minimal PDF generator for plain text output. It lays text out on A4 pages in
// Helvetica, wraps lines to the page width using the real Helvetica metrics, and
// paginates. No external library. Good enough for readable, shareable text PDFs.

// Helvetica advance widths (per 1000 em) for ASCII 32..126.
const HELV = [
  278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
  556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
  1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,
  667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
  333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,
  556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,
];

// Map a handful of common Unicode characters onto WinAnsi byte values so that
// British punctuation and S.I. symbols survive. Anything else becomes '?'.
const WINANSI = {
  "–": 150, "—": 151, "‘": 145, "’": 146,
  "“": 147, "”": 148, "…": 133, "•": 149,
  "°": 176, "µ": 181, "²": 178, "³": 179,
  "½": 189, "¼": 188, "¾": 190, "×": 215,
  "÷": 247, "©": 169, "®": 174, "™": 153,
  "£": 163, "€": 128, "é": 233, "è": 232,
  " ": 32,
};

function charWidth(code) {
  if (code >= 32 && code <= 126) return HELV[code - 32];
  return 556; // reasonable default for mapped symbols
}

// Turn a source string into an array of WinAnsi byte codes, substituting where
// needed, so both wrapping and the content stream agree on the characters.
function toWinAnsi(text) {
  const out = [];
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code >= 32 && code <= 126) { out.push(code); continue; }
    if (WINANSI[ch] != null) { out.push(WINANSI[ch]); continue; }
    if (code >= 160 && code <= 255) { out.push(code); continue; }
    out.push(63); // '?'
  }
  return out;
}

function wrapLine(codes, fontSize, maxWidth) {
  // Split into words on spaces (code 32), wrapping to maxWidth in points.
  const lines = [];
  let line = [];
  let lineWidth = 0;
  const spaceW = (charWidth(32) / 1000) * fontSize;

  let word = [];
  let wordWidth = 0;
  const flushWord = () => {
    if (word.length === 0) return;
    if (line.length > 0 && lineWidth + spaceW + wordWidth > maxWidth) {
      lines.push(line);
      line = [];
      lineWidth = 0;
    }
    if (line.length > 0) { line.push(32); lineWidth += spaceW; }
    // A single word longer than the line: hard-break it.
    if (wordWidth > maxWidth && line.length === 0) {
      let cur = [];
      let curW = 0;
      for (const c of word) {
        const cw = (charWidth(c) / 1000) * fontSize;
        if (curW + cw > maxWidth && cur.length) { lines.push(cur); cur = []; curW = 0; }
        cur.push(c); curW += cw;
      }
      line = cur; lineWidth = curW;
    } else {
      for (const c of word) line.push(c);
      lineWidth += wordWidth;
    }
    word = []; wordWidth = 0;
  };

  for (const c of codes) {
    if (c === 32) { flushWord(); continue; }
    word.push(c);
    wordWidth += (charWidth(c) / 1000) * fontSize;
  }
  flushWord();
  if (line.length) lines.push(line);
  return lines.length ? lines : [[]];
}

function escapePdfBytes(codes) {
  // Build a byte string with PDF escaping for (, ) and backslash.
  const bytes = [];
  for (const c of codes) {
    if (c === 40 || c === 41 || c === 92) bytes.push(92);
    bytes.push(c);
  }
  return bytes;
}

export function textToPdf(text, opts = {}) {
  const fontSize = opts.fontSize || 11;
  const leading = fontSize * 1.45;
  const pageW = 595.28, pageH = 841.89; // A4 in points
  const margin = opts.margin || 64;
  const maxWidth = pageW - margin * 2;
  const usableHeight = pageH - margin * 2;
  const linesPerPage = Math.floor(usableHeight / leading);

  // Break source into visual lines, preserving blank lines between paragraphs.
  const paragraphs = text.replace(/\r\n/g, "\n").split("\n");
  const visualLines = [];
  for (const para of paragraphs) {
    if (para.trim() === "") { visualLines.push(null); continue; } // blank spacer
    const codes = toWinAnsi(para.replace(/\t/g, "    "));
    for (const l of wrapLine(codes, fontSize, maxWidth)) visualLines.push(l);
  }

  // Chunk into pages.
  const pages = [];
  for (let i = 0; i < visualLines.length; i += linesPerPage) {
    pages.push(visualLines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push([[]]);

  // Assemble PDF objects.
  const objects = [];
  const enc = new TextEncoder();
  const pushObj = (s) => { objects.push(s); return objects.length; };

  // Reserve object numbers: 1 catalog, 2 pages, 3 font, then one per page content
  // and one per page object.
  const fontObj = 3;
  const pageObjNums = [];
  const contentObjNums = [];
  let nextObj = 4;
  for (let p = 0; p < pages.length; p++) {
    contentObjNums.push(nextObj++);
    pageObjNums.push(nextObj++);
  }

  // Build content streams.
  const contentStreams = pages.map((pageLines) => {
    const parts = [];
    parts.push("BT");
    parts.push(`/F1 ${fontSize} Tf`);
    parts.push(`${leading} TL`);
    parts.push(`1 0 0 1 ${margin} ${pageH - margin} Tm`);
    let firstOnPage = true;
    for (const line of pageLines) {
      if (line === null) { parts.push("T*"); continue; }
      if (!firstOnPage) parts.push("T*");
      firstOnPage = false;
      const bytes = escapePdfBytes(line);
      // Represent the byte string directly.
      let s = "(";
      for (const b of bytes) s += String.fromCharCode(b);
      s += ") Tj";
      parts.push(s);
    }
    // If the page started with a spacer we already emitted T*, that is fine.
    parts.push("ET");
    return parts.join("\n");
  });

  // Now emit objects in order.
  pushObj(`<< /Type /Catalog /Pages 2 0 R >>`);                                  // 1
  const kids = pageObjNums.map((n) => `${n} 0 R`).join(" ");
  pushObj(`<< /Type /Pages /Count ${pages.length} /Kids [ ${kids} ] >>`);        // 2
  pushObj(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`); // 3

  for (let p = 0; p < pages.length; p++) {
    const stream = contentStreams[p];
    const streamBytes = latin1Bytes(stream);
    pushObj(`<< /Length ${streamBytes.length} >>\nstream\n${stream}\nendstream`); // content
    pushObj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${fontObj} 0 R >> >> /Contents ${contentObjNums[p]} 0 R >>`); // page
  }

  // Serialise with a cross-reference table.
  let pdf = "%PDF-1.4\n%âãÏÓ\n";
  const offsets = [];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefStart = byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += `0000000000 65535 f \n`;
  for (const off of offsets) {
    pdf += String(off).padStart(10, "0") + " 00000 n \n";
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF`;

  return latin1Bytes(pdf);
}

// Encode a string where each character is a byte value 0..255 (latin1) so that
// the content stream bytes are written verbatim.
function latin1Bytes(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0xff;
  return out;
}

function byteLength(str) {
  let n = 0;
  for (let i = 0; i < str.length; i++) n += 1; // latin1: one byte per char
  return n;
}
