import { expect, it } from "vitest";
import { changeLine, createPage, documentMarkdown, nativeResult, pageMarkdown } from "../../src/lib/results";
import { parseCitizenshipCards } from "../../src/lib/citizenship";
it("preserves native paragraph/table interleaving", () => {
  const result = {
    ...createPage(
      nativeResult(
        [
          { text: "First", box: [0, 0, 0, 0], confidence: 1, ms: 0 },
          { text: "Last", box: [0, 0, 0, 0], confidence: 1, ms: 0 },
        ],
        [{ box: [0, 0, 0, 0], rows: 1, cols: 1, grid: [["Cell"]], cells: [], markdown: "Table" }]
      ),
      1
    ),
    blockOrder: ["line", "table", "line"] as ("line" | "table")[],
  };
  expect(pageMarkdown(result)).toBe("First\n\nTable\n\nLast");
});
it("retains manual identity overrides after line edits", () => {
  const lines = [
    "नेपाली नागरिकताको प्रमाणपत्र",
    "जिल्ला प्रशासन कार्यालय काठमाडौं",
    "नाम थर: सीता",
    "लिङ्ग: महिला",
  ].map((text, i) => ({
    text,
    box: [0, i * 30, 250, 20] as [number, number, number, number],
    confidence: 1,
    ms: 0,
  }));
  const result = {
    ...createPage(nativeResult(lines), 1),
    cards: parseCitizenshipCards(lines),
    cardEdits: { 1: { fullName: "Reviewed name" } },
  };
  expect(changeLine(result, 3, "लिङ्ग: Female").cards[0].fullName).toBe("Reviewed name");
});
it("carries corrected native Word content into the combined export", () => {
  const native = createPage(nativeResult([{ text: "Updated", box: [0, 0, 0, 0], confidence: 1, ms: 0 }]), 0);
  const docx = {
    lines: [],
    tables: [],
    embeddedImages: [{ name: "scan", bytes: Uint8Array.of(1), mime: "image/png" }],
    blocks: [
      { kind: "text" as const, text: "Original" },
      { kind: "image" as const, imageIndex: 0 },
    ],
    warnings: [],
    plainText: "",
  };
  expect(documentMarkdown({ 0: native }, 1, docx)).toBe("Updated\n\n[Scan 1 · not processed]");
});
