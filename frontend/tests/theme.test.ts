import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/globals.css", "utf8");
const colors = (block: string) =>
  Object.fromEntries([...block.matchAll(/--color-([a-z-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]!]));
const themes = {
  dark: colors(css.split("@theme {")[1]!.split("}")[0]!),
  light: colors(css.split('[data-theme="light"] {')[1]!.split("}")[0]!),
};

const light = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [light(a), light(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
};

describe.each(Object.entries(themes))("the %s theme", (_, theme) => {
  it("sets every color", () => expect(Object.keys(theme)).toEqual(Object.keys(themes.dark)));
  it.each(["ink", "muted", "accent", "accent-bright", "brass", "gain", "loss"])(
    "keeps %s readable on every surface (WCAG AA)",
    (text) => {
      for (const surface of ["top", "bench", "panel", "raised"])
        expect(contrast(theme[text]!, theme[surface]!), surface).toBeGreaterThanOrEqual(4.5);
    },
  );
  it.each(["primary", "primary-bright"])("keeps a button's words readable on %s", (fill) =>
    expect(contrast(theme["on-primary"]!, theme[fill]!)).toBeGreaterThanOrEqual(4.5),
  );
});
