// Shared by the playground e2e specs: the page guard and keyboard input into Monaco.
import { test as base, expect } from '@playwright/test';

export { expect };

export const test = base.extend({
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
export const editorText = (page) =>
  page.locator('.monaco-host .view-lines').evaluate((element) =>
    [...element.querySelectorAll('.view-line')]
      .sort((a, b) => parseFloat(a.style.top) - parseFloat(b.style.top))
      .map((line) => line.textContent.replaceAll(' ', ' '))
      .join('\n'),
  );

/** Monaco picks Cmd or Ctrl from the user agent, and Playwright devices fake it. */
export async function press(page, key) {
  const mac = await page.evaluate(() => navigator.userAgent.includes('Macintosh'));
  await page.keyboard.press(`${mac ? 'Meta' : 'Control'}+${key}`);
}

/** Replaces the whole text by keyboard: select all, then type. */
export async function typeCode(page, code) {
  await page.locator('.monaco-host .view-lines').click();
  await press(page, 'a');
  await page.keyboard.insertText(code);
}

export const verdict = (page) => page.locator('.tests .verdict');
export const run = (page) => page.getByRole('button', { name: 'Запустить' }).click();

/** Clicks Run and waits for the final verdict. */
export async function runAndExpect(page, text) {
  await run(page);
  await expect(verdict(page)).toHaveText(text, { timeout: 25_000 });
}

/** Picks a problem in the switcher and waits for its editor. */
export async function openProblem(page, id) {
  await page.locator('.switcher select').selectOption(id);
  await expect(page.locator('.monaco-host .monaco-editor')).toBeVisible();
}
