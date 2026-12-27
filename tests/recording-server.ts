import { readdir } from 'node:fs/promises';
import { createServer, request as forward } from 'node:http';
import type { IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addressOf } from '../apps/web/build/offline-bundle';

export type Seen = { method: string; address: string; headers: IncomingHttpHeaders; body: string };

/** The address of every file in the build that the test server has. */
export async function builtAddresses() {
  const folder = join(fileURLToPath(new URL('../apps/web', import.meta.url)), process.env.READER_OUT_DIR ?? 'dist');
  const files = (await readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  return new Set(files.map((entry) => addressOf(relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))));
}

/**
 * Stands between the browser and the test server and writes down everything that arrives. The browser's own
 * list leaves out some requests of workers. Here nothing can be missed, because there is no other way.
 */
export async function recordingServer(target: string) {
  const seen: Seen[] = [];
  const server = createServer((incoming, outgoing) => {
    const parts: Buffer[] = [];
    incoming.on('data', (part: Buffer) => parts.push(part));
    incoming.on('end', () => {
      const { method = 'GET', url = '/', headers } = incoming;
      seen.push({ method, address: url, headers, body: Buffer.concat(parts).toString('utf8') });
      forward(new URL(url, target), { method, headers: { ...headers, host: new URL(target).host } }, (response) => {
        outgoing.writeHead(response.statusCode ?? 500, response.headers);
        response.pipe(outgoing);
      }).on('error', () => outgoing.destroy()).end(Buffer.concat(parts));
    });
  });
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    seen,
    close: () => { server.closeAllConnections(); return new Promise((resolve) => { server.close(resolve); }); },
  };
}
