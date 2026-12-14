import { expect, it } from "vitest";
import { splitWideBox } from "../../src/lib/detect";
it("splits long lines at word gaps with complete, nonoverlapping coverage", () => {
  const width = 1000,
    height = 40,
    gray = new Float32Array(width * height).fill(250);
  for (let word = 0; word < 10; word++)
    for (let y = 10; y < 30; y++)
      for (let x = word * 100 + 10; x < word * 100 + 80; x++) gray[y * width + x] = 20;
  const boxes = splitWideBox(gray, width, height, [0, 0, width, height], 10);
  expect(boxes.length).toBeGreaterThan(1);
  expect(boxes.reduce((n, b) => n + b[2], 0)).toBe(width);
  expect(boxes.every((b) => b[2] <= 400)).toBe(true);
  boxes.slice(1).forEach((box) => {
    for (let y = 0; y < height; y++) expect(gray[y * width + box[0]]).toBe(250);
  });
});
it("keeps an unsplittable continuous formula intact", () =>
  expect(splitWideBox(new Float32Array(1000 * 40), 1000, 40, [0, 0, 1000, 40], 10)).toHaveLength(1));
