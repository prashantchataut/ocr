# Glyph OCR

**Glyph Core (v1 Preview)** is an early preview release of a **6.1M-parameter (8.93 MB INT8)** on-device OCR model built for **Nepali handwriting, notebook pages, printed Devanagari, English handwriting, and scientific notation**. It runs 100% locally in the browser via WebAssembly — no servers, no API keys, and nothing ever leaves your device.

> **Early Preview:** Glyph is an ongoing open-research project. This is our first public preview release (`v1.0.0-preview`). Expect rapid iteration and improvements as development continues.

- **Live Playground & Benchmarks:** https://prashantchataut.github.io/ocr/
- **Model Weights (`v1.0.0-preview`):** [GitHub Releases](https://github.com/prashantchataut/ocr/releases/tag/v1.0.0-preview)

## Highlights

- **8.93 MB INT8 ONNX** (`6.13M` parameters, `7.5 ms` per line on CPU, `0.59 s` per full notebook page)
- **Bilingual & Scientific:** Reads handwritten and printed Nepali (Devanagari), English, mixed bilingual pages, and mathematical/scientific notation in a single compact model.
- **100% On-Device:** Runs entirely in the browser via ONNX Runtime Web (WASM) with zero cloud calls.

## Benchmarks (External Model Comparison)

All figures are normalized micro Character Error Rate (**CER**, lower is better). External baselines are evaluated with the same scorer (`NFC` + collapsed whitespace, micro CER).

| Model | Params | Hardware | Nepali Handwriting | English IAM | Printed Nepali (Sarvam) |
|---|---:|---|---:|---:|---:|
| **Glyph Core (Preview)** | **6.1M** | **CPU / Browser** | **6.35%** | **7.46%** | **4.82%** |
| sanoOCR v0.2 (+LM, NE-only) | 0.87M | CPU | 9.58% | — | 4.71% |
| sanoOCR v0.2 (greedy, NE-only) | 0.87M | CPU | 12.87% | — | — |
| Himalaya OCR | 0.96B | GPU | 63.93% | 21.19% | 6.61% |
| EasyOCR (`ne+en`) | 74.6M | GPU | 65.20% | 68.33% | 16.16% |
| Qwen2.5-VL-7B | 8.3B | GPU | 68.92% | 5.08% | 9.21% |
| Tesseract 5.5 (`nep+eng`) | — | CPU | 78.01% | 50.69% | 6.98% |
| Qwen3-VL-8B | 8.8B | GPU | 116.70% | 4.78% | 8.64% |
| TrOCR-Large (EN-only) | 558M | GPU | — | 4.08% | — |

**Additional Glyph Core (Preview) evaluations:**
- **Real Nepali Notebooks (30 full pages):** `14.21%` CER (`0.59 s/page` CPU)
- **Scientific & Math Notation (600 lines):** `0.72%` CER (`91.2%` exact match)

## Release Assets (`v1.0.0-preview`)

- `glyph-core.int8.onnx` — 8.93 MB INT8 quantized recognizer (`6.13M` params)
- `charset.json` — Character vocabulary and geometry metadata
- `det.onnx` — 2.43 MB PP-OCRv3 DB text-line detector (Apache-2.0)

## Local Development

```bash
npm install
npm run dev
```

Place the `v1.0.0-preview` release files in `public/models/` and the ONNX Runtime Web WASM binaries (`ort.wasm.min.js`, `ort-wasm-simd-threaded.wasm`, `ort-wasm-simd-threaded.mjs`) from `node_modules/onnxruntime-web/dist/` in `public/ort/` when running locally.

## License

- **Source code:** MIT License (`LICENSE`)
- **Model weights:** Glyph OCR Model License v1.0 (`LICENSE-MODELS.md`)
- **Text detector (`det.onnx`):** Apache License 2.0
