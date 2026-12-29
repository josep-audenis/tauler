import { expect, test } from "@playwright/test";

test("timeline: leaves most of the width to the dates and keeps its colours in high contrast", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/playground/");
  await page.getByTestId("import-data").setInputFiles({
    name: "contracts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("contract,starts,ends\nLease,2026-01-01,2026-03-31\nCleaning,2026-02-01,"),
  });
  await expect(page.getByText(/Imported contracts.csv/)).toBeVisible();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  const widget = page.locator('[data-widget-id="timeline-1"]');
  const bar = widget.locator("tbody .tauler-timeline-bar").first();
  await expect(bar).toHaveCSS("background-color", "rgb(191, 69, 42)");
  const width = async (selector: string) =>
    (await widget.locator(selector).first().boundingBox())?.width ?? 0;
  const label = await width(".tauler-timeline-label");
  expect(label / (await width("table"))).toBeCloseTo(0.3, 1);
});

test("timeline: moves through thousands of rows from the keyboard, under its axis", async ({
  page,
}) => {
  // The entrance animation would still be moving the axis while it is measured.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const rows = Array.from({ length: 5000 }, (_, i) => `Contract ${i},2026-01-01,2026-12-31`);
  await page.goto("/playground/");
  await page.getByTestId("import-data").setInputFiles({
    name: "contracts.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`contract,starts,ends\n${rows.join("\n")}`),
  });
  await expect(page.getByText(/Imported contracts.csv/)).toBeVisible();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Timeline", exact: true }).click();
  const grid = page.getByRole("grid");
  const focused = grid.locator("tr:focus th");
  await grid.getByRole("row", { name: /^Contract 0 / }).focus();
  // The cells stay in view, not the row group around them.
  const header = grid.locator("thead th").last();
  const axis = await header.boundingBox();

  /** The focused row is whole: between the axis and the end of the list. */
  const expectInView = async () => {
    const list = await page.locator(".tauler-timeline .tauler-table-wrap").boundingBox();
    const row = await grid.locator("tr:focus").boundingBox();
    if (!list || !row || !axis) throw new Error("nothing focused");
    expect(row.y).toBeGreaterThanOrEqual(axis.y + axis.height - 1);
    expect(row.y + row.height).toBeLessThanOrEqual(list.y + list.height + 1);
    expect(await header.boundingBox()).toEqual(axis);
  };
  // Rows grow after they were measured, and the key comes before anything can observe it.
  await grid.evaluate((el) => {
    el.style.fontSize = "18px";
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }),
    );
  });
  await expect(focused).toHaveText("Contract 4999");
  await expectInView();
  for (let i = 0; i < 20; i++) await page.keyboard.press("ArrowUp");
  await expect(focused).toHaveText("Contract 4979");
  await expectInView();
  await page.keyboard.press("PageDown");
  await expect(focused).not.toHaveText("Contract 4979");
  await expectInView();
  await page.keyboard.press("Home");
  await expect(focused).toHaveText("Contract 0");
  await expectInView();

  // The wheel does not lose the focus.
  await grid.hover();
  await page.mouse.wheel(0, 50_000);
  await expect(grid.getByRole("row", { name: /^Contract 0 / })).not.toBeInViewport();
  await page.keyboard.press("ArrowDown");
  await expect(focused).toHaveText("Contract 1");
  await expectInView();
});
