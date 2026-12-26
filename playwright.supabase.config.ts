import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e-supabase", workers: 1, timeout: 60_000,
  use: { baseURL: process.env.APP_URL, launchOptions: { executablePath: process.env.CHROME_PATH } },
});
