// Transitional data-directory resolver (task 25.30, design 25.00 §5.3).
// Node standard library only, imported by next.config.mjs, vitest.config.mts, and scripts/verify.mjs.
import fs from 'node:fs';
import path from 'node:path';

const hasDataPair = (dir) =>
  fs.existsSync(path.join(dir, 'factions-v3', 'space-marines.json')) &&
  fs.existsSync(path.join(dir, 'chapterOverlays.json'));

/**
 * Resolves which 10th-edition data directory to use:
 * 1. `src/data/public` if it contains `factions-v3/space-marines.json` and `chapterOverlays.json`
 * 2. else `src/data` if it contains those files (linked private data)
 * 3. else `src/data/fallback`
 *
 * @param {string} root Repository root path.
 * @returns {{ dir: string, source: 'public' | 'linked' | 'fallback' }}
 */
export function resolveDataDirs(root) {
  const publicDir = path.resolve(root, 'src', 'data', 'public');
  if (hasDataPair(publicDir)) return { dir: publicDir, source: 'public' };

  const linkedDir = path.resolve(root, 'src', 'data');
  if (hasDataPair(linkedDir)) return { dir: linkedDir, source: 'linked' };

  return { dir: path.resolve(root, 'src', 'data', 'fallback'), source: 'fallback' };
}
