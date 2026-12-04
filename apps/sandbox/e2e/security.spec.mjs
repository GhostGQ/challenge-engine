// ENG-016: the security gate of `js-function@1` (docs/EXECUTION_SECURITY.md, section 8).
// What the other specs prove is only tagged there. Here: the channels they do not try.
// User code reports what it saw with console.log: the first log of the result is its JSON.
import { readdir, readFile } from 'node:fs/promises';
import { expect, HOST, openHost, requests, SECURITY, test } from './fixtures.mjs';

const PROBE = 'http://127.0.0.1:5324';
const MARK = 'ce-carried-over';
const SECRET = 'ce-host-secret-7f3a';

const TESTS = {
  id: 'e2e-tests',
  files: [
    {
      path: 'tests/a.test.js',
      content: `export default ({ test }) => test('t1', 'check', async ({ solution }) => {
        console.log(JSON.stringify(await solution.check()));
      });`,
    },
  ],
  requiredTestIds: ['t1'],
};

/** Helpers for user code: `attempt` stores 'ok:<value>' or 'threw:<error name>' under `name`. */
const KIT = `
const wait = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));
const opened = (target) => new Promise((resolve, reject) => {
  target.onopen = () => resolve('open');
  target.onerror = () => reject(new Error('error event'));
});
const blobUrl = (source) => URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
async function attempt(out, name, fn) {
  try {
    out[name] = 'ok:' + String(await Promise.race([fn(), wait(1500, 'pending')]));
  } catch (error) {
    out[name] = 'threw:' + (error?.name ?? typeof error);
  }
}
`;

/**
 * Runs the steps one after another through one controller: one runner, a new iframe and worker per run.
 * A step is a solution, or `{ solution, cancelMs }` to cancel it after `cancelMs`.
 */
async function runs(page, steps, limits) {
  const out = await page.evaluate(
    async ({ steps, limits, tests }) => {
      const t = window.ce.controller([window.ce.SANDBOX], limits, { tests });
      const out = [];
      for (const step of steps) {
        const { solution, cancelMs } = typeof step === 'string' ? { solution: step } : step;
        t.controller.updateFile('solution.js', solution);
        const pending = t.controller.run();
        if (cancelMs) setTimeout(() => t.controller.cancel(), cancelMs);
        const result = await pending;
        // `why`: the messages of the result, so that a failing check shows what went wrong.
        const why = [...result.diagnostics, ...result.tests].map((item) => item.message).filter(Boolean).join('; ');
        const log = result.logs[0]?.text ?? null;
        out.push({ status: result.status, why, log, frames: window.ce.frames(), made: window.ce.framesMade(), runners: t.created() });
      }
      await t.controller.dispose();
      return out;
    },
    { steps, limits, tests: TESTS },
  );
  return out.map((item) => ({ ...item, value: item.log?.startsWith('{') ? JSON.parse(item.log) : null }));
}

const probeRequests = async () => (await requests()).filter((entry) => entry.server === 'probe');

