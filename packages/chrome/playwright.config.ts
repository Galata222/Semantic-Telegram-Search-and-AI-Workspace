import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  use: {
    headless: false,
    viewport: { width: 1280, height: 720 },
    baseURL: "https://web.telegram.org",
  },
  projects: [
    {
      name: "chromium-extension",
      use: {
        channel: "chrome",
        launchOptions: {
          args: [
            `--disable-extensions-except=${process.cwd()}/dist`,
            `--load-extension=${process.cwd()}/dist`,
          ],
        },
      },
    },
  ],
});
