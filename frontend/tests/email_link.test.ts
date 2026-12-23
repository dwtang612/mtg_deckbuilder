import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { readEmailLink } from "../src/lib/email_link";

const TOKEN = "pkce_0123456789abcdef0123456789abcdef0123456789abcdef01234567";

test("the links in our emails are ones the page reads", () => {
  for (const [file, type] of [["confirm_sign_up", "email"], ["reset_password", "recovery"]] as const) {
    const email = readFileSync(`../docs/email_templates/${file}.html`, "utf8");
    const links = [...email.matchAll(/href="([^"]*)"/g)].map((m) => m[1]!);
    expect(links).toHaveLength(1);
    const link = new URL(links[0]!.replace("{{ .TokenHash }}", TOKEN).replaceAll("&amp;", "&"));
    expect(link.origin + link.pathname + link.search).toBe("https://mtgdeckwright.com/confirm/");
    expect(readEmailLink(link.hash)).toEqual({ token: TOKEN, type });
  }
});

test("a link that is cut short, or asks for something else, is not used", () => {
  for (const hash of [
    "", "#", "#type=email", `#token_hash=${TOKEN}`, `#token_hash=${TOKEN}&type=invite`,
    "#token_hash=short&type=email", "#token_hash=not%20a%20code%20at%20all%20<b>&type=email",
  ]) {
    expect(readEmailLink(hash), hash).toBeNull();
  }
});
