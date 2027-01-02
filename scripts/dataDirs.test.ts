import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { resolveDataDirs } from './dataDirs.mjs';

const tempDirs: string[] = [];

const makeRepo = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openbattalion-datadirs-'));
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
  it('unconditionally resolves src/data/public whether public, linked, or neither exists', () => {
    const emptyRoot = makeRepo();
    expect(resolveDataDirs(emptyRoot)).toEqual({
      dir: path.join(emptyRoot, 'src', 'data', 'public'),
      source: 'public',
    });

    const linkedOnly = makeRepo();
    writePair(path.join(linkedOnly, 'src', 'data'));
    expect(resolveDataDirs(linkedOnly)).toEqual({
      dir: path.join(linkedOnly, 'src', 'data', 'public'),
      source: 'public',
    });

    const both = makeRepo();
    writePair(path.join(both, 'src', 'data', 'public'));
    writePair(path.join(both, 'src', 'data'));
    expect(resolveDataDirs(both)).toEqual({
      dir: path.join(both, 'src', 'data', 'public'),
      source: 'public',
    });
  });
});
