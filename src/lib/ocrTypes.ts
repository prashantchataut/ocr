import type { Box } from "./detect";
export type LayoutMode = "auto" | "notebook" | "line" | "scene";
export type LineResult = {
  originalText?: string;
  box: Box;
  text: string;
  confidence: number;
  ms: number;
  isTableCell?: boolean;
  review?: boolean;
  source?: "ocr" | "native";
};
export type TableCellResult = {
  originalText?: string;
  review?: boolean;
  confidence?: number;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  text: string;
};
export type TableResult = {
  box: Box;
  rows: number;
  cols: number;
  grid: string[][];
  cells: TableCellResult[];
  markdown: string;
};
export type OcrResult = {
  lines: LineResult[];
  tables: TableResult[];
  plainText: string;
  totalMs: number;
  cached: boolean;
};
export type WorkerIn =
  | { type: "init"; baseUrl: string }
  | {
      type: "run";
      jobId: number;
      baseUrl: string;
      rgba: ArrayBuffer;
      width: number;
      height: number;
      mode: LayoutMode;
    };
export type WorkerOut =
  | { type: "cache-status"; cached: boolean }
  | { type: "status"; jobId: number; text: string; downloadPct?: number | null; cached?: boolean }
  | { type: "line"; jobId: number; line: LineResult }
  | { type: "table"; jobId: number; table: TableResult }
  | ({ type: "done"; jobId: number } & OcrResult)
  | { type: "error"; jobId: number; message: string };
