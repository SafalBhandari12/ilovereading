// Builds the test page with the production bundler and serves it.
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { build, preview } from 'vite';

const root = fileURLToPath(new URL('./', import.meta.url));
const publicDir = fileURLToPath(new URL('../../../public', import.meta.url));

export async function serveTourDemo(outDir: string) {
  await build({
    configFile: false, root, publicDir, logLevel: 'error', plugins: [react()],
    build: { outDir, emptyOutDir: true, rolldownOptions: { input: fileURLToPath(new URL('./harness.html', import.meta.url)) } },
  });
  const server = await preview({ configFile: false, root, publicDir: false, logLevel: 'error', build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw new Error('The test page has no port.');
  return {
    url: `http://127.0.0.1:${address.port}/harness.html`,
    close: () => new Promise<void>((resolve) => { server.httpServer.close(() => resolve()); }),
  };
}
