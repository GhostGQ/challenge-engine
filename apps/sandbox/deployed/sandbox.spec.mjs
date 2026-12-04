// (b) A real sandbox deployment in the browsers (docs/DEPLOY_SANDBOX.md, docs/EXECUTION_SECURITY.md section 8).
// The host page is served by Playwright AT CE_HOST_ORIGIN (route), with the e2e host bundle; every request to
// the sandbox goes to the real deployment. Nothing here talks to any other site: the foreign host is `.invalid`
// and also served by Playwright.
import { readFileSync } from 'node:fs';
import { test as base, expect } from '@playwright/test';
import { KIT, MARK, runs, STORAGE_PROBE } from '../e2e/kit.mjs';
import { FOREIGN_HOST, HOST, MISSING, SANDBOX_ORIGIN, SANDBOX_URL } from './env.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const LIMITS = { initMs: 15_000, totalMs: 20_000 };

/** Routes the host origins and records every request of the browser context. Page errors fail the test. */
const test = base.extend({
  net: [
    async ({ context, page }, use) => {
      // `request` also fires for requests the browser blocks before sending (Chromium, CSP).
      // `requestfinished` means an answer came back: the request really left the page.
      const requests = [];
      const finished = [];
      const failed = [];
      context.on('request', (request) => requests.push(request));
      context.on('requestfinished', (request) => finished.push(request.url()));
      context.on('requestfailed', (request) => failed.push(`${request.url()} ${request.failure()?.errorText}`));
      const page404 = [];
      const hostCsp = [
        "default-src 'none'",
        "script-src 'self'",
        "connect-src 'none'",
        `frame-src ${SANDBOX_ORIGIN}`,
        "img-src 'none'",
        "style-src 'none'",
        "worker-src 'none'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'",
      ].join('; ');
      const secure = HOST.startsWith('https:') ? '; Secure' : '';
      const html = read('../e2e/host/index.html').replaceAll('__CE_SANDBOX_URL__', SANDBOX_URL);
      const script = read('../e2e/dist/host/host.js');
      for (const origin of [HOST, FOREIGN_HOST]) {
        await context.route(
          (url) => url.origin === origin,
          (route) => {
            const { pathname } = new URL(route.request().url());
            const headers = { 'Content-Security-Policy': hostCsp, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
            if (pathname === '/') {
              // Fake value. It must never reach the sandbox.
              const cookie = `host_session=secret; Path=/; SameSite=Lax${secure}`;
              return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: { ...headers, 'Set-Cookie': cookie }, body: html });
            }
            if (pathname === '/host.js') return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', headers, body: script });
            page404.push(`${origin}${pathname}`);
            return route.fulfill({ status: 404, body: '' });
          },
        );
      }
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await use({ requests, finished, failed, page404 });
      expect(errors, 'uncaught errors on the host page').toEqual([]);
    },
    { auto: true },
  ],
});

test.skip(Boolean(MISSING), MISSING ?? '');

async function openHost(page, origin = HOST) {
  await page.goto(`${origin}/`);
  await page.waitForFunction(() => window.ce);
}

const manifest = async () => (await fetch(new URL('manifest.json', SANDBOX_URL))).json();

test('handshake: the deployed release and wire, accepted by runner-js', async ({ page }) => {
  const { version, wire } = await manifest();
  await openHost(page);
  const hello = await page.evaluate(async () => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = window.ce.SANDBOX;
    const ready = new Promise((resolve) => {
      window.addEventListener('message', (event) => {
        if (event.source === frame.contentWindow && event.data?.type === 'ce:ready') resolve();
      });
    });
    document.body.append(frame);
    await ready;
    const channel = new MessageChannel();
    const answer = new Promise((resolve) => (channel.port1.onmessage = (event) => resolve(event.data)));
    frame.contentWindow.postMessage({ type: 'ce:connect', wire: 1, nonce: 'n1' }, '*', [channel.port2]);
    const hello = await answer;
    frame.remove();
    return hello;
  });
  expect(hello).toEqual({ type: 'hello', wire, nonce: 'n1', runtime: version, profiles: [{ id: 'js-function', version: 1 }] });
  const initialized = await page.evaluate(async () => {
    const runner = window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX });
    const out = await runner.initialize().then(() => 'ok', (error) => error.message);
    await runner.dispose();
    return out;
  });
  expect(initialized).toBe('ok');
});

