// ENG-013: console logs, the soft deadline of the bootstrap, unhandled rejections and forgotten awaits.
// The real sandbox build, through core and runner-js on the host page.
import { expect, openHost, SECURITY, test } from './fixtures.mjs';

/** Host deadline far over the 3 s of the bootstrap: the soft deadline must come first. */
const LONG = { initMs: 5000, totalMs: 20_000 };
const RUNTIME_MS = 3000;
/** Max gap of the host ticker while a run works, as in SP-01. */
const GAP_LIMIT_MS = 250;
// Firefox coarsens performance.now() and can fire a timer about 1 ms early: a 3000 ms deadline reads as 2999.
const TIMER_SLACK_MS = 2;

/** One test file with `body` inside `({ test, expect }) => { ... }`. */
const tests = (body, requiredTestIds) => ({
  id: 'e2e-tests',
  files: [{ path: 'tests/a.test.js', content: `export default ({ test, expect }) => {\n${body}\n};` }],
  requiredTestIds,
});
const ONE = tests(`test('t1', 'runs', ({ solution }) => { solution.default(); });`, ['t1']);

/**
 * A run through createChallengeController. Returns the result, the logs the host state had while
 * the run was still going, the host time, the ticker max gap and, with `next`, the status of a
 * second run with that solution in the same controller.
 */
async function run(page, content, { limits = LONG, next } = {}) {
  return page.evaluate(
    async ({ content, limits, next }) => {
      const t = window.ce.controller([window.ce.SANDBOX], limits, content);
      let live = [];
      t.controller.subscribe(() => {
        const { phase, logs } = t.controller.getState();
        if (phase === 'running') live = logs.map((log) => ({ ...log }));
      });
      window.ce.ticker.reset();
      const started = performance.now();
      const result = await t.controller.run();
      const ms = Math.round(performance.now() - started);
      const gap = window.ce.ticker.maxGap();
      const framesAfter = window.ce.frames();
      let nextStatus = null;
      if (next) {
        t.controller.updateFile('solution.js', next);
        nextStatus = (await t.controller.run()).status;
      }
      await t.controller.dispose();
      return { result, live, ms, gap, framesAfter, next: nextStatus, runners: t.created() };
    },
    { content, limits, next },
  );
}

test('a. console output reaches the host while the run goes, in order, and is shown as text', async ({ page }) => {
  await openHost(page);
  const html = '<img src=x onerror="window.__xss=1">';
  const out = await run(page, {
    solution: `export default function () {
      console.log('sum', 2, 3);
      console.warn(42);
      console.error({ a: [1, 'x'] });
      console.info(${JSON.stringify(html)});
      console.debug(null, undefined, 1n);
    }`,
    tests: ONE,
  });
  const logs = [
    { level: 'log', text: 'sum 2 3' },
    { level: 'warn', text: '42' },
    { level: 'error', text: '{ a: [1, "x"] }' },
    { level: 'info', text: html },
    { level: 'debug', text: 'null undefined 1n' },
  ];
  expect(out.result).toMatchObject({ status: 'accepted', logs, truncated: false });
  // Every log came as an event before the terminal result.
  expect(out.live).toEqual(logs);
  await expect(page.locator('#logs')).toContainText(`[info] ${html}`);
  await expect(page.locator('#logs')).toContainText('[error] { a: [1, "x"] }');
  expect(await page.locator('#logs img').count()).toBe(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('b. a logged object: getters are not called, a cycle is [Circular]', async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: `export default function () {
      const count = () => { self.calls = (self.calls ?? 0) + 1; return 'called'; };
      console.log({ x: 1, get secret() { return count(); }, toJSON: count });
      const node = { name: 'n' };
      node.self = node;
      console.log(node);
      console.log('calls', self.calls ?? 0);
    }`,
    tests: ONE,
  });
  expect(out.result.logs.map((log) => log.text)).toEqual([
    '{ x: 1, secret: [Getter], toJSON: [Function count] }',
    '{ name: "n", self: [Circular] }',
    'calls 0',
  ]);
});

