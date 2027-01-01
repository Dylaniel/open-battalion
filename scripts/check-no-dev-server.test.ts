import { spawnSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { checkPortFree } from './check-no-dev-server.mjs';

const scriptPath = path.resolve(process.cwd(), 'scripts', 'check-no-dev-server.mjs');

function listenOnEphemeral(): Promise<{ server: net.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close();
        reject(new Error('Expected TCP address'));
        return;
      }
      resolve({ server, port: addr.port });
    });
  });
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe('check-no-dev-server.mjs', () => {
  it('reports busy while listening and free after closing', async () => {
    const { server, port } = await listenOnEphemeral();
    try {
      const busy = await checkPortFree({ port, hosts: ['127.0.0.1'] });
      expect(busy).toEqual({ free: false, host: '127.0.0.1' });
    } finally {
      await closeServer(server);
    }

    const free = await checkPortFree({ port, hosts: ['127.0.0.1'] });
    expect(free).toEqual({ free: true });
  });

  it('exits 1 via CLI when a server is listening and 0 after it closes', async () => {
    const { server, port } = await listenOnEphemeral();
    try {
      const busyRun = spawnSync(process.execPath, [scriptPath, '--port', String(port)], {
        encoding: 'utf8',
      });
      expect(busyRun.status).toBe(1);
      expect(busyRun.stderr).toContain(`127.0.0.1:${port}`);
      expect(busyRun.stderr).toContain('corrupts .next');
    } finally {
      await closeServer(server);
    }

    const freeRun = spawnSync(process.execPath, [scriptPath, '--port', String(port)], {
      encoding: 'utf8',
    });
    expect(freeRun.status).toBe(0);
  });
});
