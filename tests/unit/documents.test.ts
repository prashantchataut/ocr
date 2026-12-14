import { expect, it, vi } from "vitest";
import { strToU8, zipSync } from "fflate";
vi.mock("pdfjs-dist", () => ({ GlobalWorkerOptions: {} }));
import { parseDocxArchive, validateArchive } from "../../src/lib/document";
import { boundedSize, LIMITS, validateFile } from "../../src/lib/limits";
const xml = (content: string) =>
  strToU8(
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body>' +
      content +
      "</w:body></w:document>"
  );
it("keeps mixed Word text and scans in relationship order", () => {
  const archive = {
    "word/document.xml": xml(
      '<w:p><w:r><w:t>Before</w:t><w:drawing><a:blip r:embed="rId2"/></w:drawing><w:t>After</w:t></w:r></w:p>'
    ),
    "word/_rels/document.xml.rels": strToU8(
      '<Relationships><Relationship Id="rId2" Target="media/image10.png" /></Relationships>'
    ),
    "word/media/image10.png": Uint8Array.of(1, 2),
    "word/media/image1.png": Uint8Array.of(3, 4),
  };
  const result = parseDocxArchive(archive);
  expect(result.blocks.map((b) => b.kind)).toEqual(["text", "image", "text"]);
  expect(result.embeddedImages.map((i) => i.name)).toEqual(["image10.png"]);
  expect(result.lines.map((l) => l.text)).toEqual(["Before", "After"]);
});
it("reports unsupported images instead of silently dropping them", () => {
  const result = parseDocxArchive({
    "word/document.xml": xml('<w:p><a:blip r:embed="rId1"/></w:p>'),
    "word/_rels/document.xml.rels": strToU8(
      '<Relationships><Relationship Id="rId1" Target="media/image1.emf"/></Relationships>'
    ),
    "word/media/image1.emf": Uint8Array.of(1),
  });
  expect(result.warnings[0]).toContain("unsupported");
});
it("rejects malformed Word XML", () =>
  expect(() => parseDocxArchive({ "word/document.xml": strToU8("<broken>") })).toThrow("Invalid XML"));
it("rejects a non-Word ZIP", () => expect(() => parseDocxArchive({})).toThrow("Missing"));
it("bounds extremely wide PDF pages without a minimum-scale loophole", () => {
  const size = boundedSize(22000, 10000);
  expect(size.width).toBeLessThanOrEqual(LIMITS.renderSide);
  expect(size.width * size.height).toBeLessThanOrEqual(LIMITS.renderPixels);
});
it("rejects oversized or empty uploads", () => {
  expect(() => validateFile({ size: 0 })).toThrow("empty");
  expect(() => validateFile({ size: LIMITS.fileBytes + 1 })).toThrow("50 MB");
});
it("validates archive metadata before inflating any entry", () =>
  expect(() => validateArchive(zipSync({ "tiny.txt": strToU8("ok") }))).not.toThrow());
it("rejects excessive archive entries", () =>
  expect(() =>
    validateArchive(
      zipSync(
        Object.fromEntries(
          Array.from({ length: LIMITS.archiveEntries + 1 }, (_, i) => ["f" + i, Uint8Array.of()])
        )
      )
    )
  ).toThrow("import limit"));

it("rejects oversized XML before creating a DOM", () =>
  expect(() => parseDocxArchive({ "word/document.xml": new Uint8Array(LIMITS.xmlBytes + 1) })).toThrow(
    "XML is too large"
  ));
