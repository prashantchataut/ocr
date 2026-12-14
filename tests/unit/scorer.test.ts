import { expect, it } from "vitest";
// @ts-expect-error The standalone Node CLI deliberately has no browser dependency.
import { score } from "../../scripts/score.mjs";
it("reports micro CER with code-point normalization", () =>
  expect(
    score([
      { reference: "नेपाल", prediction: "नेपाल" },
      { reference: "cat", prediction: "cut" },
    ])
  ).toMatchObject({ samples: 2, errors: 1, characters: 8, microCER: 0.125, exactMatch: 0.5 }));
it("normalizes whitespace and NFC consistently", () =>
  expect(score([{ reference: "é  cat", prediction: "e\u0301\ncat" }]).microCER).toBe(0));
it("does not cap insertion-heavy CER at 100%", () =>
  expect(score([{ reference: "a", prediction: "aaaa" }]).microCER).toBe(3));
