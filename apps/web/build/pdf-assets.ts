import { createRequire } from 'node:module';
import { readFile, readdir } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Plugin } from 'vite';
import { pdfAssetFolder, pdfAssetVersion } from '../src/pdf-assets.ts';

export const pdfPackage = createRequire(new URL('../package.json', import.meta.url)).resolve('pdfjs-dist/package.json').replace(/package\.json$/, '');

/**
 * Files that PDF.js fetches by name. Left out on purpose: the Liberation fonts, whose licence
 * the owner has not decided on, the script fallbacks for browsers without WebAssembly, and
 * the interpreter for scripts in PDFs, which the reader never runs.
 */
async function pdfAssetFiles() {
  const cmaps = (await readdir(join(pdfPackage, 'cmaps'))).filter((name) => name.endsWith('.bcmap')).map((name) => `cmaps/${name}`);
  const fonts = (await readdir(join(pdfPackage, 'standard_fonts'))).filter((name) => /^Foxit.*\.pfb$/.test(name))
    .map((name) => `standard_fonts/${name}`);
  return ['wasm/openjpeg.wasm', 'wasm/jbig2.wasm', 'wasm/qcms_bg.wasm', ...cmaps, ...fonts];
}

/** Serves the PDF.js decoders, character maps and symbol fonts from this site, under a versioned path. */
export function pdfAssets(): Plugin {
  return {
    name: 'pdf-assets',
    async buildStart() {
      const { version } = JSON.parse(await readFile(join(pdfPackage, 'package.json'), 'utf8')) as { version: string };
      if (version !== pdfAssetVersion) throw new Error(`src/pdf-assets.ts names PDF.js ${pdfAssetVersion}, but ${version} is installed.`);
    },
    async configureServer(server) {
      const files = new Map((await pdfAssetFiles()).map((file) => [`/${pdfAssetFolder}/${basename(file)}`, file]));
      server.middlewares.use((request, response, next) => {
        const file = files.get(request.url ?? '');
        if (!file) return next();
        readFile(join(pdfPackage, file)).then((bytes) => response.end(bytes), next);
      });
    },
    async generateBundle() {
      for (const file of await pdfAssetFiles()) {
        this.emitFile({ type: 'asset', fileName: `${pdfAssetFolder}/${basename(file)}`, source: await readFile(join(pdfPackage, file)) });
      }
    },
  };
}
