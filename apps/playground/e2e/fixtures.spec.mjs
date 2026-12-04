// ENG-015: every JS problem against the real runner and sandbox, and the 0.2.0 exit scenario.
// Reference solutions live only here, never in the app bundle.
import { editorText, expect, openProblem, press, runAndExpect, test, typeCode } from './helpers.mjs';

const ONCE_CORRECT =
  'export function once(fn) { let done = false; let value; return function (...args) { if (!done) { done = true; value = fn.apply(this, args); } return value; }; }';

const fixtures = [
  {
    id: 'example_js_sum_001',
    starter: 'Неверный ответ',
    correct: 'export function sum(a, b) { return a + b; }',
    // Rounds, so the float test fails.
    wrong: 'export function sum(a, b) { return Math.round(a + b); }',
  },
  {
    id: 'example_js_once_001',
    starter: 'Неверный ответ',
    correct: ONCE_CORRECT,
    // Checks the answer for undefined: a function without a return value runs again.
    wrong:
      'export function once(fn) { let value; return function (...args) { if (value === undefined) value = fn.apply(this, args); return value; }; }',
  },
  {
    id: 'example_js_debounce_001',
    starter: 'Неверный ответ',
    correct:
      'export function debounce(fn, ms) { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); }; }',
    // Never restarts the timer: fires once per burst, but with the first arguments.
    wrong:
      'export function debounce(fn, ms) { let timer = null; return (...args) => { if (timer === null) timer = setTimeout(() => { timer = null; fn(...args); }, ms); }; }',
  },
  {
    id: 'example_js_promise_all_001',
    starter: 'Неверный ответ',
    correct:
      'export function promiseAll(values) { return new Promise((resolve, reject) => { const results = []; let left = values.length; if (left === 0) resolve(results); values.forEach((value, index) => { Promise.resolve(value).then((result) => { results[index] = result; left -= 1; if (left === 0) resolve(results); }, reject); }); }); }',
    // Awaits in turn: right order, but the rejection is the first in the array, not in time.
    wrong:
      'export async function promiseAll(values) { const results = []; for (const value of values) results.push(await value); return results; }',
  },
];

const results = (page) => page.locator('.test-results .test-status');

for (const { id, starter, correct, wrong } of fixtures) {
  test(`${id}: starter fails, the fix is accepted, a wrong one is not`, async ({ page }) => {
    await openProblem(page, id);
    await expect(page.locator('.demo-bar')).toHaveCount(0);
    await runAndExpect(page, starter);

    await typeCode(page, correct);
    await runAndExpect(page, 'Решение принято');
    await expect(results(page)).toHaveCount(3);
    await expect(results(page).and(page.locator('[data-status=passed]'))).toHaveCount(3);

    await typeCode(page, wrong);
    await runAndExpect(page, 'Неверный ответ');
    await expect(results(page).and(page.locator('[data-status=failed]'))).not.toHaveCount(0);

    await typeCode(page, correct);
    await runAndExpect(page, 'Решение принято');
  });
}

test('exit scenario: fix, break in every way, a hung run stops, the next one is accepted', async ({ page }) => {
  await openProblem(page, 'example_js_once_001');
  await runAndExpect(page, 'Неверный ответ');
  await typeCode(page, ONCE_CORRECT);
  await runAndExpect(page, 'Решение принято');

  await typeCode(page, 'export function once(fn) { throw new Error("сломано"); }');
  await runAndExpect(page, 'Ошибка при выполнении');
  await expect(page.locator('.test-results')).toContainText('сломано');

  await typeCode(page, 'export function once(fn) { return }}');
  await runAndExpect(page, 'Ошибка компиляции');

  // The sandbox stops the worker after its 3 s soft limit.
  await typeCode(page, 'export function once(fn) { while (true) {} }');
  await runAndExpect(page, 'Время вышло');
  await expect(page.locator('.diagnostics')).toContainText('time_limit');

  await typeCode(page, ONCE_CORRECT);
  await runAndExpect(page, 'Решение принято');
});

test('JS problems share solution.js but keep their own drafts', async ({ page }) => {
  await openProblem(page, 'example_js_once_001');
  await typeCode(page, ONCE_CORRECT);
  await openProblem(page, 'example_js_sum_001');
  await expect.poll(() => editorText(page)).toContain('export function sum(a, b) {');
  // A new editor per problem: undo history never brings back another problem's code.
  await page.locator('.monaco-host .view-lines').click();
  await press(page, 'z');
  await expect.poll(() => editorText(page)).toContain('export function sum(a, b) {');
  await openProblem(page, 'example_js_once_001');
  await expect.poll(() => editorText(page)).toBe(ONCE_CORRECT);
  await runAndExpect(page, 'Решение принято');
});
