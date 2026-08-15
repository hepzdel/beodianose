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

// Build word/document.xml. Each source paragraph becomes a justified <w:p>; a
// tab inside a paragraph becomes <w:tab/>.
function buildDocumentXml(text) {
  const paras = text.replace(/\r\n/g, "\n").split(/\n/);
  const body = paras.map((para) => {
    if (para.trim() === "") {
      return '<w:p><w:pPr><w:jc w:val="both"/></w:pPr></w:p>';
    }
    const segments = para.split("\t");
    const runs = segments.map((seg, i) => {
      const tab = i > 0 ? "<w:tab/>" : "";
      return `${tab}<w:r><w:t xml:space="preserve">${xmlEscape(seg)}</w:t></w:r>`;
    }).join("");
    return `<w:p><w:pPr><w:jc w:val="both"/></w:pPr>${runs}</w:p>`;
  }).join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

export function makeDocx(text) {
  const bytes = zipStore([
    { name: "[Content_Types].xml", data: CONTENT_TYPES },
    { name: "_rels/.rels", data: ROOT_RELS },
    { name: "word/document.xml", data: buildDocumentXml(text) },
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
