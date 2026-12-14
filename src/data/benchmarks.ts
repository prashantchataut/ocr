export interface ExternalComparisonRow {
  model: string;
  params: string;
  runtime: string;
  isGlyph?: boolean;
  neHwCer: number | null;
  iamCer: number | null;
  sarvamCer: number | null;
  note?: string;
}

export interface CapabilityCard {
  label: string;
  value: string;
  unit: string;
  sub: string;
}

export const MODEL_SPECS = {
  name: "Glyph Core",
  stage: "v1 Preview",
  releaseTag: "v1.0.0-preview",
  params: "6.1M",
  sizeMb: 8.93,
  quantization: "INT8 ONNX",
  cpuLatencyMs: 7.5,
  notebookPageLatencyS: 0.59,
  detectorSizeMb: 2.43,
  detectorName: "PP-OCRv3 DB (Apache-2.0)",
  releaseUrl: "https://github.com/prashantchataut/ocr/releases/tag/v1.0.0-preview",
  repoUrl: "https://github.com/prashantchataut/ocr",
};

export const HERO_METRICS: CapabilityCard[] = [
  {
    label: "Nepali Handwriting",
    value: "6.35%",
    unit: "CER",
    sub: "34% less error vs sanoOCR +LM",
  },
  {
    label: "English Handwriting (IAM)",
    value: "7.46%",
    unit: "CER",
    sub: "1,500-line public benchmark",
  },
  {
    label: "Real Nepali Notebooks",
    value: "14.21%",
    unit: "CER",
    sub: "Reported full-page evaluation",
  },
  {
    label: "On-Device Footprint",
    value: "8.93",
    unit: "MB",
    sub: "Recognizer size; runtime is additional",
  },
];

/** Head-to-head comparison against external open-weight and classical OCR models (micro CER %, lower is better). */
export const EXTERNAL_COMPARISON: ExternalComparisonRow[] = [
  {
    model: "Glyph Core (Preview)",
    params: "6.1M",
    runtime: "CPU / WASM",
    isGlyph: true,
    neHwCer: 6.35,
    iamCer: 7.46,
    sarvamCer: 4.82,
    note: "8.93 MB INT8 · NE + EN + Math",
  },
  {
    model: "sanoOCR v0.2 (+LM)",
    params: "0.87M",
    runtime: "CPU",
    neHwCer: 9.58,
    iamCer: null,
    sarvamCer: 4.71,
    note: "Devanagari-only (with LM)",
  },
  {
    model: "sanoOCR v0.2 (greedy)",
    params: "0.87M",
    runtime: "CPU",
    neHwCer: 12.87,
    iamCer: null,
    sarvamCer: null,
    note: "Devanagari-only (no LM)",
  },
  {
    model: "Himalaya OCR",
    params: "0.96B",
    runtime: "GPU",
    neHwCer: 63.93,
    iamCer: 21.19,
    sarvamCer: 6.61,
    note: "Devanagari VLM",
  },
  {
    model: "EasyOCR (ne+en)",
    params: "74.6M",
    runtime: "GPU",
    neHwCer: 65.2,
    iamCer: 68.33,
    sarvamCer: 16.16,
    note: "CRAFT + CRNN",
  },
  {
    model: "Qwen2.5-VL-7B",
    params: "8.3B",
    runtime: "GPU",
    neHwCer: 68.92,
    iamCer: 5.08,
    sarvamCer: 9.21,
    note: "General multimodal LLM",
  },
  {
    model: "Tesseract 5.5 (nep+eng)",
    params: "—",
    runtime: "CPU",
    neHwCer: 78.01,
    iamCer: 50.69,
    sarvamCer: 6.98,
    note: "Classical print OCR",
  },
  {
    model: "Qwen3-VL-8B",
    params: "8.8B",
    runtime: "GPU",
    neHwCer: 116.7,
    iamCer: 4.78,
    sarvamCer: 8.64,
    note: "General multimodal LLM",
  },
  {
    model: "TrOCR-Large",
    params: "558M",
    runtime: "GPU",
    neHwCer: null,
    iamCer: 4.08,
    sarvamCer: null,
    note: "English handwriting only",
  },
];

export const NE_HW_BARS = EXTERNAL_COMPARISON.filter((r) => r.neHwCer !== null).map((r) => ({
  model: r.model,
  params: r.params,
  cer: r.neHwCer as number,
  isGlyph: Boolean(r.isGlyph),
}));

export const ADDITIONAL_BENCHMARKS = [
  {
    name: "Real Nepali Notebooks",
    scope: "30 full handwritten pages",
    cer: "14.21%",
    detail: "End-to-end page detection & recognition at 0.59 s/page on CPU",
  },
  {
    name: "Scientific & Math Notation",
    scope: "600 formula & symbol lines",
    cer: "0.72%",
    detail: "91.2% exact match across equations, units, and Greek symbols",
  },
];
