/* Spatial + label-aware structured parser for Nepali Citizenship Certificates
   (नेपाली नागरिकताको प्रमाणपत्र).
   - Auto-detects single or multiple citizenship cards on the same scanned page.
   - Uses (x, y) bounding-box geometry so label/value pairs on the same row
     (e.g. "नाम थर:" and "हरिकृष्ण भण्डारी") match accurately even if reading order flips.
   - Outputs structured fields + clean JSON + formatted official summary. */

import type { LineResult } from "./ocrClient";

export interface CitizenshipCard {
  index: number;
  issuingOffice: string;
  copyNote: string;
  citizenshipNo: string;
  fullName: string;
  sex: string;
  sexEn: string;
  dateOfBirth: string;
  birthDistrict: string;
  birthMunicipality: string;
  birthWard: string;
  permanentDistrict: string;
  permanentMunicipality: string;
  permanentWard: string;
  fatherName: string;
  fatherAddress: string;
  fatherCitizenshipType: string;
  motherName: string;
  motherAddress: string;
  spouseName: string;
  spouseAddress: string;
}

const CITIZENSHIP_TRIGGERS = [
  "नागरिकताको प्रमाणपत्र",
  "नागरिकताको प्रमाण",
  "ना.प्र.नं",
  "ना. प्र. नं",
  "जिल्ला प्रशासन कार्यालय",
  "स्थायी बासस्थान",
];

/** Quick check whether OCR output contains a Nepali Citizenship certificate. */
export function isCitizenshipDocument(lines: LineResult[]): boolean {
  if (lines.length < 4) return false;
  const joined = lines.map((l) => l.text).join("\n");
  let hits = 0;
  for (const kw of CITIZENSHIP_TRIGGERS) {
    if (joined.includes(kw)) hits++;
  }
  return hits >= 2 || joined.includes("नागरिकताको प्रमाणपत्र");
}

function isPlaceholder(s: string): boolean {
  const t = s.replace(/[\s.\-–—_:：/]+/g, "");
  if (!t) return true;
  if (/^[xX×*]+$/.test(t)) return true;
  // Reject lone combining diacritics / matras with no base letter or digit
  if (!/[\u0904-\u0939\u0958-\u0961\u0966-\u096FA-Za-z0-9]/.test(t)) return true;
  return false;
}

function cleanVal(s: string): string {
  const out = s
    .replace(/^[:：.\-–—\s]+/, "")
    .replace(/[:：.\s]+$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return isPlaceholder(out) ? "" : out;
}

function stripAfter(text: string, regex: RegExp): string {
  const m = text.match(regex);
  if (!m || m.index === undefined) return "";
  return cleanVal(text.slice(m.index + m[0].length));
}

function normalizeSex(raw: string): { ne: string; en: string } {
  const t = raw.trim();
  if (/पुरुष|पुरूष|male/i.test(t)) return { ne: "पुरुष", en: "Male" };
  if (/महिला|female/i.test(t)) return { ne: "महिला", en: "Female" };
  if (/अन्य|other/i.test(t)) return { ne: "अन्य", en: "Other" };
  return { ne: cleanVal(t), en: "" };
}

/** Splits OCR lines into separate vertical cards when multiple citizenships are scanned on one page. */
function splitIntoCards(lines: LineResult[]): LineResult[][] {
  const sorted = [...lines].sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  const headerIndices: number[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i].text;
    const isTopHeader =
      /नेपाल\s*सरकार/.test(t) ||
      /गृह\s*मन्त्रालय/.test(t) ||
      /नेपाली\s*नागरिकताको\s*प्रमाण/.test(t);
    if (!isTopHeader) continue;

    if (headerIndices.length === 0) {
      headerIndices.push(i);
    } else {
      const prevIdx = headerIndices[headerIndices.length - 1];
      const prevY = sorted[prevIdx].box[1];
      const curY = sorted[i].box[1];
      // Treat as a new card if vertically separated by >= 140px (or >= 6 lines after previous header)
      if (curY - prevY > 140 || (i - prevIdx >= 6 && curY - prevY > 60)) {
        headerIndices.push(i);
      }
    }
  }

  if (headerIndices.length <= 1) return [sorted];

  const groups: LineResult[][] = [];
  for (let k = 0; k < headerIndices.length; k++) {
    const start = k === 0 ? 0 : headerIndices[k];
    const end = k + 1 < headerIndices.length ? headerIndices[k + 1] : sorted.length;
    const slice = sorted.slice(start, end);
    if (slice.length >= 3) groups.push(slice);
  }
  return groups.length ? groups : [sorted];
}

