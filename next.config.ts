import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Static export: `npm run build` writes a self-contained `out/` folder that can
  // be served from disk/localhost with no Node server and no internet.
  output: "export",
  images: { unoptimized: true },
};

export default nextConfig;
