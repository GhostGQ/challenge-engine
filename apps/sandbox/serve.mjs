// Static server for the built sandbox, with the headers from headers.mjs. Node stdlib only.
// For local development and tests. Production uses any static hosting with the same headers.
//
//   CE_ALLOWED_ORIGINS=http://localhost:5173 node serve.mjs
//
// Env: CE_ALLOWED_ORIGINS (hosts that may embed the sandbox), CE_SANDBOX_PORT (default 5320),
// CE_SANDBOX_ORIGIN (public origin, default http://127.0.0.1:<port>), CE_SANDBOX_DIR (default dist).
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseOrigins, sandboxHeaders } from './headers.mjs';

const FILES = {
  '/bootstrap.html': 'text/html; charset=utf-8',
  '/bootstrap.js': 'text/javascript; charset=utf-8',
};

/** Serves only bootstrap.html and bootstrap.js. `onRequest` sees every request first (tests). */
export function createSandboxServer({ dir, origin, allowedOrigins, onRequest = () => {} }) {
  const headers = sandboxHeaders({ scriptUrl: `${origin}/bootstrap.js`, allowedOrigins });
  return createServer((req, res) => {
    onRequest(req);
    const path = new URL(req.url ?? '/', origin).pathname;
    const type = Object.hasOwn(FILES, path) ? FILES[path] : null;
    if (!type) return res.writeHead(404, { 'X-Content-Type-Options': 'nosniff' }).end();
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    readFile(join(dir, path)).then(
      (body) => {
        res.writeHead(200, { 'Content-Type': type, ...headers });
        res.end(req.method === 'HEAD' ? undefined : body);
      },
      () => res.writeHead(500).end(),
    );
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.CE_SANDBOX_PORT ?? 5320);
  const origin = process.env.CE_SANDBOX_ORIGIN ?? `http://127.0.0.1:${port}`;
  const allowedOrigins = parseOrigins(process.env.CE_ALLOWED_ORIGINS ?? '');
  const dir = resolve(process.env.CE_SANDBOX_DIR ?? fileURLToPath(new URL('dist', import.meta.url)));
  createSandboxServer({ dir, origin: parseOrigins(origin)[0], allowedOrigins }).listen(port);
  process.stdout.write(`sandbox ${origin}/bootstrap.html, hosts: ${allowedOrigins.join(' ') || 'none'}\n`);
}