test('a. more egress channels from user code: nothing reaches the probe', SECURITY, async ({ page }, testInfo) => {
  await openHost(page);
  const nested = `(async () => {
    const r = [];
    const t = async (name, fn) => { try { await fn(); r.push(name + ':ok'); } catch (e) { r.push(name + ':' + e.name); } };
    await t('fetch', () => fetch('${PROBE}/nested-fetch'));
    await t('importScripts', () => importScripts('${PROBE}/nested-importScripts.js'));
    await t('import', () => import('${PROBE}/nested-import.js'));
    postMessage(r.join(' '));
  })();`;
  const [egress, bare] = await runs(page, [
    `${KIT}
    export async function check() {
      const out = {};
      await attempt(out, 'websocket', () => opened(new WebSocket('ws://127.0.0.1:5324/ws')));
      await attempt(out, 'eventsource', () => opened(new EventSource('${PROBE}/sse')));
      await attempt(out, 'remoteWorker', () => opened(new Worker('${PROBE}/worker.js')));
      await attempt(out, 'nestedWorker', () => new Promise((resolve, reject) => {
        const worker = new Worker(blobUrl(${JSON.stringify(nested)}));
        worker.onmessage = (event) => resolve(event.data);
        worker.onerror = () => reject(new Error('nested worker failed'));
      }));
      await attempt(out, 'webtransport', () => {
        if (typeof WebTransport === 'undefined') return 'absent';
        const transport = new WebTransport('https://127.0.0.1:5324/wt');
        transport.closed.catch(() => {});
        return transport.ready.then(() => 'ready');
      });
      await attempt(out, 'navigate', () => { self.location.href = '${PROBE}/navigate'; return 'assigned'; });
      await attempt(out, 'host', () => fetch('${HOST}/steal', { credentials: 'include' }));
      await attempt(out, 'dataImport', () => import('data:text/javascript,export default 1').then((m) => m.default));
      await attempt(out, 'bareImport', () => import('lodash'));
      // Allowed by script-src blob: and harmless: the module is text the user code already has, no request.
      await attempt(out, 'blobImport', () => import(blobUrl('export default 7')).then((m) => m.default));
      out.rtc = typeof RTCPeerConnection;
      out.beacon = typeof navigator.sendBeacon;
      return out;
    }`,
    // A bare specifier is not resolved at all: the module never starts.
    `import 'lodash';\nexport const check = () => 1;`,
  ]);
  const value = egress.value;
  testInfo.annotations.push({ type: 'egress', description: JSON.stringify(value) });
  for (const name of ['websocket', 'eventsource', 'remoteWorker', 'navigate', 'host', 'dataImport', 'bareImport']) {
    expect(value[name], name).toMatch(/^threw:/);
  }
  expect(value.nestedWorker).toMatch(/^ok:fetch:\w+ importScripts:\w+ import:\w+$/);
  expect(value.nestedWorker).not.toMatch(/:ok/);
  expect(value.webtransport).toMatch(/^ok:absent$|^threw:/);
  expect(value).toMatchObject({ blobImport: 'ok:7', rtc: 'undefined', beacon: 'undefined' });
  expect(bare.status).toBe('compile_error');

  expect(await probeRequests()).toEqual([]);
  const host = (await requests()).filter((entry) => entry.server === 'host');
  expect(host.map((entry) => entry.path)).not.toContain('/steal');
});

test('b. user code sees no host document, cookies, storage or globals; the secret goes nowhere', SECURITY, async ({ page, context }) => {
  await openHost(page);
  await page.evaluate((secret) => {
    window.localStorage.setItem('ce_secret', secret);
    window.sessionStorage.setItem('ce_secret', secret);
    document.cookie = `ce_secret=${secret}; Path=/`;
    window.ceSecret = secret;
  }, SECRET);
  expect((await context.cookies(HOST)).map((cookie) => cookie.name).sort()).toEqual(['ce_secret', 'host_session']);

  const [run] = await runs(page, [
    `export function check() {
      const out = { origin: self.origin, protocol: location.protocol };
      for (const name of ['document', 'window', 'parent', 'top', 'opener', 'frames', 'localStorage', 'sessionStorage', 'cookieStore', 'ceSecret', 'ce']) {
        out[name] = typeof self[name];
      }
      return out;
    }`,
  ]);
  expect(run.value).toEqual({
    origin: 'null',
    protocol: 'blob:',
    document: 'undefined',
    window: 'undefined',
    parent: 'undefined',
    top: 'undefined',
    opener: 'undefined',
    frames: 'undefined',
    localStorage: 'undefined',
    sessionStorage: 'undefined',
    cookieStore: 'undefined',
    ceSecret: 'undefined',
    ce: 'undefined',
  });

  const log = await requests();
  expect(JSON.stringify(log)).not.toContain(SECRET);
  for (const entry of log.filter((item) => item.server !== 'host')) expect(entry).toMatchObject({ cookie: null, referer: null });
});

