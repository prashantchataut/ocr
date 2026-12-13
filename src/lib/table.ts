/* Pure typed-array bordered-table detector and gridline eraser.
   Finds rectangular grid tables via horizontal/vertical run-length projection,
   erases gridlines from the working grayscale buffer, and extracts tight ink crops
   per cell so single-character cells are never dropped by the text detector. */

import type { Box } from "./detect";

export interface TableCellBox {
  row: number;
  col: number;
  cellBox: Box;
  cropBox: Box | null; // null if cell is empty
}

export interface DetectedTable {
  box: Box; // [x0, y0, w, h]
  rows: number;
  cols: number;
  rowYs: number[];
  colXs: number[];
  cells: TableCellBox[];
}

interface Segment {
  pos: number; // y for horizontal, x for vertical
  start: number;
  end: number;
}

/** Clusters adjacent 1D coordinates within `tol` pixels into their mean position. */
function clusterPositions(vals: number[], tol = 6): number[] {
  if (!vals.length) return [];
  const sorted = [...vals].sort((a, b) => a - b);
  const out: number[] = [];
  let sum = sorted[0], cnt = 1, last = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] - last <= tol) {
      sum += sorted[i];
      cnt++;
      last = sorted[i];
    } else {
      out.push(Math.round(sum / cnt));
      sum = sorted[i];
      cnt = 1;
      last = sorted[i];
    }
  }
  out.push(Math.round(sum / cnt));
  return out;
}

/** Detects long horizontal dark line segments (tolerating tiny 3px anti-aliasing gaps). */
function findHorizontalLines(dark: Uint8Array, W: number, H: number, minLen: number): Segment[] {
  const segs: Segment[] = [];
  for (let y = 0; y < H; y++) {
    const off = y * W;
    let x = 0;
    while (x < W) {
      while (x < W && !dark[off + x]) x++;
      if (x >= W) break;
      const start = x;
      let gap = 0;
      let lastDark = x;
      while (x < W) {
        if (dark[off + x]) {
          lastDark = x;
          gap = 0;
        } else {
          gap++;
          if (gap > 3) break;
        }
        x++;
      }
      if (lastDark - start + 1 >= minLen) {
        segs.push({ pos: y, start, end: lastDark });
      }
    }
  }
  return segs;
}

/** Detects vertical dark lines that genuinely bridge from `y0` to `y1` inside [x0..x1]. */
function findVerticalLinesInBand(
  dark: Uint8Array,
  W: number,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  requireEndpoints = false
): number[] {
  const bandH = y1 - y0 + 1;
  if (bandH < 16) return [];
  const minRun = Math.max(14, Math.floor(bandH * (requireEndpoints ? 0.8 : 0.65)));
  const xs: number[] = [];
  for (let x = x0; x <= x1; x++) {
    let bestRun = 0;
    let bestStart = y1;
    let bestEnd = y0;
    let cur = 0;
    let curStart = y0;
    let gap = 0;
    let lastDarkY = y0;
    for (let y = y0; y <= y1; y++) {
      if (dark[y * W + x]) {
        if (cur === 0) curStart = y;
        cur++;
        lastDarkY = y;
        gap = 0;
        if (cur > bestRun) {
          bestRun = cur;
          bestStart = curStart;
          bestEnd = lastDarkY;
        }
      } else {
        gap++;
        if (gap > 3) {
          cur = 0;
        }
      }
    }
    if (bestRun >= minRun) {
      if (!requireEndpoints || (bestStart <= y0 + 6 && bestEnd >= y1 - 6)) {
        xs.push(x);
      }
    }
  }
  return clusterPositions(xs, 6);
}

