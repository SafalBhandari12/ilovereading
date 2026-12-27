import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';
import { bundledNotices } from './notices.ts';

const workerFile = 'reader-lab-sw.js';

/** Files for the web host or for search engines. The app never asks for them. */
const hostFiles = /^(404\.html|_headers|_redirects|_routes\.json|robots\.txt|sitemap\.xml|\.well-known\/.*|social-.*|.*\.map|reader-lab-sw\.js)$/;

/** The address that the host serves a file at. Hosts leave out ".html" and redirect to the short form. */
function addressOf(path: string) {
  if (!path.endsWith('.html')) return `/${path}`;
  return `/${path.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')}`;
}

const sha256 = (...parts: (string | Buffer)[]) => parts.reduce((hash, part) => hash.update(part), createHash('sha256'));

async function filesIn(folder: string) {
  return (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .filter((path) => !hostFiles.test(path))
    .sort();
}

/**
 * Lists every file of the finished build for the offline worker. The whole folder counts, so a part of the
 * app that is loaded late cannot be forgotten. With a landing page, that page becomes the root of the
 * site and the app moves to /app. Until there is one, the app is at both.
 */
export function offlineBundle(): Plugin {
  return {
    name: 'offline-bundle',
    apply: 'build',
    writeBundle: {
      order: 'post',
      sequential: true,
      async handler({ dir }) {
        if (!dir) throw new Error('The offline files need a build folder.');
        if (existsSync(join(dir, 'landing.html'))) {
          await rename(join(dir, 'index.html'), join(dir, 'app.html'));
          await rename(join(dir, 'landing.html'), join(dir, 'index.html'));
        }
        await mkdir(join(dir, 'licenses'), { recursive: true });
        await writeFile(join(dir, 'licenses/THIRD-PARTY.txt'), await bundledNotices());

        const worker = await readFile(new URL('./offline-worker.js', import.meta.url), 'utf8');
        const assets = await Promise.all((await filesIn(dir)).map(async (path) => {
          const bytes = await readFile(join(dir, path));
          return { url: addressOf(path), bytes: bytes.byteLength, integrity: `sha256-${sha256(bytes).digest('base64')}` };
        }));
        const version = sha256(worker, JSON.stringify(assets)).digest('hex').slice(0, 24);
        await writeFile(join(dir, workerFile), `self.__offlineLab = ${JSON.stringify({ cacheName: `reader-lab-${version}`, assets })};\n${worker}`);
      },
    },
  };
}
