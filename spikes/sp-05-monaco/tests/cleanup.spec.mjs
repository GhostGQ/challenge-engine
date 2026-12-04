// 4. Cleanup: 20 mount/dispose cycles (plain and React StrictMode) return Monaco to its baseline.
import { test, expect, openStand, markers, evidence, sleep } from './fixtures.mjs';

const FILES = [
  { path: 'solution.ts', content: "import { x } from './utils';\nexport const n: number = 'a' + x;\n" },
  { path: 'utils.ts', content: 'export const x = 1;\n' },
];
const CYCLES = 20;
const counts = (page) => page.evaluate(() => window.sp05.counts());

/** Chrome only: used JS heap after a forced GC, in KiB. Other browsers have no such API in Playwright. */
async function heapKiB(page, cdp) {
  if (!cdp) return null;
  await cdp.send('HeapProfiler.collectGarbage');
  const { usedSize } = await cdp.send('Runtime.getHeapUsage');
  return Math.round(usedSize / 1024);
}

test('4. cleanup after 20 mount/dispose cycles and 20 StrictMode mount/unmount', async ({ page, errors, workerLog }, testInfo) => {
  await openStand(page);
  const cdp = testInfo.project.name === 'chrome' ? await page.context().newCDPSession(page) : null;
  const beforeFirst = await counts(page);

  // Warm-up: the first editor creates page-level singletons (styles, aria node, workers).
  await page.evaluate((f) => window.sp05.mount('w', f), FILES);
  await expect.poll(() => markers(page, 'w', 'solution.ts'), { timeout: 30_000 }).toHaveLength(1);
  expect(await page.evaluate(() => window.sp05.unmount('w'))).toBe(0);
  const baseline = await counts(page);
  expect(baseline.models).toBe(0);
  expect(baseline.editors).toBe(0);
  expect(baseline.monacoDom).toBe(0);
  const heapBefore = await heapKiB(page, cdp);

  for (let i = 0; i < CYCLES; i++) {
    const id = `c${i}`;
    await page.evaluate(
      ([wid, f, n]) => window.sp05.mount(wid, f, { libs: [{ path: `file:///${wid}/lib.d.ts`, content: `declare const lib${n}: 1;` }] }),
      [id, FILES, i],
    );
    const during = await counts(page);
    expect(during).toMatchObject({ models: 2, editors: 1, extraLibs: baseline.extraLibs + 1, monacoDom: 1 });
    // Every other cycle waits for diagnostics; the rest dispose while validation may still be pending.
    if (i % 2 === 0) await expect.poll(() => markers(page, id, 'solution.ts'), { timeout: 10_000 }).toHaveLength(1);
    expect(await page.evaluate((wid) => window.sp05.unmount(wid), id), 'nodes left in container').toBe(0);
  }
  await sleep(1000);
  const afterPlain = await counts(page);
  expect(afterPlain).toEqual(baseline);
  const heapMid = await heapKiB(page, cdp);

  for (let i = 0; i < CYCLES; i++) {
    const id = `r${i}`;
    await page.evaluate(([wid, f]) => window.sp05.mountReact(wid, f), [id, FILES]);
    // StrictMode mounted, unmounted and mounted again: exactly one editor is left.
    expect(await counts(page)).toMatchObject({ models: 2, editors: 1, monacoDom: 1 });
    expect(await page.evaluate((wid) => window.sp05.unmountReact(wid), id), 'nodes left in container').toBe(0);
  }
  await sleep(1000);
  const afterReact = await counts(page);
  expect(afterReact).toEqual(baseline);
  const heapAfter = await heapKiB(page, cdp);

  // Workers: wait a bit, then count those still alive.
  await sleep(3000);
  evidence(testInfo, 'cleanup', {
    beforeFirst,
    baseline,
    afterReact,
    heapKiB: heapBefore === null ? 'n/a' : { before: heapBefore, afterPlain: heapMid, afterReact: heapAfter },
    workers: { created: workerLog.created, closed: workerLog.closed, aliveAfterAllDisposed: [...workerLog.alive.values()] },
  });
  expect(errors).toEqual([]);
});
