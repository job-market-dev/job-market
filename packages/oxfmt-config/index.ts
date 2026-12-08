import { defineConfig } from 'oxfmt';

export const baseConfig = defineConfig({
  printWidth: 80,
  singleQuote: true,
  trailingComma: 'all',
  sortImports: {},
  sortPackageJson: true,
  ignorePatterns: [
    'node_modules/',
    'dist/',
    '.next/',
    '.turbo/',
    'next-env.d.ts',
  ],
});
