import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: "/cloth-lab",
  images: { unoptimized: true },
  // Generated solver files live in web/wasm.
  turbopack: { root: path.join(import.meta.dirname, "..") },
};

export default nextConfig;
