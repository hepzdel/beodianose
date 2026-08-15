# BeOdianose

A Chrome extension that turns AI-flavoured writing into prose that reads as genuinely human, and that flags how machine-like a passage looks before and after. Paste text, or drop in a `.txt`, `.md`, `.docx` or `.pdf`, and BeOdianose rewrites it under a strict house style, then lets you download the result as `.txt`, `.docx` or `.pdf`.

It is patterned after tools such as BeLikeHuman and TrickMeNot AI, with one difference at its core: every rewrite passes through a deterministic style engine, so the mechanical rules (no em-dashes, British spelling, numeric-range en-dashes) hold even when the language model forgets them.

## What it does

- Reads text you paste, or extracts text from an uploaded file, entirely on your device.
- Rewrites the text for higher perplexity and burstiness, varied openings and syntax, natural rhythm, and diverse expression, while preserving the original meaning, facts, numbers and logic.
- Enforces the house style deterministically on every output.
- Shows a local, heuristic AI-likelihood estimate for the input and for the humanised output, so you can see the change.
- Exports the result as `.txt`, `.docx` or `.pdf`.

## An honest word on AI detectors

No tool can truthfully promise to beat every current detector, still less every future one. Detection and humanising move against each other constantly, and any absolute guarantee is marketing, not engineering. BeOdianose does two honest things instead. It rewrites for the qualities that both readers and detectors associate with human writing, and it gives you a transparent, local estimate of how machine-like the text still reads. That estimate is a heuristic built from sentence-length variation, lexical variety, stock-transition density and repeated phrasing. It is guidance for editing, not a verdict, and it never contacts any detection service.

Use the tool to improve your own writing and to humanise drafts you are entitled to edit. It is not a licence to misrepresent authorship where that matters, for example in academic submissions bound by an integrity policy.

## How the rewrite works

BeOdianose is free to run. It has no paid backend and collects nothing. The humanising rewrite is done by a language model that you connect with your own free API key. Several providers offer a free tier that serves open-weight models:

| Provider | Free key | Notes |
|----------|----------|-------|
| Groq | console.groq.com/keys | Serves open-weight Llama, Gemma and GPT-OSS models. Fast, generous free tier. Recommended. |
| OpenRouter | openrouter.ai/keys | Models whose name ends in `:free` cost nothing. |
| Hugging Face | huggingface.co/settings/tokens | Router endpoint with a free monthly credit. |
| Google Gemini | aistudio.google.com/app/apikey | Not open-weight, but a strong free option. |
| Custom or local | none | Any OpenAI-compatible endpoint, including a local Ollama or LM Studio server. |

If you do not set a key, BeOdianose still runs in a local-only mode. In that mode it enforces the style rules and trims the most obvious machine tells, but it does not perform a full rewrite. The badge in the top bar tells you which mode is active.

Nothing about your text leaves the device except the rewrite request sent to the provider you choose. The detection estimate and all file reading and writing happen locally.

## The house style it enforces

The style engine is deterministic, so these rules are guaranteed on every output, model or local:

- No em-dashes or double hyphens anywhere. Asides use a comma, parentheses, a colon or a semicolon, as the weight of the break demands.
- The en-dash is kept only for bare numeric ranges, for example 45–59 and pp. 12–18. Bare hyphen ranges such as `12-18` are converted to en-dashes.
- British spelling for technical and academic prose (minimisation, programme, sulphur, colour, analyse), applied through a curated word list so that words like `size`, `prize` and `seize` are never corrupted.
- Tidy spacing, with no punctuation artefacts left behind by the substitutions.

The model is additionally briefed to raise perplexity and burstiness, vary sentence openings and syntax, use inverted introductory or subordinate clauses where natural, prefer S.I. units and standard abbreviations, keep the science, philosophy or logic aligned with the source, and never invent a reference, a name, a certification, a section number or a statistic.

## Installing the extension (load unpacked)

You can run BeOdianose today without the Chrome Web Store:

