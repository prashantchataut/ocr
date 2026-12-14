import { describe, expect, it } from "vitest";
import { detectTables, toMarkdownTable } from "../../src/lib/table";
function grid(xs: number[], ys: number[], skip: [number, number][] = []) {
  const W = 600,
    H = 400,
    pixels = new Float32Array(W * H).fill(250);
  for (const y of ys) for (let x = xs[0]; x <= xs.at(-1)!; x++) pixels[y * W + x] = 20;
  xs.forEach((x, col) => {
    for (let row = 0; row < ys.length - 1; row++) {
      if (skip.some(([c, r]) => c === col && r === row)) continue;
      for (let y = ys[row]; y <= ys[row + 1]; y++) pixels[y * W + x] = 20;
    }
  });
  return detectTables(pixels, W, H);
}
describe("bordered table layouts", () => {
  it("detects a regular grid", () =>
    expect(grid([30, 250, 520], [30, 140, 250]).tables[0]).toMatchObject({ rows: 2, cols: 2 }));
  it("preserves a merged header instead of dropping the whole table", () => {
    const table = grid([30, 250, 520], [30, 140, 250], [[1, 0]]).tables[0];
    expect(table).toMatchObject({ rows: 2, cols: 2 });
    expect(table.cells[0]).toMatchObject({ colSpan: 2, rowSpan: 1 });
  });
  it("detects one row", () =>
    expect(grid([30, 250, 520], [30, 140]).tables[0]).toMatchObject({ rows: 1, cols: 2 }));
  it("detects one column", () =>
    expect(grid([30, 520], [30, 140, 250]).tables[0]).toMatchObject({ rows: 2, cols: 1 }));
  it("does not turn a single frame into a table", () =>
    expect(grid([30, 520], [30, 250]).tables).toEqual([]));
  it("does not detect notebook rules without vertical boundaries", () =>
    expect(
      grid(
        [30, 250, 520],
        [30, 140, 250],
        [
          [0, 0],
          [0, 1],
          [1, 0],
          [1, 1],
          [2, 0],
          [2, 1],
        ]
      ).tables
    ).toEqual([]));
  it("escapes Markdown cell separators", () =>
    expect(toMarkdownTable([["A|B", "C\nD"]])).toContain("A\\|B | C D"));
});
