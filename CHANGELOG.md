# Changelog

## Unreleased

- Review and edit extracted text, table cells, and citizenship fields before exporting Markdown or JSON.
- Stop OCR immediately, keep completed pages, and resume unfinished pages without losing corrections.
- Preserve mixed Word text and scan order, navigate cached page results, and keep the workspace when visiting Benchmarks.
- Use native text for PDF pages without raster images in Auto mode; other modes can force OCR.
- Fix female/male normalization, side-by-side citizenship splitting, merged-header and one-row/column table detection, and selected-path decoder scoring.
- Preserve uncertain short fields for review. Split long lines at whitespace before recognition and preserve colored ink in Auto mode.
- Verify model downloads and cached weights with pinned SHA-256 hashes. Recover after failed downloads and worker errors.
- Bound document sizes, expanded archives, and rendering memory. Report unsupported Word images and omitted headers/footers.
- Add desktop/mobile production-browser tests, numerical and parsing regressions, accessibility checks, reproducible installs, formatting, CI, and evaluation tooling.

The recognizer weights are unchanged. General accuracy improvements require comparison on a representative held-out corpus; no new corpus CER is claimed.
