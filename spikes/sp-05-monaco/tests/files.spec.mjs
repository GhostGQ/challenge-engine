// 2. Several files: content, undo stack and view state survive switching; TS diagnostics across files.
import { test, expect, openStand, focusEnd, undo, value, markers, evidence } from './fixtures.mjs';

const LONG = Array.from({ length: 200 }, (_, i) => `// line ${i + 1}`).join('\n');
const FILES = [
  { path: 'solution.ts', content: "import { x } from './utils';\nexport const n: number = 'a';\nexport const y = x;\n" },
  { path: 'utils.ts', content: `export const x = 1;\n${LONG}\n` },
  { path: 'notes.md', content: 'notes\n' },
];

const viewOf = (page) =>
  page.evaluate(() => {
    const ed = window.sp05.ws('m').editor;
    return { position: ed.getPosition().toJSON(), scrollTop: ed.getScrollTop() };
  });
const open = (page, path) => page.evaluate((p) => window.sp05.ws('m').setActiveFile(p), path);

test('2a. switching files keeps content, undo stack, cursor and scroll', async ({ page, errors }) => {
  await openStand(page);
  await page.evaluate((files) => window.sp05.mount('m', files), FILES);

  await open(page, 'utils.ts');
  await focusEnd(page, 'm');
  await page.keyboard.type('UTILSEDIT');
  await page.evaluate(() => {
    const ed = window.sp05.ws('m').editor;
    ed.setPosition({ lineNumber: 150, column: 4 });
    ed.setScrollTop(1500);
  });
  const utilsView = await viewOf(page);
  expect(utilsView.scrollTop).toBe(1500);

  await open(page, 'solution.ts');
  await focusEnd(page, 'm');
  await page.keyboard.type('SOLUTIONEDIT');
  expect(await viewOf(page)).not.toEqual(utilsView);

  await open(page, 'utils.ts');
  expect(await viewOf(page)).toEqual(utilsView);
  expect(await value(page, 'm')).toContain('UTILSEDIT');
  // Undo by real keys after the switch: the stack of utils.ts is still there. One word = one undo step.
  await page.click('[data-ws="m"] .view-lines');
  await undo(page);
  expect(await value(page, 'm')).toBe(FILES[1].content);

  await open(page, 'solution.ts');
  expect(await value(page, 'm')).toBe(`${FILES[0].content}SOLUTIONEDIT`);
  expect(errors).toEqual([]);
});

test('2b. TS diagnostics: cross-file import resolves, real error appears and goes away', async ({ page, errors }, testInfo) => {
  await openStand(page);
  const t0 = await page.evaluate(() => performance.now());
  await page.evaluate((files) => window.sp05.mount('m', files), FILES);

  // Cold: first markers after the first workspace on the page.
  await expect.poll(() => markers(page, 'm', 'solution.ts'), { timeout: 30_000 }).toHaveLength(1);
  const coldMs = (await page.evaluate(() => performance.now())) - t0;
  const [message] = await markers(page, 'm', 'solution.ts');
  // Only the real error. No "Cannot find module './utils'".
  expect(message).toMatch(/Type 'string' is not assignable to type 'number'/);

  // Fix it by keyboard: select 'a' and type 1.
  await page.click('[data-ws="m"] .view-lines');
  await page.evaluate(() => {
    const ed = window.sp05.ws('m').editor;
    ed.setSelection({ startLineNumber: 2, startColumn: 26, endLineNumber: 2, endColumn: 29 });
    ed.focus();
  });
  await page.keyboard.type('1');
  expect((await value(page, 'm')).split('\n')[1]).toBe('export const n: number = 1;');
  await expect.poll(() => markers(page, 'm', 'solution.ts'), { timeout: 10_000 }).toEqual([]);

  // Warm: a new error after an edit. Negative control: a missing export is reported,
  // so './utils' is really resolved and not just ignored.
  await focusEnd(page, 'm');
  const t1 = await page.evaluate(() => performance.now());
  await page.keyboard.type("import { nope } from './utils';\n");
  await expect.poll(() => markers(page, 'm', 'solution.ts'), { timeout: 10_000 }).toEqual([
    expect.stringMatching(/has no exported member 'nope'/),
  ]);
  const warmMs = (await page.evaluate(() => performance.now())) - t1;

  evidence(testInfo, 'diagnosticsMs', { cold: Math.round(coldMs), warmAfterEdit: Math.round(warmMs) });
  expect(errors).toEqual([]);
});

// Records the default behavior that test 2b depends on. Not a failure of the adapter.
test('2c. without setEagerModelSync(true) a cross-file import shows a false error', async ({ page }) => {
  await openStand(page);
  await page.evaluate(async () => (await window.sp05.load()).typescriptDefaults.setEagerModelSync(false));
  await page.evaluate((files) => window.sp05.mount('m', files), FILES);
  await expect.poll(() => markers(page, 'm', 'solution.ts'), { timeout: 30_000 }).toHaveLength(2);
  expect((await markers(page, 'm', 'solution.ts'))[0]).toMatch(/Cannot find module '.\/utils'/);
});

// Monaco re-checks a model only when that model changes (languageFeatures.js, DiagnosticsAdapter).
// Fixing utils.ts leaves a stale error in solution.ts until solution.ts itself is edited.
async function staleCase(page) {
  await openStand(page);
  const files = [
    { path: 'solution.ts', content: "import { nope } from './utils';\nexport const z = nope;\n" },
    { path: 'utils.ts', content: 'export const x = 1;\n' },
  ];
  await page.evaluate((f) => window.sp05.mount('m', f, { activePath: 'utils.ts' }), files);
  await expect.poll(() => markers(page, 'm', 'solution.ts'), { timeout: 30_000 }).toEqual([
    expect.stringMatching(/has no exported member 'nope'/),
  ]);
  await focusEnd(page, 'm');
  await page.keyboard.type('export const nope = 2;\n');
}

test('2d. editing utils.ts updates diagnostics of solution.ts', async ({ page }) => {
  test.fail(true, 'Monaco does not re-check other models: the error in solution.ts stays stale');
  await staleCase(page);
  await expect.poll(() => markers(page, 'm', 'solution.ts'), { timeout: 5_000 }).toEqual([]);
});

test('2e. workaround: setDiagnosticsOptions re-checks every model on the page', async ({ page, workerLog }, testInfo) => {
  await staleCase(page);
  const before = workerLog.created;
  // Page-global: re-checks every model of every workspace.
  await page.waitForTimeout(700); // past the 500 ms debounce of the edited model
  await page.evaluate(async () => {
    const { typescriptDefaults } = await window.sp05.load();
    typescriptDefaults.setDiagnosticsOptions(typescriptDefaults.getDiagnosticsOptions());
  });
  await expect.poll(() => markers(page, 'm', 'solution.ts'), { timeout: 10_000 }).toEqual([]);
  // Any change of typescriptDefaults options also restarts the TS worker (workerManager.js).
  await expect.poll(() => [workerLog.created - before >= 1, workerLog.closed >= 1], { timeout: 5_000 }).toEqual([true, true]);
  evidence(testInfo, 'workaroundWorkers', { newWorkers: workerLog.created - before, closed: workerLog.closed });
});
