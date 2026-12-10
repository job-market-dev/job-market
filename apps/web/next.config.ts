import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typedRoutes: true,
  experimental: { optimizePackageImports: ['@mantine/core', '@mantine/hooks'] },
  transpilePackages: ['@job-market/database', '@job-market/geo'],
};

export default nextConfig;
