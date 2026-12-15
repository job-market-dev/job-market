import { baseConfig } from '@job-market/oxfmt-config';
import { defineConfig } from 'oxfmt';

export default defineConfig({
  ...baseConfig,
  ignorePatterns: [...baseConfig.ignorePatterns, 'tasks/', '.out/'],
});
