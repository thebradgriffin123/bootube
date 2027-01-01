import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    const noStoreHeaders = [
      { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, proxy-revalidate" },
    ];
    return [
      {
        source: "/theater-pwa/sw.js",
        headers: noStoreHeaders,
      },
      {
        source: "/theater-pwa/index.html",
        headers: noStoreHeaders,
      },
      {
        source: "/sw.js",
        has: [{ type: "host", value: "theater\\.bootube\\.app(?::\\d+)?" }],
        headers: noStoreHeaders,
      },
      {
        source: "/",
        has: [{ type: "host", value: "theater\\.bootube\\.app(?::\\d+)?" }],
        headers: noStoreHeaders,
      },
    ];
  },
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/",
          has: [{ type: "host", value: "theater\\.bootube\\.app(?::\\d+)?" }],
          destination: "/theater-pwa/index.html",
        },
        {
          source: "/:path((?!(?:theater-pwa|api)(?:/|$)).+)",
          has: [{ type: "host", value: "theater\\.bootube\\.app(?::\\d+)?" }],
          destination: "/theater-pwa/:path",
        },
      ],
    };
  },
};

export default nextConfig;
