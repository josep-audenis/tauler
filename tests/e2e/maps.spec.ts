import { expect, test } from "@playwright/test";

test("region map: loads its borders from this site, zooms by keyboard, lets the page scroll", async ({
  page,
}) => {
  const elsewhere: string[] = [];
  const errors: string[] = [];
  page.on("request", (r) => {
    if (!/^(http:\/\/(localhost|127\.0\.0\.1)[:/]|data:|blob:)/.test(r.url()))
      elsewhere.push(r.url());
  });
  page.on("pageerror", (e) => errors.push(e.message));
  // The entrance animation would still be moving the widget while it is measured.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/playground/");
  await page.getByTestId("import-data").setInputFiles({
    name: "shops.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("country,sales\nES,10\nFrance,30\nAtlantis,5"),
  });
  await expect(page.getByText(/Imported shops.csv/)).toBeVisible();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Region map", exact: true }).click();

  const widget = page.locator('[data-widget-id="region-map-1"]');
  const map = widget.getByRole("img", { name: "Map, 2 places with data" });
  await expect(map.locator("svg path").nth(200)).toBeAttached();
  await expect(widget.getByText("1 not on the map")).toBeVisible();
  await expect(widget.getByRole("listitem").first()).toHaveText("France: 30");

  const wheelBlocked = () =>
    map.locator("svg").evaluate((svg) => {
      const wheel = new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true });
      svg.dispatchEvent(wheel);
      return wheel.defaultPrevented;
    });
  expect(await wheelBlocked()).toBe(false);
  const zoomIn = widget.getByRole("button", { name: "Zoom in" });
  await zoomIn.focus();
  await page.keyboard.press("Enter");
  await expect(widget.getByRole("button", { name: "Move left" })).toBeVisible();
  await expect(zoomIn).toBeFocused();
  expect(await wheelBlocked()).toBe(false);

  // Dragging the zoomed map moves the map, not the widget.
  const before = await widget.boundingBox();
  const box = await map.boundingBox();
  if (!box) throw new Error("no map");
  // France has the largest value, so the end colour of the scale.
  const france = map.locator('svg path[fill="#bf452a"]').first();
  const left = async () => (await france.boundingBox())?.x ?? 0;
  const start = await left();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => Math.round((await left()) - start)).toBe(60);
  expect(await widget.boundingBox()).toEqual(before);

  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});

test("pin map: zooming keeps a legend group hidden", async ({ page }) => {
  await page.goto("/playground/");
  await page.getByTestId("import-data").setInputFiles({
    name: "shops.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("lat,lon,kind\n40.4,-3.7,Shop\n48.9,2.3,Depot"),
  });
  await expect(page.getByText(/Imported shops.csv/)).toBeVisible();
  await page.getByRole("tab", { name: "Insert" }).click();
  await page.getByRole("button", { name: "Pin map", exact: true }).click();
  await page.getByRole("tab", { name: "Visual", exact: true }).click();
  await page.getByLabel("Legend (optional)").selectOption("kind");
  const widget = page.locator('[data-widget-id="pin-map-1"]');
  const shops = widget.locator('svg path[fill="#bf452a"]');
  const depots = widget.locator('svg path[fill="#30746b"]');
  // One in the legend, one on the map.
  await expect(shops).toHaveCount(2);
  await widget.locator("svg text", { hasText: "Shop" }).click();
  await expect(shops).toHaveCount(0);
  await widget.getByRole("button", { name: "Zoom in" }).click();
  await expect(widget.getByRole("button", { name: "Move left" })).toBeVisible();
  await expect(depots).toHaveCount(2);
  await expect(shops).toHaveCount(0);
});
