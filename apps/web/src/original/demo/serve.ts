// Builds the demo page with the production bundler and serves it.
// By hand: node apps/web/src/original/demo/serve.ts [port] [folder]
// Only build, for many test runs: node apps/web/src/original/demo/serve.ts build apps/web/dist-original
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { pdfAssets } from '../../../build/offline-bundle.ts';

const root = fileURLToPath(new URL('./', import.meta.url));
const publicDir = fileURLToPath(new URL('../../../public/', import.meta.url));
const script = fileURLToPath(new URL('../../../../../scripts/serve.mjs', import.meta.url));

/** Beside a built app the page is added, so that one server has both. */
export function buildOriginalDemo(outDir: string) {
  const isAlone = !existsSync(join(outDir, 'index.html'));
  return build({
    configFile: false, root, publicDir, logLevel: 'error', plugins: [react(), pdfAssets()],
    build: { outDir, emptyOutDir: isAlone, copyPublicDir: isAlone, rolldownOptions: { input: fileURLToPath(new URL('./harness.html', import.meta.url)) } },
  });
}

export async function serveOriginalDemo(outDir: string, port: number) {
  await buildOriginalDemo(outDir);
  // The server of the tests sends the headers of the real host, with its rules for scripts and connections.
  const server = spawn(process.execPath, [script, String(port), outDir], { stdio: ['ignore', 'pipe', 'inherit'] });
  await once(server.stdout, 'data');
  return { url: `http://127.0.0.1:${port}/harness`, close: () => server.kill() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , port = '4233', folder = 'test-results/original-demo'] = process.argv;
  if (port === 'build') await buildOriginalDemo(resolve(folder));
  else console.log((await serveOriginalDemo(resolve(folder), Number(port))).url);
}
