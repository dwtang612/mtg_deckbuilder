import type { NextConfig } from "next";

// A static site: `npm run build` writes plain files to out/, which any file host can serve.
const config: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: process.env.NEXT_PUBLIC_BASE_PATH || undefined,
  images: { unoptimized: true },
  devIndicators: false,
};

export default config;
