// export.js
// Turn humanised text into a downloadable file: plain text, a valid .docx, or a
// text .pdf. All generation is local. Downloads use an object URL and an anchor,
// so no downloads permission is required.

import { zipStore } from "./zip.js";
import { textToPdf } from "./pdfwrite.js";

function xmlEscape(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function runsFor(seg) {
  // A tab inside the text becomes <w:tab/>; the rest is escaped text runs.
  return seg.split("\t").map((piece, i) => {
    const tab = i > 0 ? "<w:tab/>" : "";
    return `${tab}<w:r><w:t xml:space="preserve">${xmlEscape(piece)}</w:t></w:r>`;
  }).join("");
}

// Build word/document.xml. Each source line becomes a justified <w:p>. A line
// that begins with a bullet marker becomes a real Word bullet list item, with the
// marker stripped, so bullets survive the round trip.
function buildDocumentXml(text) {
  const lines = text.replace(/\r\n/g, "\n").split(/\n/);
  const body = lines.map((line) => {
    if (line.trim() === "") {
      return '<w:p><w:pPr><w:jc w:val="both"/></w:pPr></w:p>';
    }
    const bullet = line.match(/^\s*[•‣◦]\s+(.*)$/);
    if (bullet) {
      return `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:jc w:val="both"/></w:pPr>${runsFor(bullet[1])}</w:p>`;
    }
    return `<w:p><w:pPr><w:jc w:val="both"/></w:pPr>${runsFor(line)}</w:p>`;
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

// Links word/document.xml to its numbering definitions.
const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`;

// One simple bullet list definition (numId 1).
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="&#8226;"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

export function makeDocx(text) {
  const bytes = zipStore([
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "_rels/.rels", data: ROOT_RELS },
    { name: "word/document.xml", data: buildDocumentXml(text) },
    { name: "word/_rels/document.xml.rels", data: DOC_RELS },
    { name: "word/numbering.xml", data: NUMBERING },
  ]);
  return new Blob([bytes], {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

export function makeTxt(text) {
  return new Blob([text], { type: "text/plain;charset=utf-8" });
}

export function makePdf(text) {
  const bytes = textToPdf(text);
  return new Blob([bytes], { type: "application/pdf" });
}

export function makeBlob(text, format) {
  switch (format) {
    case "docx": return makeDocx(text);
    case "pdf": return makePdf(text);
    case "txt":
    default: return makeTxt(text);
  }
}

export function downloadText(text, format, baseName = "beodianose-humanised") {
  const blob = makeBlob(text, format);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${baseName}.${format}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
