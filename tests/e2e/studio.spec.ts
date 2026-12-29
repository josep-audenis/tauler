import { readFile, writeFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";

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
  await page.goto("/playground/");
  const status = page.locator(".tauler-statusbar [role=status], .tauler-statusbar").first();

  // Import a CSV file: source + dataset are created in one step.
  await page
    .getByTestId("import-data")
    .setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("Imported sales.csv: 6 rows, 3 fields")).toBeVisible();

  // Add a line chart: fields are auto-bound (time on x, the measure on y).
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Line chart", exact: true }).click();
  const chart = page.locator('[data-widget-id="line-chart-1"]');
  await expect(chart.locator("svg")).toBeVisible();
  await page.getByRole("tab", { name: "Visual", exact: true }).click();
  await expect(page.getByLabel("X-axis", { exact: true })).toHaveValue("month");
  await expect(page.getByLabel("Y-axis", { exact: true })).toHaveValue("revenue");

  // The repeated timestamps suggest a series. It can still be cleared or changed.
  await expect(page.getByLabel("Legend (optional)")).toHaveValue("region");
  await page.getByLabel("Legend (optional)").selectOption("");
  await page.getByLabel("Legend (optional)").selectOption("region");
  await expect(chart.getByText("South")).toBeVisible();

  // Add a KPI card: comma decimals were parsed as numbers (100.5 + 150 + … = 720.5).
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "KPI card", exact: true }).click();
  const kpi = page.locator('[data-widget-id="kpi-1"]');
  await expect(kpi.locator(".tauler-kpi-value")).toHaveText(/720[.,]5/);

  // Format pane: currency format on the KPI value.
  await page.getByRole("button", { name: "Settings panel" }).click();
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

test("ribbon formats the clicked visual, keeps typed values and focus", async ({ page }) => {
  await page.goto("/playground/");
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Text box", exact: true }).click();
  await page.getByRole("button", { name: "Text box", exact: true }).click();
  await page.getByRole("tab", { name: "Home" }).click();
  const first = page.locator('[data-widget-id="text-1"]');
  const second = page.locator('[data-widget-id="text-2"]');
  const title = page.getByRole("group", { name: "Title", exact: true });

  // Typed for the second visual; clicking the first one commits it there.
  await title.getByLabel("Size", { exact: true }).fill("28");
  await first.click();
  await expect(second.locator(".tauler-widget-title")).toHaveCSS("font-size", "28px");
  await expect(title.getByLabel("Size", { exact: true })).toHaveValue("");
  await title.getByRole("button", { name: "Align title center" }).click();
  await expect(first.locator(".tauler-widget-title")).toHaveCSS("text-align", "center");

  // Ctrl+Z works straight after a delete, from the ribbon or the keyboard.
  await page
    .getByRole("group", { name: "Visual", exact: true })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(first).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(first).toBeVisible();
  await first.click();
  await page.keyboard.press("Delete");
  await expect(first).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(first).toBeVisible();

  // Preview hides the ribbon and keeps its open tab.
  await page.getByRole("tab", { name: "Design" }).click();
  await page.getByRole("button", { name: "Preview" }).click();
  await expect(page.getByRole("tablist", { name: "Ribbon" })).toBeHidden();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Design" })).toHaveAttribute("aria-selected", "true");
});

