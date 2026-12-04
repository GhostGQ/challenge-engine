// Infinite loops, cancel, host hard kill, log flood: the host stays responsive and the next run works.
import { test, expect, openHost, run, evidence, sleep, SUM } from './fixtures.mjs';

const GAP_LIMIT_MS = 250;
const DEADLINE = 1500;

// Starts a run, clicks the host counter while it runs, returns the result and the max ticker gap.
async function runWhileClicking(page, code, opts = {}) {
  await page.evaluate(() => window.sp01.resetTicker());
  const clicksBefore = await page.evaluate(() => window.sp01.clicks());
  const pending = run(page, code, opts);
  await sleep(500);
  await page.click('#counter', { timeout: 1000 });
  const clicks = (await page.evaluate(() => window.sp01.clicks())) - clicksBefore;
  const result = await pending;
  const gap = await page.evaluate(() => window.sp01.maxGap());
  return { result, gap, clicks };
}

// Every worker Playwright has seen so far must close. A timed-out worker that was not
// terminated keeps looping and never closes, so this fails if terminate() is missing.
// Measured close delay after the timeout result: Chrome about 2.9 s for a busy worker,
// Firefox 1.9-3.9 s after a postMessage flood, otherwise near 0. Hence the 8 s limit.
async function expectWorkersClosed(workerLog, testInfo, label) {
  expect(workerLog.created, `${label}: workers seen`).toBeGreaterThan(0);
  const t0 = Date.now();
  await expect
    .poll(() => workerLog.closed, { timeout: 8000, message: `${label}: every worker closed` })
    .toBe(workerLog.created);
  evidence(testInfo, `playwrightWorkerEvents ${label}`, { ...workerLog, closeWaitMs: Date.now() - t0 });
}

const LOOPS = {
  'top-level while(true)': 'while (true) {}\nexport default () => 1;',
  'while(true) in function': 'export default () => { while (true) {} };',
  'microtask loop for(;;) await null': 'export default async () => { for (;;) await null; };',
};

for (const [name, code] of Object.entries(LOOPS)) {
  test(`2. infinite loop: ${name}`, async ({ page, workerLog }, testInfo) => {
    await openHost(page);
    await run(page, SUM); // warm up so the deadline measures the loop only
    const { result, gap, clicks } = await runWhileClicking(page, code, { deadlineMs: DEADLINE });
    evidence(testInfo, 'tickerMaxGapMs', gap);
    evidence(testInfo, 'timeoutAfterMs', result.hostMs);
    expect(result.status).toBe('timeout');
    expect(result.hostKilled).toBeUndefined(); // bootstrap deadline fired, not the host fallback
    expect(result.hostMs).toBeGreaterThanOrEqual(DEADLINE - 5);
    expect(result.hostMs).toBeLessThan(DEADLINE + 500);
    expect(clicks).toBe(1);
    expect(gap).toBeLessThan(GAP_LIMIT_MS);
    await expectWorkersClosed(workerLog, testInfo, 'after timeout');
    expect(await run(page, SUM)).toMatchObject({ status: 'ok', value: '5' });
  });
}

test('3. cancel: cancelled, late result ignored, worker gone, next run works', async ({ page, workerLog }, testInfo) => {
  await openHost(page);
  const code = `export default async () => {
    setInterval(() => console.log('heartbeat'), 20);
    await new Promise((r) => setTimeout(r, 1500));
    return 'late result';
  };`;
  const pending = run(page, code, { deadlineMs: 10000 });
  await sleep(400);
  const runId = await page.evaluate(() => window.sp01.cancel());
  const result = await pending;
  expect(result).toMatchObject({ runId, status: 'cancelled' });
  expect(result.hostKilled).toBeUndefined();
  expect(result.logs.length).toBeGreaterThan(5); // heartbeat was alive before cancel

  await sleep(200); // messages already queued before terminate() may still arrive
  const s1 = await page.evaluate(() => window.sp01.sandboxStats());
  await sleep(1700); // past the moment the run would have returned
  const s2 = await page.evaluate(() => window.sp01.sandboxStats());
  const all = await page.evaluate(() => window.sp01.results());
  evidence(testInfo, 'lateWorkerMessagesAfterCancel', s2.lateWorkerMessages - s1.lateWorkerMessages);
  evidence(testInfo, 'playwrightWorkerEvents', { ...workerLog });
  expect(all.filter((r) => r.runId === runId)).toHaveLength(1);
  expect(s2.lateWorkerMessages - s1.lateWorkerMessages).toBe(0); // heartbeat stopped: worker is gone
  expect(s2.running).toBe(false);
  expect(await run(page, SUM)).toMatchObject({ status: 'ok', value: '5' });
});

