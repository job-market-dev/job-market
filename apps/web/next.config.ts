import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  typedRoutes: true,
  agentRules: false,
  experimental: { optimizePackageImports: ['@mantine/core', '@mantine/hooks'] },
  transpilePackages: [
    '@job-market/api-boards',
    '@job-market/database',
    '@job-market/evals',
    '@job-market/geo',
    '@job-market/vacancies',
  ],
};

export default nextConfig;
