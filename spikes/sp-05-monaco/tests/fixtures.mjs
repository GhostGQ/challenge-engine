import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test as base, expect } from '@playwright/test';

export const DEV_URL = 'http://127.0.0.1:5312/';

export const test = base.extend({
  // Every console error and uncaught page error. Tests that expect none check `errors`.
  errors: async ({ page }, use) => {
    const errors = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    await use(errors);
  },
  // Playwright worker events: how many web workers the page started and closed.
  workerLog: async ({ page }, use) => {
    const log = { created: 0, closed: 0, alive: new Map() };
    page.on('worker', (w) => {
      const name = w.url().match(/(ts|editor)\.worker/)?.[0] ?? w.url();
      log.created++;
      log.alive.set(w, name);
      w.on('close', () => {
        log.closed++;
        log.alive.delete(w);
      });
    });
    await use(log);
  },
});

export { expect };

/** Opens the built stand under a CSP mode and loads Monaco. */
export async function openStand(page, mode = 'open') {
  await page.goto(`/${mode}/`);
  await page.waitForFunction(() => window.sp05);
  await page.evaluate(() => window.sp05.load());
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Focuses the editor of a workspace with the cursor at the end of the active file. */
export async function focusEnd(page, id) {
  await page.click(`[data-ws="${id}"] .view-lines`);
  await page.evaluate((i) => {
    const ed = window.sp05.ws(i).editor;
    ed.setPosition(ed.getModel().getFullModelRange().getEndPosition());
    ed.focus();
  }, id);
}

/** Monaco picks Cmd or Ctrl from the user agent, and Playwright devices fake it. Undo by real keys. */
export async function undo(page) {
  const mac = await page.evaluate(() => navigator.userAgent.includes('Macintosh'));
  await page.keyboard.press(mac ? 'Meta+z' : 'Control+z');
}

export const value = (page, id) => page.evaluate((i) => window.sp05.ws(i).editor.getValue(), id);
export const snapshot = (page, id) => page.evaluate((i) => window.sp05.ws(i).getSnapshot(), id);
/** Error markers only (severity 8). Hints like "declared but never read" are left out. */
export const markers = (page, id, path) =>
  page.evaluate(
    ([i, p]) => window.sp05.ws(i).getMarkers(p).filter((m) => m.severity === 8).map((m) => m.message),
    [id, path],
  );

// Measured values for README: test-results/evidence-<project>.jsonl
export function evidence(testInfo, key, value) {
  mkdirSync(testInfo.config.projects[0].outputDir, { recursive: true });
  const file = join(testInfo.config.projects[0].outputDir, `evidence-${testInfo.project.name}.jsonl`);
  appendFileSync(file, JSON.stringify({ test: testInfo.title, key, value }) + '\n');
  testInfo.annotations.push({ type: key, description: JSON.stringify(value) });
}

export const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
