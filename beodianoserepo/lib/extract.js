// extract.js
// Turn an uploaded file into plain text. Plain text and Markdown are read
// directly; .docx is unzipped and its document XML flattened; .pdf is parsed with
// the bundled pdf.js build. Everything runs locally in the extension; no file is
// ever uploaded anywhere.

import { unzipText } from "./zip.js";
import { extractPdfText } from "./pdfread.js";

function decodeXmlEntities(s) {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, "&");
}

// Flatten WordprocessingML into readable text, one paragraph per line, which
// mirrors how Word stores paragraphs. A paragraph carrying list numbering
// (<w:numPr>) is prefixed with a bullet so the list structure survives the round
// trip and can be re-emitted as a real bullet on export.
function docxXmlToText(xml) {
  const paragraphs = xml.match(/<w:p\b[\s\S]*?<\/w:p>|<w:p\b[^>]*\/>/g) || [];
  const lines = [];
  for (const p of paragraphs) {
    const isList = /<w:numPr\b/.test(p);
    let body = p
      .replace(/<w:tab\b[^>]*\/?>/g, "\t")
      .replace(/<w:br\b[^>]*\/?>/g, " ")
      .replace(/<w:cr\b[^>]*\/?>/g, " ");
    const parts = [...body.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]);
    let line = decodeXmlEntities(parts.join("")).replace(/[ \t]+$/g, "");
    if (isList && line.trim()) line = "• " + line.trim();
    lines.push(line);
  }
  return lines.join("\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function readDocx(file) {
  const buf = await file.arrayBuffer();
  const xml = await unzipText(buf, "word/document.xml");
  if (xml == null) throw new Error("This does not look like a Word .docx file.");
  return docxXmlToText(xml);
}

async function readPdf(file) {
  const buf = await file.arrayBuffer();
  return await extractPdfText(buf);
}

export async function extractText(file) {
  const name = (file.name || "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() : "";

  if (ext === "pdf" || file.type === "application/pdf") {
    return await readPdf(file);
  }
  if (ext === "docx" || file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    return await readDocx(file);
  }
  if (ext === "doc") {
    throw new Error("The old .doc format is not supported. Please save as .docx, .txt or .pdf.");
  }
  // Treat everything else (txt, md, csv, rtf-as-text, unknown) as plain text.
  const text = await file.text();
  if (ext === "rtf" || text.startsWith("{\\rtf")) {
    return stripRtf(text);
  }
  return text;
}

// Very small RTF fallback so a stray .rtf still yields readable text.
function stripRtf(rtf) {
  let t = rtf.replace(/\\par[d]?/g, "\n");
  t = t.replace(/\\'[0-9a-fA-F]{2}/g, " ");
  t = t.replace(/\\[a-zA-Z]+-?\d* ?/g, "");
  t = t.replace(/[{}]/g, "");
  return t.replace(/\n{3,}/g, "\n\n").trim();
}
