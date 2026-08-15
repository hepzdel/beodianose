// Node test harness for the pure-logic modules (no chrome.* or DOM needed).
// Run with: npm test

import assert from "node:assert/strict";
import { applyStyleRules, normaliseDashes, toBritish, auditStyle } from "../src/lib/style.js";
import { analyseText } from "../src/lib/detector.js";
import { zipStore, unzipFile, unzipText } from "../src/lib/zip.js";
import { makeDocx, makePdf, makeTxt } from "../src/lib/export.js";
import { extractText } from "../src/lib/extract.js";
import { extractPdfText } from "../src/lib/pdfread.js";
import { chunkText, SYSTEM_PROMPT } from "../src/lib/humanize.js";

let passed = 0;
function ok(name) { console.log("  ok  " + name); passed++; }

// ---------- style: dashes ----------
{
  const src = "The result, striking indeed—was clear. We used A--B logic. See pages 12-18 for detail.";
  const out = normaliseDashes(src);
  assert.ok(!/[—―]/.test(out), "em-dash removed");
  assert.ok(!/--/.test(out), "double hyphen removed");
  assert.ok(/12–18/.test(out), "numeric range became en-dash: " + out);
  ok("dash normalisation");
}

// ---------- style: en-dash kept only for numbers ----------
{
  const src = "the input–output map spanned 45–59 units";
  const out = normaliseDashes(src);
  assert.ok(/45–59/.test(out), "numeric en-dash kept");
  assert.ok(!/input–output/.test(out), "word en-dash converted: " + out);
  ok("en-dash discrimination");
}

// ---------- style: British spelling ----------
{
  const src = "We analyze the color and optimize the program to minimize labor.";
  const out = toBritish(src);
  assert.ok(/analyse/.test(out) && /colour/.test(out) && /optimise/.test(out) && /programme/.test(out) && /minimise/.test(out) && /labour/.test(out), out);
  // must NOT corrupt these:
  assert.equal(toBritish("The size of the prize"), "The size of the prize");
  ok("British spelling (and safe words untouched)");
}

// ---------- style: full pass + audit ----------
{
  const out = applyStyleRules("A—B and C--D, the color of size.");
  assert.deepEqual(auditStyle(out), [], "no residual issues: " + out);
  ok("applyStyleRules + auditStyle clean");
}

// ---------- detector ----------
{
  const human = "I woke late. Rain again. My neighbour, who never sleeps, waved from the porch and asked, oddly, whether I had seen the fox. I had not. Who has, really, at that hour?";
  const ai = "Furthermore, it is important to note that the system plays a crucial role. Moreover, the system is robust and seamless. Additionally, the system is important. Therefore, the system is significant and the system is robust.";
  const ha = analyseText(human);
  const aa = analyseText(ai);
  assert.ok(ha.score != null && aa.score != null, "scores computed");
  assert.ok(aa.score > ha.score, `AI text should score higher: human=${ha.score} ai=${aa.score}`);
  assert.equal(analyseText("too short").score, null, "short text returns null score");
  ok(`detector ranks AI above human (human=${ha.score}, ai=${aa.score})`);
}

// ---------- zip round trip ----------
{
  const data = "hello <world> with \"quotes\" & symbols µ ° 45–59";
  const zip = zipStore([{ name: "a/b.txt", data }]);
  const back = await unzipText(zip, "a/b.txt");
  assert.equal(back, data, "zip store/read round trip");
  assert.equal(await unzipText(zip, "missing.txt"), null, "missing entry -> null");
  ok("zip store + read round trip");
}

// ---------- docx export -> parse back ----------
{
  const text = "First paragraph, justified.\n\nSecond paragraph with a\ttab and colour.";
  const blob = makeDocx(text);
  const buf = new Uint8Array(await blob.arrayBuffer());
  // valid zip with the three required parts?
  assert.ok(await unzipFile(buf, "[Content_Types].xml"), "has content types");
  assert.ok(await unzipFile(buf, "_rels/.rels"), "has root rels");
  const doc = await unzipText(buf, "word/document.xml");
  assert.ok(doc.includes("First paragraph"), "doc holds text");
  assert.ok(doc.includes("<w:tab/>"), "tab encoded");
  assert.ok(doc.includes('w:jc w:val="both"'), "justified");
  ok("docx export is a valid zip with expected parts");
}

