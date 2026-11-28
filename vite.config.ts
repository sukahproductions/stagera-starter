import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

const root = resolve(__dirname).replaceAll("\\", "/");

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  // Nothing from the environment is exposed to the browser bundle.
  envPrefix: "STAGERA_STARTER_PUBLIC_",
  // Vitest runs in mode "test" and loads the test files through Vite, so the
  // file limits below apply to the page server only.
  server:
    mode === "test"
      ? {}
      : {
          // A second lock behind server/page-guard.ts: Vite itself never
          // serves these, through any URL form (/@fs/, ?raw, ?import).
          fs: {
            strict: true,
            allow: [`${root}/src`, `${root}/index.html`, `${root}/spec/actions.json`, `${root}/node_modules`],
            deny: [
              ".env",
              ".env.*",
              "*.{crt,pem,key}",
              "**/.git/**",
              "**/.stagera/**",
              `${root}/server/**`,
              `${root}/tests/**`,
              `${root}/scripts/**`,
            ],
          },
          cors: false,
        },
  build: { outDir: "dist", emptyOutDir: true },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
}));
