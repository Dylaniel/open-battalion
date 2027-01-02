import path from 'node:path';
import { defineConfig } from 'vitest/config';
import { resolveDataDirs } from './scripts/dataDirs.mjs';

const root = process.cwd();
const { dir: dataDir } = resolveDataDirs(root);

export default defineConfig({
  oxc: {
    jsx: {
      runtime: 'automatic',
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(root, 'src'),
      '@openbattalion-data': dataDir,
    },
  },
  test: {
    environment: 'node',
    globals: false,
    maxWorkers: 4,
    setupFiles: ['scripts/vitest.setup.ts'],
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', '.claude/skills/**/*.test.mjs'],
    exclude: ['**/node_modules/**', '**/.next/**', 'raw-data/**'],
  },
});
