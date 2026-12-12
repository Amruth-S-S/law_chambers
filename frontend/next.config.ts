import type { NextConfig } from "next";

// The browser only ever talks to this Next.js server. Requests to /api/* are
// proxied to the FastAPI backend, so the login cookie stays first-party (httpOnly, SameSite=Lax)
// and no CORS setup is needed.
const BACKEND_URL = process.env.BACKEND_URL || "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // Docker builds set NEXT_OUTPUT=standalone; a normal `npm run build && npm start` does not need it
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  poweredByHeader: false,
  experimental: {
    // uploads pass through the /api proxy; keep this above the backend's MAX_UPLOAD_MB
    proxyClientMaxBodySize: "60mb",
    // large uploads and backups can take longer than the default proxy timeout
    proxyTimeout: 300_000,
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
