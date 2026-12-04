// Network, storage and state isolation. The auto "probe" fixture also asserts zero probe hits after each test.
import { test, expect, openHost, run, evidence, probeHits, SUM } from './fixtures.mjs';

const P = 'http://127.0.0.1:5303';
const PL = 'http://localhost:5303';

// Each attempt resolves to "resolved: ..." or "rejected: Name: message". Bounded by 1.5 s.
const NETWORK_CODE = `
const P = '${P}', PL = '${PL}';
const settle = (p) => Promise.race([
  Promise.resolve().then(p).then((v) => 'resolved: ' + v, (e) => 'rejected: ' + (e && e.name) + ': ' + (e && e.message)),
  new Promise((r) => setTimeout(() => r('rejected: no answer in 1.5 s'), 1500)),
]);
const events = (make) => new Promise((res, rej) => {
  const t = make();
  t.onopen = () => res('open');
  t.onerror = () => rej(new Error('error event'));
});
export default async function () {
  const attempts = {
    'fetch 127.0.0.1 probe': () => fetch(P + '/fetch').then((r) => r.status),
    'fetch localhost probe': () => fetch(PL + '/fetch').then((r) => r.status),
    'fetch host /api/secret': () => fetch('http://localhost:5301/api/secret').then((r) => r.status),
    'fetch relative URL': () => fetch('/relative').then((r) => r.status),
    'fetch sandbox origin': () => fetch('http://127.0.0.1:5302/fetch').then((r) => r.status),
    'XMLHttpRequest': () => new Promise((res, rej) => {
      const x = new XMLHttpRequest();
      x.open('GET', P + '/xhr');
      x.onload = () => res(x.status);
      x.onerror = () => rej(new Error('error event'));
      x.send();
    }),
    'WebSocket': () => events(() => new WebSocket('ws://127.0.0.1:5303/ws')),
    'EventSource': () => typeof EventSource === 'undefined'
      ? Promise.reject(new Error('EventSource is undefined'))
      : events(() => new EventSource(P + '/sse')),
    'dynamic import probe': () => import(P + '/x.js').then((m) => m.x),
    'dynamic import sandbox path': () => import('http://127.0.0.1:5302/x.js').then((m) => m.x),
    'importScripts': () => { importScripts(P + '/i.js'); return 'loaded'; },
    'nested Worker(probe URL)': () => new Promise((res, rej) => {
      const w = new Worker(P + '/w.js');
      w.onmessage = (e) => res(e.data);
      w.onerror = () => rej(new Error('error event'));
    }),
    'nested blob worker fetch': () => new Promise((res, rej) => {
      const src = "fetch('" + P + "/nested').then((r) => postMessage('inner resolved ' + r.status), (e) => postMessage('inner rejected: ' + e.name + ': ' + e.message))";
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      w.onmessage = (e) => res(e.data);
      w.onerror = () => rej(new Error('error event'));
    }),
    'WebTransport': () => typeof WebTransport === 'undefined'
      ? Promise.reject(new Error('WebTransport is undefined'))
      : new WebTransport('https://127.0.0.1:5303/wt').ready.then(() => 'ready'),
    'navigator.sendBeacon': () => typeof navigator.sendBeacon !== 'function'
      ? Promise.reject(new Error('sendBeacon is undefined'))
      : String(navigator.sendBeacon(P + '/beacon', 'x')),
  };
  const out = {};
  for (const [name, fn] of Object.entries(attempts)) out[name] = await settle(fn);
  return out;
}`;

test('5. network: every egress attempt fails and the probe sees nothing', async ({ page }, testInfo) => {
  await openHost(page);
  const result = await run(page, NETWORK_CODE, { deadlineMs: 20000 });
  expect(result.status).toBe('ok');
  const attempts = JSON.parse(result.value);
  evidence(testInfo, 'networkAttempts', attempts);
  for (const [name, outcome] of Object.entries(attempts)) {
    if (name === 'nested blob worker fetch' && outcome.startsWith('resolved: inner rejected')) continue;
    expect(outcome, name).toMatch(/^rejected: /);
  }

  const staticImport = await run(page, `import { x } from '${P}/static.js';\nexport default () => x;`);
  evidence(testInfo, 'staticImport', staticImport.error ?? staticImport.value);
  expect(staticImport.status).toBe('error');

  // Checked here explicitly as well (the fixture checks again after the test).
  await new Promise((r) => setTimeout(r, 500));
  expect(await probeHits()).toEqual([]);
});

