import { readFile } from "node:fs/promises";
export const normalize = (text) => Array.from(text.normalize("NFC").replace(/\s+/gu, " ").trim());
export function distance(a, b) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(next[j - 1] + 1, previous[j] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = next;
  }
  return previous[b.length];
}
export function score(rows) {
  let errors = 0,
    characters = 0,
    exact = 0;
  for (const row of rows) {
    if (typeof row.reference !== "string" || typeof row.prediction !== "string")
      throw new Error("Every row needs reference and prediction strings.");
    const ref = normalize(row.reference),
      pred = normalize(row.prediction);
    errors += distance(ref, pred);
    characters += ref.length;
    exact += ref.join("") === pred.join("") ? 1 : 0;
  }
  if (!characters || !rows.length) throw new Error("The corpus needs non-empty reference text.");
  return {
    samples: rows.length,
    errors,
    characters,
    microCER: errors / characters,
    exactMatch: exact / rows.length,
    normalization: "NFC + collapsed whitespace",
  };
}
if (
  process.argv[1] &&
  new URL(import.meta.url).pathname
    .replace(/^\/([A-Za-z]:)/, "$1")
    .replaceAll("/", "\\")
    .toLowerCase() === process.argv[1].replaceAll("/", "\\").toLowerCase()
) {
  if (!process.argv[2]) throw new Error("Usage: node scripts/score.mjs predictions.json");
  console.log(JSON.stringify(score(JSON.parse(await readFile(process.argv[2], "utf8"))), null, 2));
}
