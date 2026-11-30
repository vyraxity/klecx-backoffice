import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Security headers are set per request in proxy.ts (with the CSP nonce).
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
