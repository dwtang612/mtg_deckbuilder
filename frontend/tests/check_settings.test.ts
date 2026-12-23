import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

const GOOD = {
  VERCEL: "1",
  NEXT_PUBLIC_API_URL: "https://api.example.test",
  NEXT_PUBLIC_SUPABASE_URL: "https://auth.example.test",
  NEXT_PUBLIC_SUPABASE_KEY: "sb_publishable_made_up",
  NEXT_PUBLIC_TURNSTILE_KEY: "0x4AAAAAAAmadeupmadeup01",
};
const run = (env: Record<string, string>) =>
  spawnSync(process.execPath, ["scripts/check_settings.mjs"], { env: env as never, encoding: "utf8" });

it("lets a complete build through, and leaves builds elsewhere alone", () => {
  expect(run(GOOD).status).toBe(0);
  expect(run({}).status).toBe(0);
});
it.each([
  ["NEXT_PUBLIC_API_URL", ""],
  ["NEXT_PUBLIC_API_URL", "http://localhost:8010"],
  ["NEXT_PUBLIC_SUPABASE_URL", ""],
  ["NEXT_PUBLIC_SUPABASE_KEY", ""],
  ["NEXT_PUBLIC_SUPABASE_KEY", "sb_secret_made_up"],
  ["NEXT_PUBLIC_TURNSTILE_KEY", ""],
  ["NEXT_PUBLIC_TURNSTILE_KEY", "0x4AAAAAAAmadeupmadeupmadeupmadeup1"], // as long as a secret key
])("stops a Vercel build when %s is %j, without printing it", (name, value) => {
  const { status, stderr } = run({ ...GOOD, [name]: value });
  expect(status).toBe(1);
  expect(stderr).toContain(name);
  if (value) expect(stderr).not.toContain(value);
});
