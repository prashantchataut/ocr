import { unzip, unzipSync, strFromU8, type Unzipped } from "fflate";
import * as pdfjsLib from "pdfjs-dist";
import { toMarkdownTable } from "./table";
import { boundedSize, LIMITS, throwIfAborted, validateFile } from "./limits";
import type { LineResult, TableCellResult, TableResult } from "./ocrTypes";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  "pdfjs-dist/build/pdf.worker.min.mjs",
  import.meta.url
).toString();
export interface PdfHandle {
  numPages: number;
  renderPage: (page: number, signal?: AbortSignal) => Promise<HTMLCanvasElement>;
  readText: (page: number, signal?: AbortSignal, textOnly?: boolean) => Promise<LineResult[]>;
  destroy: () => void;
}
export type EmbeddedImage = { name: string; bytes: Uint8Array; mime: string };
export type DocxBlock =
  | { kind: "text"; text: string }
  | { kind: "table"; table: TableResult }
  | { kind: "image"; imageIndex: number };
export type DocxExtracted = {
  lines: LineResult[];
  tables: TableResult[];
  plainText: string;
  embeddedImages: EmbeddedImage[];
  blocks: DocxBlock[];
  warnings: string[];
};

export async function loadPdfDocument(file: File, signal?: AbortSignal): Promise<PdfHandle> {
  validateFile(file);
  throwIfAborted(signal);
  const data = new Uint8Array(await file.arrayBuffer());
  throwIfAborted(signal);
  const task = pdfjsLib.getDocument({ data, isEvalSupported: false, maxImageSize: LIMITS.sourcePixels });
  const abort = () => {
    void task.destroy();
  };
  signal?.addEventListener("abort", abort, { once: true });
  let doc: pdfjsLib.PDFDocumentProxy;
  try {
    doc = await task.promise;
    throwIfAborted(signal);
  } catch (error) {
    await task.destroy();
    throwIfAborted(signal);
    throw error;
  } finally {
    signal?.removeEventListener("abort", abort);
  }
  if (doc.numPages > LIMITS.pages) {
    await doc.destroy();
    throw new Error("This PDF exceeds 300 pages. Split it into smaller documents.");
  }
  return {
    numPages: doc.numPages,
    async renderPage(pageNumber, pageSignal) {
      throwIfAborted(pageSignal);
      const page = await doc.getPage(pageNumber);
      throwIfAborted(pageSignal);
      const base = page.getViewport({ scale: 1 });
      const desired = boundedSize(base.width * 2.2, base.height * 2.2);
      const vp = page.getViewport({
        scale: Math.min(desired.width / base.width, desired.height / base.height),
      });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(vp.width));
      canvas.height = Math.max(1, Math.floor(vp.height));
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Unable to render this PDF page.");
      const render = page.render({ canvasContext: ctx, viewport: vp, background: "white" });
      const cancel = () => render.cancel();
      pageSignal?.addEventListener("abort", cancel, { once: true });
      try {
        await render.promise;
        throwIfAborted(pageSignal);
        return canvas;
      } catch (error) {
        throwIfAborted(pageSignal);
        throw error;
      } finally {
        pageSignal?.removeEventListener("abort", cancel);
        page.cleanup();
      }
    },
    async readText(pageNumber, pageSignal, textOnly = false) {
      throwIfAborted(pageSignal);
      const page = await doc.getPage(pageNumber);
      try {
        if (textOnly) {
          const operators = await page.getOperatorList();
          throwIfAborted(pageSignal);
          const imageOperators = [
            pdfjsLib.OPS.paintImageXObject,
            pdfjsLib.OPS.paintInlineImageXObject,
            pdfjsLib.OPS.paintImageMaskXObject,
            pdfjsLib.OPS.paintImageXObjectRepeat,
            pdfjsLib.OPS.paintInlineImageXObjectGroup,
            pdfjsLib.OPS.paintImageMaskXObjectGroup,
            pdfjsLib.OPS.paintImageMaskXObjectRepeat,
          ];
          if (operators.fnArray.some((op) => imageOperators.includes(op))) return [];
        }
        const content = await page.getTextContent();
        throwIfAborted(pageSignal);
        const lines: LineResult[] = [];
        let text = "",
          lastEnd = 0,
          lastY: number | null = null,
          lastHeight = 0;
        const flush = () => {
          if (text.trim())
            lines.push({ text: text.trim(), confidence: 1, box: [0, 0, 0, 0], ms: 0, source: "native" });
          text = "";
        };
        for (const item of content.items) {
          if (!("str" in item)) continue;
          const x = item.transform[4],
            y = item.transform[5],
            height = Math.abs(item.height);
          if (lastY !== null && Math.abs(lastY - y) > Math.max(height, lastHeight) * 0.5) flush();
          if (text && x - lastEnd > Math.max(height, lastHeight) * 0.1 && !text.endsWith(" ")) text += " ";
          text += item.str;
          lastEnd = x + item.width;
          lastY = y;
          lastHeight = height;
          if (item.hasEOL) flush();
        }
        flush();
        return lines;
      } finally {
        page.cleanup();
      }
    },
    destroy() {
      void doc.destroy().catch(() => {});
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
  return parts
    .join("")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function parseWordTable(tblEl: Element): TableResult | null {
  const trEls = Array.from(tblEl.children).filter((c) => c.localName === "tr");
  if (!trEls.length) return null;
  if (trEls.length > LIMITS.cells) throw new Error("This table has too many rows.");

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
      const vMergeVal = vMergeEl
        ? (vMergeEl.getAttribute("w:val") ?? vMergeEl.getAttribute("val") ?? "")
        : null;
      const vMergeCont = vMergeEl !== null && vMergeVal !== "restart";

      const pEls = Array.from(tc.children).filter((c) => c.localName === "p");
      const text = pEls.map(getParagraphText).filter(Boolean).join(" ").trim();

      rowArr.push({ row: r, col, rowSpan: 1, colSpan, text, vMergeCont });
      col += colSpan;
      if (col * trEls.length > LIMITS.cells)
        throw new Error("This table is too large. Split it before importing.");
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

function parseXml(bytes: Uint8Array | undefined, name: string): XMLDocument {
  if (!bytes) throw new Error("Missing " + name + ". Choose a valid .docx document.");
  if (bytes.byteLength > LIMITS.xmlBytes)
    throw new Error("The Word document XML is too large. Split the document before importing.");
  const doc = new DOMParser().parseFromString(strFromU8(bytes), "application/xml");
  if (doc.getElementsByTagName("parsererror").length)
    throw new Error("Invalid XML in " + name + ". Re-save the document in Word and try again.");
  return doc;
}

/** Validate every directory entry before any archive payload is inflated. */
export function validateArchive(bytes: Uint8Array) {
  let total = 0,
    count = 0;
  unzipSync(bytes, {
    filter(entry) {
      if (/\.(xml|rels)$/i.test(entry.name) && entry.originalSize > LIMITS.xmlBytes)
        throw new Error("The Word document XML is too large. Split the document before importing.");
      total += entry.originalSize;
      count++;
      if (total > LIMITS.archiveBytes || count > LIMITS.archiveEntries)
        throw new Error(
          "This Word document expands beyond the import limit. Split it into smaller documents."
        );
      return false;
    },
  });
}
export function parseDocxArchive(archive: Unzipped): DocxExtracted {
  const lines: LineResult[] = [],
    tables: TableResult[] = [],
    blocks: DocxBlock[] = [];
  const embeddedImages: EmbeddedImage[] = [],
    warnings: string[] = [];
  const addBlock = (block: DocxBlock) => {
    if (blocks.length >= LIMITS.blocks)
      throw new Error("This Word document contains too many content blocks. Split it before importing.");
    blocks.push(block);
  };
  const doc = parseXml(archive["word/document.xml"], "word/document.xml");
  const body = doc.getElementsByTagNameNS("*", "body")[0];
  if (!body) throw new Error("This Word document has no document body.");
  const relationships = new Map<string, string>();
  if (archive["word/_rels/document.xml.rels"]) {
    const rels = parseXml(archive["word/_rels/document.xml.rels"], "document relationships");
    for (const rel of Array.from(rels.getElementsByTagNameNS("*", "Relationship"))) {
      if (rel.getAttribute("TargetMode") === "External") continue;
      const path = new URL(rel.getAttribute("Target") ?? "", "https://docx.invalid/word/document.xml");
      if (path.origin === "https://docx.invalid" && path.pathname.startsWith("/word/media/"))
        relationships.set(rel.getAttribute("Id") ?? "", decodeURIComponent(path.pathname.slice(1)));
    }
  }
  const imageIndices = new Map<string, number>();
  const addImage = (relId: string) => {
    const path = relationships.get(relId),
      bytes = path ? archive[path] : undefined;
    if (!path || !bytes) {
      warnings.push("An embedded image could not be read.");
      return;
    }
    const ext = path.split(".").pop()?.toLowerCase() ?? "";
    const mime = (
      {
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        webp: "image/webp",
        bmp: "image/bmp",
        gif: "image/gif",
      } as Record<string, string>
    )[ext];
    if (!mime) {
      warnings.push("An embedded " + ext.toUpperCase() + " image is unsupported. Convert it to PNG or JPEG.");
      return;
    }
    let index = imageIndices.get(path);
    if (index === undefined) {
      index = embeddedImages.length;
      imageIndices.set(path, index);
      embeddedImages.push({ name: path.split("/").pop()!, bytes, mime });
    }
    addBlock({ kind: "image", imageIndex: index });
  };
  const addParagraph = (paragraph: Element) => {
    let text = "";
    const flush = () => {
      if (text.trim()) {
        const clean = text.trim();
        lines.push({ box: [0, 0, 0, 0], text: clean, confidence: 1, ms: 0, source: "native" });
        addBlock({ kind: "text", text: clean });
      }
      text = "";
    };
    const walk = (el: Element) => {
      if (el.localName === "t") text += el.textContent ?? "";
      else if (el.localName === "tab") text += "\t";
      else if (el.localName === "br" || el.localName === "cr") text += "\n";
      else if (el.localName === "blip" || el.localName === "imagedata") {
        flush();
        addImage(el.getAttribute("r:embed") ?? el.getAttribute("r:id") ?? "");
      } else for (const child of Array.from(el.children)) walk(child);
    };
    walk(paragraph);
    flush();
  };
  const walkBody = (el: Element) => {
    if (el.localName === "p") addParagraph(el);
    else if (el.localName === "tbl") {
      const table = parseWordTable(el);
      if (table) {
        tables.push(table);
        addBlock({ kind: "table", table });
      }
      for (const image of Array.from(el.getElementsByTagNameNS("*", "blip")))
        addImage(image.getAttribute("r:embed") ?? "");
    } else for (const child of Array.from(el.children)) walkBody(child);
  };
  walkBody(body);
  if (Object.keys(archive).some((p) => /^word\/(header|footer)\d+\.xml$/.test(p)))
    warnings.push("Headers and footers are not included in Word extraction.");
  return {
    lines,
    tables,
    blocks,
    embeddedImages,
    warnings: [...new Set(warnings)],
    plainText: blocks
      .map((b) =>
        b.kind === "text" ? b.text : b.kind === "table" ? b.table.markdown : "[Embedded scan · OCR pending]"
      )
      .join("\n\n"),
  };
}
export async function loadDocxDocument(file: File, signal?: AbortSignal): Promise<DocxExtracted> {
  validateFile(file);
  throwIfAborted(signal);
  const bytes = new Uint8Array(await file.arrayBuffer());
  throwIfAborted(signal);
  validateArchive(bytes);
  const archive = await new Promise<Unzipped>((resolve, reject) => {
    const abort = () => {
      terminate();
      reject(signal?.reason ?? new DOMException("Cancelled", "AbortError"));
    };
    const terminate = unzip(bytes, (error, result) => {
      signal?.removeEventListener("abort", abort);
      if (error) reject(error);
      else resolve(result);
    });
    signal?.addEventListener("abort", abort, { once: true });
  });
  throwIfAborted(signal);
  return parseDocxArchive(archive);
}
export function decodeImage(source: Blob, signal?: AbortSignal): Promise<HTMLImageElement> {
  throwIfAborted(signal);
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(source),
      img = new Image();
    const cleanup = () => {
      URL.revokeObjectURL(url);
      signal?.removeEventListener("abort", abort);
      img.onload = img.onerror = null;
    };
    const abort = () => {
      cleanup();
      img.src = "";
      reject(signal?.reason ?? new DOMException("Cancelled", "AbortError"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    img.onload = () => {
      cleanup();
      if (img.naturalWidth * img.naturalHeight > LIMITS.sourcePixels)
        reject(new Error("This image exceeds 50 megapixels. Resize it before importing."));
      else resolve(img);
    };
    img.onerror = () => {
      cleanup();
      reject(new Error("This image could not be decoded. Choose a PNG or JPEG copy."));
    };
    img.src = url;
  });
}