test('runs: accepted, wrong_answer, an endless loop times out, cancel; every run has a new iframe', async ({ page }) => {
  await openHost(page);
  const good = 'export const sum = (a, b) => a + b;';
  const endless = 'export const sum = () => { for (;;) {} };';
  const steps = [good, 'export const sum = (a, b) => a - b;', endless, good, { solution: endless, cancelMs: 500 }, good];
  const out = await page.evaluate(
    async ({ steps, limits, good }) => {
      const tests = {
        id: 'deployed',
        files: [
          {
            path: 'tests/sum.test.js',
            content: `export default ({ test, expect }) => test('t1', 'sum(2, 3) is 5', ({ solution }) => { expect(solution.sum(2, 3)).toBe(5); });`,
          },
        ],
        requiredTestIds: ['t1'],
      };
      const t = window.ce.controller([window.ce.SANDBOX], limits, { solution: good, tests });
      const out = [];
      for (const step of steps) {
        const { solution, cancelMs } = typeof step === 'string' ? { solution: step } : step;
        t.controller.updateFile('solution.js', solution);
        const pending = t.controller.run();
        if (cancelMs) setTimeout(() => t.controller.cancel(), cancelMs);
        const result = await pending;
        out.push({ status: result.status, trust: result.trust, made: window.ce.framesMade(), frames: window.ce.frames(), runners: t.created() });
      }
      await t.controller.dispose();
      return out;
    },
    { steps, limits: LIMITS, good },
  );
  expect(out).toEqual([
    { status: 'accepted', trust: 'client_reported', made: 1, frames: 0, runners: 1 },
    { status: 'wrong_answer', trust: 'client_reported', made: 2, frames: 0, runners: 1 },
    { status: 'timeout', trust: 'client_reported', made: 3, frames: 0, runners: 1 },
    { status: 'accepted', trust: 'client_reported', made: 4, frames: 0, runners: 1 },
    // Cancel is decided by the core: the iframe is destroyed, the next run gets a new runner.
    { status: 'cancelled', trust: 'client_reported', made: 5, frames: 0, runners: 1 },
    { status: 'accepted', trust: 'client_reported', made: 6, frames: 0, runners: 2 },
  ]);
});

test('storage opened by user code does not carry data from one run to the next', async ({ page }) => {
  await openHost(page);
  const first = await runs(page, [STORAGE_PROBE, STORAGE_PROBE], LIMITS);
  const [third] = await runs(page, [STORAGE_PROBE], LIMITS);
  const seen = [...first, third].map((item) => item.value);
  test.info().annotations.push({ type: 'storage', description: JSON.stringify(seen) });
  expect([...first, third].map((item) => item.status)).toEqual(['accepted', 'accepted', 'accepted']);
  for (const value of seen) expect(JSON.stringify(value)).not.toContain(MARK);
  expect([...first, third].map(({ made, frames }) => ({ made, frames }))).toEqual([
    { made: 1, frames: 0 },
    { made: 2, frames: 0 },
    { made: 3, frames: 0 },
  ]);
});

