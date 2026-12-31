#!/usr/bin/env node
// Computes a deterministic SHA-256 build hash from out/_next/static/ and out/index.html
// and stamps out/sw.js in place without mutating public/sw.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SW_VERSION_PLACEHOLDER = '__OPENBATTALION_SW_VERSION__';
export const SW_VERSION_LENGTH = 12;

/** Recursively collects all file paths under `dir`, sorted by POSIX-relative path. */
function listFilesSorted(dir, rootDir = dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listFilesSorted(fullPath, rootDir));
    } else if (entry.isFile()) {
      files.push(path.relative(rootDir, fullPath).split(path.sep).join('/'));
    }
  }
  return files.sort();
}

/**
 * Computes a deterministic 12-char hex SHA-256 version digest from `out/_next/static/**`
 * and `out/index.html`.
 * @param {string} outDir
 * @returns {string}
 */
export function computeSwVersion(outDir) {
  const staticDir = path.join(outDir, '_next', 'static');
  const indexPath = path.join(outDir, 'index.html');

  if (!fs.existsSync(staticDir) || !fs.statSync(staticDir).isDirectory()) {
    throw new Error(`Missing static assets directory: ${staticDir}`);
  }
  if (!fs.existsSync(indexPath) || !fs.statSync(indexPath).isFile()) {
    throw new Error(`Missing exported shell HTML: ${indexPath}`);
  }

  const hash = crypto.createHash('sha256');
  const staticFiles = listFilesSorted(staticDir);
  if (staticFiles.length === 0) {
    throw new Error(`No files found under static assets directory: ${staticDir}`);
  }

  for (const relPath of staticFiles) {
    hash.update(relPath);
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(staticDir, relPath)));
    hash.update('\0');
  }

  hash.update('index.html');
  hash.update('\0');
  hash.update(fs.readFileSync(indexPath));
  hash.update('\0');

  return hash.digest('hex').slice(0, SW_VERSION_LENGTH);
}

/**
 * Replaces the version placeholder inside `out/sw.js` with the computed build digest.
 * Throws if `out/sw.js` or the placeholder is missing.
 * @param {string} outDir
 * @returns {{ version: string; swPath: string }}
 */
export function stampServiceWorker(outDir) {
  const swPath = path.join(outDir, 'sw.js');
  if (!fs.existsSync(swPath) || !fs.statSync(swPath).isFile()) {
    throw new Error(`Missing exported service worker: ${swPath}`);
  }

  const template = fs.readFileSync(swPath, 'utf8');
  if (!template.includes(SW_VERSION_PLACEHOLDER)) {
    throw new Error(`Placeholder ${SW_VERSION_PLACEHOLDER} not found in ${swPath}`);
  }

  const version = computeSwVersion(outDir);
  const stamped = template.replaceAll(SW_VERSION_PLACEHOLDER, version);
  fs.writeFileSync(swPath, stamped, 'utf8');
  return { version, swPath };
}

function main() {
  const outDir = path.resolve(process.cwd(), 'out');
  const { version, swPath } = stampServiceWorker(outDir);
  console.log(`Stamped ${path.relative(process.cwd(), swPath)} with version ${version}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`stamp-sw failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}