/** Groups horizontal segments into contiguous table bands based on X-overlap and vertical connectivity. */
export function detectTables(gray: Float32Array, W: number, H: number): {
  tables: DetectedTable[];
  cleanGray: Float32Array;
} {
  const cleanGray = new Float32Array(gray);
  const dark = new Uint8Array(W * H);
  // Flattened paper is ~250; dark ink / gridlines are < 175
  for (let i = 0; i < W * H; i++) dark[i] = gray[i] < 175 ? 1 : 0;

  const minHLine = Math.max(80, Math.floor(W * 0.22));
  const hRaw = findHorizontalLines(dark, W, H, minHLine);
  if (hRaw.length < 3) return { tables: [], cleanGray };

  // Merge vertically adjacent or collinear horizontal segments (thick 2-4px borders or slightly broken lines)
  const hMerged: Segment[] = [];
  const sortedH = [...hRaw].sort((a, b) => a.pos - b.pos || a.start - b.start);
  const maxCollinearGap = Math.max(24, Math.floor(W * 0.08));
  for (const s of sortedH) {
    let merged = false;
    for (let k = hMerged.length - 1; k >= 0; k--) {
      const prev = hMerged[k];
      if (s.pos - prev.pos > 5) break;
      const overlap = Math.min(s.end, prev.end) - Math.max(s.start, prev.start);
      if (overlap >= -maxCollinearGap) {
        prev.start = Math.min(prev.start, s.start);
        prev.end = Math.max(prev.end, s.end);
        prev.pos = Math.round((prev.pos + s.pos) / 2);
        merged = true;
        break;
      }
    }
    if (!merged) hMerged.push({ ...s });
  }

  // Keep only substantial horizontal lines (>= 28% width) after collinear merging
  const hLines = hMerged
    .filter((s) => s.end - s.start + 1 >= Math.max(100, Math.floor(W * 0.28)))
    .sort((a, b) => a.pos - b.pos);
  if (hLines.length < 3) return { tables: [], cleanGray };

  // Group horizontal lines that share similar X-span AND are bridged end-to-end by vertical border lines
  const used = new Uint8Array(hLines.length);
  const tables: DetectedTable[] = [];

  for (let i = 0; i < hLines.length; i++) {
    if (used[i]) continue;
    const groupIdx: number[] = [i];
    let gx0 = hLines[i].start;
    let gx1 = hLines[i].end;

    for (let j = i + 1; j < hLines.length; j++) {
      if (used[j]) continue;
      const cand = hLines[j];
      const last = hLines[groupIdx[groupIdx.length - 1]];
      const overlap = Math.min(gx1, cand.end) - Math.max(gx0, cand.start);
      const minSpan = Math.min(gx1 - gx0, cand.end - cand.start);
      const dy = cand.pos - last.pos;
      if (overlap < 0.7 * minSpan || dy < 12 || dy > H * 0.25) continue;

      // Verify vertical gridlines bridge directly from `last.pos` to `cand.pos`
      const vBetween = findVerticalLinesInBand(
        dark,
        W,
        Math.max(0, Math.min(gx0, cand.start) - 4),
        Math.min(W - 1, Math.max(gx1, cand.end) + 4),
        last.pos,
        cand.pos,
        true
      );
      if (vBetween.length >= 3) {
        groupIdx.push(j);
        gx0 = Math.min(gx0, cand.start);
        gx1 = Math.max(gx1, cand.end);
      }
    }

    if (groupIdx.length < 3) continue; // Need at least 2 rows (3 horizontal borders)

    const rowYs = clusterPositions(
      groupIdx.map((idx) => hLines[idx].pos),
      6
    );
    const y0 = rowYs[0];
    const y1 = rowYs[rowYs.length - 1];
    const colXs = findVerticalLinesInBand(dark, W, Math.max(0, gx0 - 5), Math.min(W - 1, gx1 + 5), y0, y1, false);
    if (colXs.length < 3) continue; // Need at least 2 columns (3 vertical borders)

    // Only mark lines as used once the table is confirmed valid
    for (const idx of groupIdx) used[idx] = 1;

    // Erase horizontal & vertical gridlines from cleanGray inside this table (paper = 250)
    const padErase = 3;
    for (const ry of rowYs) {
      for (let yy = Math.max(0, ry - padErase); yy <= Math.min(H - 1, ry + padErase); yy++) {
        for (let xx = Math.max(0, colXs[0] - padErase); xx <= Math.min(W - 1, colXs[colXs.length - 1] + padErase); xx++) {
          cleanGray[yy * W + xx] = 250;
        }
      }
    }
    for (const cx of colXs) {
      for (let yy = Math.max(0, y0 - padErase); yy <= Math.min(H - 1, y1 + padErase); yy++) {
        for (let xx = Math.max(0, cx - padErase); xx <= Math.min(W - 1, cx + padErase); xx++) {
          cleanGray[yy * W + xx] = 250;
        }
      }
    }

    // Build cell crops tightly around ink inside each cell
    const cells: TableCellBox[] = [];
    for (let r = 0; r < rowYs.length - 1; r++) {
      for (let c = 0; c < colXs.length - 1; c++) {
        const cx0 = colXs[c] + 3;
        const cy0 = rowYs[r] + 3;
        const cx1 = colXs[c + 1] - 3;
        const cy1 = rowYs[r + 1] - 3;
        const cw = cx1 - cx0;
        const ch = cy1 - cy0;
        const cellBox: Box = [colXs[c], rowYs[r], colXs[c + 1] - colXs[c], rowYs[r + 1] - rowYs[r]];

        if (cw < 6 || ch < 8) {
          cells.push({ row: r, col: c, cellBox, cropBox: null });
          continue;
        }

        let ix0 = cx1, iy0 = cy1, ix1 = cx0, iy1 = cy0;
        let inkCount = 0;
        for (let yy = cy0; yy <= cy1; yy++) {
          const off = yy * W;
          for (let xx = cx0; xx <= cx1; xx++) {
            if (cleanGray[off + xx] < 195) {
              inkCount++;
              if (xx < ix0) ix0 = xx;
              if (xx > ix1) ix1 = xx;
              if (yy < iy0) iy0 = yy;
              if (yy > iy1) iy1 = yy;
            }
          }
        }

        if (inkCount < 8 || ix1 < ix0 || iy1 < iy0) {
          cells.push({ row: r, col: c, cellBox, cropBox: null });
        } else {
          // Generous horizontal padding so single-character cells have clean margins around Devanagari matras
          const inkH = Math.max(10, iy1 - iy0 + 1);
          const px = Math.round(inkH * 0.45);
          const py = Math.round(inkH * 0.25);
          const bx0 = Math.max(cx0 - 1, ix0 - px);
          const by0 = Math.max(cy0 - 1, iy0 - py);
          const bx1 = Math.min(cx1 + 1, ix1 + px);
          const by1 = Math.min(cy1 + 1, iy1 + py);
          cells.push({
            row: r,
            col: c,
            cellBox,
            cropBox: [bx0, by0, Math.max(6, bx1 - bx0 + 1), Math.max(8, by1 - by0 + 1)],
          });
        }
      }
    }

    tables.push({
      box: [colXs[0], y0, colXs[colXs.length - 1] - colXs[0], y1 - y0],
      rows: rowYs.length - 1,
      cols: colXs.length - 1,
      rowYs,
      colXs,
      cells,
    });
  }

  return { tables, cleanGray };
}

/** Checks if a text bounding box overlaps significantly with any detected table. */
export function boxInsideTables(box: Box, tables: DetectedTable[]): boolean {
  const [x, y, w, h] = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  for (const t of tables) {
    const [tx, ty, tw, th] = t.box;
    if (cx >= tx - 4 && cx <= tx + tw + 4 && cy >= ty - 4 && cy <= ty + th + 4) {
      return true;
    }
  }
  return false;
}

/** Formats a 2D string grid into a clean GitHub-Flavored Markdown table. */
export function toMarkdownTable(grid: string[][]): string {
  if (!grid.length) return "";
  const cols = Math.max(...grid.map((r) => r.length));
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ").trim();
  const norm = grid.map((r) => Array.from({ length: cols }, (_, i) => esc(r[i] ?? "")));
  const header = `| ${norm[0].join(" | ")} |`;
  const sep = `| ${Array(cols).fill("---").join(" | ")} |`;
  const body = norm.slice(1).map((r) => `| ${r.join(" | ")} |`);
  return [header, sep, ...body].join("\n");
}
