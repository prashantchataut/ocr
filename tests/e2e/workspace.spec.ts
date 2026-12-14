import { expect, test } from "@playwright/test";
import { strToU8, zipSync } from "fflate";
const word = (text = "A native Word paragraph.") =>
  Buffer.from(
    zipSync({
      "word/document.xml": strToU8(
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' +
          text +
          "</w:t></w:r></w:p></w:body></w:document>"
      ),
    })
  );
const upload = (buffer: Buffer) => ({
  name: "native.docx",
  mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  buffer,
});
test("empty workspace fits the viewport and supports keyboard access", async ({ page }, info) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "From document to usable text." })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to Workspace" })).toBeFocused();
  await page.screenshot({ path: info.outputPath("workspace-empty.png"), fullPage: true });
});
test("native Word text can be corrected, retained across tabs, and exported", async ({ page }, info) => {
  await page.goto("/");
  await page.getByLabel("Upload Document").setInputFiles(upload(word()));
  await expect(page.getByLabel("Line 1", { exact: true })).toHaveValue("A native Word paragraph.");
  const line = page.getByLabel("Line 1", { exact: true });
  await line.fill(
    "A long editable paragraph नेपाली text wraps across multiple visible lines. ".repeat(5) + "\nLast line."
  );
  const fits = () => line.evaluate((node) => node.scrollHeight <= node.clientHeight + 1);
  await expect.poll(fits).toBe(true);
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: viewport.height });
  await expect.poll(fits).toBe(true);
  await page.setViewportSize(viewport);
  await line.fill("Corrected नेपाली text.");
  await page.getByRole("button", { name: "Benchmarks", exact: true }).click();
  await page.getByRole("button", { name: "Playground", exact: true }).click();
  await expect(page.getByLabel("Line 1", { exact: true })).toHaveValue("Corrected नेपाली text.");
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await expect(page.getByLabel("Edit the export text.", { exact: false })).toHaveValue(
    "Corrected नेपाली text."
  );
  await page.locator("summary").filter({ hasText: "Download" }).click();
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Text / Markdown", exact: true }).click();
  const download = await downloaded;
  expect(download.suggestedFilename()).toBe("native.md");
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  expect(Buffer.concat(chunks).toString()).toContain("Corrected नेपाली text.");
  await page.screenshot({ path: info.outputPath("workspace-result.png"), fullPage: true });
});
test("a bad document reports an error and the next upload recovers", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Upload Document").setInputFiles({
    name: "invalid.docx",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("not a zip"),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByLabel("Upload Document").setInputFiles(upload(word("Recovered")));
  await expect(page.getByLabel("Line 1", { exact: true })).toHaveValue("Recovered");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
test("real WASM OCR completes and a corrected result reaches JSON export", async ({ page }, info) => {
  test.setTimeout(90000);
  const exceptions: string[] = [];
  page.on("pageerror", (error) => exceptions.push(error.message));
  await page.goto("/");
  await page.getByRole("button", { name: "Nepali & English", exact: true }).click();
  await expect(page.getByLabel("Line 1", { exact: true })).toBeVisible({ timeout: 75000 });
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  expect((await page.getByLabel("Line 1", { exact: true }).inputValue()).length).toBeGreaterThan(3);
  await page.getByLabel("Line 1", { exact: true }).fill("Reviewed नेपाली line");
  await page.locator("summary").filter({ hasText: "Download" }).click();
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "JSON with Page Data" }).click();
  const download = await pending;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  const result = JSON.parse(Buffer.concat(chunks).toString());
  expect(result.pages[0].lines[0].text).toBe("Reviewed नेपाली line");
  expect(result.pages[0].plainText).toContain("Reviewed नेपाली line");
  expect(exceptions).toEqual([]);
  await page.screenshot({ path: info.outputPath("workspace-ocr.png"), fullPage: true });
});
test("stopping an OCR job leaves controls available for a new document", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Nepali & English", exact: true }).click();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  await page.getByLabel("Upload Document").setInputFiles(upload(word("After cancellation")));
  await expect(page.getByLabel("Line 1", { exact: true })).toHaveValue("After cancellation");
});