/** Finds the closest text box sitting to the right of `anchor` on the same horizontal row. */
function findRightValue(anchor: LineResult, cardLines: LineResult[]): string {
  const [ax, ay, aw, ah] = anchor.box;
  const acy = ay + ah / 2;
  const axEnd = ax + aw;

  const candidates = cardLines
    .filter((other) => {
      if (other === anchor) return false;
      const [ox, oy, ow, oh] = other.box;
      if (ow === 0 && oh === 0) return false;
      const ocy = oy + oh / 2;
      const maxH = Math.max(ah, oh, 12);
      const sameRow = Math.abs(ocy - acy) <= maxH * 0.95;
      const toRight = ox >= axEnd - Math.min(20, aw * 0.25) && ox - axEnd <= Math.max(220, ah * 14);
      // Do not steal another field label on the far right (like लिङ्ग: or वडा नं.:)
      const isOtherLabel = /^(लिङ्ग|वडा\s*नं|ना\.\s*प्र|ना\.\s*कि|जन्म\s*स्थान|स्थायी)/.test(other.text.trim());
      return sameRow && toRight && !isOtherLabel;
    })
    .sort((a, b) => a.box[0] - b.box[0]);

  return candidates.length ? cleanVal(candidates[0].text) : "";
}

/** Parses one citizenship card's OCR lines into structured fields. */
function parseSingleCard(cardLines: LineResult[], index: number): CitizenshipCard {
  const card: CitizenshipCard = {
    index,
    issuingOffice: "",
    copyNote: "",
    citizenshipNo: "",
    fullName: "",
    sex: "",
    sexEn: "",
    dateOfBirth: "",
    birthDistrict: "",
    birthMunicipality: "",
    birthWard: "",
    permanentDistrict: "",
    permanentMunicipality: "",
    permanentWard: "",
    fatherName: "",
    fatherAddress: "",
    fatherCitizenshipType: "",
    motherName: "",
    motherAddress: "",
    spouseName: "",
    spouseAddress: "",
  };

  let section: "header" | "birth" | "permanent" | "father" | "mother" | "spouse" = "header";

  for (let i = 0; i < cardLines.length; i++) {
    const line = cardLines[i];
    const t = line.text.trim();
    if (!t) continue;

    // Copy note (प्रतिलिपि)
    if (/प्रतिलिपि|प्रतिफिला/.test(t) && !card.copyNote) {
      const m = t.match(/(दोस्रो|दोसो|तेस्रो|पहिलो)?\s*(प्रतिलिपि|प्रतिफिला)/);
      if (m) card.copyNote = m[1] ? `${m[1]} प्रतिलिपि` : "प्रतिलिपि";
    }

    // Issuing Office (District Administration Office)
    if (/प्रशासन\s*कार्यालय/.test(t) && !card.issuingOffice) {
      const cleaned = t.replace(/^(दोस्रो|दोसो|तेस्रो)?\s*(प्रतिलिपि|प्रतिफिला)\s*/, "").trim();
      card.issuingOffice = cleaned.startsWith("जिल्ला") ? cleaned : `जिल्ला ${cleaned}`;
    }

    // Citizenship Number (ना.प्र.नं.)
    if (!card.citizenshipNo && /ना\.?\s*प्र\.?\s*नं\.?/.test(t)) {
      let val = stripAfter(t, /ना\.?\s*प्र\.?\s*नं\.?\s*[:：\-]?/);
      if (!val) val = findRightValue(line, cardLines);
      if (val && !/^X+$/i.test(val)) card.citizenshipNo = val;
    } else if (!card.citizenshipNo && /[०-९0-9]{2,}[\/\-][०-९0-9]{2,}/.test(t) && i < 10) {
      const m = t.match(/[०-९0-9]{1,}[\/\-][०-९0-9\/\-]{2,}/);
      if (m) card.citizenshipNo = m[0];
    }

    // Sex (लिङ्ग)
    if (!card.sex && /लिङ्ग|लिग/.test(t)) {
      let raw = stripAfter(t, /लि[ङ्गग]+\s*[:：\-]?/);
      if (!raw) raw = findRightValue(line, cardLines);
      if (raw) {
        const norm = normalizeSex(raw);
        card.sex = norm.ne;
        card.sexEn = norm.en;
      }
    }

    // Full Name (नाम थर) — distinguish from Father/Mother/Spouse name
    if (
      !card.fullName &&
      /नाम\s*थर/.test(t) &&
      !/(बाबुको|आमाको|पति|पत्नी|पतिको)/.test(t)
    ) {
      let val = stripAfter(t, /नाम\s*थर\s*[:：\-]?/);
      if (!val) val = findRightValue(line, cardLines);
      // Strip trailing लिङ्ग if merged on same line
      val = cleanVal(val.replace(/लि[ङ्गग]+.*$/, ""));
      if (val) card.fullName = val;
    }

    // Birth Place section
    if (/जन्म\s*स्थान/.test(t)) {
      section = "birth";
      let dist = stripAfter(t, /जिल्ला\s*[:：\-]?/);
      if (!dist) dist = stripAfter(t, /जन्म\s*स्थान\s*[:：\-]?/);
      if (!dist) dist = findRightValue(line, cardLines);
      dist = cleanVal(dist.replace(/वडा\s*नं.*$/, ""));
      if (dist && !card.birthDistrict) card.birthDistrict = dist;
    }

    // Permanent Address section
    if (/स्थायी\s*बासस्थान|स्थायी\s*ठेगाना/.test(t)) {
      section = "permanent";
      let dist = stripAfter(t, /जिल्ला\s*[:：\-]?/);
      if (!dist) dist = findRightValue(line, cardLines);
      dist = cleanVal(dist.replace(/वडा\s*नं.*$/, ""));
      if (dist && !card.permanentDistrict) card.permanentDistrict = dist;
    }

    // Municipality / VDC (न.पा. / गा.वि.स. / उ.म.न.पा. / म.न.पा.)
    if (/(न\.?\s*पा\.?|गा\.?\s*वि\.?\s*स\.?|गा\.?\s*पा\.?|म\.?\s*न\.?\s*पा\.?)/.test(t)) {
      let mun = stripAfter(t, /(?:उ\.?\s*म\.?\s*|म\.?\s*)?(?:न\.?\s*पा\.?|गा\.?\s*वि\.?\s*स\.?|गा\.?\s*पा\.?)\s*[:：\-]?/);
      if (!mun) mun = findRightValue(line, cardLines);
      mun = cleanVal(mun.replace(/वडा\s*नं.*$/, ""));
      if (mun) {
        if (section === "birth" && !card.birthMunicipality) card.birthMunicipality = mun;
        else if (section === "permanent" && !card.permanentMunicipality) card.permanentMunicipality = mun;
      }
    }

    // Ward No. (वडा नं.)
    if (/वडा\s*नं\.?/.test(t)) {
      let ward = stripAfter(t, /वडा\s*नं\.?\s*[:：\-]?/);
      if (!ward) ward = findRightValue(line, cardLines);
      const wm = ward.match(/[०-९0-9]+/);
      if (wm) {
        if (section === "birth" && !card.birthWard) card.birthWard = wm[0];
        else if (section === "permanent" && !card.permanentWard) card.permanentWard = wm[0];
      }
    }

    // Date of Birth (जन्म मिति) — must contain at least one digit so stray marks never match
    if (/जन्म\s*मिति|साल.*महिना|महिना.*गते/.test(t) && !card.dateOfBirth) {
      let dob = /जन्म\s*मिति/.test(t) ? stripAfter(t, /जन्म\s*मिति\s*[:：\-]?/) : cleanVal(t);
      if (!/[०-९0-9]/.test(dob)) dob = findRightValue(line, cardLines);
      if (/[०-९0-9]/.test(dob)) card.dateOfBirth = dob;
    }

    // Father (बाबुको नाम थर)
    if (/बाबुको\s*नाम/.test(t)) {
      section = "father";
      let val = stripAfter(t, /बाबुको\s*नाम\s*(?:थर)?\s*[:：\-]?/);
      if (!val) val = findRightValue(line, cardLines);
      val = cleanVal(val.replace(/ना\.?\s*प्र\.?.*$/, ""));
      if (val && !card.fatherName) card.fatherName = val;
    }

    // Mother (आमाको नाम थर)
    if (/आमाको\s*नाम/.test(t)) {
      section = "mother";
      let val = stripAfter(t, /आमाको\s*नाम\s*(?:थर)?\s*[:：\-]?/);
      if (!val) val = findRightValue(line, cardLines);
      val = cleanVal(val.replace(/ना\.?\s*प्र\.?.*$/, ""));
      if (val && !card.motherName) card.motherName = val;
    }

    // Spouse (पति/पत्नीको नाम थर)
    if (/(पति\s*\/\s*पत्नी|पतिको\s*नाम|पत्नीको\s*नाम)/.test(t)) {
      section = "spouse";
      let val = stripAfter(t, /(?:पति\s*\/\s*पत्नीको|पतिको|पत्नीको)\s*नाम\s*(?:थर)?\s*[:：\-]?/);
      if (!val) val = findRightValue(line, cardLines);
      val = cleanVal(val.replace(/ना\.?\s*प्र\.?.*$/, ""));
      if (val && !card.spouseName) card.spouseName = val;
    }

    // Address under Father/Mother/Spouse
    if (/ठेगाना/.test(t) && (section === "father" || section === "mother" || section === "spouse")) {
      let addr = stripAfter(t, /ठेगाना\s*[:：\-]?/);
      if (!addr) addr = findRightValue(line, cardLines);
      addr = cleanVal(addr.replace(/(ना\.?\s*कि\.?|नागरिकता).*$/, ""));
      if (addr) {
        if (section === "father" && !card.fatherAddress) card.fatherAddress = addr;
        else if (section === "mother" && !card.motherAddress) card.motherAddress = addr;
        else if (section === "spouse" && !card.spouseAddress) card.spouseAddress = addr;
      }
    }

    // Citizenship type (ना.कि.: वंशज / अंगीकृत)
    if (/ना\.?\s*कि\.?/.test(t) && !card.fatherCitizenshipType) {
      const val = stripAfter(t, /ना\.?\s*कि\.?\s*[:：\-]?/);
      if (val && !/^X+$/i.test(val)) card.fatherCitizenshipType = val;
    }
  }

  return card;
}

