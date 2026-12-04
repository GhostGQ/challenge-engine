// 1. Editor snapshot: run() gets exactly the latest typed text; edits during a run go to the next run.
import { test, expect, openStand, focusEnd, undo, value, snapshot } from './fixtures.mjs';

const STARTER = [
  { path: 'solution.ts', content: 'export const a = 1;\n' },
  { path: 'utils.ts', content: 'export const u = 2;\n' },
];

test('1. snapshot: typed text reaches run(), edits during a run go to the next run, reset', async ({ page, errors }) => {
  await openStand(page);
  await page.evaluate((files) => window.sp05.mount('s', files, { controller: true }), STARTER);

  // Real keyboard, then run() in the very next call, without waiting.
  await focusEnd(page, 's');
  await page.keyboard.type('// first');
  await page.evaluate(() => window.sp05.startRun('s'));
  await page.evaluate(() => window.sp05.settle('s'));
  const first = await page.evaluate(() => window.sp05.requests('s')[0]);
  expect(first).toEqual([
    { path: 'solution.ts', content: 'export const a = 1;\n// first' },
    { path: 'utils.ts', content: 'export const u = 2;\n' },
  ]);
  expect(await snapshot(page, 's')).toEqual(first);

  // A slow run: the runner waits until the test releases it.
  await page.evaluate(() => window.sp05.hold('s', true));
  await focusEnd(page, 's');
  await page.keyboard.type(' second');
  expect(await page.evaluate(() => window.sp05.startRun('s'))).not.toBe('idle');
  await expect.poll(() => page.evaluate(() => window.sp05.requests('s').length)).toBe(2);
  // Typed while the run is in progress.
  await page.keyboard.type(' third');
  expect(await value(page, 's')).toBe('export const a = 1;\n// first second third');
  await page.evaluate(() => window.sp05.release('s'));
  expect(await page.evaluate(() => window.sp05.settle('s'))).toBe('accepted');
  const second = await page.evaluate(() => window.sp05.requests('s')[1]);
  expect(second[0].content).toBe('export const a = 1;\n// first second');
  expect(await page.evaluate(() => window.sp05.requestsUnchanged('s'))).toBe(true);

  // The next run gets the edit made during the previous one.
  await page.evaluate(() => window.sp05.hold('s', false));
  await page.evaluate(() => window.sp05.startRun('s'));
  await page.evaluate(() => window.sp05.settle('s'));
  const third = await page.evaluate(() => window.sp05.requests('s')[2]);
  expect(third[0].content).toBe('export const a = 1;\n// first second third');

  // Reset: both the editor and the controller go back to starter files.
  await page.evaluate(() => window.sp05.resetAll('s'));
  expect(await snapshot(page, 's')).toEqual(STARTER);
  expect(await page.evaluate(() => window.sp05.controller('s').getState().files)).toEqual(STARTER);
  // And a run after reset sends starter files.
  await page.evaluate(() => window.sp05.startRun('s'));
  await page.evaluate(() => window.sp05.settle('s'));
  expect(await page.evaluate(() => window.sp05.requests('s')[3])).toEqual(STARTER);

  // Reset is undoable in the editor, and the controller follows the undo.
  await focusEnd(page, 's');
  await undo(page);
  expect(await value(page, 's')).toBe('export const a = 1;\n// first second third');
  expect(await page.evaluate(() => window.sp05.controller('s').getState().files[0].content)).toBe(
    'export const a = 1;\n// first second third',
  );
  expect(errors).toEqual([]);
});
