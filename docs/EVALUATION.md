# Evaluating OCR changes

Do not infer general accuracy from the built-in synthetic samples. They are useful browser smoke checks, not handwriting benchmarks.

Use a consented, held-out corpus with no training overlap. Keep original images and references stable and version the corpus manifest. Include Nepali handwriting, printed Devanagari, English, mixed-script lines, long lines, colored annotations, low light, skew, multi-column pages, merged tables, and citizenship fields. Keep personal documents private unless explicitly cleared for publication.

Record image preprocessing, layout mode, model and vocabulary hashes, runtime version, browser, CPU, memory, WASM thread count, and date. Separate model download/initialization from warm recognition and full document wall time. Report cold and warm p50/p95 latency, peak memory, cancellation latency, and failures; do not pool devices into a single speed number.

For every sample, save id, reference, and prediction. Run node scripts/score.mjs predictions.json. The scorer normalizes NFC and collapses whitespace, computes code-point edit distance, and aggregates micro CER. Include exact match and category-level results. For citizenship documents, measure field-level exact match and missing fields; for tables, measure structure and cell correctness. Review false positives as well as omissions.

Before a decoder/preprocessing change is described as an accuracy improvement, compare paired predictions with the baseline on the same corpus. Report regressions and uncertainty. Unit fixtures prove specific behavior; they do not establish corpus-level CER or confidence calibration.

The fixture tests/fixtures/scorer-smoke.json checks the scoring command only. It is not an OCR benchmark.
