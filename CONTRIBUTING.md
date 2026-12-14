# Contributing

Use Node 22.12+ and npm ci. Run npm run assets:setup for inference assets. Do not commit model binaries, user documents, credentials, or extracted personal data.

Before opening a change, run npm test, npm run format:check, and npm run test:e2e. The browser suite builds the app and exercises desktop and mobile Chromium against a production preview. For browser changes, inspect light and dark states and narrow screens. For inference changes, include a failure-specific numerical or document fixture and distinguish synthetic regressions from measured OCR accuracy.

## Code boundaries

- ocrTypes.ts owns the worker protocol and shared data types.
- ocrClient.ts owns worker creation, cancellation, timeouts, and exactly-once promise settlement.
- ocr.worker.ts orchestrates inference. recognition.ts, detect.ts, table.ts, and layout.ts hold testable analysis.
- document.ts owns bounded PDF/Word import. Imported documents and decoded pages stay in memory.
- results.ts owns corrections and export semantics. ResultEditor owns editing; Playground owns document lifecycle.
- assets.ts verifies runtime downloads. models.lock.json pins release assets; setup-assets.mjs verifies build inputs.

Preserve provenance and user corrections. Every asynchronous operation must observe its AbortSignal before committing state. Every started OCR request must resolve or reject, including supersession and worker failure. Do not use displayed model probabilities as accuracy claims.

## Model updates

Publish model/vocabulary/detector together as a new release. Independently verify the source and calculate each asset's SHA-256 and length before updating models.lock.json. Do not overwrite old release assets to work around a checksum failure. The runtime cache identity derives from the manifest hashes.

Keep the installed ONNX Runtime package and copied WASM files in sync through assets:setup. Test both cross-origin-isolated and single-thread fallback execution. Compare old and new outputs on a held-out, consented corpus using the same normalization; publish hardware, browser, inference configuration, and raw predictions with any new accuracy claim.
