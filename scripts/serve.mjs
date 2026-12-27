// Serves a finished build the way the real host will: with the headers of `_headers`, and
// the app page only for app addresses. A missing file is a 404, never the app page.
// Usage: node scripts/serve.mjs [port] [folder]
/* global process, URL, console */
import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const port = Number(process.argv[2] ?? 4173);
const root = resolve(process.argv[3] ?? join('apps/web', process.env.READER_OUT_DIR ?? 'dist'));

const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.pdf': 'application/pdf',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.woff2': 'font/woff2', '.xml': 'application/xml',
};

/** The rules of a Cloudflare `_headers` file: a path on its own line, its headers indented below it. */
function parseHeaders(text) {
  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) rules.push({ path: line.trim(), headers: [] });
    else rules.at(-1).headers.push([line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]);
  }
  return rules;
}

const rules = parseHeaders(await readFile(join(root, '_headers'), 'utf8'));
// A build without this page would get the landing page and status 200 from the real host.
const notFound = await readFile(join(root, '404.html')).catch(() => '');
const matches = (rule, path) => (rule.endsWith('*') ? path.startsWith(rule.slice(0, -1)) : path === rule);

async function find(path) {
  const file = resolve(root, `.${path}`);
  if (file !== root && !file.startsWith(root + sep)) return null;
  for (const candidate of [file, join(file, 'index.html'), ...(extname(file) ? [] : [`${file}.html`])]) {
    const found = await stat(candidate).catch(() => null);
    if (found?.isFile()) return { file: candidate, size: found.size };
  }
  if (!/^\/app(\/|$)/.test(path) || extname(path)) return null;
  // With a landing page the app has its own file. Without one it is the only page.
  return await find('/app.html') ?? find('/index.html');
}

createServer(async (request, response) => {
  let path;
  try {
    path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  // Like the real host: a page has one address, and its file name only leads there.
  if (/\.html$/.test(path) && await find(path)) {
    response.writeHead(308, { Location: path.replace(/(index)?\.html$/, '') || '/' }).end();
    return;
  }
  for (const rule of rules) if (matches(rule.path, path)) for (const [name, value] of rule.headers) response.setHeader(name, value);
  const found = request.method === 'GET' || request.method === 'HEAD' ? await find(path) : null;
  if (!found || path === '/_headers') {
    response.removeHeader('Cache-Control');
    response.writeHead(404, { 'Content-Type': types['.html'] }).end(notFound);
    return;
  }
  response.writeHead(200, { 'Content-Type': types[extname(found.file)] ?? 'application/octet-stream', 'Content-Length': found.size });
  if (request.method === 'HEAD') response.end();
  else createReadStream(found.file).pipe(response).on('error', () => response.destroy());
}).listen(port, '127.0.0.1', () => console.log(`Serving ${root} at http://127.0.0.1:${port}`));
