import { expect, test } from "@playwright/test";
test("single-thread WASM works without cross-origin isolation", async ({ page }) => {
  test.setTimeout(90000);
  await page.route("http://127.0.0.1:4173/", async (route) => {
    const response = await route.fetch();
    const headers = response.headers();
    delete headers["cross-origin-opener-policy"];
    delete headers["cross-origin-embedder-policy"];
    await route.fulfill({ response, headers });
  });
  await page.goto("/");
  expect(await page.evaluate(() => crossOriginIsolated)).toBe(false);
  await page.getByRole("button", { name: "Nepali & English", exact: true }).click();
  await expect(page.getByLabel("Line 1", { exact: true })).toBeVisible({ timeout: 60000 });
  await expect(page.getByRole("alert")).toHaveCount(0);
});
test("a corrupt model download fails clearly and a retry recovers", async ({ page }) => {
  test.setTimeout(90000);
  await page.route("**/models/charset.json", (route) =>
    route.fulfill({ status: 200, body: "{}", contentType: "application/json" })
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Nepali & English", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("download was interrupted", { timeout: 30000 });
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  await page.unroute("**/models/charset.json");
  await page.getByRole("button", { name: "Re-run Page", exact: true }).click();
  await expect(page.getByLabel("Line 1", { exact: true })).toBeVisible({ timeout: 60000 });
});
