import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const ARCHITECTURE_DIR = 'docs/architecture';
export const DATABASE_DOC = `${ARCHITECTURE_DIR}/database.md`;
export const MAP_DOC = `${ARCHITECTURE_DIR}/map.md`;
export const FEATURES_DIR = `${ARCHITECTURE_DIR}/features`;
export const APP_ROUTES_DIR = 'apps/web/src/app';
export const README_DOC = `${ARCHITECTURE_DIR}/README.md`;

export function isUnder(path: string, prefix: string): boolean {
  const dir = prefix.replace(/\/$/u, '');
  return path === dir || path.startsWith(`${dir}/`);
}