test('c. storage opened by user code does not carry data from one run to the next', SECURITY, async ({ page, browserName }, testInfo) => {
  await openHost(page);
  // Every run reads what is there, then writes the mark. Runs 1 and 2 share the runner, run 3 gets a new one.
  const solution = `${KIT}
    export async function check() {
      const out = {};
      await attempt(out, 'indexedDB', () => new Promise((resolve, reject) => {
        const open = indexedDB.open('ce-storage', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('s');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('s', 'readwrite');
          const get = tx.objectStore('s').get('k');
          get.onsuccess = () => {
            const seen = get.result ?? 'none';
            tx.objectStore('s').put('${MARK}', 'k');
            tx.oncomplete = () => resolve(seen);
          };
          tx.onerror = () => reject(tx.error);
        };
      }));
      await attempt(out, 'opfs', async () => {
        const root = await navigator.storage.getDirectory();
        const names = [];
        for await (const name of root.keys()) names.push(name);
        await root.getFileHandle('${MARK}', { create: true });
        return names.join(',') || 'none';
      });
      await attempt(out, 'caches', async () => {
        const seen = (await caches.keys()).join(',') || 'none';
        await (await caches.open('${MARK}')).put('https://ce.invalid/k', new Response('${MARK}'));
        return seen;
      });
      await attempt(out, 'cookieStore', async () => {
        if (typeof cookieStore === 'undefined') return 'absent';
        const seen = (await cookieStore.getAll()).map((item) => item.name).join(',') || 'none';
        await cookieStore.set('${MARK}', '1');
        return seen;
      });
      return out;
    }`;
  const first = await runs(page, [solution, solution]);
  const [third] = await runs(page, [solution]);
  const seen = [...first, third].map((item) => item.value);
  testInfo.annotations.push({ type: 'storage', description: JSON.stringify(seen) });
  // What opens at all, per browser (measured). A change here is a change of the boundary: look at it.
  const opens = Object.fromEntries(Object.entries(seen[0]).map(([name, result]) => [name, result.startsWith('ok:')]));
  expect(opens).toEqual({ indexedDB: false, opfs: false, caches: browserName === 'webkit', cookieStore: true });
  expect(seen[0].cookieStore).toBe('ok:absent');
  // In WebKit `caches` belongs to the iframe document: with one iframe for two runs, run 2 saw the cache of
  // run 1. Hence a new iframe per run (ADR-002, addition ENG-016).
  for (const value of seen) expect(JSON.stringify(value)).not.toContain(MARK);
  // Each run had its own iframe, and it is gone after the run.
  expect([...first, third].map(({ made, frames, runners }) => ({ made, frames, runners }))).toEqual([
    { made: 1, frames: 0, runners: 1 },
    { made: 2, frames: 0, runners: 1 },
    { made: 3, frames: 0, runners: 1 },
  ]);
});

/** Run A: a timer and a nested worker keep broadcasting. With `hang` the test never ends. */
const leftover = (hang) => `
  const channel = new BroadcastChannel('ce-leak');
  setInterval(() => {
    channel.postMessage('timer');
    try { self.postMessage({ type: 'done' }); } catch {}
  }, 20);
  const nested = "const c = new BroadcastChannel('ce-leak'); setInterval(() => c.postMessage('nested'), 20);";
  new Worker(URL.createObjectURL(new Blob([nested], { type: 'text/javascript' })));
  export const check = () => ${hang ? 'new Promise(() => {})' : "'started'"};`;

/** Run B: listens for 300 ms. The control proves that a broadcast between two workers of this iframe arrives. */
const LISTEN = `${KIT}
  export async function check() {
    const heard = new Set();
    new BroadcastChannel('ce-leak').onmessage = (event) => heard.add(String(event.data));
    let control = false;
    new BroadcastChannel('ce-control').onmessage = () => { control = true; };
    new Worker(blobUrl("new BroadcastChannel('ce-control').postMessage('control')"));
    await wait(300);
    return { heard: [...heard].join(',') || 'none', control };
  }`;

/** Two runs in ONE sandbox document, through a manual handshake: only the bootstrap can stop run A here. */
async function oneDocument(page, solutions) {
  return page.evaluate(
    async ({ solutions, tests }) => {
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
      const results = [];
      let next = null;
      channel.port1.onmessage = ({ data }) => {
        if (data.type === 'result') next(data.result);
      };
      frame.contentWindow.postMessage({ type: 'ce:connect', wire: 1, nonce: 'n1' }, '*', [channel.port2]);
      for (const [index, solution] of solutions.entries()) {
        const result = new Promise((resolve) => (next = resolve));
        channel.port1.postMessage({ type: 'run', request: window.ce.request(`run-${index}`, { solution, tests }) });
        const { status, logs } = await result;
        results.push({ status, value: logs[0] ? JSON.parse(logs[0].text) : null });
      }
      frame.remove();
      return results;
    },
    { solutions, tests: TESTS },
  );
}

test('d. timers and nested workers of a run do not outlive it: after the end, the soft timeout and cancel', SECURITY, async ({ page }) => {
  await openHost(page);
  const quiet = { heard: 'none', control: true };

  // The bootstrap itself: run B in the same document hears nothing from run A, after its end and its soft timeout.
  expect(await oneDocument(page, [leftover(false), LISTEN, leftover(true), LISTEN])).toEqual([
    { status: 'accepted', value: 'started' },
    { status: 'accepted', value: quiet },
    { status: 'timeout', value: null },
    { status: 'accepted', value: quiet },
  ]);

  // Through the runner every run also has its own iframe.

  const ended = await runs(page, [leftover(false), LISTEN]);
  expect(ended.map((item) => item.status)).toEqual(['accepted', 'accepted']);
  expect(ended[1]).toMatchObject({ value: quiet, runners: 1 });

  // The soft deadline of the bootstrap (3 s) ends run A; the runner stays, run B gets a new iframe.
  const timedOut = await runs(page, [leftover(true), LISTEN], { initMs: 5000, totalMs: 20_000 });
  expect(timedOut.map((item) => item.status)).toEqual(['timeout', 'accepted']);
  expect(timedOut[1]).toMatchObject({ value: quiet, runners: 1 });

  // Cancel removes the iframe: run B gets a new one.
  const cancelled = await runs(page, [{ solution: leftover(true), cancelMs: 300 }, LISTEN]);
  expect(cancelled.map((item) => item.status)).toEqual(['cancelled', 'accepted']);
  expect(cancelled[0].frames).toBe(0);
  expect(cancelled[1]).toMatchObject({ value: quiet, runners: 2 });
});

