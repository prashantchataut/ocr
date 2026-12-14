/// <reference lib="webworker" />

/* Dedicated Web Worker for 100% off-main-thread Glyph OCR inference.
   Handles persistent Cache API storage for model weights, shadow flattening,
   bordered-table detection & gridline erasure, DB text detection, and
   script-aware CTC recognition without ever blocking the browser UI thread. */

import * as ort from "onnxruntime-web/wasm";
import {
  dbBoxes,
  dbInputSize,
  flatten,
  mergeRows,
  resizeRegion,
  splitTallBoxes,
  splitWideBox,
  suppressRedMarks,
  type Box,
} from "./detect";
import { boxInsideTables, detectTables, toMarkdownTable } from "./table";

import type { LayoutMode, LineResult, TableCellResult, TableResult, WorkerIn, WorkerOut } from "./ocrTypes";
import { makeGroups, scriptDecode, summarizePath, type Groups } from "./recognition";
import { LIMITS } from "./limits";
import { orderRegions } from "./layout";

type Geometry = { height: number; wstretch: number; wmax: number };
type LoadedModel = {
  session: ort.InferenceSession;
  chars: string;
  geo: Geometry;
  groups: Groups;
};

import { fetchCached, checkCached } from "./assets";
const MODEL_FILE = "glyph-core.int8.onnx";
const CHARSET_FILE = "charset.json";
const DET_FILE = "det.onnx";

let configuredOrt = false;
let modelPromise: Promise<LoadedModel> | null = null;
let detectorPromise: Promise<ort.InferenceSession> | null = null;
let latestJobId = 0;

function post(msg: WorkerOut) {
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);
}

function configureOrt(baseUrl: string) {
  if (configuredOrt) return;
  const ortBase = new URL("ort/", baseUrl).href;
  ort.env.wasm.wasmPaths = ortBase;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 2) : 1;
  ort.env.wasm.simd = true;
  configuredOrt = true;
}

async function getModel(baseUrl: string, jobId: number): Promise<LoadedModel> {
  configureOrt(baseUrl);
  if (!modelPromise) {
    const modelsBase = new URL("models/", baseUrl).href;
    modelPromise = (async () => {
      const [modelRes, charsetRes] = await Promise.all([
        fetchCached(modelsBase + MODEL_FILE, (loaded, total) => {
          const pct = Math.min(100, Math.round((loaded / total) * 100));
          const mb = (loaded / 1e6).toFixed(1);
          const totMb = (total / 1e6).toFixed(1);
          post({
            type: "status",
            jobId,
            text: `Downloading Glyph Core (${mb} / ${totMb} MB)…`,
            downloadPct: pct,
          });
        }),
        fetchCached(modelsBase + CHARSET_FILE),
      ]);
      post({
        type: "status",
        jobId,
        text: modelRes.fromCache ? "Initializing cached model…" : "Initializing WebAssembly model…",
        downloadPct: null,
        cached: await checkCached(baseUrl),
      });
      const meta = JSON.parse(new TextDecoder().decode(charsetRes.buffer));
      if (typeof meta.chars !== "string" || !meta.chars.length)
        throw new Error("The model vocabulary is invalid. Download the assets again.");
      const session = await ort.InferenceSession.create(modelRes.buffer, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
      const g = meta.geometry ?? {};
      return {
        session,
        chars: meta.chars,
        groups: makeGroups(meta.chars),
        geo: { height: g.height ?? 64, wstretch: g.wstretch ?? 1, wmax: g.wmax ?? 896 },
      };
    })().catch((err) => {
      modelPromise = null;
      throw err;
    });
  }
  return modelPromise;
}

async function getDetector(baseUrl: string, jobId: number): Promise<ort.InferenceSession> {
  configureOrt(baseUrl);
  if (!detectorPromise) {
    const modelsBase = new URL("models/", baseUrl).href;
    detectorPromise = (async () => {
      const detRes = await fetchCached(modelsBase + DET_FILE, (loaded, total) => {
        const pct = Math.min(100, Math.round((loaded / total) * 100));
        post({ type: "status", jobId, text: `Downloading text detector (${pct}%)…`, downloadPct: pct });
      });
      post({ type: "status", jobId, text: "Initializing text detector…", downloadPct: null });
      return ort.InferenceSession.create(detRes.buffer, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all",
      });
    })().catch((err) => {
      detectorPromise = null;
      throw err;
    });
  }
  return detectorPromise;
}

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

