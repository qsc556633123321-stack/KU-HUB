import { defineConfig, devices } from "@playwright/test";

const port = 3147;
const previewUrl = process.env.KUHUB_E2E_BASE_URL;
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  use: { ...devices["Desktop Chrome"], channel: process.env.PLAYWRIGHT_CHANNEL || undefined, baseURL: previewUrl || `http://127.0.0.1:${port}` },
  webServer: previewUrl ? undefined : {
    command: "npm run start",
    env: { PORT: String(port) },
    url: `http://127.0.0.1:${port}/api/health`,
    reuseExistingServer: false,
    timeout: 30000,
  },
});
