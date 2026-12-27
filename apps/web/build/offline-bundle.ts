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
export function addressOf(path: string) {
  if (!path.endsWith('.html')) return `/${path}`;
  return `/${path.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')}`;
}

export type FileGroup = 'app' | 'recognition' | 'dictionary' | 'pictures';

/** What a file is for, so that the setup can say what it saves. */
export function groupOf(path: string): FileGroup {
  if (path.startsWith('dictionary/')) return 'dictionary';
  if (/traineddata|tesseract/.test(path)) return 'recognition';
  return /\.(webp|avif|jpe?g|mp3|ogg)$/.test(path) ? 'pictures' : 'app';
}

const sha256 = (...parts: (string | Buffer)[]) => parts.reduce((hash, part) => hash.update(part), createHash('sha256'));
const isPage = (path: string) => path.endsWith('.html');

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
        const contents = new Map<string, Buffer>();
        for (const path of await filesIn(dir)) contents.set(path, await readFile(join(dir, path)));

        // One name for everything in this version, so that a page can tell which one it belongs to.
        const build = sha256(worker, ...[...contents].flatMap(([path, bytes]) => [path, sha256(bytes).digest()])).digest('hex').slice(0, 24);
        const sizes: Record<FileGroup, number> = { app: 0, recognition: 0, dictionary: 0, pictures: 0 };
        for (const [path, bytes] of contents) sizes[groupOf(path)] += bytes.byteLength;
        const note = `<meta name="app-build" content="${build}" data-sizes="${Object.values(sizes).join(' ')}">`;
        for (const [path, bytes] of contents) {
          if (!isPage(path)) continue;
          const page = Buffer.from(bytes.toString('utf8').replace('</head>', `${note}</head>`));
          contents.set(path, page);
          await writeFile(join(dir, path), page);
        }

        const files = [...contents].map(([path, bytes]) => ({
          url: addressOf(path), bytes: bytes.byteLength, hash: sha256(bytes).digest('base64'),
        }));
        const appPage = contents.has('app.html') ? '/app' : '/';
        await writeFile(join(dir, workerFile), `self.__offlineFiles = ${JSON.stringify({ build, appPage, files })};\n${worker}`);
      },
    },
  };
}
