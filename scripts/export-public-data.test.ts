import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { serializePublic } from './bsdata/publicExport';
import type { SchemaCheck } from './bsdata/schema';
import { runExport } from './export-public-data';
import { findProse, isCanonicalJson } from './publicDataShape.mjs';

const tempDirs: string[] = [];
const passSchema: SchemaCheck = () => [];

const makeTempDir = (): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openbattalion-export-test-'));
  tempDirs.push(dir);
  return dir;
};

const sampleUnit = (id = 'boyz', abilityText = 'In your Fight phase, add 1 to Attacks.') => ({
  id,
  name: 'Boyz',
  faction: 'Orks',
  role: 'TROOPS',
  basePoints: 80,
  stats: {
    movement: 6,
    toughness: 5,
    save: '5+',
    wounds: 1,
    leadership: '7+',
    objectiveControl: 2,
    invulnerableSaveCondition: 'SECRET',
  },
  options: [],
  weapons: [],
  abilities: [{ name: 'Waaagh!', description: abilityText }],
});

const writeSource = (dir: string, slug = 'orks', units: unknown[] = [sampleUnit()]) => {
  fs.mkdirSync(path.join(dir, 'factions-v3'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'factions-v3', `${slug}.json`), serializePublic(units), 'utf8');
  fs.writeFileSync(
    path.join(dir, 'chapterOverlays.json'),
    serializePublic({ 'Blood Angels': { baseFaction: 'Space Marines', excludedBaseUnitIds: [] } }),
    'utf8'
  );
};

