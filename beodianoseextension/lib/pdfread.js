// pdfread.js
// A compact, dependency-free PDF text extractor. It decodes the content streams
// of a PDF and pulls text out of the text-showing operators (Tj, TJ, ' and ").
// FlateDecode streams are inflated with the browser's native DecompressionStream;
// uncompressed streams are read directly.
//
// This handles the common case well: PDFs produced by word processors and most
// document tools, which use standard fonts and WinAnsi-style encoding. It cannot
// read encrypted PDFs, image-only scans (there is no text to extract without
// OCR), or documents whose text is encoded through custom CID font CMaps, where
// the bytes do not map back to readable characters. For those, export the source
// to .docx or paste the text directly.

async function inflate(bytes) {
  // PDF FlateDecode is zlib-wrapped. Try zlib first, then raw deflate.
  for (const fmt of ["deflate", "deflate-raw"]) {
    try {
      const ds = new DecompressionStream(fmt);
      const stream = new Blob([bytes]).stream().pipeThrough(ds);
      const buf = await new Response(stream).arrayBuffer();
      const out = new Uint8Array(buf);
      if (out.length) return out;
    } catch (_) { /* try next */ }
  }
  return null;
}

// Read the bytes of a PDF as a latin1 string so byte offsets and characters line
// up one to one, which keeps stream slicing exact.
function toLatin1(bytes) {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return s;
}

function latin1ToBytes(str, start, end) {
  const len = end - start;
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) out[i] = str.charCodeAt(start + i) & 0xff;
  return out;
}

// Decode a PDF literal string body (already stripped of its outer parentheses),
// honouring the escape sequences the format allows.
function decodePdfLiteral(s) {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== "\\") { out += c; continue; }
    const n = s[i + 1];
    if (n === undefined) break;
    if (n === "n") { out += "\n"; i++; }
    else if (n === "r") { out += "\r"; i++; }
    else if (n === "t") { out += "\t"; i++; }
    else if (n === "b") { out += "\b"; i++; }
    else if (n === "f") { out += "\f"; i++; }
    else if (n === "(") { out += "("; i++; }
    else if (n === ")") { out += ")"; i++; }
    else if (n === "\\") { out += "\\"; i++; }
    else if (n === "\n") { i++; } // line continuation
    else if (n === "\r") { i++; if (s[i + 1] === "\n") i++; }
    else if (n >= "0" && n <= "7") {
      let oct = "";
      let j = i + 1;
      while (j < s.length && oct.length < 3 && s[j] >= "0" && s[j] <= "7") { oct += s[j]; j++; }
      out += String.fromCharCode(parseInt(oct, 8) & 0xff);
      i = j - 1;
    } else { out += n; i++; }
  }
  return out;
}

// Map a decoded byte string to Unicode via WinAnsi/latin1, which is what standard
// (non-CID) PDF fonts use.
function bytesToText(s) {
  // s is a latin1 string of byte values; latin1 already maps 0..255 sensibly, and
  // the few WinAnsi-only slots (0x80..0x9F) are close enough for extraction.
  const map = {
    0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”",
    0x95: "•", 0x96: "–", 0x97: "—", 0x85: "…",
    0x92: "’",
  };
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    out += map[code] || s[i];
  }
  return out;
}

