// 6. Strict host CSP: what breaks, and the minimal extra permission. Never 'unsafe-eval'.
import { test, expect, focusEnd, markers, evidence } from './fixtures.mjs';

/** Opens a CSP mode, records violations, and probes what still works. */
async function probe(page, mode) {
  await page.addInitScript(() => {
    window.__violations = [];
    document.addEventListener('securitypolicyviolation', (e) =>
      window.__violations.push({ directive: e.effectiveDirective, blocked: e.blockedURI, sample: e.sample }),
    );
  });
  await page.goto(`/${mode}/`);
  await page.waitForFunction(() => window.sp05);
  await page.evaluate(() => window.sp05.load());
  await page.evaluate(() =>
    window.sp05.mount('c', [
      { path: 'solution.ts', content: "export const n: number = 'a';\nconst a = 1;\nconst b = 2;\n" },
    ]),
  );
  await focusEnd(page, 'c');
  await page.keyboard.type('// typed');
  const typed = (await page.evaluate(() => window.sp05.ws('c').editor.getValue())).endsWith('// typed');
  let diagnostics = true;
  await expect
    .poll(() => markers(page, 'c', 'solution.ts'), { timeout: 15_000 })
    .toHaveLength(1)
    .catch(() => (diagnostics = false));
  const layout = await page.evaluate(() => {
    const tops = [...document.querySelectorAll('[data-ws="c"] .view-line')].map((l) => l.getBoundingClientRect().top);
    // Lines must stack one under another. With inline styles blocked they all sit at the same top.
    const distinctTops = new Set(tops).size;
    const editor = document.querySelector('[data-ws="c"] .monaco-editor');
    return {
      lines: tops.length,
      distinctTops,
      // Theme colors come from a <style> element that Monaco creates.
      background: getComputedStyle(editor.querySelector('.monaco-editor-background')).backgroundColor,
    };
  });
  const violations = await page.evaluate(() => window.__violations);
  const summary = {};
  for (const v of violations) {
    const key = `${v.directive} ${v.blocked}`;
    summary[key] = (summary[key] ?? 0) + 1;
  }
  return { typed, diagnostics, layout, violations: summary };
}

// Monaco 0.58 has no nonce option: it creates <style> elements (theme, decorations)
// and writes style="top:..." into the HTML of view lines.
test('6a. strict CSP: editing and workers work, layout and theme break', async ({ page }, testInfo) => {
  const result = await probe(page, 'strict');
  evidence(testInfo, 'csp-strict', result);
  // Scripts, module workers, CSS files and fonts from 'self' are enough.
  expect(result).toMatchObject({ typed: true, diagnostics: true });
  // What breaks. If a future Monaco fixes this, the test fails and the README must change.
  expect(Object.keys(result.violations).sort()).toEqual(['style-src-attr inline', 'style-src-elem inline']);
  expect(result.layout.distinctTops, 'view lines overlap').toBeLessThan(result.layout.lines);
  expect(result.layout.background, 'theme colors missing').toBe('rgba(0, 0, 0, 0)');
});

test("6c. strict CSP + style-src-attr 'unsafe-inline' only: layout ok, theme still broken", async ({ page }, testInfo) => {
  const result = await probe(page, 'attr');
  evidence(testInfo, 'csp-attr', result);
  expect(Object.keys(result.violations)).toEqual(['style-src-elem inline']);
  expect(result).toMatchObject({ typed: true, diagnostics: true, layout: { lines: 4, distinctTops: 4 } });
  expect(result.layout.background).toBe('rgba(0, 0, 0, 0)');
});

test("6b. strict CSP + style-src 'unsafe-inline': everything works, no violations", async ({ page }, testInfo) => {
  const result = await probe(page, 'relaxed');
  evidence(testInfo, 'csp-relaxed', result);
  // 'unsafe-eval' is in none of the policies: Monaco and the TS worker never need it.
  expect(result.violations).toEqual({});
  expect(result.layout.background).not.toBe('rgba(0, 0, 0, 0)');
  expect(result).toMatchObject({ typed: true, diagnostics: true, layout: { lines: 4, distinctTops: 4 } });
});
