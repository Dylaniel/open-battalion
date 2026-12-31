// Resolves @openbattalion-data to the tracked prose-free public dataset (src/data/public).
// Node standard library only, imported by next.config.mjs and vitest.config.mts.
import path from 'node:path';

/**
 * Resolves the 10th-edition public data directory.
 *
 * @param {string} root Repository root path.
 * @returns {{ dir: string, source: 'public' }}
 */
export function resolveDataDirs(root) {
  return { dir: path.resolve(root, 'src', 'data', 'public'), source: 'public' };
}