// ---------- docx export -> extractText reads it back ----------
{
  const text = "Alpha beta gamma.\n\nDelta epsilon zeta.";
  const blob = makeDocx(text);
  blob.name = "sample.docx";
  const round = await extractText(blob);
  assert.ok(round.includes("Alpha beta gamma"), "extract docx para 1: " + round);
  assert.ok(round.includes("Delta epsilon zeta"), "extract docx para 2");
  ok("makeDocx -> extractText round trip");
}

// ---------- txt extract ----------
{
  const blob = makeTxt("plain text here");
  blob.name = "note.txt";
  assert.equal((await extractText(blob)).trim(), "plain text here");
  ok("txt extract");
}

// ---------- pdf export sanity ----------
{
  const blob = makePdf("A short PDF line.\n\nAnother paragraph to lay out on the page. µ ° 45–59.");
  const buf = new Uint8Array(await blob.arrayBuffer());
  const head = new TextDecoder("latin1").decode(buf.subarray(0, 8));
  assert.ok(head.startsWith("%PDF-1."), "PDF header present: " + head);
  const tail = new TextDecoder("latin1").decode(buf.subarray(buf.length - 6));
  assert.ok(tail.includes("%%EOF"), "PDF EOF present");
  assert.ok(buf.length > 400, "PDF non-trivial size");
  ok("pdf export has valid header and trailer");
}

// ---------- pdf export -> extract round trip (uncompressed streams) ----------
{
  const text = "BeOdianose round trip line one.\n\nSecond paragraph with colour here.";
  const blob = makePdf(text);
  const out = await extractPdfText(await blob.arrayBuffer());
  assert.ok(/round trip line one/.test(out), "extract PDF line 1: " + out);
  assert.ok(/Second paragraph/.test(out), "extract PDF line 2");
  // via extractText and a .pdf File
  blob.name = "rt.pdf";
  const via = await extractText(blob);
  assert.ok(/round trip line one/.test(via), "extractText reads pdf");
  ok("makePdf -> extractPdfText round trip");
}

// ---------- pdf FlateDecode extraction ----------
{
  const content = "BT /F1 12 Tf 72 720 Td (Hello Flate world) Tj T* (Second flate line) Tj ET";
  const cs = new CompressionStream("deflate");
  const comp = new Uint8Array(await new Response(new Blob([new TextEncoder().encode(content)]).stream().pipeThrough(cs)).arrayBuffer());
  const enc = new TextEncoder();
  const head = enc.encode(`%PDF-1.5\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length ${comp.length} /Filter /FlateDecode >>\nstream\n`);
  const tail = enc.encode(`\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF`);
  const pdf = new Uint8Array(head.length + comp.length + tail.length);
  pdf.set(head, 0); pdf.set(comp, head.length); pdf.set(tail, head.length + comp.length);
  const out = await extractPdfText(pdf.buffer);
  assert.ok(/Hello Flate world/.test(out) && /Second flate line/.test(out), "FlateDecode extracted: " + out);
  ok("pdf FlateDecode stream extraction");
}

// ---------- chunking ----------
{
  const big = Array.from({ length: 20 }, (_, i) => `Paragraph ${i} ` + "word ".repeat(50)).join("\n\n");
  const chunks = chunkText(big, 2000);
  assert.ok(chunks.length > 1, "long text splits into chunks");
  assert.ok(chunks.every((c) => c.length <= 2600), "chunks near the target size");
  assert.equal(chunkText("one small paragraph").length, 1, "small text -> one chunk");
  assert.ok(SYSTEM_PROMPT.includes("Never use em-dashes"), "system prompt carries the hard rule");
  ok("chunkText splits and preserves small input");
}

console.log(`\nAll ${passed} checks passed.`);