test("visuals are dropped from the gallery, changed on their tab, and themes repaint them", async ({
  page,
}) => {
  await page.goto("/playground/?demo");
  await page.getByRole("button", { name: "Edit dashboard" }).click();
  await page.getByRole("tab", { name: "Insert" }).click();
  const gallery = page.locator(".tauler-ribbon-popup");
  const editor = page.locator(".tauler-editor");

  // The gallery covers the canvas, and leaves it while something is dragged out of it.
  await page.getByRole("button", { name: "All visuals" }).click();
  await gallery.getByRole("button", { name: "Pie / doughnut" }).hover();
  await page.mouse.down();
  const box = await page.locator(".tauler-canvas").boundingBox();
  if (!box) throw new Error("no canvas");
  await page.mouse.move(box.x + box.width * 0.6, box.y + 220, { steps: 4 });
  await expect(gallery).toHaveCSS("opacity", "0");
  await page.mouse.move(box.x + box.width * 0.7, box.y + 230, { steps: 4 });
  await page.mouse.up();
  await expect(gallery).toHaveCount(0);
  await expect(page.locator(".tauler-widget")).toHaveCount(7);
  const added = page.locator('[data-widget-id="pie-chart-1"]');
  await expect(added.locator("svg").first()).toBeVisible();

  // Escape closes the gallery only: the visual stays selected.
  await page.getByRole("tab", { name: "Visual", exact: true }).click();
  const type = page.getByRole("group", { name: "Type" }).getByRole("button").first();
  await type.click();
  await page.keyboard.press("Escape");
  await expect(gallery).toHaveCount(0);
  await type.click();
  await gallery.getByRole("button", { name: "Bar chart" }).click();
  await expect(page.getByLabel("Y-axis", { exact: true })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill("Dropped");
  await page.getByLabel("Title", { exact: true }).press("Enter");
  await expect(added.locator(".tauler-widget-title")).toHaveText("Dropped");

  await page.getByRole("tab", { name: "Design" }).click();
  await page.getByRole("button", { name: "Night theme" }).click();
  await expect(editor).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(editor).toHaveAttribute("data-theme", "light");
});

test("invalid imports are rejected with a structured message and change nothing", async ({
  page,
}) => {
  await page.goto("/playground/");
  await page.getByTestId("open-document").setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schemaVersion: 99, id: "x", metadata: { title: "x" } })),
  });
  await expect(page.getByText(/Cannot open bad.json: \/schemaVersion/)).toBeVisible();
  await expect(page.getByText("Untitled dashboard").first()).toBeVisible();
});

test("quick start, mobile panels, preview and local persistence work together", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/playground/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("Gateway").click();
  const gateway = page.getByRole("dialog", { name: "Gateway" });
  await expect(gateway).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(gateway).toBeHidden();
  await button("Use sample").click();
  await expect(page.getByText("Imported samples.json: 9 tables")).toBeVisible();
  await button("Add Line to page").click();
  const visual = page.locator('[data-widget-id="line-chart-1"] svg');
  await expect(visual).toBeVisible();
  await button("Settings panel").click();
  await expect(page.getByLabel("Y-axis", { exact: true })).toHaveValue("revenue");
  await page.getByLabel("Legend (optional)").selectOption("region");
  // Panels float here: one at a time, and out of the way of the data they open.
  await button("Data panel").click();
  await expect(button("Settings panel")).toHaveAttribute("aria-pressed", "false");
  await page.locator(".tauler-list-main").first().click();
  await expect(button("Data panel")).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("region", { name: "Dataset sales" })).toBeVisible();
  await button("Close").click();
  await button("Preview").click();
  await expect(page.getByText("South")).toBeVisible();
  await expect(button("Settings panel")).toBeHidden();
  await button("Edit").click();
  await expect(visual).toBeVisible();
  await button("Undo").click();
  await button("Redo").click();
  await page.reload();
  await expect(visual).toBeVisible();
  await expect(page.getByText("South")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("studio preserves custom themes and lets users dismiss import errors", async ({ page }) => {
  await page.goto("/playground/");
  await page.getByRole("tab", { name: "Design" }).click();
  await page.getByLabel("Mode", { exact: true }).selectOption("dark");
  await expect(page.locator(".tauler-editor")).toHaveAttribute("data-theme", "dark");
  await expect.poll(async () => (await storedDocument(page))?.theme.mode).toBe("dark");
  await page.reload();
  await expect(page.locator(".tauler-editor")).toHaveAttribute("data-theme", "dark");
  await page.getByTestId("import-data").setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });
  await expect(page.getByText(/Could not read broken.json/)).toBeVisible();
  await page.getByRole("button", { name: "Dismiss message" }).click();
  await expect(page.getByText(/Could not read broken.json/)).toBeHidden();
  expect((await storedDocument(page)).datasets).toEqual({});
});

