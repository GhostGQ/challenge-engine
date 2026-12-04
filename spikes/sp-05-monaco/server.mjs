// SP-05 static server for the built stand (dist/), stdlib only.
// The same files under three prefixes, each with its own Content-Security-Policy:
//   /open/     no CSP
//   /strict/   strict host CSP from the task
//   /attr/     strict CSP + inline style attributes only (style-src-attr 'unsafe-inline')
//   /relaxed/  strict CSP + style-src 'unsafe-inline', the minimal extra permission found by the tests
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

export const PORT = Number(process.env.SP05_PORT ?? 5311);

const STRICT = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
];
const CSP = {
  open: null,
  strict: STRICT.join('; '),
  attr: [...STRICT, "style-src-attr 'unsafe-inline'"].join('; '),
  relaxed: STRICT.map((d) => (d.startsWith('style-src') ? "style-src 'self' 'unsafe-inline'" : d)).join('; '),
};

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.ttf': 'font/ttf',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
const DIST = new URL('./dist/', import.meta.url);

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, `http://localhost:${PORT}`);
  const [, mode, ...rest] = pathname.split('/');
  if (!(mode in CSP)) return res.writeHead(404).end('not found');
  const url = new URL(rest.join('/') || 'index.html', DIST);
  // `%2e%2e` also counts as `..` in URLs: check the resolved path, not the input.
  if (!url.href.startsWith(DIST.href)) return res.writeHead(400).end('bad path');
  const file = url.pathname;
  try {
    const body = await readFile(url);
    const headers = { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' };
    if (CSP[mode]) headers['Content-Security-Policy'] = CSP[mode];
    res.writeHead(200, headers).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(PORT, '127.0.0.1');
console.log(`SP-05 stand http://127.0.0.1:${PORT}/open/`);