test('c. log limits: 200 entries, 1000 characters per entry, 64 KiB in UTF-8', SECURITY, async ({ page }) => {
  await openHost(page);
  const count = await run(page, { solution: 'export default () => { for (let i = 0; i < 500; i++) console.log(i); };', tests: ONE });
  expect(count.result).toMatchObject({ status: 'accepted', truncated: true });
  expect(count.result.logs).toHaveLength(200);
  expect(count.result.logs.at(-1).text).toBe('199');
  expect(count.live).toHaveLength(200);

  const long = await run(page, { solution: "export default () => console.log('x'.repeat(100_000));", tests: ONE });
  expect(long.result.logs).toHaveLength(1);
  expect(long.result.logs[0].text).toHaveLength(1000);
  expect(long.result.logs[0].text).toMatch(/^x+…$/);

  // 1000 two-byte letters are 2000 bytes: 32 entries fit in 64 KiB.
  const bytes = await run(page, { solution: "export default () => { for (let i = 0; i < 40; i++) console.log('я'.repeat(1000)); };", tests: ONE });
  expect(bytes.result).toMatchObject({ status: 'accepted', truncated: true });
  expect(bytes.result.logs).toHaveLength(32);
});

test('d. a log flood in an infinite loop: soft timeout, capped logs, the host stays responsive', SECURITY, async ({ page }, testInfo) => {
  await openHost(page);
  const out = await run(
    page,
    { solution: "export default () => { for (;;) console.log('x'); };", tests: ONE },
    { next: 'export default () => {};' },
  );
  testInfo.annotations.push({ type: 'flood', description: JSON.stringify({ ms: out.ms, durationMs: Math.round(out.result.durationMs), gap: out.gap }) });
  expect(out.result).toMatchObject({
    status: 'timeout',
    incomplete: true,
    truncated: true,
    diagnostics: [{ severity: 'error', code: 'time_limit', message: 'The code ran longer than 3 s.' }],
  });
  expect(out.result.logs).toHaveLength(200);
  expect(out.result.durationMs).toBeGreaterThanOrEqual(RUNTIME_MS - TIMER_SLACK_MS);
  expect(out.ms).toBeLessThan(RUNTIME_MS + 1500);
  expect(out.gap).toBeLessThan(GAP_LIMIT_MS);
  // The bootstrap answered: the runner stays, its iframe goes with the run (one iframe per run).
  expect(out).toMatchObject({ framesAfter: 0, next: 'accepted', runners: 1 });
});

test('e. a test that never settles: timeout with the finished tests, the host deadline is not needed', async ({ page }, testInfo) => {
  await openHost(page);
  const out = await run(page, {
    solution: 'export const ok = () => 1;\nexport const hang = () => new Promise(() => {});',
    tests: tests(
      `test('t1', 'passes', ({ solution }) => { console.log('t1'); expect(solution.ok()).toBe(1); });
      test('t2', 'hangs', async ({ solution }) => { await solution.hang(); });
      test('t3', 'never runs', () => {});`,
      ['t1', 't2', 't3'],
    ),
  });
  testInfo.annotations.push({ type: 'hang', description: JSON.stringify({ ms: out.ms, durationMs: Math.round(out.result.durationMs), gap: out.gap }) });
  expect(out.result).toMatchObject({
    status: 'timeout',
    incomplete: true,
    logs: [{ level: 'log', text: 't1' }],
    tests: [{ testId: 't1', phase: 'answer', status: 'passed' }],
    diagnostics: [{ severity: 'error', code: 'time_limit' }],
  });
  expect(out.result.tests).toHaveLength(1);
  expect(out.result.durationMs).toBeGreaterThanOrEqual(RUNTIME_MS - TIMER_SLACK_MS);
  expect(out.ms).toBeGreaterThanOrEqual(RUNTIME_MS - TIMER_SLACK_MS);
  expect(out.ms).toBeLessThan(RUNTIME_MS + 1500);
  await expect(page.locator('#status')).toContainText('timeout: The code ran longer than 3 s.');
});

