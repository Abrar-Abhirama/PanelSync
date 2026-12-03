import type { NextConfig } from "next";

// Browser calls /api/*; Next forwards them to the Express backend, so there is no CORS and one origin.
const API_URL = process.env.API_URL || "http://localhost:5000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
