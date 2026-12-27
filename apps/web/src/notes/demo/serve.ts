// Builds the demo page with the production bundler and serves it with the headers of the real host.
// By hand: node apps/web/src/notes/demo/serve.ts [port]
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, preview } from 'vite';

const root = fileURLToPath(new URL('./', import.meta.url));

/** The headers for all paths, such as the Content Security Policy. */
async function hostHeaders() {
  const text = await readFile(new URL('../../../public/_headers', import.meta.url), 'utf8');
  const [, ...lines] = text.split(/\r?\n(?=\S)/)[0]!.split(/\r?\n/);
  return Object.fromEntries(lines.filter((line) => line.includes(':')).map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]));
}

export async function serveNotesDemo(outDir: string, port = 0) {
  await build({
    configFile: false, root, publicDir: false, logLevel: 'error', plugins: [react()],
    build: { outDir, emptyOutDir: true, rolldownOptions: { input: fileURLToPath(new URL('./harness.html', import.meta.url)) } },
  });
  const server = await preview({
    configFile: false, root, publicDir: false, logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port, headers: await hostHeaders() },
  });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('The demo server has no port.');
  return {
    url: `http://127.0.0.1:${address.port}/harness.html`,
    close: () => new Promise<void>((resolve) => { server.httpServer.close(() => resolve()); }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serveNotesDemo(fileURLToPath(new URL('../../../../../test-results/notes-demo', import.meta.url)), Number(process.argv[2] ?? 4235));
  console.log(url);
}
