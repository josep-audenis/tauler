import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";

// Semicolon CSV with comma decimals, as exported by Catalan/Spanish-locale spreadsheets.
const CSV = [
  "month;region;revenue",
  "2026-01-01;North;100,5",
  "2026-02-01;North;150",
  "2026-03-01;North;175",
  "2026-01-01;South;80",
  "2026-02-01;South;95",
  "2026-03-01;South;120",
].join("\n");

async function storedDocument(page: Page) {
  // Autosave is debounced; poll until the expected state lands.
  return page.evaluate(() => JSON.parse(localStorage.getItem("tauler-studio:document") ?? "null"));
}

test("browser-only workflow: import CSV, build, rearrange, undo, export, reload, reopen", async ({
  page,
}) => {
  await page.goto("/");
  const status = page.locator(".tauler-statusbar [role=status], .tauler-statusbar").first();

  // Import a CSV file: source + dataset are created in one step.
  await page
    .getByTestId("import-data")
    .setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("Imported sales.csv: 6 rows, 3 fields")).toBeVisible();

  // Add a line chart: fields are auto-bound (time on x, the measure on y).
  await page.getByRole("button", { name: "Line chart", exact: true }).click();
  const chart = page.locator('[data-widget-id="line-chart-1"]');
  await expect(chart.locator("svg")).toBeVisible();
  await expect(page.getByLabel("X-axis")).toHaveValue("month");
  await expect(page.getByLabel("Y-axis")).toHaveValue("revenue");

  // Split by region through the Legend field well.
  await page.getByLabel("Legend (optional)").selectOption("region");
  await expect(chart.getByText("South")).toBeVisible();

  // Add a KPI card: comma decimals were parsed as numbers (100.5 + 150 + … = 720.5).
  await page.getByRole("button", { name: "KPI card", exact: true }).click();
  const kpi = page.locator('[data-widget-id="kpi-1"]');
  await expect(kpi.locator(".tauler-kpi-value")).toHaveText(/720[.,]5/);

  // Format pane: currency format on the KPI value.
  await page.getByRole("tab", { name: "Format" }).click();
  const inspector = page.getByRole("complementary", { name: "Inspector" });
  await inspector.locator("summary", { hasText: "Callout value" }).click();
  await inspector.locator("summary", { hasText: "Number format" }).first().click();
  await inspector.getByLabel("Style", { exact: true }).first().selectOption("currency");
  await inspector.getByLabel("Currency", { exact: true }).first().fill("EUR");
  await inspector.getByLabel("Currency", { exact: true }).first().press("Enter");
  await expect(kpi.locator(".tauler-kpi-value")).toHaveText(/€/);

  // Keyboard move, then undo restores the position (one command per key press).
  await kpi.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(
      async () =>
        (await storedDocument(page))?.layout.items.find(
          (i: { widgetId: string }) => i.widgetId === "kpi-1",
        )?.x,
    )
    .toBe(1);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect
    .poll(
      async () =>
        (await storedDocument(page))?.layout.items.find(
          (i: { widgetId: string }) => i.widgetId === "kpi-1",
        )?.x,
    )
    .toBe(0);

  // Drag the KPI next to the chart (6 of 12 columns to the right).
  const box = await kpi.boundingBox();
  const chartBox = await chart.boundingBox();
  if (!box || !chartBox) throw new Error("no layout boxes");
  await page.mouse.move(box.x + 20, box.y + 20);
  await page.mouse.down();
  await page.mouse.move(chartBox.x + chartBox.width + 30, chartBox.y + 20, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () =>
      (await storedDocument(page))?.layout.items.find(
        (i: { widgetId: string }) => i.widgetId === "kpi-1",
      ),
    )
    .toMatchObject({ x: 6, y: 0 });

  // Export the document.
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const download = await downloadPromise;
  const exported = JSON.parse(await readFile(await download.path(), "utf8"));
  expect(exported.widgets["kpi-1"].options.value.format).toEqual({
    style: "currency",
    currency: "EUR",
  });
  expect(exported.widgets["line-chart-1"].encoding.series).toEqual({ field: "region" });

  // Reload: autosaved document and IndexedDB file come back; the chart renders again.
  await page.reload();
  await expect(page.locator('[data-widget-id="line-chart-1"] svg')).toBeVisible();
  await expect(page.locator('[data-widget-id="kpi-1"] .tauler-kpi-value')).toHaveText(/€/);

  // New, then reopen the exported file: nothing lost.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "New" }).click();
  await expect(page.locator(".tauler-widget")).toHaveCount(0);
  await page.getByTestId("open-document").setInputFiles(await download.path());
  await expect(page.locator(".tauler-widget")).toHaveCount(2);
  await expect
    .poll(() => storedDocument(page).then((d) => d && Object.keys(d.widgets).sort()))
    .toEqual(["kpi-1", "line-chart-1"]);
  await expect(status).toContainText(/Opened|warnings/);
});

test("invalid imports are rejected with a structured message and change nothing", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByTestId("open-document").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schemaVersion: 99, id: "x", metadata: { title: "x" } })),
  });
  await expect(page.getByText(/Cannot open bad.json: \/schemaVersion/)).toBeVisible();
  await expect(page.getByText("Untitled dashboard").first()).toBeVisible();
});
