import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typedRoutes: true,
  logging: { incomingRequests: false },
  experimental: { optimizePackageImports: ['@mantine/core', '@mantine/hooks'] },
  transpilePackages: [
    '@job-market/apify',
    '@job-market/classifier',
    '@job-market/companies',
    '@job-market/connectors',
    '@job-market/db',
    '@job-market/engine',
    '@job-market/enricher',
    '@job-market/extractor',
    '@job-market/geo',
    '@job-market/logger',
    '@job-market/publication-text',
  ],
};

export default nextConfig;
