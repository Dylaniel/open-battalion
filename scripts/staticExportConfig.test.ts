import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface HeaderEntry {
  key: string;
  value: string;
}

interface HeaderRule {
  source: string;
  headers: HeaderEntry[];
}

interface FirebaseConfig {
  hosting: {
    public: string;
    ignore: string[];
    headers: HeaderRule[];
  };
}

function getCacheControl(config: FirebaseConfig, source: string): string | undefined {
  const rule = config.hosting.headers.find((h) => h.source === source);
  return rule?.headers.find((entry) => entry.key === 'Cache-Control')?.value;
}

describe('static export configuration', () => {
  it('configures firebase.json hosting for the static out/ export and cache headers', () => {
    const raw = fs.readFileSync(path.join(repoRoot, 'firebase.json'), 'utf8');
    const parsed = JSON.parse(raw) as FirebaseConfig;

    expect(parsed.hosting.public).toBe('out');
    expect(Array.isArray(parsed.hosting.ignore)).toBe(true);
    expect(parsed.hosting.ignore).toContain('firebase.json');

    expect(getCacheControl(parsed, '/_next/static/**')).toBe('public, max-age=31536000, immutable');
    expect(getCacheControl(parsed, '/')).toBe('no-cache');
    expect(getCacheControl(parsed, '**/*.html')).toBe('no-cache');
    expect(getCacheControl(parsed, '/sw.js')).toBe('no-cache');
    expect(getCacheControl(parsed, '/manifest.webmanifest')).toBe('no-cache');
  });

  it('configures next.config.mjs with output: export', async () => {
    const configUrl = pathToFileURL(path.join(repoRoot, 'next.config.mjs')).href;
    const mod = (await import(configUrl)) as { default: { output?: string } };

    expect(mod.default.output).toBe('export');
  });
});