const captureIo = () => {
  let stdout = '';
  let stderr = '';
  return {
    io: {
      stdout: (text: string) => {
        stdout += text;
      },
      stderr: (text: string) => {
        stderr += text;
      },
    },
    get stdout() {
      return stdout;
    },
    get stderr() {
      return stderr;
    },
  };
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('export-public-data CLI', () => {
  it('exports from <root> and <root>/10th, writes canonical prose-free JSON, and passes --check', () => {
    const root = makeTempDir();
    const tenth = path.join(root, '10th');
    writeSource(tenth);
    const out = makeTempDir();

    // Accepts <root> (resolves <root>/10th)
    const run1 = captureIo();
    expect(runExport(['--source', root, '--out', out], run1.io, { check: passSchema })).toBe(0);

    const factionBytes = fs.readFileSync(path.join(out, 'factions-v3', 'orks.json'));
    const overlayBytes = fs.readFileSync(path.join(out, 'chapterOverlays.json'));
    const parsedFaction = isCanonicalJson(factionBytes);
    const parsedOverlay = isCanonicalJson(overlayBytes);
    expect(parsedFaction.ok).toBe(true);
    expect(parsedOverlay.ok).toBe(true);
    expect(findProse('faction', parsedFaction.value)).toEqual([]);
    expect(findProse('overlays', parsedOverlay.value)).toEqual([]);

    // Accepts <root>/10th directly and --check exits 0 when matching
    const run2 = captureIo();
    expect(
      runExport(['--source', tenth, '--out', out, '--check'], run2.io, { check: passSchema })
    ).toBe(0);
  });

  it('detects byte drift and stale files with --check (exit 1) without writing', () => {
    const source = makeTempDir();
    writeSource(source);
    const out = makeTempDir();
    expect(runExport(['--source', source, '--out', out], captureIo().io, { check: passSchema })).toBe(
      0
    );

    // Modified bytes
    const orksPath = path.join(out, 'factions-v3', 'orks.json');
    const original = fs.readFileSync(orksPath, 'utf8');
    fs.writeFileSync(orksPath, original + '\n', 'utf8');
    const drift = captureIo();
    expect(
      runExport(['--source', source, '--out', out, '--check'], drift.io, { check: passSchema })
    ).toBe(1);
    expect(drift.stderr).toContain('differs: factions-v3/orks.json');
    expect(fs.readFileSync(orksPath, 'utf8')).toBe(original + '\n');

    // Stale file
    fs.writeFileSync(orksPath, original, 'utf8');
    const stalePath = path.join(out, 'factions-v3', 'old-faction.json');
    fs.writeFileSync(stalePath, '[]\n', 'utf8');
    const stale = captureIo();
    expect(
      runExport(['--source', source, '--out', out, '--check'], stale.io, { check: passSchema })
    ).toBe(1);
    expect(stale.stderr).toContain('stale: factions-v3/old-faction.json');
    expect(fs.existsSync(stalePath)).toBe(true);
  });

  it('deletes only stale owned *.json files on write', () => {
    const source = makeTempDir();
    writeSource(source);
    const out = makeTempDir();
    fs.mkdirSync(path.join(out, 'factions-v3'), { recursive: true });
    const staleJson = path.join(out, 'factions-v3', 'removed.json');
    const nonJson = path.join(out, 'factions-v3', 'README.txt');
    const topFile = path.join(out, 'keep.txt');
    fs.writeFileSync(staleJson, '[]\n', 'utf8');
    fs.writeFileSync(nonJson, 'keep', 'utf8');
    fs.writeFileSync(topFile, 'keep', 'utf8');

    expect(runExport(['--source', source, '--out', out], captureIo().io, { check: passSchema })).toBe(
      0
    );
    expect(fs.existsSync(staleJson)).toBe(false);
    expect(fs.existsSync(nonJson)).toBe(true);
    expect(fs.existsSync(topFile)).toBe(true);
  });

  it('unlinks a mis-cased stale file before writing the correctly cased output', () => {
    const source = makeTempDir();
    writeSource(source, 'space-marines', [sampleUnit('intercessor', 'In your Shooting phase, shoot.')]);
    const out = makeTempDir();
    const factionsDir = path.join(out, 'factions-v3');
    fs.mkdirSync(factionsDir, { recursive: true });
    fs.writeFileSync(path.join(factionsDir, 'Space-Marines.json'), '[]\n', 'utf8');

    expect(runExport(['--source', source, '--out', out], captureIo().io, { check: passSchema })).toBe(
      0
    );
    expect(fs.readdirSync(factionsDir)).toEqual(['space-marines.json']);
    expect(
      runExport(['--source', source, '--out', out, '--check'], captureIo().io, { check: passSchema })
    ).toBe(0);
  });

  it('writes nothing when validation fails (exit 1)', () => {
    const source = makeTempDir();
    writeSource(source);
    const nonExistentOut = path.join(makeTempDir(), 'out');
    const failIo = captureIo();
    expect(
      runExport(['--source', source, '--out', nonExistentOut], failIo.io, {
        check: () => ['/bad'],
      })
    ).toBe(1);
    expect(fs.existsSync(nonExistentOut)).toBe(false);
  });

  it('refuses symlink/junction --out and nested --out/--source (exit 2)', () => {
    const source = makeTempDir();
    writeSource(source);

    // Nested out inside source (non-existent path under source)
    const nestedOut = path.join(source, 'sub', 'public');
    expect(
      runExport(['--source', source, '--out', nestedOut], captureIo().io, { check: passSchema })
    ).toBe(2);

    // Nested source inside out
    const parentOut = makeTempDir();
    const innerSource = path.join(parentOut, 'private');
    writeSource(innerSource);
    expect(
      runExport(['--source', innerSource, '--out', parentOut], captureIo().io, { check: passSchema })
    ).toBe(2);

    // Symlinked/junctioned --out
    const realTarget = makeTempDir();
    const linkOut = path.join(makeTempDir(), 'out-link');
    fs.symlinkSync(realTarget, linkOut, process.platform === 'win32' ? 'junction' : 'dir');
    expect(
      runExport(['--source', source, '--out', linkOut], captureIo().io, { check: passSchema })
    ).toBe(2);

    // Symlinked/junctioned <out>/factions-v3
    const outWithLink = makeTempDir();
    fs.symlinkSync(
      realTarget,
      path.join(outWithLink, 'factions-v3'),
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    expect(
      runExport(['--source', source, '--out', outWithLink], captureIo().io, { check: passSchema })
    ).toBe(2);

    // Bad flag
    expect(runExport(['--bogus'], captureIo().io, { check: passSchema })).toBe(2);
  });
});
