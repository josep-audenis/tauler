import { defaultClientConditions, defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { conditions: ["@tauler/source", ...defaultClientConditions] },
  ssr: { resolve: { conditions: ["@tauler/source", ...defaultServerConditions] } },
  test: {
    include: [
      "packages/*/src/**/*.test.{ts,tsx}",
      "apps/docs/.vitepress/theme/*.test.ts",
      "apps/studio/src/*.test.ts",
    ],
  },
});
