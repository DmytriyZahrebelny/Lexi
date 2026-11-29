import type { NextConfig } from "next";

// The browser only talks to the web app's own origin: /api/* is proxied to the API server, so the session
// cookie is first-party on the web domain and proxy.ts can see it. API_ORIGIN is read when the config loads
// (`next dev`, `next build`), so set it at build time in production.
const API_ORIGIN = process.env.API_ORIGIN ?? "http://localhost:3001";

const nextConfig: NextConfig = {
  transpilePackages: ["@lexi/shared"],
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_ORIGIN}/:path*` }];
  },
};

export default nextConfig;
