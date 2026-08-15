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

// Flatten WordprocessingML into readable text: paragraphs become blank-line
// separated blocks, tabs and breaks are honoured, all other tags dropped.
function docxXmlToText(xml) {
  let t = xml;
  t = t.replace(/<w:tab\b[^>]*\/?>/g, "\t");
  t = t.replace(/<w:br\b[^>]*\/?>/g, "\n");
  t = t.replace(/<w:cr\b[^>]*\/?>/g, "\n");
  // Paragraph end -> double newline so paragraph structure survives.
  t = t.replace(/<\/w:p>/g, "\n\n");
  // Keep the text held in <w:t> nodes, then drop every remaining tag.
  t = t.replace(/<w:t\b[^>]*>/g, "").replace(/<\/w:t>/g, "");
  t = t.replace(/<[^>]+>/g, "");
  t = decodeXmlEntities(t);
  // Tidy: no more than two consecutive newlines, trim trailing spaces per line.
  t = t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return t;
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
