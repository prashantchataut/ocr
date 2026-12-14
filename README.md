# Glyph OCR

A local-first workspace for Nepali and English OCR. Glyph Core is a 6.1M-parameter recognizer (8.93 MB INT8). A separate 2.43 MB text detector and ONNX Runtime Web execute in a dedicated Web Worker. PDFs and Word documents are parsed locally; document contents are not uploaded.

[Live preview](https://prashantchataut.github.io/ocr/) · [Model release](https://github.com/prashantchataut/ocr/releases/tag/v1.0.0-preview)

## Use the workspace

Upload an image, PDF, or Word (.docx) file, or paste an image. Review and edit lines, table cells, and citizenship fields before exporting Markdown or JSON. Uncertain text is retained and marked for review. Those markers use uncalibrated model scores, **not measured accuracy**.

- Page navigation retains completed results and edits. Stopping a batch keeps completed pages; Process Remaining resumes unfinished pages.
- Full Document keeps page order and explicitly marks unprocessed pages. Mixed Word files retain native content and referenced scans in document order.
- Auto preserves colored ink. Notebook explicitly suppresses red notebook marks. Rotate and re-run pages when needed.
- Auto uses the native text layer for PDF pages without raster images. Other pages use OCR. Extract PDF Text explicitly uses an existing text layer; it does not read scanned images. OCR remains available for image content.
- JSON includes page results, boxes, spans, reviewed text, and model scores. Markdown flattens merged table cells. Identity Fields exports corrected citizenship fields separately.
- Navigating to Benchmarks preserves the workspace. Reloading or closing the browser clears document contents; documents are not saved persistently.

Limits: 50 MB uploads, 300 PDF pages, 150 MB expanded Word archives, 2,000 archive entries, 10 MB XML parts, 20,000 content blocks, 50 MP source images, and bounded render canvases (up to 2,400 px per side / 4 MP). Word headers and footers are reported as omitted; unsupported images are reported. Layout heuristics cannot guarantee correct ordering for every document. Check identity fields against the original.

## Develop

Requires Node 22.12+ and npm.

    npm ci
    npm run assets:setup
    npm run dev

Asset setup downloads the pinned release and verifies byte lengths and SHA-256 hashes from models.lock.json. It also copies WASM files from the installed, locked ONNX Runtime package. Large binaries are ignored by Git. The same setup is used in CI and deployment.

    npm test
    npm run format:check
    npm run assets:verify
    npx playwright install chromium
    npm run test:e2e

Browser tests build and run the production preview on port 4173. They cover real WASM inference, cancellation, corrections and export, native documents, mobile layout, and recovery. Unit tests cover the numerical decoder, worker lifecycle, Word parsing, tables, reading order, and exports. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Accuracy and evaluation

The website retains **reported preview-model evaluations**: 6.35% Nepali handwriting CER, 7.46% IAM English CER, 4.82% printed Nepali CER, 14.21% on 30 notebook pages, and 0.72% on 600 scientific lines. These historical figures have not been independently reproduced by this repository. Training data, complete evaluation predictions, and hardware specifications are not included. The source improvements do not establish a new corpus-level CER.

The 6.35% result is about 34% less error than the reported sanoOCR +LM result of 9.58%; the approximately 2× comparison applies to the 12.87% greedy result. Runtime depends on hardware and browser; historical native CPU timing is not a browser latency promise.

A standalone scorer uses NFC, collapsed whitespace, and micro character error rate over Unicode code points:

    node scripts/score.mjs predictions.json

Input is an array of objects with id, reference, and prediction strings. The scorer also reports exact match and does not cap CER at 100%. [Evaluation guidance](docs/EVALUATION.md) explains how to record comparable results.

## Runtime and privacy

Models are verified again in the browser before inference. Successful Cache Storage writes allow later reuse; storage failures do not prevent OCR or claim successful caching. This is asset caching, not a full offline-installable app. Reloading the site may still need a network connection.

The app downloads code, fonts, WASM, and weights. Document processing stays on-device. Local dev/preview serves COOP/COEP headers for threaded WASM where supported; GitHub Pages falls back to one thread. Both paths must remain functional.

## License

- Source: [MIT](LICENSE).
- Recognizer weights: [Glyph OCR Model License v1.0](LICENSE-MODELS.md).
- Text detector: PP-OCRv3 DB, Apache-2.0.