test('f. self.close() in user code ends with the soft timeout, not the host deadline', async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: 'export default () => { self.close(); return new Promise((resolve) => setTimeout(resolve, 10)); };',
    tests: tests(`test('t1', 'closes', async ({ solution }) => { await solution.default(); });`, ['t1']),
  });
  expect(out.result).toMatchObject({ status: 'timeout', diagnostics: [{ code: 'time_limit' }] });
  expect(out.ms).toBeLessThan(RUNTIME_MS + 1500);
});

test('g. a busy loop: soft timeout, the worker is terminated, the next run works', SECURITY, async ({ page }, testInfo) => {
  const workers = { created: 0, closed: 0 };
  page.on('worker', (worker) => {
    workers.created++;
    worker.on('close', () => workers.closed++);
  });
  await openHost(page);
  const out = await run(page, { solution: 'export default () => { for (;;) {} };', tests: ONE }, { next: 'export default () => {};' });
  testInfo.annotations.push({ type: 'busy', description: JSON.stringify({ ms: out.ms, gap: out.gap, workers }) });
  expect(out.result).toMatchObject({ status: 'timeout', incomplete: true, tests: [], diagnostics: [{ code: 'time_limit' }] });
  expect(out.ms).toBeLessThan(RUNTIME_MS + 1500);
  expect(out.gap).toBeLessThan(GAP_LIMIT_MS);
  expect(out.next).toBe('accepted');
  // A worker that was not terminated keeps looping and never closes. Close can lag by seconds (SP-01).
  expect(workers.created).toBe(2);
  await expect.poll(() => workers.closed, { timeout: 8000 }).toBe(2);
});

test('h. an unhandled rejection from a timer ends the run as runtime_error, the finished tests stay', async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: `export const ok = () => 1;
      export function later() {
        setTimeout(() => { Promise.reject(new RangeError('late')); }, 0);
        return new Promise((resolve) => setTimeout(resolve, 200));
      }`,
    tests: tests(
      `test('t1', 'passes', ({ solution }) => { expect(solution.ok()).toBe(1); });
      test('t2', 'rejects later', async ({ solution }) => { await solution.later(); });
      test('t3', 'never runs', () => {});`,
      ['t1', 't2', 't3'],
    ),
  });
  expect(out.result).toMatchObject({
    status: 'runtime_error',
    incomplete: true,
    tests: [{ testId: 't1', status: 'passed' }],
    diagnostics: [{ severity: 'error', code: 'solution_threw', message: 'Unhandled rejection: RangeError: late', file: 'solution.js' }],
  });
  expect(out.result.tests).toHaveLength(1);
  expect(out.ms).toBeLessThan(RUNTIME_MS);
});

test('i. a forgotten await on .resolves or .rejects still decides the test', async ({ page }) => {
  await openHost(page);
  const solution = `export const later = (value) => new Promise((resolve) => setTimeout(() => resolve(value), 20));
    export const fail = () => Promise.reject(new Error('no'));`;
  const passing = `test('t2', 'forgotten, passes', ({ solution }) => {
    expect(solution.later(1)).resolves.toBe(1);
    expect(solution.fail()).rejects.toThrow('no');
    expect(solution.later(1)).resolves.not.toBe(2);
  });`;
  const wrong = await run(page, {
    solution,
    tests: tests(`test('t1', 'forgotten, fails', ({ solution }) => { expect(solution.later(1)).resolves.toBe(2); });\n${passing}`, ['t1', 't2']),
  });
  expect(wrong.result).toMatchObject({
    status: 'wrong_answer',
    tests: [
      { testId: 't1', phase: 'answer', status: 'failed', message: 'toBe: the values are not the same (Object.is)', expected: '2', actual: '1' },
      { testId: 't2', status: 'passed' },
    ],
  });
  const right = await run(page, { solution, tests: tests(passing, ['t2']) });
  expect(right.result).toMatchObject({ status: 'accepted', tests: [{ testId: 't2', status: 'passed' }] });
});
