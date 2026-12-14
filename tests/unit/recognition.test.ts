import { expect, it } from "vitest";
import { makeGroups, scriptDecode, summarizePath } from "../../src/lib/recognition";
it("scores the selected path rather than the raw winning logit", () => {
  const data = Float32Array.from([0, 5, 1]);
  const winner = summarizePath(data, 1, 3, Int32Array.of(1), "ab");
  const corrected = summarizePath(data, 1, 3, Int32Array.of(2), "ab");
  expect(winner.score).toBeGreaterThan(corrected.score);
  expect(winner.score - corrected.score).toBeCloseTo(4);
});
it("collapses repeats and preserves characters separated by blanks", () => {
  const data = Float32Array.from([0, 5, 0, 5, 5, 0, 0, 5]);
  expect(summarizePath(data, 4, 2, Int32Array.of(1, 1, 0, 1), "a").text).toBe("aa");
});
it("decodes supplementary characters by code point", () =>
  expect(summarizePath(Float32Array.of(0, 5), 1, 2, Int32Array.of(1), "𝛼").text).toBe("𝛼"));
it("returns empty text and zero confidence for blank-only input", () =>
  expect(summarizePath(Float32Array.of(5, 0), 1, 2, Int32Array.of(0), "a")).toMatchObject({
    text: "",
    conf: 0,
  }));
it("decodes a simple Latin path", () =>
  expect([...scriptDecode(Float32Array.of(0, 5, 0), 1, 3, makeGroups("ab"))]).toEqual([1]));
