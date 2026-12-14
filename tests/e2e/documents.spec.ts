import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { zipSync, strToU8 } from "fflate";
const docStart =
  '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><w:body>';
const wordFile = (xml: string, rest = {}) => ({
  name: "mixed.docx",
  mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  buffer: Buffer.from(
    zipSync({ "word/document.xml": strToU8(docStart + xml + "</w:body></w:document>"), ...rest })
  ),
});
function pdfFile() {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 5 0 R 7 0 R] /Count 3 >>",
  ];
  for (let page = 0; page < 3; page++) {
    const contentId = 4 + page * 2;
    const text = "BT /F1 20 Tf 50 700 Td (Document page " + (page + 1) + ") Tj ET";
    objects.push(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 9 0 R >> >> /Contents " +
        contentId +
        " 0 R >>",
      "<< /Length " + Buffer.byteLength(text) + " >>\nstream\n" + text + "\nendstream"
    );
  }
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += i + 1 + " 0 obj\n" + object + "\nendobj\n";
  });
  const start = Buffer.byteLength(pdf);
  pdf +=
    "xref\n0 " +
    (objects.length + 1) +
    "\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((offset) => String(offset).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer\n<< /Root 1 0 R /Size " +
    (objects.length + 1) +
    " >>\nstartxref\n" +
    start +
    "\n%%EOF";
  return { name: "three-pages.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf) };
}
test("mixed Word extraction keeps scan order and native corrections", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto("/");
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 150;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 900, 150);
    ctx.fillStyle = "black";
    ctx.font = "32px Arial";
    ctx.fillText("A scanned sentence.", 40, 75);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Upload Document").setInputFiles(
    wordFile(
      '<w:p><w:r><w:t>Before scan.</w:t><w:drawing><a:blip r:embed="rId1"/></w:drawing><w:t>After scan.</w:t></w:r></w:p>',
      {
        "word/_rels/document.xml.rels": strToU8(
          '<Relationships><Relationship Id="rId1" Target="media/image10.png"/></Relationships>'
        ),
        "word/media/image10.png": Buffer.from(data, "base64"),
      }
    )
  );
  await expect(page.getByLabel("Line 1", { exact: true })).toBeVisible({ timeout: 60000 });
  const scanText = await page.getByLabel("Line 1", { exact: true }).inputValue();
  expect(scanText.length).toBeGreaterThan(3);
  await page.getByRole("button", { name: "Full Document", exact: true }).click();
  const text = await page.getByLabel("Full Document Text").inputValue();
  expect(text).toContain("Before scan.");
  expect(text).toContain("After scan.");
  expect(text).toContain(scanText);
  expect(text.indexOf("Before scan.")).toBeLessThan(text.indexOf(scanText));
  expect(text.indexOf(scanText)).toBeLessThan(text.indexOf("After scan."));
  expect(text).not.toContain("not processed");
  await page.getByRole("button", { name: "Review Native Content", exact: true }).click();
  await page.getByLabel("Line 1", { exact: true }).fill("Corrected before scan.");
  await page.getByRole("button", { name: "Full Document", exact: true }).click();
  expect(await page.getByLabel("Full Document Text").inputValue()).toContain("Corrected before scan.");
  await page.getByLabel("Page", { exact: true }).selectOption("1");
  await expect(page.getByLabel("Line 1", { exact: true })).toBeVisible();
});
test("PDF batches preserve completed edits, stop, and resume", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto("/");
  await page.getByLabel("Upload Document").setInputFiles(pdfFile());
  await expect(page.getByLabel("Line 1", { exact: true })).toBeVisible({ timeout: 60000 });
  await page.getByLabel("Layout", { exact: true }).selectOption("scene");
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0, { timeout: 60000 });
  await page.getByLabel("Line 1", { exact: true }).fill("Reviewed page one");
  await page.getByRole("button", { name: "Process Remaining", exact: true }).click();
  await expect(page.getByLabel("Layout", { exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Full Document", exact: true }).click();
  expect(await page.getByLabel("Full Document Text").inputValue()).toContain("Reviewed page one");
  await page.getByRole("button", { name: "Process Remaining", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0, { timeout: 60000 });
  const all = await page.getByLabel("Full Document Text").inputValue();
  expect(all).not.toContain("[Not processed]");
  expect(all.indexOf("Reviewed page one")).toBeLessThan(all.indexOf("## Page 2"));
  await page.getByLabel("Page", { exact: true }).selectOption("1");
  await expect(page.getByLabel("Line 1", { exact: true })).toHaveValue("Reviewed page one");
  await page.getByRole("button", { name: "Extract PDF Text", exact: true }).click();
  await expect(page.getByLabel("Line 1", { exact: true })).toHaveValue("Document page 1");
});
test("light and dark workspaces meet automated accessibility checks", async ({ page }, info) => {
  await page.goto("/");
  const light = await new AxeBuilder({ page }).analyze();
  expect(light.violations).toEqual([]);
  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  const dark = await new AxeBuilder({ page }).analyze();
  expect(dark.violations).toEqual([]);
  await page.screenshot({ path: info.outputPath("workspace-dark.png"), fullPage: true });
  for (const width of [320, 360, 768, 900, 1024]) {
    await page.setViewportSize({ width, height: 780 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});
