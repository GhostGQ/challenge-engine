import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect } from '@playwright/test';

const PROBE = `http://127.0.0.1:${Number(process.env.SP01_PROBE_PORT ?? 5303)}/__admin/hits`;
const ADMIN = { 'x-sp01-admin': '1' };

export const SUM = 'export function solve(input) { return input.a + input.b; }';

export async function probeHits(method = 'GET') {
  const res = await fetch(PROBE, { method, headers: ADMIN });
  return res.json();
}

export const test = base.extend({
  // Every test starts with an empty trap and must end with zero hits.
  probe: [
    // eslint-disable-next-line no-empty-pattern -- Playwright requires a destructuring pattern here
    async ({}, use) => {
      await probeHits('DELETE');
      await use();
      await new Promise((r) => setTimeout(r, 300)); // let stray requests arrive
      expect(await probeHits(), 'probe must record zero requests').toEqual([]);
    },
    { auto: true },
  ],
  // Playwright worker events: evidence that disposable workers are created and closed.
  workerLog: async ({ page }, use) => {
    const log = { created: 0, closed: 0 };
    page.on('worker', (w) => {
      log.created++;
      w.on('close', () => log.closed++);
    });
    await use(log);
  },
});

export { expect };

export async function openHost(page, query = '') {
  await page.goto(`/${query}`);
  await page.waitForFunction(() => window.sp01);
}

export function run(page, code, opts = {}) {
  return page.evaluate(([c, o]) => window.sp01.run(c, o), [code, { input: { a: 2, b: 3 }, ...opts }]);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Measured values for README: test-results/evidence-<project>.jsonl
export function evidence(testInfo, key, value) {
  mkdirSync(testInfo.config.projects[0].outputDir, { recursive: true });
  const file = join(testInfo.config.projects[0].outputDir, `evidence-${testInfo.project.name}.jsonl`);
  appendFileSync(file, JSON.stringify({ test: testInfo.title, key, value }) + '\n');
  testInfo.annotations.push({ type: key, description: JSON.stringify(value) });
}
