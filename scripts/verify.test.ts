import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildChecks,
  hasPrivateData,
  hasRealData,
  parseSkippedTests,
  runChecks,
  SKIPPED_NOTICE,
  tail,
} from './verify.mjs';

const run = async (args: string[]): Promise<{ ok: boolean; output: string }> => ({
  ok: args[0] !== 'bad',
  output: `output of ${args[0]}`,
});

const collect = async (
  checks: { name: string; args?: string[]; error?: string }[],
  linked = true
): Promise<{ code: number; text: string }> => {
  const lines: string[] = [];
  const code = await runChecks(checks, { run, linked, log: (l: string) => lines.push(l) });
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
    expect(text).not.toContain(SKIPPED_NOTICE);
  });

  it('exits 0 when all pass, and says when the real-data tests were skipped', async () => {
    const { code, text } = await collect([{ name: 'first', args: ['one'] }], false);

    expect(code).toBe(0);
    expect(text).toContain(SKIPPED_NOTICE);
  });

  it('reports skipped test count on the tests check line when tests are skipped', async () => {
    const lines: string[] = [];
    const code = await runChecks([{ name: 'tests', args: ['vitest'] }], {
      linked: false,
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
    const checks = buildChecks({ root: '.', data: true, linked: false });
    const failing = checks.filter((c) => 'error' in c);
    expect(failing.map((c) => c.name)).toEqual(['data repro', 'data round-trip']);

    const { code, text } = await collect(failing, false);
    expect(code).toBe(1);
    expect(text).toContain('not linked');
  });

  it('adds the data checks only with --data, and splits repro from round-trip when public-only', () => {
    expect(buildChecks({ root: '.', linked: true })).toHaveLength(7);
    expect(buildChecks({ root: '.', data: true, linked: true })).toHaveLength(9);

    const publicOnly = buildChecks({ root: '.', data: true, linked: true, privateLinked: false });
    expect(publicOnly.find((c) => c.name === 'data repro')).toMatchObject({
      error: expect.stringContaining('not linked'),
    });
    expect(publicOnly.find((c) => c.name === 'data round-trip')).toMatchObject({
      args: expect.arrayContaining([expect.stringContaining('import-roundtrip.ts')]),
    });
  });
});

describe('helpers', () => {
  let dir = '';

  afterEach(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('counts the data as real when public or linked has both factions and overlays', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openforge-verify-'));
    const data = path.join(dir, 'src', 'data');
    fs.mkdirSync(path.join(data, 'factions-v3'), { recursive: true });
    fs.writeFileSync(path.join(data, 'factions-v3', 'space-marines.json'), '[]');
    expect(hasRealData(dir)).toBe(false);
    expect(hasPrivateData(dir)).toBe(false);

    fs.writeFileSync(path.join(data, 'chapterOverlays.json'), '{}');
    expect(hasRealData(dir)).toBe(true);
    expect(hasPrivateData(dir)).toBe(true);

    // Public-only: hasRealData is true, hasPrivateData is false.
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
});
