// Test-only servers, stdlib only. Started by Playwright (playwright.config.mjs).
// host     http://localhost:5321   host fixture with a strict CSP and a fake session cookie.
//          The same server as http://127.0.0.1:5321 is a host that is NOT in the sandbox allowlist.
// sandbox  http://127.0.0.1:5322   the real sandbox, built by the CLI into e2e/dist/sandbox, with the real headers.
// fakes    http://127.0.0.1:5323   fake sandboxes, and /loose/: the real build with frame-ancestors
//          that also lets in 127.0.0.1:5321, so only the bootstrap's own origin check can stop it.
// probe    http://127.0.0.1:5324   request log. Tests read it with header x-ce-admin: 1.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { sandboxHeaders } from '@challenge-engine/sandbox/headers';
import { createSandboxServer } from '../serve.mjs';

export const PORTS = { host: 5321, sandbox: 5322, fakes: 5323, probe: 5324 };
const HOST = `http://localhost:${PORTS.host}`;
const SANDBOX = `http://127.0.0.1:${PORTS.sandbox}`;
const FAKES = `http://127.0.0.1:${PORTS.fakes}`;
const FOREIGN_HOST = `http://127.0.0.1:${PORTS.host}`;

const dir = (path) => fileURLToPath(new URL(path, import.meta.url));
const requests = [];

function record(server, req) {
  requests.push({
    server,
    method: req.method,
    path: new URL(req.url ?? '/', 'http://x').pathname,
    cookie: req.headers.cookie ?? null,
    referer: req.headers.referer ?? null,
    origin: req.headers.origin ?? null,
  });
}

/** `replace`: text to put into the file, for templates. */
async function send(res, file, type, headers, replace = {}) {
  try {
    let body = await readFile(dir(file), 'utf8');
    for (const [from, to] of Object.entries(replace)) body = body.replaceAll(from, to);
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
    res.end(body);
  } catch {
    res.writeHead(500).end();
  }
}

const HTML = 'text/html; charset=utf-8';
const JS = 'text/javascript; charset=utf-8';

const hostCsp = [
  "default-src 'none'",
  "script-src 'self'",
  "connect-src 'none'",
  `frame-src ${SANDBOX} ${FAKES}`,
  "img-src 'none'",
  "style-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const { server: sandbox, origin, manifests } = createSandboxServer({
  dir: dir('dist/sandbox'),
  onRequest: (req) => record('sandbox', req),
});
if (origin !== SANDBOX || manifests.length !== 1) throw new Error(`e2e/dist/sandbox: expected one build for ${SANDBOX}`);
const [manifest] = manifests;
// The files of the one build, for the loose copy.
const built = (name) => `dist/sandbox${new URL(name, manifest.htmlUrl).pathname}`;

const host = createServer((req, res) => {
  record('host', req);
  const path = new URL(req.url ?? '/', HOST).pathname;
  const headers = { 'Content-Security-Policy': hostCsp, 'Referrer-Policy': 'strict-origin-when-cross-origin' };
  if (path === '/') {
    // Fake value. It must never reach the sandbox.
    const page = { ...headers, 'Set-Cookie': 'host_session=secret; Path=/; SameSite=Lax' };
    return send(res, 'host/index.html', HTML, page, { __CE_SANDBOX_URL__: manifest.htmlUrl });
  }
  if (path === '/host.js') return send(res, 'dist/host/host.js', JS, headers);
  res.writeHead(404).end();
});

const fakeHeaders = {
  'Content-Security-Policy': `default-src 'none'; script-src ${FAKES}/fake.js; frame-ancestors ${HOST}; sandbox allow-scripts`,
};
const looseHeaders = sandboxHeaders({ scriptUrl: `${FAKES}/loose/bootstrap.js`, allowedOrigins: [HOST, FOREIGN_HOST] });

const fakes = createServer((req, res) => {
  record('fakes', req);
  const path = new URL(req.url ?? '/', FAKES).pathname;
  if (path === '/fake.html') return send(res, 'fake/fake.html', HTML, fakeHeaders);
  if (path === '/fake.js') return send(res, 'fake/fake.js', JS, fakeHeaders, { __CE_RUNTIME__: manifest.version });
  if (path === '/loose/') return send(res, built('index.html'), HTML, looseHeaders);
  if (path === '/loose/bootstrap.js') return send(res, built('bootstrap.js'), JS, looseHeaders);
  res.writeHead(404).end();
});

const probe = createServer((req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  if (path === '/__admin/requests' && req.headers['x-ce-admin'] === '1') {
    if (req.method === 'DELETE') requests.length = 0;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(requests));
  }
  record('probe', req);
  res.writeHead(404).end();
});
// A WebSocket handshake never reaches the request handler: log it too.
probe.on('upgrade', (req, socket) => {
  record('probe', req);
  socket.destroy();
});

// No host argument: Node listens dual-stack, so both localhost and 127.0.0.1 reach every server.
host.listen(PORTS.host);
sandbox.listen(PORTS.sandbox);
fakes.listen(PORTS.fakes);
probe.listen(PORTS.probe);
