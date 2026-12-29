import { expect, type Page, test } from "@playwright/test";

/** The landing arrives as HTML: a click before its script has loaded does nothing. */
const openLanding = (page: Page) => page.goto("/", { waitUntil: "networkidle" });

test("chart and JSON stay in sync, and docs link to the demo", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await openLanding(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Dashboards\s*as documents\./);
  for (const name of ["line", "area", "bar"]) {
    const button = page.getByRole("button", { name, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("img", { name: new RegExp(`Monthly sales, ${name} chart`) }),
    ).toBeVisible();
    expect(JSON.parse(await page.locator("#charts pre code").innerText())).toMatchObject({
      type: `${name}-chart`,
      encoding: { x: { field: "month" }, y: { field: "revenue" } },
    });
  }
  await page.getByRole("link", { name: "Read the docs" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Getting started");
  await expect(page.locator(".guide-index")).toContainText("Guide 01");
  await page.getByRole("link", { name: "Dashboard documents", exact: true }).first().click();
  await expect(page.locator(".guide-index")).toContainText("Guide 02");
  await page.goBack();
  await page.getByRole("link", { name: "Interactive demo" }).click();
  await expect(page.getByRole("heading", { name: "Revenue pulse" })).toBeVisible();
  await page.getByRole("link", { name: "Tauler home" }).click();
  await expect(page).toHaveURL("/");
  expect(errors).toEqual([]);
});

test("gallery explains each visual and shows the corresponding fields", async ({ page }) => {
  await openLanding(page);
  await page.getByRole("navigation", { name: "Main" }).getByText("Charts").click();
  await expect(page).toHaveURL(/#charts$/);
  const gallery = page.locator("#charts");
  const widget = async () => JSON.parse(await gallery.locator("pre code").innerText());
  for (const [type, field] of [
    ["combo-chart", "y2"],
    ["scatter-chart", "x"],
    ["pie-chart", "category"],
    ["gauge", "value"],
    ["kpi", "value"],
    ["table", ""],
    ["histogram", "value"],
    ["box-plot", "value"],
    ["funnel-chart", "category"],
    ["waterfall-chart", "category"],
    ["treemap", "value"],
    ["sunburst", "value"],
    ["sankey", "value"],
    ["heatmap", "values"],
    ["radar-chart", "value5"],
    ["candlestick-chart", "close"],
    ["timeline", "start"],
    ["region-map", "location"],
    ["pin-map", "latitude"],
    ["matrix", "columns"],
  ] as const) {
    const name = type.replace("-chart", "").replace("-", " ");
    await gallery.getByRole("button", { name: new RegExp(`^${name}$`, "i") }).click();
    const json = await widget();
    expect(json.type).toBe(type);
    if (field) expect(json.encoding[field].field).toBeTruthy();
    await expect(gallery.locator(".drawing")).toBeVisible();
    if (name === "pie") {
      expect(json.options.slices.donut).toBe(true);
      await gallery.getByRole("button", { name: "Doughnut" }).click();
      expect((await widget()).options.slices.donut).toBe(false);
    }
  }
  await expect(gallery.getByRole("row")).toHaveCount(7);
});

test("linked report, data examples and undo work with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 740 });
  await openLanding(page);
  await expect(page.locator(".replay")).toBeHidden();
  const report = page.locator("#filters");
  await report.getByRole("button", { name: /North/ }).click();
  await expect(report.getByRole("status")).toContainText("$59,000");
  await expect(report.getByRole("img", { name: /revenue for North/ })).toBeVisible();
  await report.getByRole("button", { name: "Clear filter" }).click();
  await expect(report.getByRole("status")).toContainText("$148,000");
  const diagram = page.locator("#data .diagram");
  const sources = new Set<string>();
  const outputs = new Set<string>();
  for (const [name, text, caption] of [
    ["PostgreSQL", "SELECT", "Regional sales"],
    ["MongoDB", "$project", "Order share"],
    ["CSV file", "Jan,North", "Monthly sales"],
  ] as const) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.locator("#data pre")).toContainText(text);
    await expect(diagram).toContainText(caption);
    sources.add(await diagram.locator(".source-node").innerHTML());
    outputs.add(await diagram.locator(".result-node").innerHTML());
  }
  expect(sources.size).toBe(3);
  expect(outputs.size).toBe(3);
  const plot = page.locator("#agents .result svg");
  const status = page.locator("#agents [aria-live]");
  for (let cycle = 0; cycle < 2; cycle++) {
    await page.getByRole("button", { name: "Preview change" }).click();
    await expect(status).toContainText("Preview only · line-chart");
    await expect(plot.locator(".ghost rect")).toHaveCount(6);
    await expect(plot.locator("polyline[stroke-dasharray]")).toBeVisible();
    await page.getByRole("button", { name: "Apply change" }).click();
    await expect(status).toContainText("Applied · line-chart");
    await expect(plot.locator("rect")).toHaveCount(0);
    await expect(plot.locator("polyline:not([stroke-dasharray])")).toBeVisible();
    await expect(plot.locator("polygon")).toBeVisible();
    await page.getByRole("button", { name: "Undo change" }).click();
    await expect(status).toContainText("Undone · bar-chart");
    await expect(plot.locator("rect")).toHaveCount(6);
    await expect(plot.locator(".ghost, polyline, polygon")).toHaveCount(0);
  }
  expect(
    await page.evaluate(
      () => document.getAnimations().filter((a) => a instanceof CSSAnimation).length,
    ),
  ).toBe(0);
});

