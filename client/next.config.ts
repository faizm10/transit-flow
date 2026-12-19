import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The frontend installs its own dependencies. Ignore lockfiles in parent directories.
  turbopack: { root: __dirname },
  // google-gax (under the GA4 Data API client) loads protobuf definitions at
  // runtime; leave it to Node's require rather than the server bundle.
  serverExternalPackages: ["@google-analytics/data"],
  images: {
    qualities: [75, 92],
    remotePatterns: [
      { protocol: "https", hostname: "api.mapbox.com" },
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
};

export default nextConfig;
