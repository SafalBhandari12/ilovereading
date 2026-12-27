// Builds the demo page with the production bundler and serves it.
// By hand: node apps/web/src/scenes/demo/serve.ts [port]
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, preview } from 'vite';

const root = fileURLToPath(new URL('./', import.meta.url));

export async function serveScenesDemo(outDir: string, port = 0) {
  const shared = { configFile: false, root, publicDir: false, logLevel: 'error', plugins: [react()] } as const;
  await build({
    ...shared, plugins: [react()],
    build: { outDir, emptyOutDir: true, rolldownOptions: { input: fileURLToPath(new URL('./harness.html', import.meta.url)) } },
  });
  const server = await preview({ configFile: false, root, publicDir: false, logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port } });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('The demo server has no port.');
  return {
    url: `http://127.0.0.1:${address.port}/harness.html`,
    close: () => new Promise<void>((resolve) => { server.httpServer.close(() => resolve()); }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await serveScenesDemo(fileURLToPath(new URL('../../../../../test-results/scenes-demo', import.meta.url)), Number(process.argv[2] ?? 4193));
  console.log(url);
}
