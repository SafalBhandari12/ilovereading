// Checks a finished build before it goes to the host: every file has a known origin, every package a
// licence that fits, and nothing breaks a limit of Cloudflare Pages.
// Usage: node scripts/check-assets.mjs [folder]   (default: apps/web/dist, or READER_OUT_DIR)
//        node scripts/check-assets.mjs [folder] --site https://example.org
// The second form also asks a site for every file, and compares what it sends with the build.
/* global process, console, fetch, URL */
import { Buffer } from 'node:buffer';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const [first, second, third] = process.argv.slice(2);
const site = first === '--site' ? second : second === '--site' ? third : undefined;
if (process.argv.includes('--site') && !site) throw new Error('--site needs the address of the site, for example https://example.org');
const folder = resolve((first !== '--site' && first) || join(root, 'apps/web', process.env.READER_OUT_DIR ?? 'dist'));

/** Free plan. https://developers.cloudflare.com/pages/platform/limits/, read on 2026-12-27. */
const limits = { files: 20_000, fileBytes: 25 * 1024 * 1024, headerRules: 100, headerLine: 2000 };
/** Licences that ask for a notice and nothing else. */
const shippedLicences = ['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC'];
/** Tools that build or test the app and are never part of it. */
const toolLicences = [...shippedLicences, 'BlueOak-1.0.0', 'MPL-2.0', '0BSD', 'CC0-1.0', 'CC-BY-4.0', 'Python-2.0'];

const problems = [];
const mebibytes = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
const read = (path) => readFile(join(root, path), 'utf8');

