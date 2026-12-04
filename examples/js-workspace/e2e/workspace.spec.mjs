// ENG-017: a separate consumer of ChallengeWorkspace + Monaco + the real JS runner and sandbox.
// Reference solutions live only here.
import { test as base, expect } from '@playwright/test';

const STARTER = `// Return value, but not below min and not above max.
export function clamp(value, min, max) {
  return value;
}
`;
const CORRECT = 'export function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }';
const WRONG = 'export function clamp(value, min, max) { return Math.max(min, value); }';
const THROWS = 'export function clamp() { throw new Error("broken on purpose"); }';
const SYNTAX = 'export function clamp() { return }}';
const LOOP = 'export function clamp() { while (true) {} }';
const HTML = '<img src=x onerror=window.__pwned=1>';
const HTML_CODE = `export function clamp() { console.log('${HTML}'); return '${HTML}'; }`;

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
      await expect(page.locator('.ce-editor-host .monaco-editor')).toBeVisible();
      await use();
      expect(errors, 'errors on the page').toEqual([]);
    },
    { auto: true },
  ],
});

const status = (page) => page.getByRole('status');
const calls = (page) => page.locator('.calls li');

/** Monaco picks Cmd or Ctrl from the user agent, and Playwright devices fake it. */
async function press(page, key) {
  const mac = await page.evaluate(() => navigator.userAgent.includes('Macintosh'));
  await page.keyboard.press(`${mac ? 'Meta' : 'Control'}+${key}`);
}

/** Replaces the whole text by keyboard: select all, then type. */
async function typeCode(page, code) {
  await page.locator('.ce-editor-host .view-lines').click();
  await press(page, 'a');
  await page.keyboard.insertText(code);
}

/** The editor text in screen order. Monaco renders spaces as U+00A0. */
const editorText = (page) =>
  page.locator('.ce-editor-host .view-lines').evaluate((element) =>
    [...element.querySelectorAll('.view-line')]
      .sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))
      .map((line) => line.textContent.replaceAll(' ', ' '))
      .join('\n'),
  );

let runs = 0;
test.beforeEach(() => {
  runs = 0;
});

/** Clicks Run, waits for the status and checks onResult got exactly one more call. */
async function runAndExpect(page, text) {
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(status(page)).toHaveText(text, { timeout: 25_000 });
  runs += 1;
  await expect(calls(page)).toHaveCount(runs);
}

test('exit scenario: starter fails, fix, break in every way, a hung run stops, the next one is accepted', async ({ page }) => {
  await runAndExpect(page, 'Wrong answer');
  await expect(calls(page).last()).toHaveText('example_js_clamp_001: wrong_answer');

  await typeCode(page, CORRECT);
  await runAndExpect(page, 'Accepted');
  await expect(page.locator('.ce-test[data-status=passed]')).toHaveCount(3);

  await typeCode(page, WRONG);
  await runAndExpect(page, 'Wrong answer');
  await expect(page.locator('.ce-test[data-status=failed]')).toHaveCount(1);
  await expect(page.locator('.ce-test[data-test-id=t3]')).toContainText('Expected: 10');
  await expect(page.locator('.ce-test[data-test-id=t3]')).toContainText('Received: 42');

  await typeCode(page, THROWS);
  await runAndExpect(page, 'Runtime error');
  await expect(page.locator('.ce-workspace')).toContainText('broken on purpose');

  await typeCode(page, SYNTAX);
  await runAndExpect(page, 'Compile error');

  // The sandbox stops the worker after its 3 s limit.
  await typeCode(page, LOOP);
  await runAndExpect(page, 'Time limit exceeded');
  await expect(page.locator('.ce-diagnostics')).toContainText('time_limit');

  await typeCode(page, CORRECT);
  await runAndExpect(page, 'Accepted');
  await expect(calls(page)).toHaveText([
    'example_js_clamp_001: wrong_answer',
    'example_js_clamp_001: accepted',
    'example_js_clamp_001: wrong_answer',
    'example_js_clamp_001: runtime_error',
    'example_js_clamp_001: compile_error',
    'example_js_clamp_001: timeout',
    'example_js_clamp_001: accepted',
  ]);
});

test('Cancel stops an endless loop, Ctrl+Enter runs the next one', async ({ page }) => {
  await typeCode(page, LOOP);
  await page.getByRole('button', { name: 'Run' }).click();
  await expect(status(page)).toHaveText('Running…');
  await expect(page.getByRole('button', { name: 'Run' })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(status(page)).toHaveText('Cancelled');
  await expect(calls(page)).toHaveText(['example_js_clamp_001: cancelled']);

  await typeCode(page, CORRECT);
  await press(page, 'Enter');
  await expect(status(page)).toHaveText('Accepted', { timeout: 25_000 });
  await expect(calls(page)).toHaveCount(2);
  // Ctrl+Enter ran the code: it did not add a line to it.
  await expect.poll(() => editorText(page)).toBe(CORRECT);
});

test('Reset brings the starter back, undo brings the draft back', async ({ page }) => {
  await typeCode(page, WRONG);
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect.poll(() => editorText(page)).toBe(STARTER);
  await page.locator('.ce-editor-host .view-lines').click();
  await press(page, 'z');
  await expect.poll(() => editorText(page)).toBe(WRONG);
  await runAndExpect(page, 'Wrong answer');
});

test('logs and test output are text: HTML stays text', async ({ page }) => {
  await typeCode(page, HTML_CODE);
  await runAndExpect(page, 'Wrong answer');
  await expect(page.locator('.ce-logs')).toContainText(HTML);
  await expect(page.locator('.ce-test').first()).toContainText(HTML);
  await expect(page.locator('.ce-workspace img')).toHaveCount(0);
  expect(await page.evaluate(() => globalThis.__pwned)).toBeUndefined();
});

test('another challenge gets its own editor and files', async ({ page }) => {
  await typeCode(page, CORRECT);
  await page.getByLabel('Challenge').selectOption({ label: 'countWords(text)' });
  await expect.poll(() => editorText(page)).toContain('export function countWords(text) {');
  // A new editor: undo never brings back the other challenge's code.
  await page.locator('.ce-editor-host .view-lines').click();
  await press(page, 'z');
  await expect.poll(() => editorText(page)).toContain('export function countWords(text) {');
  await typeCode(page, 'export function countWords(text) { return text.split(/\\s+/).filter(Boolean).length; }');
  await runAndExpect(page, 'Accepted');
  await expect(calls(page).last()).toHaveText('example_js_count_words_001: accepted');
});