function rgbaToDbTensor(rgba: Uint8ClampedArray, W: number, H: number, nw: number, nh: number): Float32Array {
  const out = new Float32Array(3 * nh * nw);
  const sx = W / nw;
  const sy = H / nh;
  const plane = nh * nw;
  for (let y = 0; y < nh; y++) {
    const fy = Math.min(H - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    const y0 = fy | 0;
    const y1 = Math.min(H - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < nw; x++) {
      const fx = Math.min(W - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const x0 = fx | 0;
      const x1 = Math.min(W - 1, x0 + 1);
      const wx = fx - x0;

      const i00 = (y0 * W + x0) * 4;
      const i10 = (y0 * W + x1) * 4;
      const i01 = (y1 * W + x0) * 4;
      const i11 = (y1 * W + x1) * 4;

      const w00 = (1 - wx) * (1 - wy);
      const w10 = wx * (1 - wy);
      const w01 = (1 - wx) * wy;
      const w11 = wx * wy;

      const r = rgba[i00] * w00 + rgba[i10] * w10 + rgba[i01] * w01 + rgba[i11] * w11;
      const g = rgba[i00 + 1] * w00 + rgba[i10 + 1] * w10 + rgba[i01 + 1] * w01 + rgba[i11 + 1] * w11;
      const b = rgba[i00 + 2] * w00 + rgba[i10 + 2] * w10 + rgba[i01 + 2] * w01 + rgba[i11 + 2] * w11;

      const idx = y * nw + x;
      out[idx] = (b / 255 - MEAN[0]) / STD[0];
      out[plane + idx] = (g / 255 - MEAN[1]) / STD[1];
      out[2 * plane + idx] = (r / 255 - MEAN[2]) / STD[2];
    }
  }
  return out;
}

async function detectBoxes(
  det: ort.InferenceSession,
  rgba: Uint8ClampedArray,
  W: number,
  H: number
): Promise<Box[]> {
  const { nh, nw } = dbInputSize(W, H);
  const input = rgbaToDbTensor(rgba, W, H, nw, nh);
  const out = await det.run({ [det.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, nh, nw]) });
  const pm = out[det.outputNames[0]].data as Float32Array;
  return dbBoxes(pm, nh, nw, W, H);
}

function otsu(gray: Float32Array): number {
  const h = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) h[Math.max(0, Math.min(255, gray[i] | 0))]++;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * h[i];
  let wB = 0,
    sB = 0,
    best = 0,
    thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += h[t];
    if (!wB) continue;
    const wF = gray.length - wB;
    if (!wF) break;
    sB += t * h[t];
    const mB = sB / wB,
      mF = (sum - sB) / wF;
    const v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) {
      best = v;
      thr = t;
    }
  }
  return thr;
}

function segmentLinesFallback(gray: Float32Array, w: number, h: number): Box[] {
  const thr = otsu(gray);
  const ink = new Uint8Array(w * h);
  let dark = 0;
  for (let i = 0; i < w * h; i++) {
    ink[i] = gray[i] <= thr ? 1 : 0;
    dark += ink[i];
  }
  if (dark > 0.5 * w * h) for (let i = 0; i < ink.length; i++) ink[i] = 1 - ink[i];
  const prof = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = 0; x < w; x++) s += ink[y * w + x];
    prof[y] = s;
  }
  const k = Math.max(3, Math.floor(h / 150) | 1);
  const sm = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let s = 0,
      c = 0;
    for (let d = -(k >> 1); d <= k >> 1; d++) {
      const yy = y + d;
      if (yy >= 0 && yy < h) {
        s += prof[yy];
        c++;
      }
    }
    sm[y] = s / c;
  }
  const thrP = Math.max(1, 0.04 * Math.max(...sm));
  const boxes: Box[] = [];
  let start = -1;
  for (let y = 0; y <= h; y++) {
    const on = y < h && sm[y] > thrP;
    if (on && start < 0) start = y;
    else if (!on && start >= 0) {
      if (y - start >= 8) {
        let x0 = w,
          x1 = -1;
        for (let yy = start; yy < y; yy++)
          for (let x = 0; x < w; x++)
            if (ink[yy * w + x]) {
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
            }
        if (x1 >= x0) {
          const p = Math.floor((y - start) * 0.25);
          const y0 = Math.max(0, start - p),
            y1 = Math.min(h, y + p);
          boxes.push([x0, y0, x1 - x0 + 1, y1 - y0]);
        }
      }
      start = -1;
    }
  }
  return boxes;
}

async function infer(m: LoadedModel, inp: Float32Array, W: number, relaxOrtho = false) {
  const H = m.geo.height;
  const t0 = performance.now();
  const out = await m.session.run({
    [m.session.inputNames[0]]: new ort.Tensor("float32", inp, [1, 1, H, W]),
  });
  const ms = performance.now() - t0;
  const lg = out[m.session.outputNames[0]];
  const [, T, K] = lg.dims;
  const data = lg.data as Float32Array;
  const ids = scriptDecode(data, T, K, m.groups, relaxOrtho);
  return { ...summarizePath(data, T, K, ids, m.chars), ms };
}