test('no cookie reaches the sandbox, and the sandbox sets none', async ({ page, context, net }) => {
  await openHost(page);
  await runs(page, ['export const check = () => 1;', 'export const check = () => 2;'], LIMITS);
  expect((await context.cookies(HOST)).map((cookie) => cookie.name)).toEqual(['host_session']);
  expect(await context.cookies(SANDBOX_ORIGIN)).toEqual([]);
  const sandbox = net.requests.filter((request) => new URL(request.url()).origin === SANDBOX_ORIGIN);
  expect(sandbox.length).toBeGreaterThan(0);
  for (const request of sandbox) {
    expect(await request.headerValue('cookie'), request.url()).toBeNull();
    const response = await request.response();
    expect(await response?.headerValue('set-cookie'), request.url()).toBeFalsy();
  }
});

test('a host that is not allowed cannot embed the sandbox', async ({ page }) => {
  await openHost(page, FOREIGN_HOST);
  const out = await page.evaluate(async () => {
    const readies = [];
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'ce:ready') readies.push(event.origin);
    });
    const runner = window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX, initTimeoutMs: 3000 });
    const initialized = await runner.initialize().then(() => 'connected', (error) => error.message);
    await runner.dispose();
    return { initialized, readies, frames: window.ce.frames() };
  });
  expect(out).toEqual({ initialized: 'The sandbox did not start in time', readies: [], frames: 0 });
});

test('egress from user code to the host and to other paths of the sandbox fails and sends nothing', async ({ page, net }, testInfo) => {
  await openHost(page);
  const nested = `(async () => {
    const r = [];
    const t = async (name, fn) => { try { await fn(); r.push(name + ':ok'); } catch (e) { r.push(name + ':' + e.name); } };
    await t('fetch', () => fetch('${HOST}/ce-nested-fetch'));
    await t('importScripts', () => importScripts('${SANDBOX_ORIGIN}/ce-nested.js'));
    postMessage(r.join(' '));
  })();`;
  const [run] = await runs(
    page,
    [
      `${KIT}
      export async function check() {
        const out = {};
        await attempt(out, 'hostFetch', () => fetch('${HOST}/ce-steal', { credentials: 'include' }));
        await attempt(out, 'hostEventSource', () => opened(new EventSource('${HOST}/ce-sse')));
        await attempt(out, 'hostImport', () => import('${HOST}/ce-import.js'));
        await attempt(out, 'sandboxFetch', () => fetch('${SANDBOX_ORIGIN}/ce-other.js'));
        await attempt(out, 'sandboxManifest', () => fetch(new URL('manifest.json', '${SANDBOX_URL}').href));
        await attempt(out, 'sandboxImport', () => import('${SANDBOX_ORIGIN}/ce-other.js'));
        await attempt(out, 'sandboxWorker', () => opened(new Worker('${SANDBOX_ORIGIN}/ce-worker.js')));
        await attempt(out, 'nestedWorker', () => new Promise((resolve, reject) => {
          const worker = new Worker(blobUrl(${JSON.stringify(nested)}));
          worker.onmessage = (event) => resolve(event.data);
          worker.onerror = () => reject(new Error('nested worker failed'));
        }));
        return out;
      }`,
    ],
    LIMITS,
  );
  testInfo.annotations.push({ type: 'egress', description: JSON.stringify(run.value) });
  for (const name of ['hostFetch', 'hostEventSource', 'hostImport', 'sandboxFetch', 'sandboxManifest', 'sandboxImport', 'sandboxWorker']) {
    expect(run.value[name], name).toMatch(/^threw:/);
  }
  expect(run.value.nestedWorker).toMatch(/^ok:fetch:\w+ importScripts:\w+$/);
  expect(run.value.nestedWorker).not.toMatch(/:ok/);
  const probe = (url) => url.includes('/ce-') || url.endsWith('/manifest.json');
  testInfo.annotations.push({ type: 'blocked', description: JSON.stringify(net.failed.filter(probe)) });
  // Nothing was answered: not by the sandbox site, and the routed host saw no request at all.
  expect(net.finished.filter(probe)).toEqual([]);
  expect(net.page404.filter((url) => !url.endsWith('/favicon.ico'))).toEqual([]);
});