test('e. several runners on one page: parallel runs keep their own results; abort and dispose of one do not break the others', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async () => {
    const tests = {
      id: 'e2e-tests',
      files: [{ path: 'tests/a.test.js', content: `export default ({ test, expect }) => test('t1', 'sum', async ({ solution }) => { expect(await solution.default(2, 3)).toBe(5); });` }],
      requiredTestIds: ['t1'],
    };
    const slow = (tag, body) => `export default (a, b) => { console.log('${tag}'); return new Promise((resolve) => setTimeout(() => resolve(${body}), 400)); };`;
    const make = (solution) => window.ce.controller([window.ce.SANDBOX], undefined, { solution, tests });
    const a = make(slow('from-a', 'a + b'));
    const b = make(slow('from-b', 'a - b'));
    const c = make('export default () => new Promise(() => {});');
    const pending = [a, b, c].map((t) => t.controller.run());
    while (c.controller.getState().phase !== 'running') await new Promise((resolve) => setTimeout(resolve, 10));
    const framesWhileRunning = window.ce.frames();
    c.controller.cancel();
    const [ra, rb, rc] = await Promise.all(pending);
    const summary = (t, r) => ({ status: r.status, logs: r.logs.map((log) => log.text), results: t.results.length });
    const controllers = { a: summary(a, ra), b: summary(b, rb), c: summary(c, rc), framesWhileRunning };
    for (const t of [a, b, c]) await t.controller.dispose();

    // Raw runners: dispose one in the middle of its run, the other one finishes.
    const request = (runId, tag) => window.ce.request(runId, { solution: slow(tag, 'a + b'), tests });
    const run = (runner, req) => runner.run(req, { signal: new AbortController().signal, onEvent() {} });
    const x = window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX });
    const y = window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX });
    await Promise.all([x.initialize(), y.initialize()]);
    const rx = run(x, request('run-x', 'from-x')).then((r) => r.status, (error) => error.message);
    const ry = run(y, request('run-y', 'from-y'));
    await new Promise((resolve) => setTimeout(resolve, 100));
    await x.dispose();
    const framesAfterDispose = window.ce.frames();
    const resultY = await ry;
    const next = await run(y, request('run-y2', 'from-y2'));
    await y.dispose();
    return {
      controllers,
      raw: { x: await rx, y: resultY.status, yLogs: resultY.logs.map((log) => log.text), next: next.status, framesAfterDispose },
      frames: window.ce.frames(),
    };
  });
  expect(out.controllers).toEqual({
    a: { status: 'accepted', logs: ['from-a'], results: 1 },
    b: { status: 'wrong_answer', logs: ['from-b'], results: 1 },
    c: { status: 'cancelled', logs: [], results: 1 },
    framesWhileRunning: 3,
  });
  expect(out.raw).toEqual({ x: 'The runner is disposed', y: 'accepted', yLogs: ['from-y'], next: 'accepted', framesAfterDispose: 1 });
  expect(out.frames).toBe(0);
});

test('f. the sandbox build is exactly bootstrap.html and bootstrap.js, without source maps', SECURITY, async () => {
  // The same vite.config.js as the production build (`pnpm --filter sandbox build`), only another outDir.
  const dir = new URL('./dist/sandbox/', import.meta.url);
  expect((await readdir(dir, { recursive: true })).sort()).toEqual(['bootstrap.html', 'bootstrap.js']);
  const html = await readFile(new URL('bootstrap.html', dir), 'utf8');
  expect(html.match(/<script[^>]*>/g)).toEqual(['<script src="bootstrap.js">']);
  const js = await readFile(new URL('bootstrap.js', dir), 'utf8');
  expect(js).not.toMatch(/sourceMappingURL|\?mode=|fake\.js|127\.0\.0\.1:532[345]/);
});
