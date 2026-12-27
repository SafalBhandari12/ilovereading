import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pdfAssetVersion } from '../src/pdf-assets.ts';
import { pdfPackage } from './pdf-assets.ts';

const pdfAssetLicences = [
  ['OpenJPEG, JPEG 2000 decoder', ['wasm/LICENSE_OPENJPEG', 'wasm/LICENSE_PDFJS_OPENJPEG']],
  ['PDFium, JBIG2 and fax decoder', ['wasm/LICENSE_JBIG2', 'wasm/LICENSE_PDFJS_JBIG2']],
  ['qcms, colour profiles', ['wasm/LICENSE_QCMS', 'wasm/LICENSE_PDFJS_QCMS']],
  ['Adobe character maps', ['cmaps/LICENSE']],
  ['Foxit fonts', ['standard_fonts/LICENSE_FOXIT']],
] as const;

/** Licence texts of the packages compiled into the scripts. Assets with their own folder carry their own. */
export async function bundledNotices() {
  const app = createRequire(new URL('../package.json', import.meta.url));
  const reactDom = createRequire(app.resolve('react-dom'));
  const packages = [['react', app], ['react-dom', app], ['scheduler', reactDom], ['hash-wasm', app], ['pdfjs-dist', app]] as const;
  const notices = await Promise.all(packages.map(async ([name, require]) => {
    const entry = require.resolve(name).replaceAll('\\', '/');
    const folder = entry.slice(0, entry.lastIndexOf(`/node_modules/${name}/`) + `/node_modules/${name}/`.length);
    const { version } = JSON.parse(await readFile(`${folder}package.json`, 'utf8')) as { version: string };
    return `${name} ${version}\n\n${(await readFile(`${folder}LICENSE`, 'utf8')).trim()}\n`;
  }));
  const assetNotices = await Promise.all(pdfAssetLicences.map(async ([name, files]) => {
    const texts = await Promise.all(files.map(async (file) => (await readFile(join(pdfPackage, file), 'utf8')).trim()));
    return `${name}, from pdfjs-dist ${pdfAssetVersion}\n\n${texts.join('\n\n')}\n`;
  }));
  return [...notices, ...assetNotices].join(`\n${'-'.repeat(72)}\n\n`);
}
