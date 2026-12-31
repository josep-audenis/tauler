import { defineConfig, devices } from "@playwright/test";

const PORT = 5181;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: [
    {
      // A production build, not the dev server: tree-shaking and lazy chunks only exist there.
      command: `pnpm build:site && pnpm --filter @tauler/docs preview --port ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      // Never one already running: the dashboard lives in the server, as the last run left it.
      command: 'pnpm --filter "collab-example..." build && node examples/collab/server.mjs',
      url: "http://localhost:5184",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
