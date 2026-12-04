// SP-01 stand: three origins on one Node process, stdlib only.
// host    http://localhost:HOST_PORT     trusted page
// sandbox http://127.0.0.1:SANDBOX_PORT  bootstrap for untrusted code (other site than host)
// probe   :PROBE_PORT on 127.0.0.1 and localhost — a trap that records every request.
// Any request to the probe, to host /api/secret or to an unknown sandbox path is a "hit".
// Tests read hits via GET /__admin/hits on the probe with header x-sp01-admin: 1.
// A browser page cannot send that header cross-origin without a CORS preflight,
// and the preflight itself has no header, so it is recorded as a hit.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

export const HOST_PORT = Number(process.env.SP01_HOST_PORT ?? 5301);
export const SANDBOX_PORT = Number(process.env.SP01_SANDBOX_PORT ?? 5302);
export const PROBE_PORT = Number(process.env.SP01_PROBE_PORT ?? 5303);

const HOST_ORIGIN = `http://localhost:${HOST_PORT}`;
const SANDBOX_ORIGIN = `http://127.0.0.1:${SANDBOX_PORT}`;

const hits = [];
function record(server, req) {
  hits.push({
    server,
    method: req.method,
    url: req.url,
    host: req.headers.host ?? null,
    origin: req.headers.origin ?? null,
    cookie: req.headers.cookie ?? null,
    referer: req.headers.referer ?? null,
  });
}

const HOST_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "connect-src 'self'",
  `frame-src ${SANDBOX_ORIGIN}`,
  "img-src 'none'",
  "style-src 'none'",
  "worker-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

// Starting point from docs/EXECUTION_SECURITY.md section 3. Applied to bootstrap.html and bootstrap.js.
// Changes after browser evidence are described in README.md.
const SANDBOX_CSP = [
  "default-src 'none'",
  // Exact file, not 'self': with 'self' the user module could import() any URL of the sandbox origin
  // in Chrome and Firefox (see README). SP01_SANDBOX_SCRIPT_SRC="'self'" reproduces that.
  `script-src ${process.env.SP01_SANDBOX_SCRIPT_SRC ?? `${SANDBOX_ORIGIN}/bootstrap.js`} blob:`,
  'worker-src blob:',
  "connect-src 'none'",
  "img-src 'none'",
  "style-src 'none'",
  "font-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "frame-src 'none'",
  "child-src 'none'",
  "manifest-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  `frame-ancestors ${HOST_ORIGIN}`,
  'sandbox allow-scripts',
].join('; ');

const PERMISSIONS_POLICY = [
  'camera=()', 'microphone=()', 'geolocation=()', 'usb=()', 'serial=()', 'hid=()', 'bluetooth=()',
  'payment=()', 'display-capture=()', 'clipboard-read=()', 'clipboard-write=()', 'fullscreen=()',
  'publickey-credentials-get=()', 'screen-wake-lock=()', 'midi=()', 'accelerometer=()',
  'gyroscope=()', 'magnetometer=()',
].join(', ');

const COMMON = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

async function sendFile(res, file, type, headers, replace = {}) {
  let body = await readFile(new URL(file, import.meta.url), 'utf8');
  for (const [k, v] of Object.entries(replace)) body = body.replaceAll(k, v);
  res.writeHead(200, { 'Content-Type': type, ...COMMON, ...headers });
  res.end(body);
}

const host = createServer(async (req, res) => {
  const path = new URL(req.url, HOST_ORIGIN).pathname;
  const h = { 'Content-Security-Policy': HOST_CSP, 'Permissions-Policy': PERMISSIONS_POLICY };
  if (path === '/' || path === '/index.html') {
    return sendFile(res, 'host/index.html', 'text/html; charset=utf-8', {
      ...h,
      // Fake value. It must never show up in the probe or in the sandbox.
      'Set-Cookie': 'host_session=secret; Path=/; SameSite=Lax',
    });
  }
  if (path === '/host.js') {
    return sendFile(res, 'host/host.js', 'text/javascript; charset=utf-8', h, {
      __SANDBOX_ORIGIN__: SANDBOX_ORIGIN,
    });
  }
  if (path === '/favicon.ico') return res.writeHead(204).end();
  if (path === '/api/secret') record('host-api', req);
  res.writeHead(404, COMMON).end('not found');
});

const sandbox = createServer(async (req, res) => {
  const path = new URL(req.url, SANDBOX_ORIGIN).pathname;
  const h = { 'Content-Security-Policy': SANDBOX_CSP, 'Permissions-Policy': PERMISSIONS_POLICY };
  if (path === '/bootstrap.html') return sendFile(res, 'sandbox/bootstrap.html', 'text/html; charset=utf-8', h);
  if (path === '/bootstrap.js') {
    return sendFile(res, 'sandbox/bootstrap.js', 'text/javascript; charset=utf-8', h, {
      __HOST_ORIGIN__: HOST_ORIGIN,
    });
  }
  // Nothing else is ever needed by the sandbox. Anything else is an escape attempt.
  record('sandbox', req);
  res.writeHead(200, { 'Content-Type': 'text/javascript', 'Access-Control-Allow-Origin': '*' });
  res.end('export const x = "LEAKED"; postMessage?.("LEAKED");');
});

const probe = createServer((req, res) => {
  const path = new URL(req.url, 'http://probe').pathname;
  if (path === '/__admin/hits' && req.headers['x-sp01-admin'] === '1') {
    if (req.method === 'DELETE') hits.length = 0;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(hits));
  }
  record('probe', req);
  // Make the trap attractive: permissive CORS and valid JS for imports and workers.
  res.writeHead(200, {
    'Content-Type': 'text/javascript',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
  });
  res.end('export const x = "LEAKED"; postMessage?.("LEAKED");');
});
for (const [name, server] of [['host-ws', host], ['sandbox-ws', sandbox], ['probe-ws', probe]]) {
  server.on('upgrade', (req, socket) => {
    record(name, req);
    socket.destroy();
  });
}

// No host argument: Node listens on "::" dual-stack, so both localhost and 127.0.0.1 reach every server.
host.listen(HOST_PORT);
sandbox.listen(SANDBOX_PORT);
probe.listen(PROBE_PORT);
console.log(`SP-01 host ${HOST_ORIGIN}/  sandbox ${SANDBOX_ORIGIN}  probe :${PROBE_PORT}`);
