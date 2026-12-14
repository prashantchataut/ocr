/* Client-side PDF and Word (.docx) loader for the Glyph OCR Playground.
   Lazy-loaded only when the user uploads a .pdf or .docx so initial bundle stays minimal.
   - PDF: renders each page at crisp resolution via pdfjs-dist (local bundled worker).
   - DOCX: extracts native paragraphs, native tables (with colSpan/rowSpan), and any
     embedded scanned images from word/media/* for on-device OCR. */

import { unzipSync, strFromU8 } from "fflate";
import * as pdfjsLib from "pdfjs-dist";
import { toMarkdownTable } from "./table";
import type { LineResult, TableCellResult, TableResult } from "./ocrClient";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

export interface PdfHandle {
  numPages: number;
  renderPage: (pageNumber: number) => Promise<HTMLCanvasElement>;
  destroy: () => void;
}

export interface DocxExtracted {
  lines: LineResult[];
  tables: TableResult[];
  plainText: string;
  embeddedImages: { name: string; img: HTMLImageElement }[];
}

/** Opens a PDF file in-browser and returns a page-rendering handle. */
export async function loadPdfDocument(file: File): Promise<PdfHandle> {
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data }).promise;

  return {
    numPages: doc.numPages,
    async renderPage(pageNumber: number): Promise<HTMLCanvasElement> {
      const page = await doc.getPage(pageNumber);
      const baseVp = page.getViewport({ scale: 1 });
      const targetMax = 1600;
      const scale = Math.min(2.2, targetMax / Math.max(1, baseVp.width, baseVp.height));
      const vp = page.getViewport({ scale: Math.max(1.2, scale) });

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      page.cleanup();
      return canvas;
    },
    destroy() {
      doc.destroy().catch(() => {});
    },
  };
}

function getParagraphText(pEl: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    const tag = el.localName;
    if (tag === "t") {
      parts.push(el.textContent ?? "");
    } else if (tag === "tab") {
      parts.push("\t");
    } else if (tag === "br" || tag === "cr") {
      parts.push("\n");
    } else {
      for (let i = 0; i < el.childNodes.length; i++) walk(el.childNodes[i]);
    }
  };
  walk(pEl);
  return parts.join("").replace(/[ \t]+/g, " ").trim();
}

