import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  experimental: { proxyClientMaxBodySize: 56 * 1024 * 1024 },
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  // Never ask Clerk for temporary "keyless" keys: sign-in is configured with real keys in .env.local, or not at all.
  env: { NEXT_PUBLIC_CLERK_KEYLESS_DISABLED: '1' },
};

export default nextConfig;
