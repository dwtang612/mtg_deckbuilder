import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/", "out/", "next-env.d.ts", "test-results/"] },
  ...next,
  ...typescript,
  // Card pictures come straight from Scryfall's image host; a static site has no resizer.
  { rules: { "@next/next/no-img-element": "off" } },
];
export default config;