test('4. host hard kill: stuck bootstrap is destroyed and recreated', async ({ page, workerLog }, testInfo) => {
  await openHost(page, '?mode=stuck');
  const { result, gap, clicks } = await runWhileClicking(page, 'export default () => { while (true) {} };', {
    deadlineMs: 1000,
  });
  expect(result).toMatchObject({ status: 'timeout', hostKilled: true });
  expect(result.hostMs).toBeGreaterThanOrEqual(2000 - 5); // deadline + host margin
  expect(clicks).toBe(1);
  expect(gap).toBeLessThan(GAP_LIMIT_MS);
  const stats = await page.evaluate(() => window.sp01.stats());
  expect(stats).toMatchObject({ hardKills: 1, sandboxes: 2 });
  expect(await run(page, SUM)).toMatchObject({ status: 'ok', value: '5' });

  // Cancel in a stuck bootstrap is not confirmed: host kills the frame after the cancel margin.
  const pending = run(page, 'export default () => new Promise(() => {});', { deadlineMs: 10000 });
  await sleep(200);
  await page.evaluate(() => window.sp01.cancel());
  expect(await pending).toMatchObject({ status: 'cancelled', hostKilled: true });
  expect(await run(page, SUM)).toMatchObject({ status: 'ok', value: '5' });
  await sleep(300);
  evidence(testInfo, 'tickerMaxGapMs', gap);
  evidence(testInfo, 'playwrightWorkerEvents', { ...workerLog });
});

test('4b. sandbox frame main thread blocked for 2 s: is the host responsive?', async ({ page, browserName }, testInfo) => {
  // Known result: without site isolation the cross-site iframe shares the host main thread.
  // Chrome isolates it; Playwright Firefox and WebKit freeze the host for the whole 2 s.
  test.fail(browserName !== 'chromium', 'no out-of-process iframe: host freezes while the frame is busy');
  await openHost(page, '?mode=spin');
  await page.evaluate(() => window.sp01.frame() && new Promise((r) => setTimeout(r, 300)));
  const { result, gap, clicks } = await runWhileClicking(page, SUM, { deadlineMs: 5000 }).catch((e) => {
    evidence(testInfo, 'error', String(e).slice(0, 300));
    throw e;
  });
  evidence(testInfo, 'tickerMaxGapMs', gap);
  expect(result.status).toBe('ok');
  expect(clicks).toBe(1);
  expect(gap).toBeLessThan(GAP_LIMIT_MS);
});

test('8. log flood: capped logs, timeout, host responsive', async ({ page, workerLog }, testInfo) => {
  await openHost(page);
  const { result, gap, clicks } = await runWhileClicking(
    page,
    "export default () => { for (;;) console.log('x'.repeat(1000)); };",
    { deadlineMs: DEADLINE },
  );
  const chars = result.logs.reduce((n, l) => n + l.text.length, 0);
  evidence(testInfo, 'console flood', { status: result.status, logs: result.logs.length, chars, gap });
  expect(result.status).toBe('timeout');
  expect(result.hostKilled).toBeUndefined();
  expect(result.logsTruncated).toBe(true);
  expect(result.logs.length).toBeLessThanOrEqual(200);
  expect(chars).toBeLessThanOrEqual(64 * 1024);
  expect(clicks).toBe(1);
  expect(gap).toBeLessThan(GAP_LIMIT_MS);
  await expectWorkersClosed(workerLog, testInfo, 'after console flood');

  // Bypass console: flood the bootstrap with raw postMessage from the worker global.
  const raw = await runWhileClicking(
    page,
    "export default () => { for (;;) postMessage({ type: 'log', level: 'log', text: 'y'.repeat(1000) }); };",
    { deadlineMs: DEADLINE },
  );
  evidence(testInfo, 'postMessage flood', {
    status: raw.result.status,
    hostKilled: !!raw.result.hostKilled,
    hostMs: raw.result.hostMs,
    gap: raw.gap,
  });
  expect(raw.result.status).toBe('timeout');
  expect(raw.result.logs).toHaveLength(0); // the worker global channel is not read at all
  expect(raw.clicks).toBe(1);
  expect(raw.gap).toBeLessThan(GAP_LIMIT_MS);
  await expectWorkersClosed(workerLog, testInfo, 'after postMessage flood');
  expect(await run(page, SUM)).toMatchObject({ status: 'ok', value: '5' });
});