test("demo filters, edits and resets without replacing saved Studio work", async ({ page }) => {
  await page.goto("/playground/");
  await page.getByRole("button", { name: "Sample data" }).click();
  const saved = () => page.evaluate(() => localStorage.getItem("tauler-studio:document"));
  await expect.poll(saved).toContain("samples.json");
  const original = await saved();
  await openLanding(page);
  await page.getByRole("link", { name: "Try live demo" }).click();
  await expect(page.locator('[data-widget-id="trend"] .tauler-chart svg')).toBeVisible();
  await expect(page.locator('[data-widget-id="regions"] .tauler-chart svg')).toBeVisible();
  const revenue = page.locator('[data-widget-id="revenue"] .tauler-kpi-value');
  await expect(revenue).toHaveText(/€|EUR/);
  const total = await revenue.innerText();
  const trend = page.locator('[data-widget-id="revenue"] .tauler-spark polyline');
  const points = await trend.getAttribute("points");
  await page.getByRole("button", { name: "North" }).click();
  await expect(revenue).not.toHaveText(total);
  await expect(trend).not.toHaveAttribute("points", points ?? "");
  await expect(page.getByRole("button", { name: "South" })).toBeVisible();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(revenue).toHaveText(total);
  await expect(trend).toHaveAttribute("points", points ?? "");
  await page.getByRole("button", { name: "Edit dashboard" }).click();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Line chart", exact: true }).click();
  const exported = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const file = await (await exported).path();
  await page.getByRole("button", { name: "View dashboard" }).click();
  await expect(page.locator(".tauler-widget")).toHaveCount(7);
  await page.getByRole("button", { name: "Reset demo" }).click();
  await expect(page.locator(".tauler-widget")).toHaveCount(6);
  await expect(revenue).toHaveText(total);
  expect(await saved()).toEqual(original);

  await page.goto("/playground/");
  await page.getByTestId("open-document").setInputFiles(file);
  await expect(page.locator(".tauler-widget")).toHaveCount(7);
  await expect(revenue).toHaveText(total);
});

test("inspect KPI dates and filter from an expanded chart with reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/playground/?demo");
  const trend = page.getByRole("slider", { name: /Revenue trend by date/i });
  await expect(trend).toHaveAttribute("aria-valuetext", /2026-08/);
  await trend.press("ArrowLeft");
  await expect(trend).toHaveAttribute("aria-valuetext", /2026-07/);
  await expect(page.locator(".tauler-trend-tip")).toContainText("2026-07");
  await expect(page.locator(".tauler-spark").first()).toHaveCSS("animation-name", "none");

  const expand = page.getByRole("button", { name: "Expand Revenue by region" });
  await expand.click();
  const dialog = page.getByRole("dialog", { name: "Expanded Revenue by region" });
  const chart = dialog.locator(".tauler-chart");
  await expect(chart.locator("svg")).toBeVisible();
  await chart.hover();
  await expect(
    chart.locator("div:not(:has(svg))").filter({ hasText: "South" }).first(),
  ).toBeVisible();
  await chart.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(expand).toBeFocused();
  await expect(page.getByRole("button", { name: "South" })).toHaveAttribute("aria-pressed", "true");
});

test("narrow screens can reach the demo and use its filters", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openLanding(page);
  await page.getByRole("navigation", { name: "Main" }).getByText("Demo").click();
  await expect(page.getByRole("button", { name: "West" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "West" }).click();
  await expect(page.getByRole("button", { name: "West" })).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole("button", { name: "Edit dashboard" }).click();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "All visuals" }).click();
  const gallery = page.locator(".tauler-ribbon-popup");
  await expect(gallery).toBeInViewport({ ratio: 1 });
  await gallery.getByRole("button", { name: "Line chart", exact: true }).click();
  await page.getByRole("button", { name: "Settings panel" }).click();
  await expect(page.locator(".tauler-inspector")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Settings panel" }).click();
  await expect(page.locator(".tauler-inspector")).toHaveCount(0);
  await expect(page.locator(".tauler-widget")).toHaveCount(7);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await page.getByRole("button", { name: "View dashboard" }).click();
  await expect(page.locator(".tauler-widget")).toHaveCount(6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("demo pages draw their visuals and share the region filter", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/playground/?demo");
  for (const [name, count] of [
    ["Sales", 8],
    ["Business", 7],
    ["Orders", 7],
  ] as const) {
    await page.getByRole("tab", { name }).click();
    await expect(page.locator(".tauler-widget")).toHaveCount(count);
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
  const map = page.locator('[data-widget-id="orders-region-map"]');
  await expect(map.getByRole("img", { name: "Map, 12 places with data" })).toBeVisible();
  await page.getByRole("button", { name: "North" }).click();
  await expect(map.getByRole("img", { name: "Map, 4 places with data" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("the film plays silently while in view, and waits with reduced motion", async ({ page }) => {
  const film = page.locator("#film video");
  const paused = () => film.evaluate((video: HTMLVideoElement) => video.paused);
  await openLanding(page);
  expect(await paused()).toBe(true);
  await film.scrollIntoViewIfNeeded();
  await expect.poll(paused).toBe(false);
  await expect(film).toHaveJSProperty("muted", true);
  await page.locator("footer").scrollIntoViewIfNeeded();
  await expect.poll(paused).toBe(true);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await openLanding(page);
  await film.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  expect(await paused()).toBe(true);
});
