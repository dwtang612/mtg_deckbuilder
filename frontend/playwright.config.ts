import { defineConfig } from "@playwright/test";
import { API, AUTH, SITE } from "./browser_tests/addresses";

const SAFARI = process.env.SAFARI === "1";

// Drives the finished site, security policy included, in the one exact Chrome that this version of
// Playwright names: the same here and on GitHub. Get it with `npm run browser`. The API and Supabase are stand-ins: see stand_ins.ts.
export default defineConfig({
  testDir: "browser_tests",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  retries: 0, // a test that passes on the second try is a fault to find, not to hide
  use: {
    baseURL: SITE,
    // `npm run test:browser:safari`: Safari's engine. Else the full Chrome, as visitors have, not the
    // cut-down one for tests.
    ...(SAFARI ? { browserName: "webkit" as const } : { channel: "chromium" }),
    trace: "retain-on-failure",
    locale: "en-US",
    timezoneId: "UTC",
    // No fades: a test never meets a page halfway. The tests about fading turn them on.
    contextOptions: { reducedMotion: "reduce" },
  },
  webServer: {
    command: `npm run build && node browser_tests/serve.mjs ${new URL(SITE).port}`,
    // Our own server's words, not just any answer on the port: another project's site once
    // started there during the build, and the first tests ran against that.
    wait: { stdout: /The built site is ready/ },
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_API_URL: API,
      NEXT_PUBLIC_SUPABASE_URL: AUTH,
      NEXT_PUBLIC_SUPABASE_KEY: "stand_in_key",
      NEXT_PUBLIC_TURNSTILE_KEY: "stand_in_site_key",
      NEXT_PUBLIC_ANALYTICS: "on",
      NEXT_PUBLIC_ACCOUNTS: "on",
      // Off on the published site, but kept working.
      NEXT_PUBLIC_DECK_ADVICE: "on",
    },
  },
});
