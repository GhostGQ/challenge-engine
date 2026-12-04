// Static server for a sandbox folder made by `challenge-engine-sandbox build`, for local development and
// tests. Node stdlib only. Every deployment in the folder is served at its own path with the headers of
// @challenge-engine/sandbox/headers, exactly what the CLI writes into _headers and nginx.conf.
// The origin and port come from the manifests. Production uses any static hosting (docs/DEPLOY_SANDBOX.md).
//
//   CE_SANDBOX_DIR=dist node serve.mjs
import { readdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { sandboxHeaders } from '@challenge-engine/sandbox/headers';

const TYPES = {
  'index.html': 'text/html; charset=utf-8',
  'bootstrap.js': 'text/javascript; charset=utf-8',
  'manifest.json': 'application/json; charset=utf-8',
};

/** The manifests of every deployment in `dir`. Throws if there is none or they are for different origins. */
export function readArtifact(dir) {
  const manifests = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => JSON.parse(readFileSync(join(dir, entry.name, 'manifest.json'), 'utf8')));
  const origins = new Set(manifests.map((manifest) => new URL(manifest.htmlUrl).origin));
  if (origins.size !== 1) throw new Error(`${dir}: expected sandbox builds for one origin, found ${[...origins].join(', ') || 'none'}`);
  return { origin: [...origins][0], manifests };
}

/** Serves the deployments in `dir`. Every other path is 404. `onRequest` sees every request first (tests). */
export function createSandboxServer({ dir, onRequest = () => {} }) {
  const { origin, manifests } = readArtifact(dir);
  const routes = new Map();
  for (const manifest of manifests) {
    const headers = sandboxHeaders({ scriptUrl: manifest.scriptUrl, allowedOrigins: manifest.hosts });
    const base = new URL(manifest.htmlUrl).pathname;
    for (const name of Object.keys(TYPES)) {
      const file = join(dir, base, name);
      const route = { file, headers: { 'Content-Type': TYPES[name], ...headers } };
      routes.set(`${base}${name}`, route);
      if (name === 'index.html') routes.set(base, route);
    }
  }
  const server = createServer((req, res) => {
    onRequest(req);
    const route = routes.get(new URL(req.url ?? '/', origin).pathname);
    if (!route) return res.writeHead(404, { 'X-Content-Type-Options': 'nosniff' }).end();
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    readFile(route.file).then(
      (body) => {
        res.writeHead(200, route.headers);
        res.end(req.method === 'HEAD' ? undefined : body);
      },
      () => res.writeHead(500).end(),
    );
  });
  return { server, origin, manifests };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.env.CE_SANDBOX_DIR ?? fileURLToPath(new URL('dist', import.meta.url)));
  const { server, origin, manifests } = createSandboxServer({ dir });
  server.listen(Number(new URL(origin).port || 80));
  for (const manifest of manifests) process.stdout.write(`sandbox ${manifest.htmlUrl}, hosts: ${manifest.hosts.join(' ')}\n`);
}
