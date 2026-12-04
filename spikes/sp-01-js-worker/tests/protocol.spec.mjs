// Message spoofing and XSS through logs/errors.
import { test, expect, openHost, run, evidence, sleep, SUM } from './fixtures.mjs';

test('7a. fake ready from a rogue frame and from the host window is ignored', async ({ page }, testInfo) => {
  await openHost(page);
  await run(page, SUM);
  const before = await page.evaluate(() => window.sp01.stats());
  await page.evaluate(() => {
    const ready = window.sp01.recreate(); // new handshake is pending now
    window.postMessage({ type: 'ready', v: 1 }, '*'); // wrong source: the host window itself
    const rogue = document.createElement('iframe'); // same sandbox origin, but not our iframe
    rogue.setAttribute('sandbox', 'allow-scripts');
    rogue.src = window.sp01.frame().src;
    document.body.append(rogue);
    return ready;
  });
  await sleep(500);
  const after = await page.evaluate(() => window.sp01.stats());
  evidence(testInfo, 'stats', { before, after });
  expect(after.connectsSent - before.connectsSent).toBe(1);
  expect(after.handshakes - before.handshakes).toBe(1);
  expect(after.readyIgnored - before.readyIgnored).toBeGreaterThanOrEqual(2);
  expect(await run(page, SUM)).toMatchObject({ status: 'ok', value: '5' });
});

test('7b. bootstrap ignores a second connect', async ({ page }) => {
  await openHost(page);
  await run(page, SUM);
  const answered = await page.evaluate(async () => {
    const ch = new MessageChannel();
    let got = false;
    ch.port1.onmessage = () => (got = true);
    window.sp01.frame().contentWindow.postMessage({ type: 'connect', nonce: 'attacker' }, '*', [ch.port2]);
    await new Promise((r) => setTimeout(r, 500));
    return got;
  });
  expect(answered).toBe(false);
  expect(await run(page, SUM)).toMatchObject({ status: 'ok', value: '5' });
});

test('7c. compromised bootstrap: wrong runId, bad shapes, duplicates and late results are ignored', async ({ page }, testInfo) => {
  await openHost(page, '?mode=evil');
  const result = await run(page, SUM);
  await sleep(300); // the late message arrives after 100 ms
  const all = await page.evaluate(() => window.sp01.results());
  const stats = await page.evaluate(() => window.sp01.stats());
  evidence(testInfo, 'portIgnored', stats.portIgnored);
  expect(result).toMatchObject({ status: 'ok', value: '"evil-but-valid"' });
  expect(all).toHaveLength(1);
  expect(stats.portIgnored).toBe(7); // wrong runId, bad status, 1000 logs, 70k log, non-string value, duplicate, late
});

test('7d. user code cannot spoof or duplicate the terminal result', async ({ page }) => {
  await openHost(page);
  const result = await run(
    page,
    `export default async () => {
      postMessage({ type: 'done', status: 'ok', value: '"spoof-global"' });
      postMessage({ type: 'result', runId: 'x', status: 'ok', value: '"spoof-result"' });
      MessagePort.prototype.postMessage = function () {}; // try to silence the harness
      self.onmessage = null;
      return 'real';
    };`,
  );
  await sleep(300);
  const all = await page.evaluate(() => window.sp01.results());
  expect(result).toMatchObject({ status: 'ok', value: '"real"' });
  expect(all).toHaveLength(1);
});

test('9. XSS: logs and errors are rendered as text', async ({ page }) => {
  await openHost(page);
  const payload = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>';
  const result = await run(
    page,
    `export default () => { console.log(${JSON.stringify(payload)}); throw new Error(${JSON.stringify(payload)}); };`,
  );
  expect(result.status).toBe('error');
  await expect(page.locator('#out')).toContainText('<img src=x');
  await expect(page.locator('#status')).toContainText('<img src=x');
  expect(await page.locator('#out img, #out script, #status img, #status script').count()).toBe(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});
