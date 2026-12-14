import { expect, it } from "vitest";
import { createPage, exportJson, nativeResult } from "../../src/lib/results";
it("exports pending pages and corrected native content explicitly", () => {
  const result = createPage(nativeResult([{ text: "Reviewed", box: [0, 0, 0, 0], confidence: 1, ms: 0 }]), 1);
  const json = JSON.parse(exportJson({ 1: result }, "document.pdf", undefined, 3));
  expect(json.unprocessedPages).toEqual([2, 3]);
  expect(json.totalPages).toBe(3);
  expect(json.documentText).toContain("Reviewed");
  expect(json.documentText).toContain("[Not processed]");
});

it("uses a plain-text override for the complete native Word export", () => {
  const page = {
    ...createPage(nativeResult([{ text: "Original", box: [0, 0, 0, 0], confidence: 1, ms: 0 }]), 1),
    textOverride: "Custom final text",
  };
  const docx = {
    lines: [],
    tables: [],
    embeddedImages: [],
    blocks: [{ kind: "text" as const, text: "Original" }],
    warnings: [],
    plainText: "",
  };
  const json = JSON.parse(exportJson({ 1: page }, "native.docx", docx, 1));
  expect(json.documentText).toBe("Custom final text");
});
