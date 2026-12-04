// e. runId and schema checks; f. abort and hard kill; g. output is text only.
import { expect, openHost, test } from './fixtures.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('e. wrong runId, bad shapes, unknown types, duplicates and late results are dropped', async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const url = `${window.ce.FAKES}/fake.html?mode=evil`;
    const runner = window.ce.createJsRunner({ sandboxUrl: url });
    await runner.initialize();
    const events = [];
    const result = await runner.run(window.ce.request('run-evil'), {
      signal: new AbortController().signal,
      onEvent: (event) => events.push(event),
    });
    await wait(300);
    await runner.dispose();

    const t = window.ce.controller([url]);
    const terminals = [];
    t.controller.subscribe(() => {
      const state = t.controller.getState();
      if (state.phase === 'terminal') terminals.push(state.result.diagnostics[0]?.message);
    });
    const viaCore = await t.controller.run();
    await wait(300);
    await t.controller.dispose();
    return { result, events, viaCore, onResult: t.results.length, terminals, errors: t.errors };
  });
  expect(out.result.diagnostics).toEqual([{ severity: 'error', message: 'evil-first' }]);
  expect(out.events).toEqual([{ type: 'log', runId: 'run-evil', log: { level: 'log', text: '<b>valid log</b>' } }]);
  expect(out.viaCore.diagnostics).toEqual([{ severity: 'error', message: 'evil-first' }]);
  expect(out.onResult).toBe(1);
  expect(out.terminals).toEqual(['evil-first']);
  expect(out.errors).toEqual([]);
});

test('f. abort destroys the iframe, dispose is idempotent, the next runner works', async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const silent = `${window.ce.FAKES}/fake.html?mode=silent`;
    const never = { onEvent() {} };

    const runner = window.ce.createJsRunner({ sandboxUrl: silent });
    await runner.initialize();
    const framesBefore = window.ce.frames();
    const abort = new AbortController();
    const run = runner.run(window.ce.request(), { ...never, signal: abort.signal });
    await wait(200);
    abort.abort();
    const aborted = await run.then(() => 'resolved', (error) => error.message);
    const framesAfterAbort = window.ce.frames();
    await runner.dispose();
    await runner.dispose();
    const afterDispose = await runner
      .run(window.ce.request('run-2'), { ...never, signal: new AbortController().signal })
      .then(() => 'resolved', (error) => error.message);

    const preAborted = window.ce.createJsRunner({ sandboxUrl: silent });
    await preAborted.initialize();
    const signal = AbortSignal.abort();
    const withAborted = await preAborted
      .run(window.ce.request(), { ...never, signal })
      .then(() => 'resolved', (error) => error.message);
    const framesAfterPreAborted = window.ce.frames();

    const pending = window.ce.createJsRunner({ sandboxUrl: silent });
    const init = pending.initialize().then(() => 'ok', (error) => error.message);
    await pending.dispose();
    const disposedDuringInit = await init;

    // Core cancel: the runner is thrown away, the next one comes from the factory.
    const t = window.ce.controller([silent, window.ce.SANDBOX]);
    const first = t.controller.run();
    await wait(300);
    const framesDuringRun = window.ce.frames();
    t.controller.cancel();
    const cancelled = await first;
    const framesAfterCancel = window.ce.frames();
    const next = await t.controller.run();
    await t.controller.dispose();

    // Core timeout: same, the iframe is removed.
    const slow = window.ce.controller([silent], { initMs: 3000, totalMs: 800 });
    const timedOut = await slow.controller.run();
    const framesAfterTimeout = window.ce.frames();
    await slow.controller.dispose();

    return {
      framesBefore,
      aborted,
      framesAfterAbort,
      afterDispose,
      withAborted,
      framesAfterPreAborted,
      disposedDuringInit,
      framesDuringRun,
      cancelled: cancelled.status,
      framesAfterCancel,
      next: next.status,
      nextCode: next.diagnostics[0]?.code,
      runners: t.created(),
      timedOut: timedOut.status,
      framesAfterTimeout,
      framesAtEnd: window.ce.frames(),
    };
  });
  expect(out).toEqual({
    framesBefore: 1,
    aborted: 'The run was aborted',
    framesAfterAbort: 0,
    afterDispose: 'The runner is not ready',
    withAborted: 'The run was aborted',
    framesAfterPreAborted: 0,
    disposedDuringInit: 'The runner is disposed',
    framesDuringRun: 1,
    cancelled: 'cancelled',
    framesAfterCancel: 0,
    next: 'infrastructure_error',
    nextCode: 'harness_unavailable',
    runners: 2,
    timedOut: 'timeout',
    framesAfterTimeout: 0,
    framesAtEnd: 0,
  });
});

test('g. results, diagnostics and logs are shown as text', async ({ page }) => {
  await openHost(page);
  const status = await page.evaluate(async () => {
    const t = window.ce.controller([`${window.ce.FAKES}/fake.html?mode=xss`]);
    const result = await t.controller.run();
    await t.controller.dispose();
    return result.status;
  });
  expect(status).toBe('infrastructure_error');
  await sleep(200);
  await expect(page.locator('#status')).toContainText('<img src=x onerror="window.__xss=1"><script>');
  await expect(page.locator('#logs')).toContainText('[error] <img src=x');
  expect(await page.locator('#status img, #status script, #logs img, #logs script').count()).toBe(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});