async function recognizeBox(
  m: LoadedModel,
  gray: Float32Array,
  W: number,
  H: number,
  box: Box,
  isTableCell = false
): Promise<LineResult> {
  const geoH = m.geo.height;
  const pieces = splitWideBox(gray, W, H, box, m.geo.wmax / (geoH * m.geo.wstretch));
  if (pieces.length > 1) {
    const parts: LineResult[] = [];
    for (const piece of pieces) parts.push(await recognizeBox(m, gray, W, H, piece, isTableCell));
    const characters = parts.reduce((n, part) => n + Array.from(part.text).length, 0);
    return {
      box,
      text: parts.map((part) => part.text).join(" "),
      confidence:
        parts.reduce((n, part) => n + part.confidence * Array.from(part.text).length, 0) /
        Math.max(1, characters),
      ms: parts.reduce((n, part) => n + part.ms, 0),
      review: parts.some((part) => part.review),
      source: "ocr",
      isTableCell,
    };
  }
  const runCrop = async (bx: number, by: number, bw: number, bh: number) => {
    const outW = Math.max(
      16,
      Math.min(m.geo.wmax, Math.round(((bw * geoH) / Math.max(1, bh)) * m.geo.wstretch))
    );
    return infer(m, resizeRegion(gray, W, H, bx, by, bw, bh, outW, geoH, 250), outW, isTableCell);
  };
  const [x, y, w, h] = box;
  let r = await runCrop(x, y, w, h);
  if (r.conf < 0.94) {
    const px = h * 0.5,
      py = h * 0.25;
    const r2 = await runCrop(x - px, y - py, w + 2 * px, h + 2 * py);
    r2.ms += r.ms;
    r = r2.text.trim() && (!r.text.trim() || r2.score > r.score) ? r2 : { ...r, ms: r2.ms };
  }
  return {
    box,
    text: r.text.trim(),
    confidence: r.conf,
    ms: r.ms,
    isTableCell,
    review: r.conf < 0.9,
    source: "ocr",
  };
}

function keepLine(l: LineResult): boolean {
  // Preserve uncertain fields for review instead of silently deleting short numbers and names.
  return Boolean(l.text.trim()) && l.box[3] >= 6;
}

