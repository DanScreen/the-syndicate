import type { NextConfig } from "next";

const corsOrigin =
  process.env.ALLOWED_ORIGIN ??
  (process.env.NODE_ENV === "production" ? "" : "*");

const nextConfig: NextConfig = {
  output: "standalone",
  transpilePackages: ["@tiki-acca/client", "@tiki-acca/shared", "@tiki-acca/database"],
  async headers() {
    const security = {
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        {
          key: "Strict-Transport-Security",
          value: "max-age=63072000; includeSubDomains",
        },
      ],
    };
    if (!corsOrigin) return [security];
    return [
      security,
      {
        source: "/api/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: corsOrigin },
          {
            key: "Access-Control-Allow-Methods",
            value: "GET, POST, PUT, DELETE, OPTIONS",
          },
          {
            key: "Access-Control-Allow-Headers",
            value: "Content-Type, Authorization",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
