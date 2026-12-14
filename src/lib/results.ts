import type { Box } from "./detect";
import { orderRegions } from "./layout";
import { formatCitizenshipMarkdown, parseCitizenshipCards, type CitizenshipCard } from "./citizenship";
import { toMarkdownTable } from "./table";
import type { LineResult, OcrResult, TableResult } from "./ocrTypes";
import type { DocxExtracted } from "./document";
export type PageResult = OcrResult & {
  page: number;
  cards: CitizenshipCard[];
  textOverride?: string;
  cardEdits?: Record<number, Partial<CitizenshipCard>>;
  blockOrder?: ("line" | "table")[];
  rotation?: number;
  mode?: string;
};
export function createPage(result: OcrResult, page: number): PageResult {
  return { ...result, page, cards: parseCitizenshipCards(result.lines) };
}
export function pageMarkdown(page: PageResult): string {
  if (page.textOverride !== undefined) return page.textOverride;
  if (page.blockOrder) {
    let line = 0,
      table = 0;
    return page.blockOrder
      .map((kind) =>
        kind === "line" ? (page.lines[line++]?.text ?? "") : (page.tables[table++]?.markdown ?? "")
      )
      .join("\n\n");
  }
  const regions: { box: Box; text: string }[] = [
    ...page.lines.filter((line) => !line.isTableCell).map((line) => ({ box: line.box, text: line.text })),
    ...page.tables.map((table) => ({ box: table.box, text: table.markdown })),
  ];
  return orderRegions(regions)
    .map((r) => r.text)
    .join("\n\n");
}
export function changeLine(page: PageResult, index: number, text: string): PageResult {
  const lines = page.lines.map((line, i) =>
    i === index ? { ...line, originalText: line.originalText ?? line.text, text, review: false } : line
  );
  return {
    ...page,
    lines,
    cards: parseCitizenshipCards(lines).map((card) => ({ ...card, ...page.cardEdits?.[card.index] })),
    textOverride: undefined,
  };
}
export function changeCell(table: TableResult, row: number, col: number, text: string): TableResult {
  const grid = table.grid.map((cells, r) => cells.map((value, c) => (r === row && c === col ? text : value)));
  return {
    ...table,
    grid,
    cells: table.cells.map((cell) =>
      cell.row === row && cell.col === col
        ? { ...cell, originalText: cell.originalText ?? cell.text, text, review: false }
        : cell
    ),
    markdown: toMarkdownTable(grid),
  };
}
export function documentMarkdown(
  pages: Record<number, PageResult>,
  count: number,
  docx?: DocxExtracted
): string {
  if (docx) {
    let line = 0,
      table = 0;
    const native = pages[0] ?? (!docx.embeddedImages.length ? pages[1] : undefined);
    if (!docx.embeddedImages.length && native?.textOverride !== undefined) return native.textOverride;
    return docx.blocks
      .map((block) => {
        if (block.kind === "text") return native?.lines[line++]?.text ?? block.text;
        if (block.kind === "table") return native?.tables[table++]?.markdown ?? block.table.markdown;
        return pages[block.imageIndex + 1]
          ? pageMarkdown(pages[block.imageIndex + 1])
          : "[Scan " + (block.imageIndex + 1) + " · not processed]";
      })
      .join("\n\n");
  }
  return Array.from(
    { length: count },
    (_, i) => "## Page " + (i + 1) + "\n\n" + (pages[i + 1] ? pageMarkdown(pages[i + 1]) : "[Not processed]")
  ).join("\n\n");
}
export function exportJson(
  pages: Record<number, PageResult>,
  fileName: string,
  docx?: DocxExtracted,
  totalPages = Math.max(1, ...Object.keys(pages).map(Number))
) {
  const unprocessedPages = Array.from({ length: totalPages }, (_, i) => i + 1).filter((page) => !pages[page]);
  let line = 0,
    table = 0;
  const native = pages[0] ?? (docx && !docx.embeddedImages.length ? pages[1] : undefined);
  const blocks = docx?.blocks.map((block) =>
    block.kind === "image"
      ? block
      : block.kind === "text"
        ? { ...block, text: native?.lines[line++]?.text ?? block.text }
        : { ...block, table: native?.tables[table++] ?? block.table }
  );
  return JSON.stringify(
    {
      version: 1,
      fileName,
      totalPages,
      unprocessedPages,
      confidence: "Uncalibrated model score; not measured accuracy",
      documentText: documentMarkdown(pages, totalPages, docx),
      pages: Object.values(pages).map((page) => ({
        ...page,
        kind: page.page === 0 ? "word-native" : "page",
        plainText: pageMarkdown(page),
      })),
      wordBlocks: blocks,
    },
    null,
    2
  );
}

export function cardsMarkdown(page: PageResult) {
  return formatCitizenshipMarkdown(page.cards);
}
export function nativeResult(lines: LineResult[], tables: TableResult[] = []): OcrResult {
  return { lines, tables, plainText: "", totalMs: 0, cached: false };
}