/** Drag files from outside the browser over the canvas. Through CDP, so the events are trusted. */
async function dragFiles(page: Page, ...paths: string[]) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: "dragEnter" | "dragOver" | "drop") =>
    cdp.send("Input.dispatchDragEvent", {
      type,
      x: 700,
      y: 450,
      data: { items: [], files: paths, dragOperationsMask: 1 },
    });
  await send("dragEnter");
  await send("dragOver");
  return () => send("drop");
}

test("a CSV dropped on the window is imported in one undo step", async ({ page }, testInfo) => {
  await page.goto("/playground/");
  const path = testInfo.outputPath("sales.csv");
  await writeFile(path, CSV);
  const overlay = page.locator(".studio-drop");

  const drop = await dragFiles(page, path);
  await expect(overlay).toHaveText("Drop a CSV or JSON file to import it");
  // Leaving the window (no related target) puts Studio back; CDP cannot move a drag outside it.
  await overlay.dispatchEvent("dragleave");
  await expect(overlay).toHaveCount(0);

  await drop();
  await expect(overlay).toHaveCount(0);
  await expect(page.getByText("Imported sales.csv: 6 rows, 3 fields")).toBeVisible();
  await expect
    .poll(async () => Object.keys((await storedDocument(page))?.datasets ?? {}).length)
    .toBe(1);

  const undo = page.getByRole("button", { name: "Undo" });
  await undo.click();
  await expect.poll(() => storedDocument(page)).toMatchObject({ sources: {}, datasets: {} });
  await expect(undo).toBeDisabled();
});

test("files Studio cannot import are refused without leaving the page", async ({
  page,
}, testInfo) => {
  await page.goto("/playground/");
  const [text, csv] = [testInfo.outputPath("notes.txt"), testInfo.outputPath("sales.csv")];
  await writeFile(text, "notes");
  await writeFile(csv, CSV);
  // The browser opens a dropped file in place of the page unless the drop's default is prevented.
  await page.evaluate(() =>
    window.addEventListener("drop", (e) => {
      document.body.dataset.prevented = String(e.defaultPrevented);
    }),
  );

  await (await dragFiles(page, text))();
  await expect(page.getByText("Cannot import notes.txt. Drop a CSV or JSON file.")).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-prevented", "true");
  await (await dragFiles(page, csv, text))();
  await expect(page.getByText("Drop one file at a time.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo" })).toBeDisabled();
});

test("dragging a visual onto the canvas still places it", async ({ page }) => {
  await page.goto("/playground/");
  await page
    .getByTestId("import-data")
    .setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("Imported sales.csv: 6 rows, 3 fields")).toBeVisible();

  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Line chart", exact: true }).hover();
  await page.mouse.down();
  await page.mouse.move(700, 440, { steps: 4 });
  await page.mouse.move(700, 450);
  await expect(page.locator(".studio-drop")).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('[data-widget-id="line-chart-1"] svg')).toBeVisible();
  await expect(page.getByText("Imported sales.csv: 6 rows, 3 fields")).toBeVisible();
});

