import type { NextConfig } from 'next';

// API-only service (no pages). Spec: docs/plan/schemas.md §6.
const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
