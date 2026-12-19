import { expect, test } from "@playwright/test";

test("timeline: leaves most of the width to the dates and keeps its colours in high contrast", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/");
  await page.getByTestId("import-data").setInputFiles({
    name: "contracts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("contract,starts,ends\nLease,2026-01-01,2026-03-31\nCleaning,2026-02-01,"),
  });
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  const widget = page.locator('[data-widget-id="timeline-1"]');
  const bar = widget.locator("tbody .tauler-timeline-bar").first();
  await expect(bar).toHaveCSS("background-color", "rgb(59, 111, 216)");
  const width = async (selector: string) =>
    (await widget.locator(selector).first().boundingBox())?.width ?? 0;
  const label = await width(".tauler-timeline-label");
  expect(label / (await width("table"))).toBeCloseTo(0.3, 1);
});
