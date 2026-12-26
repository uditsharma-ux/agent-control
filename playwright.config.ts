import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e", workers: 1, timeout: 60_000,
  use: { baseURL: "http://localhost:3111", viewport: { width: 1440, height: 900 }, launchOptions: { executablePath: process.env.CHROME_PATH || undefined } },
  webServer: { command: "npm run build && npx next start -p 3111", url: "http://localhost:3111", timeout: 180_000,
    env: { AC_DB: "memory", RATE_LIMIT_SCALE: "50", AUTH_MODE: "demo", CLAUDE_IN_DEMO: "", ANTHROPIC_API_KEY: "", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "" } },
});
