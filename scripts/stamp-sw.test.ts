import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  SW_VERSION_LENGTH,
  SW_VERSION_PLACEHOLDER,
  computeSwVersion,
  stampServiceWorker,
} from './stamp-sw.mjs';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openbattalion-stamp-sw-'));
  tempDirs.push(dir);
  return dir;
}

function seedExportDir(
  outDir: string,
  options: {
    indexHtml?: string;
    chunkContent?: string;
    cssContent?: string;
    swContent?: string;
  } = {}
): void {
  const chunkDir = path.join(outDir, '_next', 'static', 'chunks');
  const cssDir = path.join(outDir, '_next', 'static', 'css');
  fs.mkdirSync(chunkDir, { recursive: true });
  fs.mkdirSync(cssDir, { recursive: true });
  fs.writeFileSync(path.join(chunkDir, 'b.js'), options.chunkContent ?? 'console.log("v1");');
  fs.writeFileSync(path.join(cssDir, 'a.css'), options.cssContent ?? 'body{margin:0;}');
  fs.writeFileSync(path.join(outDir, 'index.html'), options.indexHtml ?? '<html>v1</html>');
  if (options.swContent !== undefined) {
    fs.writeFileSync(path.join(outDir, 'sw.js'), options.swContent);
  } else {
    fs.writeFileSync(
      path.join(outDir, 'sw.js'),
      `const CACHE_NAME = 'openbattalion-cache-${SW_VERSION_PLACEHOLDER}';\n`
    );
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop() as string;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('stamp-sw', () => {
  it('computes a deterministic 12-char hex version for identical outputs', () => {
    const outA = makeTempDir();
    const outB = makeTempDir();
    seedExportDir(outA);
    seedExportDir(outB);

    const versionA = computeSwVersion(outA);
    const versionB = computeSwVersion(outB);

    expect(versionA).toMatch(new RegExp(`^[0-9a-f]{${SW_VERSION_LENGTH}}$`));
    expect(versionA).toBe(versionB);
  });

  it('produces a different hash when index.html or static assets change', () => {
    const base = makeTempDir();
    const changedChunk = makeTempDir();
    const changedCss = makeTempDir();
    const changedIndex = makeTempDir();
    seedExportDir(base);
    seedExportDir(changedChunk, { chunkContent: 'console.log("v2");' });
    seedExportDir(changedCss, { cssContent: 'body{margin:1px;}' });
    seedExportDir(changedIndex, { indexHtml: '<html>v2</html>' });

    const baseVersion = computeSwVersion(base);
    expect(computeSwVersion(changedChunk)).not.toBe(baseVersion);
    expect(computeSwVersion(changedCss)).not.toBe(baseVersion);
    expect(computeSwVersion(changedIndex)).not.toBe(baseVersion);
  });

  it('stamps out/sw.js in place without modifying a separate source template', () => {
    const workspace = makeTempDir();
    const publicDir = path.join(workspace, 'public');
    const outDir = path.join(workspace, 'out');
    fs.mkdirSync(publicDir, { recursive: true });
    fs.mkdirSync(outDir, { recursive: true });

    const template = `const CACHE_NAME = 'openbattalion-cache-${SW_VERSION_PLACEHOLDER}';\n`;
    const publicSwPath = path.join(publicDir, 'sw.js');
    fs.writeFileSync(publicSwPath, template);
    seedExportDir(outDir, { swContent: template });

    const { version, swPath } = stampServiceWorker(outDir);
    expect(swPath).toBe(path.join(outDir, 'sw.js'));
    expect(fs.readFileSync(swPath, 'utf8')).toBe(`const CACHE_NAME = 'openbattalion-cache-${version}';\n`);
    expect(fs.readFileSync(swPath, 'utf8')).not.toContain(SW_VERSION_PLACEHOLDER);
    expect(fs.readFileSync(publicSwPath, 'utf8')).toBe(template);
  });

  it('fails loudly when out/sw.js or the placeholder is missing', () => {
    const missingSw = makeTempDir();
    seedExportDir(missingSw);
    fs.unlinkSync(path.join(missingSw, 'sw.js'));
    expect(() => stampServiceWorker(missingSw)).toThrow(/Missing exported service worker/);

    const missingPlaceholder = makeTempDir();
    seedExportDir(missingPlaceholder, { swContent: "const CACHE_NAME = 'fixed';\n" });
    expect(() => stampServiceWorker(missingPlaceholder)).toThrow(SW_VERSION_PLACEHOLDER);
  });

  it('fails loudly when index.html or _next/static is missing or empty', () => {
    const missingStatic = makeTempDir();
    fs.writeFileSync(path.join(missingStatic, 'index.html'), '<html></html>');
    fs.writeFileSync(path.join(missingStatic, 'sw.js'), SW_VERSION_PLACEHOLDER);
    expect(() => stampServiceWorker(missingStatic)).toThrow(/Missing static assets directory/);

    const emptyStatic = makeTempDir();
    fs.mkdirSync(path.join(emptyStatic, '_next', 'static'), { recursive: true });
    fs.writeFileSync(path.join(emptyStatic, 'index.html'), '<html></html>');
    fs.writeFileSync(path.join(emptyStatic, 'sw.js'), SW_VERSION_PLACEHOLDER);
    expect(() => stampServiceWorker(emptyStatic)).toThrow(/No files found/);

    const missingIndex = makeTempDir();
    seedExportDir(missingIndex);
    fs.unlinkSync(path.join(missingIndex, 'index.html'));
    expect(() => stampServiceWorker(missingIndex)).toThrow(/Missing exported shell HTML/);
  });
});