/** The table between the two marks says where each file comes from. `[hash]` stands for eight signs. */
function readOrigins(text) {
  const table = text.split('<!-- shipped files -->')[1]?.split('<!-- end of shipped files -->')[0];
  if (!table) throw new Error('docs/ASSET_LICENSES.md has no list of shipped files.');
  return [...table.matchAll(/^\| `([^`]+)` \| (.+?) \|/gm)].map(([, pattern, origin]) => ({ pattern, origin, matcher: matcherOf(pattern), count: 0 }));
}

function matcherOf(pattern) {
  const source = pattern.split(/(\[hash\]|\*|\{[^}]+\})/).map((part) => {
    if (part === '[hash]') return '[\\w-]{8}';
    if (part === '*') return '[^/]*';
    if (part.startsWith('{')) return `(?:${part.slice(1, -1).split(',').map(escaped).join('|')})`;
    return escaped(part);
  });
  return new RegExp(`^${source.join('')}$`);
}

function escaped(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function filesOf(directory) {
  const entries = await readdir(directory, { recursive: true, withFileTypes: true });
  return Promise.all(entries.filter((entry) => entry.isFile()).map(async (entry) => {
    const path = join(entry.parentPath, entry.name);
    return { path: relative(directory, path).replaceAll('\\', '/'), bytes: (await stat(path)).size };
  }));
}

function checkFiles(files, origins) {
  if (files.length > limits.files) problems.push(`${files.length} files. The free plan allows ${limits.files}.`);
  for (const { path, bytes } of files) {
    if (bytes > limits.fileBytes) problems.push(`${path} has ${mebibytes(bytes)}. The limit is ${mebibytes(limits.fileBytes)}.`);
    const origin = origins.find(({ matcher }) => matcher.test(path));
    if (origin) origin.count += 1;
    else problems.push(`${path} is not in the list of shipped files in docs/ASSET_LICENSES.md.`);
  }
  for (const { pattern, count } of origins) if (count === 0) problems.push(`Nothing in the build matches ${pattern}. Remove it from docs/ASSET_LICENSES.md, or find out why it is gone.`);
}

async function checkHost(files) {
  const names = new Set(files.map(({ path }) => path));
  // Without it the host answers a wrong address with the landing page and the status 200, and the browser
  // would keep that for a year in the place of a script.
  if (!names.has('404.html')) problems.push('404.html is missing. Cloudflare Pages would answer every missing file with the landing page.');
  for (const name of ['index.html', 'app.html', '_headers', 'reader-lab-sw.js']) if (!names.has(name)) problems.push(`${name} is missing.`);
  if (!names.has('_headers')) return;
  const lines = (await readFile(join(folder, '_headers'), 'utf8')).split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith('#'));
  const rules = lines.filter((line) => !/^\s/.test(line)).length;
  if (rules > limits.headerRules) problems.push(`_headers has ${rules} rules. The limit is ${limits.headerRules}.`);
  for (const line of lines) if (line.length > limits.headerLine) problems.push(`A line of _headers has ${line.length} signs. The limit is ${limits.headerLine}.`);
}

/** The host leaves out ".html" and sends everybody to the short address. */
const addressOf = (path) => `/${path.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '')}`;

/** Any change on the way, even a useful one, makes the offline setup refuse the file. */
async function checkSite(origin, files) {
  const queue = files.filter(({ path }) => path !== '_headers' && path !== '404.html');
  const get = (path) => fetch(new URL(path, origin), { redirect: 'manual' });
  const work = async () => {
    for (let file = queue.pop(); file; file = queue.pop()) {
      const address = addressOf(file.path);
      const response = await get(address);
      const isSame = response.status === 200 && Buffer.from(await response.arrayBuffer()).equals(await readFile(join(folder, file.path)));
      if (!isSame) problems.push(`${origin}${address} answers ${response.status}, and not with the file of this build.`);
      if (!response.headers.get('content-security-policy')) problems.push(`${origin}${address} has no content policy.`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
  for (const path of ['/missing', '/assets/missing.js', '/_headers', '/dictionary/en/shards/missing.bin']) {
    const response = await get(path);
    if (response.status !== 404) problems.push(`${origin}${path} answers ${response.status} in the place of 404.`);
    if (/immutable|max-age=[1-9]/.test(response.headers.get('cache-control') ?? '')) problems.push(`${origin}${path} may be kept by the browser, although it does not exist.`);
  }
}

const licenceOf = ({ license, licenses }) => (typeof license === 'string' ? license : license?.type ?? licenses?.map(({ type }) => type).join(' OR ') ?? 'none');
/** An "OR" leaves the choice to us. An "AND" does not. */
const fits = (licence, allowed) => licence.replace(/[()]/g, '').split(' OR ').some((choice) => choice.split(' AND ').every((part) => allowed.includes(part.trim())));

/** Everything that pnpm has installed, by name and version. */
async function installedPackages() {
  const store = join(root, 'node_modules/.pnpm');
  const found = new Map();
  await Promise.all((await readdir(store)).filter((name) => name.includes('@')).map(async (name) => {
    const modules = join(store, name, 'node_modules');
    // The package itself is a folder. What it needs are links to other folders. Long names of `name` are cut.
    const folders = (await readdir(modules, { withFileTypes: true })).flatMap((entry) => (
      entry.name.startsWith('@') ? readdir(join(modules, entry.name), { withFileTypes: true }) : [entry]
    ));
    const own = (await Promise.all(folders)).flat().find((entry) => entry.isDirectory() && !entry.isSymbolicLink() && !entry.name.startsWith('.'));
    const text = own && await readFile(join(own.parentPath, own.name, 'package.json'), 'utf8').catch(() => null);
    if (!text) return problems.push(`The licence of ${name} could not be read.`);
    const details = JSON.parse(text);
    found.set(details.name, [...found.get(details.name) ?? [], details]);
  }));
  return found;
}

/** The packages that the app names, and everything they need in turn. */
async function shippedPackages(installed) {
  const queue = Object.keys(JSON.parse(await read('apps/web/package.json')).dependencies);
  const shipped = new Set();
  for (const name of queue) {
    if (shipped.has(name)) continue;
    shipped.add(name);
    for (const { dependencies = {} } of installed.get(name) ?? []) queue.push(...Object.keys(dependencies));
  }
  return shipped;
}

async function checkPackages(inventory) {
  const installed = await installedPackages();
  const shipped = await shippedPackages(installed);
  for (const [name, versions] of installed) {
    for (const details of versions) {
      const licence = licenceOf(details);
      const isShipped = shipped.has(name);
      if (!fits(licence, isShipped ? shippedLicences : toolLicences)) problems.push(`${name} ${details.version} has the licence ${licence}, which nobody has agreed to.`);
      if (isShipped && !inventory.split('\n').some((line) => line.includes(name) && line.includes(details.version))) {
        problems.push(`${name} ${details.version} belongs to the app, but docs/ASSET_LICENSES.md does not name this version.`);
      }
    }
  }
  return { installed: [...installed.values()].flat().length, shipped: shipped.size };
}

const inventory = await read('docs/ASSET_LICENSES.md');
const origins = readOrigins(inventory);
const files = await filesOf(folder).catch(() => { throw new Error(`There is no build in ${folder}. Run "pnpm build" first.`); });
checkFiles(files, origins);
const [packages] = await Promise.all([checkPackages(inventory), checkHost(files)]);
if (site) await checkSite(new URL(site).origin, files);
const largest = files.reduce((a, b) => (b.bytes > a.bytes ? b : a));

console.log(`${files.length} files of ${limits.files}, ${mebibytes(files.reduce((sum, { bytes }) => sum + bytes, 0))} in all.`);
console.log(`Largest: ${largest.path}, ${mebibytes(largest.bytes)} of ${mebibytes(limits.fileBytes)}.`);
console.log(`${packages.installed} packages installed, ${packages.shipped} of them belong to the app.`);
for (const problem of problems.sort()) console.error(`- ${problem}`);
console.log(problems.length > 0 ? `${problems.length} problems.` : 'No problems.');
process.exitCode = problems.length > 0 ? 1 : 0;
