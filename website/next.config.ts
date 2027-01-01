import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      beforeFiles: [
        {
          source: "/",
          has: [{ type: "host", value: "theater\\.bootube\\.app(?::\\d+)?" }],
          destination: "/theater-pwa/index.html",
        },
        {
          source: "/:path((?!theater-pwa(?:/|$)).+)",
          has: [{ type: "host", value: "theater\\.bootube\\.app(?::\\d+)?" }],
          destination: "/theater-pwa/:path",
        },
      ],
    };
  },
};

export default nextConfig;
