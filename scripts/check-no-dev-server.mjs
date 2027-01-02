#!/usr/bin/env node
// `prebuild` guard: refuses to run `npm run build` while a dev server is listening on port 3000,
// because a production build corrupts a running dev server's `.next` directory.
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_PORT = 3000;
const DEFAULT_HOSTS = ['127.0.0.1', '::1'];
const FREE_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EADDRNOTAVAIL', 'EHOSTUNREACH']);

function probeHost(port, host, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    let settled = false;
    const finish = (connected) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(connected);
    };
    socket.setTimeout(timeoutMs, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', (err) => {
      const code = err && typeof err === 'object' && 'code' in err ? err.code : '';
      if (FREE_CODES.has(code)) {
        finish(false);
        return;
      }
      // Treat other connection errors (e.g. IPv6 disabled) as not listening on this host.
      finish(false);
    });
  });
}

/**
 * Checks whether `port` has a listener on any of `hosts`.
 * @returns {Promise<{ free: true } | { free: false, host: string }>}
 */
export async function checkPortFree({
  port = DEFAULT_PORT,
  hosts = DEFAULT_HOSTS,
  timeoutMs = 400,
} = {}) {
  for (const host of hosts) {
    if (await probeHost(port, host, timeoutMs)) {
      return { free: false, host };
    }
  }
  return { free: true };
}

function parsePort(argv) {
  let port = DEFAULT_PORT;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--port') {
      const raw = argv[i + 1];
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
        throw new Error(`Invalid --port value: ${raw ?? '(missing)'}`);
      }
      port = parsed;
      i += 1;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return port;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const port = parsePort(process.argv.slice(2));
    const status = await checkPortFree({ port });
    if (!status.free) {
      process.stderr.write(
        `ERROR: A server is already listening on ${status.host}:${port}.\n` +
          `Running \`npm run build\` while \`npm run dev\` runs on port ${port} corrupts .next.\n` +
          `Stop the dev server before building.\n`
      );
      process.exitCode = 1;
    }
  } catch (err) {
    process.stderr.write(`ERROR: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exitCode = 2;
  }
}