// Pull text out of one decoded content stream.
function extractFromContent(content) {
  let text = "";
  let i = 0;
  const n = content.length;

  const readLiteral = (start) => {
    // start points just after '('. Returns {body, end} where end is index after ')'.
    let depth = 1;
    let j = start;
    let body = "";
    while (j < n && depth > 0) {
      const ch = content[j];
      if (ch === "\\") { body += ch + (content[j + 1] || ""); j += 2; continue; }
      if (ch === "(") { depth++; body += ch; j++; continue; }
      if (ch === ")") { depth--; if (depth === 0) { j++; break; } body += ch; j++; continue; }
      body += ch; j++;
    }
    return { body, end: j };
  };

  while (i < n) {
    const ch = content[i];

    if (ch === "(") {
      // Could be a Tj operand or a lone string; find the operator that follows.
      const { body, end } = readLiteral(i + 1);
      // Look ahead past whitespace for the operator.
      let k = end;
      while (k < n && /\s/.test(content[k])) k++;
      const op2 = content.substr(k, 2);
      const op1 = content[k];
      const decoded = bytesToText(decodePdfLiteral(body));
      if (op1 === "'" || op1 === '"') text += "\n" + decoded;
      else text += decoded;
      i = end;
      continue;
    }

    if (ch === "[") {
      // A TJ array: gather strings, insert spaces for large negative kerns.
      let j = i + 1;
      let piece = "";
      let num = "";
      while (j < n && content[j] !== "]") {
        const cj = content[j];
        if (cj === "(") {
          const { body, end } = readLiteral(j + 1);
          piece += bytesToText(decodePdfLiteral(body));
          j = end;
          continue;
        }
        if (cj === "-" || cj === "." || (cj >= "0" && cj <= "9")) { num += cj; j++; continue; }
        if (/\s/.test(cj)) {
          if (num) { if (parseFloat(num) < -100) piece += " "; num = ""; }
          j++;
          continue;
        }
        j++;
      }
      // Only accept it if followed by the TJ operator.
      let k = j + 1;
      while (k < n && /\s/.test(content[k])) k++;
      if (content.substr(k, 2) === "TJ") { text += piece; i = k + 2; continue; }
      i = j + 1;
      continue;
    }

    // Line and paragraph movement operators produce line breaks.
    if (ch === "T" && content[i + 1] === "*") { text += "\n"; i += 2; continue; }
    if (content.substr(i, 2) === "Td" || content.substr(i, 2) === "TD") { text += "\n"; i += 2; continue; }

    i++;
  }
  return text;
}

export async function extractPdfText(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const latin = toLatin1(bytes);

  if (/\/Encrypt\b/.test(latin.slice(0, 4096)) || /\/Encrypt\s+\d+\s+\d+\s+R/.test(latin)) {
    throw new Error("This PDF is encrypted. Remove the protection or paste the text instead.");
  }

  const streams = [];
  let idx = 0;
  while (true) {
    const s = latin.indexOf("stream", idx);
    if (s === -1) break;
    // Dictionary preceding this stream: look back to the object start.
    const dictStart = latin.lastIndexOf("<<", s);
    const dict = dictStart === -1 ? "" : latin.slice(dictStart, s);
    // Data begins after "stream" plus its EOL.
    let dataStart = s + 6;
    if (latin[dataStart] === "\r") dataStart++;
    if (latin[dataStart] === "\n") dataStart++;
    const e = latin.indexOf("endstream", dataStart);
    if (e === -1) break;
    let dataEnd = e;
    // Trim a trailing EOL before endstream.
    if (latin[dataEnd - 1] === "\n") dataEnd--;
    if (latin[dataEnd - 1] === "\r") dataEnd--;

    streams.push({ dict, start: dataStart, end: dataEnd });
    idx = e + 9;
  }

  let allText = "";
  for (const st of streams) {
    // Skip image and font-program streams; they hold no readable text.
    if (/\/Subtype\s*\/Image/.test(st.dict) || /\/(DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode)/.test(st.dict)) continue;
    const raw = latin1ToBytes(latin, st.start, st.end);
    let content;
    if (/\/FlateDecode/.test(st.dict)) {
      const inf = await inflate(raw);
      if (!inf) continue;
      content = toLatin1(inf);
    } else if (/\/(LZWDecode|ASCII85Decode|ASCIIHexDecode|RunLengthDecode)/.test(st.dict)) {
      continue; // uncommon filters not supported
    } else {
      content = toLatin1(raw);
    }
    // Only bother if it looks like a content stream (has text operators).
    if (!/BT|Tj|TJ/.test(content)) continue;
    const piece = extractFromContent(content);
    if (piece.trim()) allText += piece + "\n\n";
  }

  const cleaned = allText
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  if (!cleaned) {
    throw new Error("No extractable text found. The PDF may be a scanned image or use custom-encoded fonts. Try the .docx or paste the text.");
  }
  return cleaned;
}
