import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  generateBuildId: async () => process.env.SOURCE_REVISION ?? "local",
  outputFileTracingRoot: path.join(import.meta.dirname, "../.."),
  cacheComponents: false,
  partialPrefetching: false,
};

export default nextConfig;
