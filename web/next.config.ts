import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  basePath: "/cloth-lab",
  // Both are used from source, which needs no build when they are installed.
  transpilePackages: ["@moritzbrantner/charts", "@moritzbrantner/tables"],
  images: { unoptimized: true },
  // Generated solver files live in web/wasm.
  turbopack: { root: path.join(import.meta.dirname, "..") },
};

export default nextConfig;