test("a document with a UUID, weekly rows and field labels opens and builds a labelled chart", async ({
  page,
}) => {
  const id = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
  await page.goto("/playground/");
  await page
    .getByTestId("import-data")
    .setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("Imported sales.csv: 6 rows, 3 fields")).toBeVisible();
  await expect.poll(() => storedDocument(page)).toHaveProperty("datasets.sales");
  const doc = await storedDocument(page);
  doc.id = id;
  doc.datasets.sales.transforms = [
    { type: "calculate", as: "week", expression: "date_trunc('week', month)" },
    {
      type: "aggregate",
      groupBy: ["week"],
      measures: [{ field: "revenue", operation: "sum", as: "rev_eur" }],
    },
  ];
  doc.datasets.sales.fieldInfo = { rev_eur: { label: "Net sales" } };
  await page.getByTestId("open-document").setInputFiles({
    name: "weekly.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  await expect.poll(async () => (await storedDocument(page))?.id).toBe(id);

  await page.getByRole("button", { name: "Data panel" }).click();
  await page.getByRole("button", { name: /^sales/ }).click();
  const fields = page.getByRole("list", { name: "Fields of sales" });
  await expect(fields.getByText("Net sales")).toBeVisible();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Line chart", exact: true }).click();
  const chart = page.locator('[data-widget-id="line-chart-1"]');
  await expect(chart.locator("svg")).toBeVisible();
  await expect(chart.getByText("Net sales by week")).toBeVisible();
  await page.getByRole("tab", { name: "Visual", exact: true }).click();
  await expect(page.getByLabel("Y-axis", { exact: true })).toHaveValue("rev_eur");
  await expect(page.getByLabel("Y-axis", { exact: true }).locator("option:checked")).toHaveText(
    /^Net sales · /,
  );
  // 1 January 2026 is a Thursday: its week starts in December.
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Table", exact: true }).click();
  await expect(page.locator('[data-widget-id="table-1"]').getByText(/2025/)).toBeVisible();
});

test("dates are grouped on the chart, and a click on a period filters another dataset", async ({
  page,
}) => {
  await page.goto("/playground/");
  await page
    .getByTestId("import-data")
    .setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("Imported sales.csv: 6 rows, 3 fields")).toBeVisible();
  // A second dataset on the same file, with a name of its own for the date.
  await expect.poll(() => storedDocument(page)).toHaveProperty("datasets.sales");
  const doc = await storedDocument(page);
  doc.datasets.sales.fieldInfo = { month: { origin: "sales.month" } };
  doc.datasets.detail = {
    ...doc.datasets.sales,
    transforms: [{ type: "rename", fields: { month: "day" } }],
    fieldInfo: { day: { origin: "sales.month" } },
  };
  doc.widgets.rows = { type: "table", dataset: "detail", options: { pageSize: 4 } };
  doc.layout.items.push({ widgetId: "rows", x: 0, y: 20, w: 12, h: 5 });
  await page.getByTestId("open-document").setInputFiles({
    name: "two.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(doc)),
  });
  const table = page.locator('[data-widget-id="rows"]');
  await expect(table.getByText("1–4 of 6")).toBeVisible();
  await table.getByRole("button", { name: "Next" }).click();
  await expect(table.getByText("5–6 of 6")).toBeVisible();

  await page.getByRole("button", { name: "Data panel" }).click();
  await page.getByRole("button", { name: /^sales/ }).click();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Bar chart", exact: true }).click();
  const chart = page.locator('[data-widget-id="bar-chart-1"]');
  await page.getByRole("tab", { name: "Visual", exact: true }).click();
  await page.getByLabel("X-axis", { exact: true }).selectOption("month");
  await page.getByLabel("X-axis: group dates by").selectOption("month");
  await page.getByLabel("Y-axis: summarise by").selectOption("avg");
  await expect(chart.getByText("Average revenue by month (month)")).toBeVisible();
  await expect(chart.locator("svg").getByText("2026-02")).toBeVisible();

  await page.getByRole("button", { name: "All settings" }).click();
  await page.getByRole("button", { name: "Filter other visuals" }).click();
  await expect(page.getByLabel("Set end variable")).toHaveValue("month_to");
  await expect.poll(() => storedDocument(page)).toHaveProperty("variables.month_from");
  await page.getByRole("button", { name: "Preview" }).click();
  // The bar of February, above its label.
  const february = chart.locator("svg").getByText("2026-02");
  await chart.scrollIntoViewIfNeeded();
  let label = await february.boundingBox();
  await expect
    .poll(
      async () => {
        const before = JSON.stringify(label);
        label = await february.boundingBox();
        return label !== null && JSON.stringify(label) === before;
      },
      { intervals: [400] },
    )
    .toBe(true);
  if (!label) throw new Error("no label");
  await page.mouse.click(label.x + label.width / 2, label.y - 30);
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await expect(table.getByRole("button", { name: "Next" })).toHaveCount(0);
  await page.mouse.click(label.x + label.width / 2, label.y - 30);
  await expect(table.getByText("1–4 of 6")).toBeVisible();
});