function parseWordTable(tblEl: Element): TableResult | null {
  const trEls = Array.from(tblEl.children).filter((c) => c.localName === "tr");
  if (!trEls.length) return null;

  type RawCell = {
    row: number;
    col: number;
    rowSpan: number;
    colSpan: number;
    text: string;
    vMergeCont: boolean;
  };

  const rowsData: RawCell[][] = [];
  let maxCols = 0;

  for (let r = 0; r < trEls.length; r++) {
    const tcEls = Array.from(trEls[r].children).filter((c) => c.localName === "tc");
    const rowArr: RawCell[] = [];
    let col = 0;

    for (const tc of tcEls) {
      const tcPr = Array.from(tc.children).find((c) => c.localName === "tcPr");
      const gridSpanEl = tcPr ? Array.from(tcPr.children).find((c) => c.localName === "gridSpan") : null;
      const vMergeEl = tcPr ? Array.from(tcPr.children).find((c) => c.localName === "vMerge") : null;

      const spanAttr = gridSpanEl?.getAttribute("w:val") ?? gridSpanEl?.getAttribute("val");
      const colSpan = Math.max(1, spanAttr ? parseInt(spanAttr, 10) || 1 : 1);
      const vMergeVal = vMergeEl ? (vMergeEl.getAttribute("w:val") ?? vMergeEl.getAttribute("val") ?? "") : null;
      const vMergeCont = vMergeEl !== null && vMergeVal !== "restart";

      const pEls = Array.from(tc.children).filter((c) => c.localName === "p");
      const text = pEls.map(getParagraphText).filter(Boolean).join(" ").trim();

      rowArr.push({ row: r, col, rowSpan: 1, colSpan, text, vMergeCont });
      col += colSpan;
    }
    if (col > maxCols) maxCols = col;
    rowsData.push(rowArr);
  }

  if (maxCols === 0) return null;
  const nRows = rowsData.length;
  const grid: string[][] = Array.from({ length: nRows }, () => Array(maxCols).fill(""));
  const cells: TableCellResult[] = [];
  const activeTopByCol: (TableCellResult | null)[] = Array(maxCols).fill(null);

  for (let r = 0; r < nRows; r++) {
    for (const rc of rowsData[r]) {
      if (rc.vMergeCont && activeTopByCol[rc.col]) {
        activeTopByCol[rc.col]!.rowSpan += 1;
        if (rc.text) {
          activeTopByCol[rc.col]!.text = [activeTopByCol[rc.col]!.text, rc.text].filter(Boolean).join(" ");
          grid[activeTopByCol[rc.col]!.row][rc.col] = activeTopByCol[rc.col]!.text;
        }
      } else {
        const cellObj: TableCellResult = {
          row: r,
          col: rc.col,
          rowSpan: 1,
          colSpan: rc.colSpan,
          text: rc.text,
        };
        cells.push(cellObj);
        grid[r][rc.col] = rc.text;
        for (let cc = rc.col; cc < Math.min(maxCols, rc.col + rc.colSpan); cc++) {
          activeTopByCol[cc] = cellObj;
        }
      }
    }
  }

  return {
    box: [0, 0, 0, 0],
    rows: nRows,
    cols: maxCols,
    grid,
    cells,
    markdown: toMarkdownTable(grid),
  };
}

function decodeImageBytes(bytes: Uint8Array, mime: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy], { type: mime });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/** Extracts native text, tables, and embedded scan images from a .docx file. */
export async function loadDocxDocument(file: File): Promise<DocxExtracted> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const archive = unzipSync(bytes);

  const lines: LineResult[] = [];
  const tables: TableResult[] = [];
  const blocks: string[] = [];

  const docXmlBytes = archive["word/document.xml"];
  if (docXmlBytes) {
    const xmlStr = strFromU8(docXmlBytes);
    const doc = new DOMParser().parseFromString(xmlStr, "application/xml");
    const body = doc.getElementsByTagNameNS("*", "body")[0];
    if (body) {
      for (let i = 0; i < body.children.length; i++) {
        const child = body.children[i];
        if (child.localName === "p") {
          const text = getParagraphText(child);
          if (text) {
            lines.push({ box: [0, 0, 0, 0], text, confidence: 1, ms: 0 });
            blocks.push(text);
          }
        } else if (child.localName === "tbl") {
          const tbl = parseWordTable(child);
          if (tbl) {
            tables.push(tbl);
            blocks.push(tbl.markdown);
          }
        }
      }
    }
  }

  // Extract any embedded images (e.g., scanned pages pasted inside a .docx)
  const mediaEntries = Object.keys(archive)
    .filter((k) => /^word\/media\/.+\.(png|jpe?g|webp|bmp|gif)$/i.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const embeddedImages: { name: string; img: HTMLImageElement }[] = [];
  for (const key of mediaEntries) {
    const ext = key.split(".").pop()?.toLowerCase() ?? "png";
    const mime =
      ext === "jpg" || ext === "jpeg"
        ? "image/jpeg"
        : ext === "webp"
          ? "image/webp"
          : ext === "gif"
            ? "image/gif"
            : ext === "bmp"
              ? "image/bmp"
              : "image/png";
    const img = await decodeImageBytes(archive[key], mime);
    if (img && img.naturalWidth >= 40 && img.naturalHeight >= 24) {
      embeddedImages.push({ name: key.split("/").pop() || key, img });
    }
  }

  return {
    lines,
    tables,
    plainText: blocks.join("\n\n"),
    embeddedImages,
  };
}
