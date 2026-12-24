// Runs after `next build`: gives every page a content security policy, so only this site's
// own scripts can run. It matters because the browser holds the player's sign-in. A static
// host cannot send headers, so the policy is a <meta> tag, listing each inline script's hash.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd(), false);
const origin = (name, fallback) => new URL(process.env[name] || fallback).origin;
const api = origin("NEXT_PUBLIC_API_URL", "http://localhost:8010");
// Cloudflare's check on the sign-in form. Every page allows it, because moving around the site keeps
// the policy of the page that was opened first; only the sign-in page loads it.
const check = process.env.NEXT_PUBLIC_TURNSTILE_KEY ? "https://challenges.cloudflare.com" : "";
const auth = process.env.NEXT_PUBLIC_SUPABASE_URL ? origin("NEXT_PUBLIC_SUPABASE_URL") : "";

const pages = readdirSync("out", { recursive: true }).filter((f) => f.endsWith(".html"));
for (const page of pages) {
  const path = join("out", page);
  const html = readFileSync(path, "utf8");
  const hashes = new Set();
  for (const [, attributes, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\bsrc=/.test(attributes) || !code) continue;
    hashes.add(`'sha256-${createHash("sha256").update(code).digest("base64")}'`);
  }
  const policy = [
    "default-src 'none'",
    `script-src 'self' ${[...hashes].join(" ")} ${check}`.trim(),
    check && `frame-src ${check}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://cards.scryfall.io https://svgs.scryfall.io",
    "font-src 'self'",
    `connect-src 'self' ${api} ${auth}`.trim() + " https://api.pwnedpasswords.com", // leaked_password.ts
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
  ]
    .filter(Boolean)
    .join("; ");
  if (!html.includes("<head>")) throw new Error(`${page} has no <head>`);
  writeFileSync(
    path,
    html.replace("<head>", () => `<head><meta http-equiv="Content-Security-Policy" content="${policy}"/>`),
  );
}
if (!pages.length) throw new Error("no pages in out/");
console.log(`content security policy added to ${pages.length} pages`);
