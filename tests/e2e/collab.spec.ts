import { type Browser, expect, test, type WebSocketRoute } from "@playwright/test";

/** A person on the collab example, whose connection the test can cut. */
async function join(browser: Browser, name: string) {
  const page = await (await browser.newContext()).newPage();
  let online = true;
  let socket: WebSocketRoute | undefined;
  await page.routeWebSocket(/:5184/, (ws) => {
    if (!online) return void ws.close();
    ws.connectToServer();
    socket = ws;
  });
  await page.goto(`http://localhost:5184/?name=${name}`);
  await expect(page.getByRole("status").filter({ hasText: `${name} (you)` })).toBeVisible();
  return {
    page,
    visual: (title: string) => page.getByRole("region", { name: title, exact: true }),
    async drop() {
      online = false;
      await socket?.close();
    },
    back: () => {
      online = true;
    },
  };
}

test("two people edit one dashboard, each with their own undo, through a lost connection", async ({
  browser,
}) => {
  const anna = await join(browser, "Anna");
  const ben = await join(browser, "Ben");
  await expect(anna.page.getByText("Anna (you), Ben")).toBeVisible();
  await expect(ben.page.getByText("Ben (you), Anna")).toBeVisible();

  // What one selects is outlined for the other.
  await anna.visual("Revenue").focus();
  await expect(ben.visual("Revenue").getByTitle("Selected by Anna")).toHaveText("Anna");
  await expect(anna.page.getByTitle("Selected by Anna")).toHaveCount(0);

  // Both change it; each undoes only their own change.
  await anna.page.keyboard.press("Delete");
  await ben.visual("Orders").focus();
  await ben.page.keyboard.press("Control+d");
  for (const { visual } of [anna, ben]) {
    await expect(visual("Revenue")).toHaveCount(0);
    await expect(visual("Orders")).toHaveCount(2);
  }
  await anna.page.keyboard.press("Control+z");
  for (const { visual } of [anna, ben]) {
    await expect(visual("Revenue")).toHaveCount(1);
    await expect(visual("Orders")).toHaveCount(2);
  }

  // Changes made on both sides of a lost connection meet when it is back.
  await anna.drop();
  await expect(anna.page.getByText("Offline")).toBeVisible();
  await expect(ben.page.getByText("Ben (you)", { exact: true })).toBeVisible();
  await anna.visual("Revenue by region").focus();
  await anna.page.keyboard.press("Delete");
  await expect(anna.visual("Revenue by region")).toHaveCount(0);
  await ben.page.keyboard.press("Control+z");
  await expect(ben.visual("Orders")).toHaveCount(1);
  await expect(ben.visual("Revenue by region")).toHaveCount(1);
  await expect(anna.visual("Orders")).toHaveCount(2);
  anna.back();
  for (const { visual } of [anna, ben]) {
    await expect(visual("Revenue by region")).toHaveCount(0);
    await expect(visual("Orders")).toHaveCount(1);
  }
  await expect(anna.page.getByText("Anna (you), Ben")).toBeVisible();

  // Someone whose change could not be kept is told.
  await anna.drop();
  await expect(anna.page.getByText("Offline")).toBeVisible();
  await anna.visual("Orders").focus();
  await anna.page.keyboard.press("Control+d");
  await ben.visual("Orders").focus();
  await ben.page.keyboard.press("Delete");
  anna.back();
  await expect(anna.page.getByText("Not kept")).toBeVisible();
  await expect(anna.visual("Orders")).toHaveCount(0);
  await expect(anna.page.getByText("Anna (you), Ben")).toBeVisible({ timeout: 10_000 });
});
