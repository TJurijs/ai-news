import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Playwright and jsdom must stay as real Node requires — bundling them breaks
  // Playwright's browser resolution and jsdom's dynamic requires.
  serverExternalPackages: ["playwright", "playwright-core", "jsdom", "@mozilla/readability"],
};

export default nextConfig;
