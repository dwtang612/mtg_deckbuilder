import { defineConfig } from "@playwright/test";
import { SITE } from "./browser_tests/addresses";
import settings from "./playwright.config";
import { REAL_API } from "./trade_tests/address";

// Two players in two browsers, against the real API on a throwaway database (needs Postgres and uv).
// `npm run test:browser` stays without either.
export default defineConfig({
  ...settings,
  testDir: "trade_tests",
  webServer: [
    settings.webServer as Exclude<typeof settings.webServer, undefined | unknown[]>,
    {
      command: `uv run --project ../backend python ../backend/tests/trade_server.py ${new URL(REAL_API).port} ${SITE}`,
      url: `${REAL_API}/health`,
      reuseExistingServer: false, // always our own, with a fresh database
      timeout: 60_000,
    },
  ],
});
