import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["exceljs", "pdf-lib", "@pdf-lib/fontkit"],
  outputFileTracingIncludes: {
    "/api/reports/pdf": ["./assets/fonts/**/*"],
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
