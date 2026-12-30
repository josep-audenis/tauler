import { defaultClientConditions, defineConfig } from "vite";

// Resolve workspace packages to their TypeScript source, so edits show up without a build.
export default defineConfig({
  resolve: { conditions: ["@tauler/source", ...defaultClientConditions] },
});
