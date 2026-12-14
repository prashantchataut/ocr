import { expect, it } from "vitest";
import { orderRegions } from "../../src/lib/layout";
import {
  changeCell,
  changeLine,
  createPage,
  documentMarkdown,
  nativeResult,
  pageMarkdown,
} from "../../src/lib/results";
import type { Box } from "../../src/lib/detect";
it("reads full columns before the next column", () => {
  const regions = [
    [10, 20, 100, 20],
    [250, 20, 100, 20],
    [10, 70, 100, 20],
    [250, 70, 100, 20],
  ].map((box, id) => ({ box: box as Box, id }));
  expect(orderRegions(regions).map((r) => r.id)).toEqual([0, 2, 1, 3]);
});
it("retains normal single-column order", () =>
  expect(
    orderRegions([
      { box: [10, 100, 200, 20] as Box, id: 2 },
      { box: [10, 20, 200, 20] as Box, id: 1 },
    ]).map((r) => r.id)
  ).toEqual([1, 2]));
it("line edits update the exported document", () => {
  const page = createPage(nativeResult([{ text: "wrong", box: [0, 0, 100, 20], confidence: 0.5, ms: 0 }]), 1);
  const corrected = changeLine(page, 0, "correct");
  expect(pageMarkdown(corrected)).toBe("correct");
  expect(documentMarkdown({ 1: corrected }, 2)).toContain("[Not processed]");
});
it("table edits update both structured data and Markdown", () => {
  const table = {
    box: [0, 0, 100, 100] as Box,
    rows: 1,
    cols: 1,
    grid: [["wrong"]],
    cells: [{ row: 0, col: 0, rowSpan: 1, colSpan: 1, text: "wrong" }],
    markdown: "",
  };
  const corrected = changeCell(table, 0, 0, "right");
  expect(corrected.cells[0].text).toBe("right");
  expect(corrected.markdown).toContain("right");
});
it("keeps manual text overrides in exports", () => {
  const page = { ...createPage(nativeResult([]), 1), textOverride: "Custom text" };
  expect(pageMarkdown(page)).toBe("Custom text");
});
