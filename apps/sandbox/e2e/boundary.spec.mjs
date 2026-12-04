// b. Origin boundary and no credentials.
import { expect, FOREIGN_HOST, MANIFEST, openHost, requests, SANDBOX, SECURITY, test } from './fixtures.mjs';

const paths = [MANIFEST.htmlUrl, MANIFEST.scriptUrl].map((url) => new URL(url).pathname);

test('b. the sandbox is opaque and its requests carry no cookie and no referer', SECURITY, async ({ page, context }) => {
  // A cookie on the sandbox site too (SameSite=Lax, the browser default): it must not be sent from the iframe.
  await context.addCookies([{ name: 'sandbox_site', value: 'secret', url: SANDBOX, sameSite: 'Lax' }]);
  await openHost(page);
  const hostCookies = (await context.cookies('http://localhost:5321')).map((cookie) => cookie.name);
  expect(hostCookies).toContain('host_session');

  const readyOrigins = await page.evaluate(async () => {
    const origins = [];
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'ce:ready') origins.push(event.origin);
    });
    const runner = window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX });
    await runner.initialize();
    return origins;
  });
  expect(readyOrigins).toEqual(['null']);

  const frame = page.frame({ url: MANIFEST.htmlUrl });
  const inside = await frame.evaluate(() => {
    let cookie;
    try {
      cookie = document.cookie;
    } catch (error) {
      cookie = error.name;
    }
    let storage;
    try {
      storage = typeof window.localStorage.length;
    } catch (error) {
      storage = error.name;
    }
    return { origin: self.origin, cookie, storage };
  });
  expect(inside).toEqual({ origin: 'null', cookie: 'SecurityError', storage: 'SecurityError' });

  const log = (await requests()).filter((entry) => entry.server === 'sandbox');
  expect(log.map((entry) => entry.path).sort()).toEqual([...paths].sort());
  for (const entry of log) expect(entry).toMatchObject({ cookie: null, referer: null });
});

test('b. a SameSite=None cookie of the sandbox site is not sent either', SECURITY, async ({ page, context, browserName }) => {
  // Measured: Firefox (Playwright build) sends it with bootstrap.html and bootstrap.js, even from the opaque
  // origin. So the sandbox site must never have cookies (see README). Chromium refuses SameSite=None
  // without Secure on http, so there it passes without a cookie stored.
  test.fail(browserName === 'firefox', 'Firefox sends SameSite=None cookies of the sandbox site');
  await context.addCookies([{ name: 'sandbox_none', value: 'secret', url: SANDBOX, sameSite: 'None' }]);
  await openHost(page);
  await page.evaluate(() => window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX }).initialize());
  const log = (await requests()).filter((entry) => entry.server === 'sandbox');
  expect(log).toHaveLength(2);
  for (const entry of log) expect(entry.cookie).toBeNull();
});

test('b. the sandbox files have the exact headers', SECURITY, async ({ page }) => {
  const seen = page.waitForResponse(MANIFEST.htmlUrl);
  await openHost(page);
  await page.evaluate(() => window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX }).initialize());
  const inBrowser = (await seen).headers()['content-security-policy'];

  for (const url of [MANIFEST.htmlUrl, MANIFEST.scriptUrl]) {
    const res = await fetch(url);
    const csp = res.headers.get('content-security-policy');
    expect(csp).toBe(inBrowser);
    const directives = csp.split('; ');
    expect(directives).toEqual(
      expect.arrayContaining([
        "default-src 'none'",
        `script-src ${MANIFEST.scriptUrl} blob:`,
        'worker-src blob:',
        "connect-src 'none'",
        "frame-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        'frame-ancestors http://localhost:5321',
        'sandbox allow-scripts',
      ]),
    );
    expect(csp).not.toMatch(/unsafe|'self'|\*/);
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('permissions-policy')).toContain('camera=()');
    // A versioned path never changes (ENG-018).
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  }
  for (const path of ['/package.json', '/', `${paths[0]}missing.js`]) expect((await fetch(`${SANDBOX}${path}`)).status).toBe(404);
});

test('b. createJsRunner refuses a sandbox on the host origin or a non-http URL', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(() =>
    [
      'http://localhost:5321/bootstrap.html',
      '/bootstrap.html',
      'bootstrap.html',
      'javascript:alert(1)',
      'data:text/html,<p>x</p>',
      'http://user:pw@127.0.0.1:5322/bootstrap.html',
    ].map((sandboxUrl) => {
      try {
        window.ce.createJsRunner({ sandboxUrl });
        return 'created';
      } catch (error) {
        return error.message;
      }
    }),
  );
  expect(out).toEqual([
    'sandboxUrl must not be on the host origin',
    'sandboxUrl must not be on the host origin',
    'sandboxUrl must not be on the host origin',
    'sandboxUrl must be an http(s) URL',
    'sandboxUrl must be an http(s) URL',
    'sandboxUrl must not contain credentials',
  ]);
  expect(await page.evaluate(() => window.ce.frames())).toBe(0);
});

test('b. a host that is not in the allowlist cannot connect', SECURITY, async ({ page }) => {
  await openHost(page, FOREIGN_HOST);
  const out = await page.evaluate(async () => {
    const readies = [];
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'ce:ready') readies.push(event.origin);
    });
    async function attempt(sandboxUrl) {
      readies.length = 0;
      const runner = window.ce.createJsRunner({ sandboxUrl, initTimeoutMs: 1500 });
      const started = performance.now();
      const initialized = await runner.initialize().then(() => 'connected', (error) => error.message);
      const ms = performance.now() - started;
      await runner.dispose();
      return { initialized, ms, readies: [...readies], frames: window.ce.frames() };
    }
    return {
      // frame-ancestors stops the real sandbox before any script runs.
      real: await attempt(window.ce.SANDBOX),
      // frame-ancestors lets this one in, so only the bootstrap's origin check stops it.
      loose: await attempt(`${window.ce.FAKES}/loose/`),
    };
  });
  expect(out.real).toMatchObject({ initialized: 'The sandbox did not start in time', readies: [], frames: 0 });
  expect(out.loose).toMatchObject({ initialized: 'The sandbox did not start in time', readies: ['null'], frames: 0 });
  for (const { ms } of [out.real, out.loose]) expect(ms).toBeLessThan(3000);
});