(self as unknown as DedicatedWorkerGlobalScope).onmessage = async (ev: MessageEvent<WorkerIn>) => {
  const msg = ev.data;

  if (msg.type === "init") {
    const cached = await checkCached(msg.baseUrl);
    post({ type: "cache-status", cached });
    return;
  }

  if (msg.type === "run") {
    const { jobId, baseUrl, width, height, mode } = msg;
    latestJobId = jobId;
    const rgba = new Uint8ClampedArray(msg.rgba);

    try {
      if (!width || !height || width * height > LIMITS.renderPixels || rgba.length !== width * height * 4)
        throw new Error("Invalid page dimensions.");
      const model = await getModel(baseUrl, jobId);
      if (latestJobId !== jobId) return;

      const tStart = performance.now();
      const aspect = width / Math.max(1, height);
      const effectiveMode: Exclude<LayoutMode, "auto"> =
        mode !== "auto" ? mode : aspect > 4.2 && height < 220 ? "line" : "notebook";

      post({ type: "status", jobId, text: "Preparing page…", downloadPct: null });
      const lum = suppressRedMarks(rgba, width, height, mode === "notebook");
      const { fl: rawGray } = flatten(lum, width, height);
      if (latestJobId !== jobId) return;

      const results: LineResult[] = [];
      const tableResults: TableResult[] = [];
      const docBlocks: { box: Box; text: string }[] = [];

      if (effectiveMode === "line") {
        post({ type: "status", jobId, text: "Recognizing line…" });
        const line = await recognizeBox(model, rawGray, width, height, [0, 0, width, height], false);
        if (latestJobId !== jobId) return;
        if (line.text) {
          results.push(line);
          docBlocks.push({ box: line.box, text: line.text });
          post({ type: "line", jobId, line });
        }
      } else {
        // 1. Detect bordered tables and erase their gridlines cleanly before recognition
        const { tables: detectedTables, cleanGray } =
          effectiveMode === "notebook"
            ? detectTables(rawGray, width, height)
            : { tables: [], cleanGray: rawGray };

        // 2. Detect non-table text lines
        post({
          type: "status",
          jobId,
          text: detectedTables.length
            ? `Found ${detectedTables.length} ${detectedTables.length === 1 ? "table" : "tables"} · detecting text…`
            : effectiveMode === "notebook"
              ? "Segmenting lines…"
              : "Detecting text…",
        });

        let boxes: Box[];
        try {
          const det = await getDetector(baseUrl, jobId);
          boxes = await detectBoxes(det, rgba, width, height);
        } catch {
          post({
            type: "status",
            jobId,
            text: "Detector unavailable · using page segmentation",
            downloadPct: null,
          });
          boxes = segmentLinesFallback(cleanGray, width, height).filter(
            (b) => !boxInsideTables(b, detectedTables)
          );
        }
        if (latestJobId !== jobId) return;

        if (detectedTables.length) {
          boxes = boxes.filter((b) => !boxInsideTables(b, detectedTables));
        }

        if (effectiveMode === "notebook") {
          if (boxes.length) {
            const split1 = splitTallBoxes(boxes, cleanGray, width, height);
            const rows = splitTallBoxes(
              mergeRows(split1, mode === "notebook" ? 2.2 : 0.8),
              cleanGray,
              width,
              height
            );
            boxes = rows.map(([x, y, w, h]) => {
              const px = Math.round(0.35 * h),
                py = Math.round(0.08 * h);
              const x0 = Math.max(0, x - px),
                y0 = Math.max(0, y - py);
              const x1 = Math.min(width, x + w + px),
                y1 = Math.min(height, y + h + py);
              return [x0, y0, x1 - x0, y1 - y0] as Box;
            });
          } else if (!detectedTables.length) {
            boxes = segmentLinesFallback(cleanGray, width, height);
          }
        }

        // Recognize non-table lines
        for (let i = 0; i < boxes.length; i++) {
          if (latestJobId !== jobId) return;
          post({ type: "status", jobId, text: `Reading text line ${i + 1} of ${boxes.length}…` });
          const line = await recognizeBox(model, cleanGray, width, height, boxes[i], false);
          if (latestJobId !== jobId) return;
          if (keepLine(line)) {
            results.push(line);
            docBlocks.push({ box: line.box, text: line.text });
            post({ type: "line", jobId, line });
          }
        }

        // 3. Recognize each table cell-by-cell (preserving colSpan/rowSpan & multi-line merged cells)
        for (let ti = 0; ti < detectedTables.length; ti++) {
          const tbl = detectedTables[ti];
          const grid: string[][] = Array.from({ length: tbl.rows }, () => Array(tbl.cols).fill(""));
          const cellResults: TableCellResult[] = [];
          const nonEmptyCount = tbl.cells.filter((c) => c.cropBoxes.length > 0).length;
          let doneCells = 0;

          for (const cell of tbl.cells) {
            if (latestJobId !== jobId) return;
            const parts: string[] = [];
            const scores: number[] = [];
            let needsReview = false;
            if (cell.cropBoxes.length > 0) {
              doneCells++;
              post({
                type: "status",
                jobId,
                text: `Reading table ${ti + 1}/${detectedTables.length} · cell ${doneCells}/${nonEmptyCount}…`,
              });
              for (const crop of cell.cropBoxes) {
                if (latestJobId !== jobId) return;
                const line = await recognizeBox(model, cleanGray, width, height, crop, true);
                if (latestJobId !== jobId) return;
                if (keepLine(line)) {
                  parts.push(line.text);
                  scores.push(line.confidence);
                  needsReview ||= Boolean(line.review);
                  results.push(line);
                  post({ type: "line", jobId, line });
                }
              }
            }
            const text = parts.join(" ").trim();
            grid[cell.row][cell.col] = text;
            cellResults.push({
              row: cell.row,
              col: cell.col,
              rowSpan: cell.rowSpan,
              colSpan: cell.colSpan,
              text,
              review: needsReview,
              confidence: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : undefined,
            });
          }

          const markdown = toMarkdownTable(grid);
          const tRes: TableResult = {
            box: tbl.box,
            rows: tbl.rows,
            cols: tbl.cols,
            grid,
            cells: cellResults,
            markdown,
          };
          tableResults.push(tRes);
          docBlocks.push({ box: tbl.box, text: markdown });
          post({ type: "table", jobId, table: tRes });
        }
      }

      if (latestJobId !== jobId) return;
      // Sort final document output in top-to-bottom reading order
      const orderedLines = orderRegions(results);
      const plainText = orderRegions(docBlocks)
        .map((b) => b.text)
        .join("\n\n");

      post({
        type: "done",
        jobId,
        lines: orderedLines,
        tables: tableResults,
        plainText,
        totalMs: performance.now() - tStart,
        cached: await checkCached(baseUrl),
      });
    } catch (err) {
      if (latestJobId !== jobId) return;
      post({
        type: "error",
        jobId,
        message: err instanceof Error ? err.message : "Failed to run on-device OCR.",
      });
    }
  }
};