test("a range filter and a date default are set without writing JSON", async ({ page }) => {
  await page.goto("/playground/");
  await page
    .getByTestId("import-data")
    .setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
  await expect(page.getByText("Imported sales.csv: 6 rows, 3 fields")).toBeVisible();
  await page.getByRole("button", { name: "Data panel" }).click();
  await page.getByRole("button", { name: "+ Variable" }).click();
  await page.getByLabel("Variable name").fill("since");
  await page.getByLabel("Variable type").selectOption("date");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByLabel("Default of since").selectOption({ label: "Last month: start" });

  const editor = page.getByLabel("Add a step");
  if (!(await editor.isVisible())) await page.getByRole("button", { name: /^sales/ }).click();
  await editor.selectOption("filter");
  await page.getByLabel("Field", { exact: true }).fill("revenue");
  await page.getByLabel("Field", { exact: true }).press("Tab");
  await page.getByLabel("Operator").selectOption("between");
  await page.getByLabel("From", { exact: true }).fill("100");
  await page.getByLabel("To", { exact: true }).fill("150");
  await page.getByLabel("To", { exact: true }).press("Tab");
  await expect
    .poll(async () => {
      const doc = await storedDocument(page);
      return [doc?.datasets.sales.transforms, doc?.variables?.since?.default];
    })
    .toEqual([
      [{ type: "filter", field: "revenue", operator: "between", value: [100, 150] }],
      { $period: "last-month", bound: "start" },
    ]);
});

/** WCAG contrast of an element's text against everything painted behind it. */
function contrast(locator: Locator) {
  return locator.evaluate((el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("no 2d context");
    const paint = (color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
    };
    const luminance = () => {
      const [r = 0, g = 0, b = 0] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) =>
        v <= 10 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
      );
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    paint("white");
    const layers: Element[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) layers.unshift(node);
    for (const layer of layers) {
      ctx.globalAlpha = Number(getComputedStyle(layer).opacity);
      paint(getComputedStyle(layer).backgroundColor);
    }
    const behind = luminance();
    paint(getComputedStyle(el).color);
    const text = luminance();
    return (Math.max(behind, text) + 0.05) / (Math.min(behind, text) + 0.05);
  });
}

for (const mode of ["light", "dark"] as const) {
  test(`page tabs and slicer buttons are readable in a ${mode} report`, async ({ page }) => {
    await page.goto("/playground/");
    await page
      .getByTestId("import-data")
      .setInputFiles({ name: "sales.csv", mimeType: "text/csv", buffer: Buffer.from(CSV) });
    await expect
      .poll(async () => Object.keys((await storedDocument(page))?.datasets ?? {}).length)
      .toBe(1);
    const imported = await storedDocument(page);
    const report = {
      ...imported,
      theme: { mode, radius: 12 },
      variables: { region: { type: "string" } },
      pages: [
        { id: "overview", title: "Overview" },
        { id: "detail", title: "Detail" },
      ],
      widgets: {
        pick: {
          type: "slicer",
          dataset: Object.keys(imported.datasets)[0],
          encoding: { field: { field: "region" } },
          options: { variable: "region", style: "buttons" },
        },
      },
      layout: {
        ...imported.layout,
        items: [{ widgetId: "pick", x: 0, y: 0, w: 4, h: 2, page: "overview" }],
      },
    };
    await page.getByTestId("open-document").setInputFiles({
      name: "report.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(report)),
    });

    const readable = async (where: string, root: Locator) => {
      for (const [name, control] of Object.entries({
        "selected tab": root.getByRole("tab", { name: "Overview", selected: true }),
        "other tab": root.getByRole("tab", { name: "Detail" }),
        "pressed slicer": root.getByRole("button", { name: "All", exact: true, pressed: true }),
        "other slicer": root.getByRole("button", { name: "North", exact: true }),
      }))
        await expect
          .soft(async () => expect(await contrast(control)).toBeGreaterThanOrEqual(4.5), {
            message: `${where}: ${name}`,
          })
          .toPass({ timeout: 2000 });
    };
    const editor = page.locator(".tauler-editor");
    await expect(editor).toHaveAttribute("data-theme", mode);
    await readable("Edit", editor);
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await readable("Preview", editor);

    // The same markup outside the editor is what a host page gets from a plain DashboardViewer.
    await page.evaluate(() => {
      const viewer = document.querySelector(".tauler-report")?.cloneNode(true);
      if (viewer) document.body.replaceChildren(viewer);
    });
    await readable("Viewer", page.locator("body"));
  });
}
