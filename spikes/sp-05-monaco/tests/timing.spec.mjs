// 5. Cold and warm start, production build and Vite dev server. Bundle sizes of the build.
import { readdirSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { test, expect, evidence, median, DEV_URL } from './fixtures.mjs';

const SAMPLES = 3;

/** Dev warm-up: lets Vite pre-bundle and transform everything once. Errors here are not counted. */
async function warmUp(browser, url) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForFunction(() => window.sp05?.timings.firstDiagnostics || window.sp05?.timings.bootError, null, {
    timeout: 60_000,
  });
  await context.close();
}

/** One cold navigation in a fresh context (empty cache), then warm actions on the same page. */
async function sample(browser, url) {
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await page.goto(url);
    await page.waitForFunction(() => window.sp05?.timings.firstDiagnostics || window.sp05?.timings.bootError, null, {
      timeout: 60_000,
    });
    const timings = await page.evaluate(() => window.sp05.timings);
    expect(timings.bootError).toBeUndefined();
    const warm = await page.evaluate(async () => {
      const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
      const files = [
        { path: 'solution.ts', content: "export const n: number = 'a';\n" },
        { path: 'utils.ts', content: 'export const x = 1;\n' },
      ];
      let t = performance.now();
      await window.sp05.mount('second', files);
      await raf();
      const secondEditorMs = performance.now() - t;
      const ws = window.sp05.ws('second');
      while (ws.getMarkers('solution.ts').length === 0) await new Promise((r) => setTimeout(r, 5));
      const secondDiagnosticsMs = performance.now() - t;
      t = performance.now();
      ws.setActiveFile('utils.ts');
      await raf();
      const switchMs = performance.now() - t;
      return { secondEditorMs, secondDiagnosticsMs, switchMs };
    });
    return {
      editorReady: timings.editorReady,
      firstDiagnostics: timings.firstDiagnostics,
      monacoLoad: timings.monacoLoadMs,
      ...warm,
    };
  } finally {
    await context.close();
  }
}

function summarize(samples) {
  const out = {};
  for (const key of Object.keys(samples[0])) out[key] = Math.round(median(samples.map((s) => s[key])));
  return out;
}

for (const [mode, url] of [
  ['build', '/open/?boot=1'],
  ['dev', `${DEV_URL}?boot=1`],
]) {
  test(`5. timing (${mode}): cold start and warm actions, median of ${SAMPLES}`, async ({ browser, baseURL }, testInfo) => {
    const full = new URL(url, baseURL).href;
    // Dev: the first visit makes Vite pre-bundle dependencies. Not counted.
    if (mode === 'dev') await warmUp(browser, full);
    const samples = [];
    for (let i = 0; i < SAMPLES; i++) samples.push(await sample(browser, full));
    evidence(testInfo, `timing-${mode}`, { median: summarize(samples), browserVersion: browser.version() });
  });
}

// eslint-disable-next-line no-empty-pattern -- Playwright requires a destructuring pattern here
test('5. bundle sizes of the build', async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'chrome', 'Node only, one run is enough');
  const dir = new URL('../dist/assets/', import.meta.url);
  const sizes = {};
  for (const name of readdirSync(dir)) {
    const body = readFileSync(new URL(name, dir));
    sizes[name.replace(/-[\w-]{8}\./, '.')] = { kB: Math.round(body.length / 1024), gzipKB: Math.round(gzipSync(body).length / 1024) };
  }
  evidence(testInfo, 'bundle', sizes);
  expect(Object.keys(sizes).some((n) => n.startsWith('ts.worker'))).toBe(true);
});