/** Extracts 1 or more structured Nepali Citizenship cards from OCR lines. */
export function parseCitizenshipCards(lines: LineResult[]): CitizenshipCard[] {
  if (!isCitizenshipDocument(lines)) return [];
  const groups = splitIntoCards(lines);
  return groups.map((g, idx) => parseSingleCard(g, idx + 1));
}

/** Formats parsed citizenship card(s) into a clean Markdown summary. */
export function formatCitizenshipMarkdown(cards: CitizenshipCard[]): string {
  return cards
    .map((c) => {
      const allRows: [string, string][] = [
        ["Issuing Office (कार्यालय)", c.issuingOffice],
        ["Copy / Note", c.copyNote],
        ["Citizenship No. (ना.प्र.नं.)", c.citizenshipNo],
        ["Full Name (नाम थर)", c.fullName],
        ["Sex (लिङ्ग)", c.sexEn ? `${c.sex} (${c.sexEn})` : c.sex],
        ["Date of Birth (जन्म मिति)", c.dateOfBirth],
        [
          "Birth Place (जन्म स्थान)",
          [c.birthDistrict, c.birthMunicipality, c.birthWard ? `वडा नं. ${c.birthWard}` : ""].filter(Boolean).join(", "),
        ],
        [
          "Permanent Address (स्थायी बासस्थान)",
          [c.permanentDistrict, c.permanentMunicipality, c.permanentWard ? `वडा नं. ${c.permanentWard}` : ""]
            .filter(Boolean)
            .join(", "),
        ],
        ["Father's Name (बाबुको नाम थर)", c.fatherName],
        ["Father's Address", c.fatherAddress],
        ["Citizenship Type (ना.कि.)", c.fatherCitizenshipType],
        ["Mother's Name (आमाको नाम थर)", c.motherName],
        ["Mother's Address", c.motherAddress],
        ["Spouse's Name (पति/पत्नीको नाम थर)", c.spouseName],
        ["Spouse's Address", c.spouseAddress],
      ];
      const rows = allRows.filter(([, v]) => Boolean(v));

      const header = cards.length > 1 ? `### Citizenship Card ${c.index}\n\n` : `### Nepali Citizenship Certificate\n\n`;
      const table = ["| Field | Value |", "| --- | --- |", ...rows.map(([k, v]) => `| ${k} | ${v} |`)].join("\n");
      return header + table;
    })
    .join("\n\n");
}
