import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** Shows the landing page at the root while developing, as the finished site does. See offline-bundle.ts. */
export function landingInDev(): Plugin {
  return {
    name: 'landing-in-dev',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, _response, next) => {
        const isRoot = request.url === '/' || request.url?.startsWith('/?');
        if (isRoot && existsSync(fileURLToPath(new URL('../landing.html', import.meta.url)))) request.url = '/landing.html';
        next();
      });
    },
  };
}
