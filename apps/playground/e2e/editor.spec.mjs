// ENG-014: Monaco from @challenge-engine/editor-monaco, the real JS runner and the real sandbox.
// Code is typed with the keyboard into Monaco; the run must check exactly what was typed.
import { test as base, expect } from '@playwright/test';

const STARTER = `export function once(fn) {
  // Напишите решение здесь
  return fn;
}
`;
const CORRECT =
  'export function once(fn) { let done = false; let value; return function (...args) { if (!done) { done = true; value = fn.apply(this, args); } return value; }; }';
const WRONG = 'export function once(fn) { return fn; }';
// Correct, but the first call in a run waits about 1.5 s: well under the 3 s soft deadline.
// Worker globals live for the whole run, so only one test waits.
const SLOW_CORRECT = CORRECT.replace(
  '{ let done',
  '{ if (!globalThis.waited) { globalThis.waited = true; const end = Date.now() + 1500; while (Date.now() < end) {} } let done',
);
const LOOP = 'export function once(fn) { while (true) {} }';
const SYNTAX = 'export function once(fn) { return }}';

const test = base.extend({
  // Every test opens the page and must end without page errors or console errors.
  guard: [
    async ({ page }, use) => {
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto('/');
      await expect(page.locator('.monaco-host .monaco-editor')).toBeVisible();
      await use();
      expect(errors, 'errors on the page').toEqual([]);
    },
    { auto: true },
  ],
});

/** The editor text, line by line in screen order. Monaco renders spaces as U+00A0. */
const editorText = (page) =>
  page.locator('.monaco-host .view-lines').evaluate((element) =>
    [...element.querySelectorAll('.view-line')]
      .sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))
      .map((line) => line.textContent.replaceAll(' ', ' '))
      .join('\n'),
  );

/** Monaco picks Cmd or Ctrl from the user agent, and Playwright devices fake it. */
async function press(page, key) {
  const mac = await page.evaluate(() => navigator.userAgent.includes('Macintosh'));
  await page.keyboard.press(`${mac ? 'Meta' : 'Control'}+${key}`);
}

/** Replaces the whole text by keyboard: select all, then type. */
async function typeCode(page, code) {
  await page.locator('.monaco-host .view-lines').click();
  await press(page, 'a');
  await page.keyboard.insertText(code);
}

const verdict = (page) => page.locator('.tests .verdict');
const run = (page) => page.getByRole('button', { name: 'Запустить' }).click();

/** Clicks Run and waits for the final verdict. */
async function runAndExpect(page, text) {
  await run(page);
  await expect(verdict(page)).toHaveText(text, { timeout: 25_000 });
}

test('the JS problem runs for real, without the demo bar', async ({ page }) => {
  await expect(page.locator('.demo-bar')).toHaveCount(0);
  await expect(page.locator('#file-name')).toHaveText('solution.js');
  // The starter is an unsolved exercise.
  await runAndExpect(page, 'Неверный ответ');
  await expect(page.locator('.test-results li')).toHaveCount(3);
});

test('typed code is what runs, and runs again', async ({ page }) => {
  await typeCode(page, CORRECT);
  await runAndExpect(page, 'Решение принято');
  await typeCode(page, WRONG);
  await runAndExpect(page, 'Неверный ответ');
  await typeCode(page, CORRECT);
  await runAndExpect(page, 'Решение принято');
});

test('a syntax error is a compile error', async ({ page }) => {
  await typeCode(page, SYNTAX);
  await runAndExpect(page, 'Ошибка компиляции');
});

test('the run checks the snapshot: edits during a run go to the next run', async ({ page }) => {
  await typeCode(page, SLOW_CORRECT);
  await run(page);
  await expect(verdict(page)).toHaveText('Выполнение…');
  await typeCode(page, WRONG);
  // The edit landed while the run was still going.
  await expect(verdict(page)).toHaveText('Выполнение…', { timeout: 100 });
  await expect(verdict(page)).toHaveText('Решение принято', { timeout: 25_000 });
  await expect.poll(() => editorText(page)).toBe(WRONG);
  await runAndExpect(page, 'Неверный ответ');
});

test('cancel stops an endless loop, the next run works', async ({ page }) => {
  await typeCode(page, LOOP);
  await run(page);
  await expect(verdict(page)).toHaveText('Выполнение…');
  await page.getByRole('button', { name: 'Отменить' }).click();
  await expect(verdict(page)).toHaveText('Запуск отменён');
  await typeCode(page, CORRECT);
  await runAndExpect(page, 'Решение принято');
});

test('reset brings the starter back, undo brings the draft back', async ({ page }) => {
  await typeCode(page, WRONG);
  await page.getByRole('button', { name: 'Сбросить код' }).click();
  await expect.poll(() => editorText(page)).toBe(STARTER);
  await page.locator('.monaco-host .view-lines').click();
  await press(page, 'z');
  await expect.poll(() => editorText(page)).toBe(WRONG);
});

test('switching problems keeps the draft and the editor', async ({ page }) => {
  await typeCode(page, CORRECT);
  const switcher = page.locator('.switcher select');
  await switcher.selectOption('example_ts_group_by_001');
  await expect(page.locator('#file-name')).toHaveText('solution.ts');
  await expect(page.locator('.demo-bar')).toBeVisible();
  await expect(page.locator('.monaco-host .monaco-editor')).toBeVisible();
  await switcher.selectOption('example_js_once_001');
  await expect(page.locator('#file-name')).toHaveText('solution.js');
  await expect(page.locator('.monaco-host .monaco-editor')).toBeVisible();
  await expect(page.locator('.text-editor')).toHaveCount(0);
  await expect.poll(() => editorText(page)).toBe(CORRECT);
  await runAndExpect(page, 'Решение принято');
});
