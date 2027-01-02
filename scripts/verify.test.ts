import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildChecks,
  hasPrivateData,
  hasRealData,
  parseSkippedTests,
  PRIVATE_SKIPPED_NOTICE,
  resolveLinkedPrivateSource,
  runChecks,
  tail,
} from './verify.mjs';

const run = async (args: string[]): Promise<{ ok: boolean; output: string }> => ({
  ok: args[0] !== 'bad',
  output: `output of ${args[0]}`,
});

const collect = async (
  checks: { name: string; args?: string[]; error?: string }[],
  privateLinked = true
): Promise<{ code: number; text: string }> => {
  const lines: string[] = [];
  const code = await runChecks(checks, {
    run,
    linked: true,
    privateLinked,
    log: (l: string) => lines.push(l),
  });
  return { code, text: lines.join('\n') };
};

describe('runChecks', () => {
  it('reports every check and exits 1 when one of them fails', async () => {
    const { code, text } = await collect([
      { name: 'first', args: ['one'] },
      { name: 'second', args: ['bad'] },
      { name: 'third', args: ['three'] },
    ]);

    expect(code).toBe(1);
    expect(text).toMatch(/PASS {2}first/);
    expect(text).toMatch(/FAIL {2}second/);
    expect(text).toMatch(/PASS {2}third/);
    expect(text).toContain('output of bad');
    expect(text).not.toContain('output of one');
    expect(text).toContain('1 of 3 checks FAILED (second)');
    expect(text).not.toContain(PRIVATE_SKIPPED_NOTICE);
  });

  it('exits 0 when all pass, and notes when private-library tests were skipped', async () => {
    const { code, text } = await collect([{ name: 'first', args: ['one'] }], false);

    expect(code).toBe(0);
    expect(text).toContain(PRIVATE_SKIPPED_NOTICE);
  });

  it('reports skipped test count on the tests check line when tests are skipped', async () => {
    const lines: string[] = [];
    const code = await runChecks([{ name: 'tests', args: ['vitest'] }], {
      linked: true,
      privateLinked: false,
      log: (l: string) => lines.push(l),
      run: async () => ({
        ok: true,
        output: ' Test Files  2 passed (2)\n      Tests  12 passed | 5 skipped (17)\n',
      }),
    });
    expect(code).toBe(0);
    expect(lines[0]).toMatch(/^PASS {2}tests\s+\d+\.\ds \(5 skipped\)$/);

    const noSkipLines: string[] = [];
    await runChecks([{ name: 'tests', args: ['vitest'] }], {
      linked: true,
      privateLinked: true,
      log: (l: string) => noSkipLines.push(l),
      run: async () => ({
        ok: true,
        output: ' Test Files  2 passed (2)\n      Tests  17 passed (17)\n',
      }),
    });
    expect(noSkipLines[0]).toMatch(/^PASS {2}tests\s+\d+\.\ds$/);
  });

  it('parseSkippedTests extracts skipped count from Vitest output', () => {
    expect(parseSkippedTests('Tests  60 passed | 6 skipped (66)')).toBe(6);
    expect(parseSkippedTests('Tests  1 failed | 60 passed | 12 skipped (73)')).toBe(12);
    expect(parseSkippedTests('Tests  66 passed (66)')).toBe(0);
  });
});