1. Open `chrome://extensions` in Chrome, Edge, Brave or another Chromium browser.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `src` folder of this repository.
4. The BeOdianose icon appears in the toolbar. Click it to open the editor in a tab.

To connect a model, open **Settings** from the editor (or the extension's options page), choose a provider, paste your free key, and save. The custom provider lets you point at a local server, for example `http://localhost:11434/v1/chat/completions` for Ollama.

## Using it

1. Paste text into the input box, or drop a file onto the drop zone. `.txt`, `.md`, `.docx` and `.pdf` are read locally. The old binary `.doc` format is not supported; save it as `.docx` first. PDF text extraction covers the common case of documents produced by word processors and most tools. It cannot read encrypted PDFs, image-only scans (there is nothing to extract without OCR), or text encoded through custom CID font maps; for those, use the `.docx` or paste the text.
2. If auto-run is on, humanising starts as soon as text or a file arrives. Otherwise click **Humanise**.
3. Read the AI-likelihood estimate for the input and the output, and the notes on what still reads machine-like.
4. Edit the output directly if you wish. The style check re-runs as you type.
5. Download as `.txt`, `.docx` or `.pdf`, or copy to the clipboard.

## Privacy

- Text you paste and files you upload are processed in the browser.
- The only outbound request is the rewrite call to the provider you configured. With no key set, there is no outbound request at all.
- Your API key is stored in `chrome.storage.local` on the device, not in synced storage, so it is never pushed to the cloud with your browser profile.

## Development

The extension is plain JavaScript modules with no build step and no runtime dependencies. The `src` folder is the extension. File reading and writing (the `.docx` reader and writer, the `.pdf` reader and writer) are all hand-rolled on native browser APIs (`CompressionStream`, `DecompressionStream`). The in-app logo is an inline SVG, so the repository ships no binary assets.

Run the logic tests:

```
npm test
```

These cover the style engine, the detection heuristic, the ZIP reader and writer, the `.docx` and `.pdf` exporters, the PDF extractor (both uncompressed and FlateDecode streams), the file extractor and the chunking logic. The browser paths (the editor UI, PDF reading, file uploads and downloads) and the full model round trip were verified separately by loading the unpacked extension in Chromium and driving it with Playwright.

### Project layout

```
src/
  manifest.json        Manifest V3
  background.js        service worker, opens the editor
  editor.html/.css/.js main UI
  options.html/.css/.js settings
  lib/
    style.js           deterministic house-style engine
    detector.js        local AI-likelihood heuristic
    providers.js       LLM client and free-provider presets
    humanize.js        system prompt, chunking, orchestration
    extract.js         file to text (txt, md, docx, pdf)
    export.js          text to txt, docx, pdf
    zip.js             minimal ZIP reader and writer
    pdfwrite.js        minimal text PDF writer
    pdfread.js         compact PDF text extractor
    settings.js        settings load and save
test/
  run.mjs              Node logic tests
```

## Publishing to the Chrome Web Store

Loading unpacked is enough for personal use. To publish for others:

1. Add PNG icons. To keep the repository free of binary files, no packaged PNGs ship with it; the in-app logo is an inline SVG. Before publishing, add `icon16.png`, `icon48.png` and `icon128.png` under `src/icons`, and reference them in the manifest by adding an `"icons"` block and an `"action": { "default_icon": ... }` entry. The store listing also needs a 128 px store icon.
2. Zip the contents of `src` (the `manifest.json` must sit at the root of the zip, so zip the files inside `src`, not the `src` folder itself).
3. Register a developer account at the Chrome Web Store Developer Dashboard. There is a one-off registration fee.
4. Create a new item, upload the zip, and complete the store listing: description, screenshots, the 128 px icon, and a privacy policy that reflects the Privacy section above.
5. Declare the host permissions the extension uses (network access to the model providers) and justify them in the review notes: they are required to send the rewrite request to the provider the user configures.
6. Submit for review.

## Licence

MIT. See `LICENSE`.
