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
  await page.goto("/");
  await page.getByTestId("import-data").setInputFiles({
    name: "shops.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("country,sales\nES,10\nFrance,30\nAtlantis,5"),
  });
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
  const drawn = await map.innerHTML();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => map.innerHTML()).not.toBe(drawn);
  expect(await widget.boundingBox()).toEqual(before);

  expect(elsewhere).toEqual([]);
  expect(errors).toEqual([]);
});