describe('buildChecks', () => {
  it('fails the data checks clearly when --data is asked for without the data', async () => {
    const checks = buildChecks({ root: '.', data: true, linked: false, privateLinked: false });
    const failing = checks.filter((c) => 'error' in c);
    expect(failing.map((c) => c.name)).toEqual([
      'data repro',
      'data round-trip',
      'data public export',
    ]);

    const { code, text } = await collect(failing, false);
    expect(code).toBe(1);
    expect(text).toContain('not linked');
  });

  it('adds the data checks only with --data, and splits repro/export from round-trip when public-only', () => {
    expect(buildChecks({ root: '.', linked: true })).toHaveLength(7);
    expect(buildChecks({ root: '.', data: true, linked: true, privateLinked: true })).toHaveLength(
      10
    );

    const publicOnly = buildChecks({ root: '.', data: true, linked: true, privateLinked: false });
    expect(publicOnly.find((c) => c.name === 'data repro')).toMatchObject({
      error: expect.stringContaining('not linked'),
    });
    expect(publicOnly.find((c) => c.name === 'data public export')).toMatchObject({
      error: expect.stringContaining('not linked'),
    });
    expect(publicOnly.find((c) => c.name === 'data round-trip')).toMatchObject({
      args: expect.arrayContaining([expect.stringContaining('import-roundtrip.ts')]),
    });
  });

  it('forwards --source to data public export when privateSource is given', () => {
    const withSource = buildChecks({
      root: '.',
      data: true,
      linked: true,
      privateLinked: true,
      privateSource: '/data/10th',
    });
    expect(withSource.find((c) => c.name === 'data public export')?.args).toEqual([
      'node_modules/tsx/dist/cli.mjs',
      'scripts/export-public-data.ts',
      '--check',
      '--source',
      '/data/10th',
    ]);

    const withoutSource = buildChecks({
      root: '.',
      data: true,
      linked: true,
      privateLinked: true,
    });
    expect(withoutSource.find((c) => c.name === 'data public export')?.args).toEqual([
      'node_modules/tsx/dist/cli.mjs',
      'scripts/export-public-data.ts',
      '--check',
    ]);
  });
});

describe('helpers', () => {
  let dir = '';

  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('separates public data (hasRealData) from linked private data (hasPrivateData)', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openbattalion-verify-'));
    const data = path.join(dir, 'src', 'data');
    fs.mkdirSync(path.join(data, 'factions-v3'), { recursive: true });
    fs.writeFileSync(path.join(data, 'factions-v3', 'space-marines.json'), '[]');
    expect(hasRealData(dir)).toBe(false);
    expect(hasPrivateData(dir)).toBe(false);

    fs.writeFileSync(path.join(data, 'chapterOverlays.json'), '{}');
    expect(hasRealData(dir)).toBe(false);
    expect(hasPrivateData(dir)).toBe(true);

    fs.rmSync(path.join(data, 'chapterOverlays.json'));
    fs.mkdirSync(path.join(data, 'public', 'factions-v3'), { recursive: true });
    fs.writeFileSync(path.join(data, 'public', 'factions-v3', 'space-marines.json'), '[]');
    fs.writeFileSync(path.join(data, 'public', 'chapterOverlays.json'), '{}');
    expect(hasRealData(dir)).toBe(true);
    expect(hasPrivateData(dir)).toBe(false);
  });

  it('keeps only the end of a long output', () => {
    expect(tail('a\nb\nc\n', 2)).toBe('b\nc');
  });

  it('resolveLinkedPrivateSource returns linked parent dir, or undefined for real/missing dirs', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openbattalion-verify-link-'));
    const targetParent = path.join(dir, 'warhammerEditionData-wt', '10th');
    const targetFactions = path.join(targetParent, 'factions-v3');
    const repo = path.join(dir, 'repo');
    const linkPath = path.join(repo, 'src', 'data', 'factions-v3');
    fs.mkdirSync(targetFactions, { recursive: true });
    fs.mkdirSync(path.join(repo, 'src', 'data'), { recursive: true });

    // Missing link -> undefined
    expect(resolveLinkedPrivateSource(repo)).toBeUndefined();

    // Real non-link directory -> undefined
    fs.mkdirSync(linkPath, { recursive: true });
    expect(resolveLinkedPrivateSource(repo)).toBeUndefined();
    fs.rmdirSync(linkPath);

    // Symlink/junction -> linked parent (10th/) dir
    fs.symlinkSync(
      targetFactions,
      linkPath,
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    try {
      expect(resolveLinkedPrivateSource(repo)).toBe(fs.realpathSync(targetParent));
    } finally {
      fs.unlinkSync(linkPath);
    }
  });
});
