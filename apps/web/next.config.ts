import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typedRoutes: true,
  logging: { incomingRequests: false },
  experimental: { optimizePackageImports: ['@mantine/core', '@mantine/hooks'] },
  transpilePackages: [
    '@job-market/companies',
    '@job-market/db',
    '@job-market/geo',
    '@job-market/logger',
  ],
};

export default nextConfig;
