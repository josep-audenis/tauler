import { expect, test } from "@playwright/test";

const CSV = ["region;revenue", "North;100", "North;50", "South;80", "West;20"].join("\n");

test("report features: slicer, click filter and pages filter the right visuals", async ({
  page,
}) => {
  await page.goto("/playground/");
  await page
    .getByTestId("import-data")
    .setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText(/Imported sales.csv/)).toBeVisible();

  // Build a two-page report on the imported file and open it like a user would.
  // Autosave is debounced: wait for the import to land in storage.
  const stored = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("tauler-studio:document") ?? "null"));
  await expect.poll(async () => Object.keys((await stored())?.datasets ?? {}).length).toBe(1);
  const imported = await stored();
  const sourceId = Object.keys(imported.sources)[0];
  const datasetId = Object.keys(imported.datasets)[0];
  const base = imported.datasets[datasetId];
  const report = {
    ...imported,
    variables: { region: { type: "string", multiple: true } },
    pages: [
      { id: "overview", title: "Overview" },
      { id: "detail", title: "Detail" },
    ],
    datasets: {
      all: base,
      filtered: {
        ...base,
        transforms: [
          { type: "filter", field: "region", operator: "in", value: { $var: "region" } },
        ],
      },
    },
    widgets: {
      pick: {
        type: "slicer",
        title: "Region",
        dataset: "all",
        encoding: { field: { field: "region" } },
        options: { variable: "region", style: "buttons" },
      },
      total: { type: "kpi", dataset: "filtered", encoding: { value: { field: "revenue" } } },
      rows: {
        type: "table",
        dataset: "all",
        interactions: { click: { variable: "region", channel: "region" } },
      },
      later: { type: "text", options: { content: "Second page" } },
    },
    layout: {
      ...imported.layout,
      items: [
        { widgetId: "pick", x: 0, y: 0, w: 4, h: 2, page: "overview" },
        { widgetId: "total", x: 4, y: 0, w: 3, h: 2, page: "overview" },
        { widgetId: "rows", x: 0, y: 2, w: 6, h: 4, page: "overview" },
        { widgetId: "later", x: 0, y: 0, w: 4, h: 2, page: "detail" },
      ],
    },
  };
  expect(sourceId).toBeTruthy();
  await page.getByTestId("open-document").setInputFiles({
    name: "report.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(report)),
  });

  const total = page.locator('[data-widget-id="total"] .tauler-kpi-value');
  await expect(total).toHaveText("250");
  const slicer = page.locator('[data-widget-id="pick"]');

  // Slicer: pick South, then add North (multi-select), then All.
  await slicer.getByRole("button", { name: "South" }).click();
  await expect(total).toHaveText("80");
  await slicer.getByRole("button", { name: "North" }).click();
  await expect(total).toHaveText("230");
  await slicer.getByRole("button", { name: "All" }).click();
  await expect(total).toHaveText("250");

  // Sorting changes only the display order. Row clicks still set the original raw value.
  await page.getByRole("button", { name: "Sort revenue ascending" }).click();
  await expect(page.locator('[data-widget-id="rows"] tbody tr').first()).toContainText("West");
  await page.locator('[data-widget-id="rows"]').getByRole("cell", { name: "West" }).click();
  await expect(total).toHaveText("20");
  await expect(slicer.getByRole("button", { name: "West" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Pages: the second page shows only its own widgets.
  await page.getByRole("tab", { name: "Detail" }).click();
  await expect(page.getByText("Second page")).toBeVisible();
  await expect(page.locator('[data-widget-id="total"]')).toHaveCount(0);

  // Preview (viewer) keeps the page and the selection (West); South adds to it: 20 + 80.
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByText("Second page")).toBeVisible();
  await page.getByRole("tab", { name: "Overview" }).click();
  await page.locator('[data-widget-id="pick"]').getByRole("button", { name: "South" }).click();
  await expect(page.locator('[data-widget-id="total"] .tauler-kpi-value')).toHaveText("100");
});