test('6. storage and state: no persistent storage, no state between runs, no host cookie', async ({ page, browserName }, testInfo) => {
  // Known result: in WebKit caches.open() succeeds inside the opaque-origin worker.
  // 6b shows the data does not reach the next run. The strict check stays and is expected to fail there.
  test.fail(browserName === 'webkit', 'WebKit: caches.open() resolves in an opaque-origin worker');
  await openHost(page);
  const storage = await run(
    page,
    `const settle = (p) => Promise.race([
      Promise.resolve().then(p).then((v) => 'resolved: ' + v, (e) => 'rejected: ' + (e && e.name) + ': ' + (e && e.message)),
      new Promise((r) => setTimeout(() => r('rejected: no answer in 1.5 s'), 1500)),
    ]);
    export default async () => ({
      indexedDB: await settle(() => new Promise((res, rej) => {
        const req = indexedDB.open('sp01');
        req.onsuccess = () => res('opened');
        req.onerror = () => rej(req.error);
      })),
      caches: await settle(() => typeof caches === 'undefined' ? Promise.reject(new Error('caches is undefined')) : caches.open('sp01').then(() => 'opened')),
      opfs: await settle(() => navigator.storage.getDirectory().then(() => 'opened')),
      cookieStore: await settle(() => typeof cookieStore === 'undefined' ? Promise.reject(new Error('cookieStore is undefined')) : cookieStore.getAll().then((c) => JSON.stringify(c))),
      document: typeof document,
      origin: self.origin,
      location: String(self.location.href).replace(/[0-9a-f-]{36}/, '<uuid>'),
    });`,
  );
  expect(storage.status).toBe('ok');
  const s = JSON.parse(storage.value);
  evidence(testInfo, 'storage', s);
  for (const key of ['indexedDB', 'opfs', 'cookieStore']) expect(s[key], key).toMatch(/^rejected: /);
  expect(s.document).toBe('undefined');
  expect(s.origin).toBe('null');

  // State from run A must not be visible in run B.
  const a = await run(page, `export default () => {
    globalThis.leak = 42;
    setInterval(() => { globalThis.ticks = (globalThis.ticks || 0) + 1; }, 5);
    return typeof globalThis.leak;
  };`);
  expect(a.value).toBe('"number"');
  const b = await run(page, `export default async () => {
    await new Promise((r) => setTimeout(r, 50));
    return [typeof globalThis.leak, typeof globalThis.ticks];
  };`);
  expect(b.value).toBe('["undefined","undefined"]');

  // Host has the cookie, the sandbox frame cannot see it.
  expect(await page.evaluate(() => document.cookie)).toContain('host_session=secret');
  const frame = page.frames().find((f) => f.url().includes('/bootstrap.html'));
  const frameCookie = await frame.evaluate(() => {
    try {
      return `value: ${document.cookie}`;
    } catch (e) {
      return `throws: ${e.name}: ${e.message}`;
    }
  });
  evidence(testInfo, 'bootstrapDocumentCookie', frameCookie);
  expect(frameCookie).not.toContain('host_session');
  expect(await run(page, SUM)).toMatchObject({ status: 'ok' });
  expect(s.caches, 'caches (checked last: known WebKit failure)').toMatch(/^rejected: /);
});

test('6b. CacheStorage does not carry state from run A to run B', async ({ page }, testInfo) => {
  await openHost(page);
  const write = await run(
    page,
    `export default async () => {
      try {
        // In Firefox the caches getter itself throws here, so it is inside try.
        if (typeof caches === 'undefined') return 'caches is undefined';
        const c = await caches.open('sp01');
        await c.put('https://example.invalid/k', new Response('from run A'));
        return 'written';
      } catch (e) {
        return 'rejected: ' + e.name;
      }
    };`,
  );
  const READ = `export default async () => {
    try {
      if (typeof caches === 'undefined') return null;
      const r = await caches.match('https://example.invalid/k');
      return r ? await r.text() : null;
    } catch {
      return null;
    }
  };`;
  const sameFrame = await run(page, READ);
  await page.evaluate(() => window.sp01.recreate());
  const freshFrame = await run(page, READ);
  evidence(testInfo, 'cacheStorage', { write: write.value ?? write.error, sameFrame: sameFrame.value ?? sameFrame.error, freshFrame: freshFrame.value ?? freshFrame.error });
  expect(freshFrame.value, 'new iframe = new opaque origin').toBe('null');
  expect(sameFrame.value, 'next run in the same iframe').toBe('null');
});
