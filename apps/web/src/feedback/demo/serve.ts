// Builds the demo page with the production bundler and serves it with the headers of the real host.
// By hand: node apps/web/src/feedback/demo/serve.ts [port]
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, preview } from 'vite';

const root = fileURLToPath(new URL('./', import.meta.url));

export async function serveFeedbackDemo(outDir: string, port = 0) {
  const shared = { configFile: false, root, publicDir: false, logLevel: 'error' } as const;
  await build({
    ...shared, plugins: [react()],
    build: { outDir, emptyOutDir: true, rolldownOptions: { input: fileURLToPath(new URL('./harness.html', import.meta.url)) } },
  });
  const policy = /Content-Security-Policy: (.+)/.exec(await readFile(new URL('../../../public/_headers', import.meta.url), 'utf8'))?.[1];
  if (!policy) throw new Error('The content policy is missing in _headers.');
  const server = await preview({
    ...shared, build: { outDir }, preview: { host: '127.0.0.1', port, headers: { 'Content-Security-Policy': policy.trim() } },
  });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('The demo server has no port.');
  return {
    url: `http://127.0.0.1:${address.port}/harness.html`,
    close: () => new Promise<void>((resolve) => { server.httpServer.close(() => resolve()); }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serveFeedbackDemo(fileURLToPath(new URL('../../../../../test-results/feedback-demo', import.meta.url)), Number(process.argv[2] ?? 4238));
  console.log(url);
}
