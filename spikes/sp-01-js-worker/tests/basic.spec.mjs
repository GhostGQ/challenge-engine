import { test, expect, openHost, run, evidence, SUM } from './fixtures.mjs';

test.beforeEach(async ({ page }) => openHost(page));

test('1. sync and async exports return values, errors are reported as text', async ({ page, browser }, testInfo) => {
  evidence(testInfo, 'browserVersion', browser.version());

  expect(await run(page, SUM)).toMatchObject({ status: 'ok', value: '5' });

  const asyncCode = `export default async function (input) {
    await new Promise((r) => setTimeout(r, 50));
    return Promise.resolve({ sum: input.a + input.b });
  }`;
  expect(await run(page, asyncCode)).toMatchObject({ status: 'ok', value: '{"sum":5}' });

  const thrown = await run(page, 'export function solve() { throw new TypeError("boom"); }');
  expect(thrown).toMatchObject({ status: 'error', error: 'TypeError: boom' });

  const rejected = await run(page, 'export default async () => { await null; throw new RangeError("late boom"); }');
  expect(rejected).toMatchObject({ status: 'error', error: 'RangeError: late boom' });

  const syntax = await run(page, 'export default () => {');
  expect(syntax.status).toBe('error');
  evidence(testInfo, 'syntaxError', syntax.error);

  const noExport = await run(page, 'export const x = 1;');
  expect(noExport).toMatchObject({ status: 'error', error: 'TypeError: module must export solve() or a default function' });
});

test('10. timing: cold init and warm run', async ({ page }, testInfo) => {
  const cold = (await page.evaluate(() => window.sp01.stats())).initMs;
  // init is measured when the handshake finishes; make sure it has.
  const first = await run(page, SUM);
  const initMs = (await page.evaluate(() => window.sp01.stats())).initMs[0];
  const warm = [];
  for (let i = 0; i < 5; i++) warm.push((await run(page, SUM)).hostMs);
  warm.sort((a, b) => a - b);
  evidence(testInfo, 'coldInitMs', initMs);
  evidence(testInfo, 'firstRunMs', first.hostMs);
  evidence(testInfo, 'warmRunMedianMs', warm[2]);
  evidence(testInfo, 'warmRunsMs', warm);
  expect(cold.length).toBeLessThanOrEqual(1);
  expect(first.status).toBe('ok');
});
