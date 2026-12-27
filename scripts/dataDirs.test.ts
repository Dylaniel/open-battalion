import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { resolveDataDirs } from './dataDirs.mjs';

const tempDirs: string[] = [];

const makeRepo = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openforge-datadirs-'));
  tempDirs.push(dir);
  return dir;
};

const writePair = (baseDir: string): void => {
  fs.mkdirSync(path.join(baseDir, 'factions-v3'), { recursive: true });
  fs.writeFileSync(path.join(baseDir, 'factions-v3', 'space-marines.json'), '[]');
  fs.writeFileSync(path.join(baseDir, 'chapterOverlays.json'), '{}');
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop() as string;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveDataDirs', () => {
  it('prefers src/data/public when both public files exist (even if linked also exists)', () => {
    const root = makeRepo();
    writePair(path.join(root, 'src', 'data', 'public'));
    writePair(path.join(root, 'src', 'data'));

    expect(resolveDataDirs(root)).toEqual({
      dir: path.join(root, 'src', 'data', 'public'),
      source: 'public',
    });
  });

  it('falls back to linked src/data when public data is absent or partial', () => {
    const root = makeRepo();
    writePair(path.join(root, 'src', 'data'));

    expect(resolveDataDirs(root)).toEqual({
      dir: path.join(root, 'src', 'data'),
      source: 'linked',
    });

    // Partial public: only space-marines.json without chapterOverlays.json.
    fs.mkdirSync(path.join(root, 'src', 'data', 'public', 'factions-v3'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'src', 'data', 'public', 'factions-v3', 'space-marines.json'),
      '[]'
    );
    expect(resolveDataDirs(root)).toEqual({
      dir: path.join(root, 'src', 'data'),
      source: 'linked',
    });

    // Partial public: only chapterOverlays.json without space-marines.json.
    fs.rmSync(path.join(root, 'src', 'data', 'public', 'factions-v3', 'space-marines.json'));
    fs.writeFileSync(path.join(root, 'src', 'data', 'public', 'chapterOverlays.json'), '{}');
    expect(resolveDataDirs(root)).toEqual({
      dir: path.join(root, 'src', 'data'),
      source: 'linked',
    });
  });

  it('falls back to src/data/fallback when neither public nor linked has both files', () => {
    const root = makeRepo();
    expect(resolveDataDirs(root)).toEqual({
      dir: path.join(root, 'src', 'data', 'fallback'),
      source: 'fallback',
    });

    // Partial linked: only space-marines.json.
    fs.mkdirSync(path.join(root, 'src', 'data', 'factions-v3'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'data', 'factions-v3', 'space-marines.json'), '[]');
    expect(resolveDataDirs(root)).toEqual({
      dir: path.join(root, 'src', 'data', 'fallback'),
      source: 'fallback',
    });

    // Partial linked: only chapterOverlays.json.
    fs.rmSync(path.join(root, 'src', 'data', 'factions-v3', 'space-marines.json'));
    fs.writeFileSync(path.join(root, 'src', 'data', 'chapterOverlays.json'), '{}');
    expect(resolveDataDirs(root)).toEqual({
      dir: path.join(root, 'src', 'data', 'fallback'),
      source: 'fallback',
    });
  });
});
