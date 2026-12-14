import { describe, expect, it } from "vitest";
import { formatCitizenshipMarkdown, parseCitizenshipCards } from "../../src/lib/citizenship";
import type { LineResult } from "../../src/lib/ocrTypes";
const line = (text: string, x: number, y: number): LineResult => ({
  text,
  box: [x, y, 250, 20],
  confidence: 0.99,
  ms: 1,
});
const card = (name = "सीता शर्मा", sex = "Female", x = 10, y = 10) => [
  line("नेपाली नागरिकताको प्रमाणपत्र", x, y),
  line("जिल्ला प्रशासन कार्यालय काठमाडौं", x, y + 30),
  line("नाम थर: " + name, x, y + 90),
  line("लिङ्ग: " + sex, x, y + 120),
];
describe("citizenship fields", () => {
  it.each([
    ["Female", "Female"],
    ["female", "Female"],
    ["MALE", "Male"],
    ["महिला", "Female"],
    ["पुरुष", "Male"],
    ["अन्य", "Other"],
  ])("normalizes %s without substring collisions", (input, expected) =>
    expect(parseCitizenshipCards(card("सीता", input))[0].sexEn).toBe(expected)
  );
  it("does not invent a sex for an unknown value", () =>
    expect(parseCitizenshipCards(card("सीता", "Unknown"))[0].sexEn).toBe(""));
  it("separates side-by-side cards", () => {
    const result = parseCitizenshipCards([...card(), ...card("राम शर्मा", "Male", 400)]);
    expect(result.map((c) => c.fullName)).toEqual(["सीता शर्मा", "राम शर्मा"]);
  });
  it("separates vertically stacked cards", () =>
    expect(
      parseCitizenshipCards([...card(), ...card("राम", "Male", 10, 300)]).map((c) => c.fullName)
    ).toEqual(["सीता शर्मा", "राम"]));
  it("is independent of scan scale", () => {
    const scaled = [...card(), ...card("राम", "Male", 400)].map((l) => ({
      ...l,
      box: l.box.map((n) => n * 0.5) as LineResult["box"],
    }));
    expect(parseCitizenshipCards(scaled)).toHaveLength(2);
  });
  it("does not split a single card's three headers", () =>
    expect(
      parseCitizenshipCards([
        line("नेपाल सरकार", 10, 0),
        line("गृह मन्त्रालय", 10, 100),
        ...card("सीता", "Female", 10, 200),
      ])
    ).toHaveLength(1));
  it("escapes pipes in field exports", () => {
    const result = parseCitizenshipCards(card("A | B"));
    expect(formatCitizenshipMarkdown(result)).toContain("A \\| B");
  });
});
