// 3. Two workspaces with the same file paths on one page.
import { test, expect, openStand, focusEnd, value, markers } from './fixtures.mjs';

// Same paths, different utils: x is a number in A and a string in B.
const files = (x) => [
  { path: 'solution.ts', content: "import { x } from './utils';\nexport const v: number = x;\n" },
  { path: 'utils.ts', content: `export const x = ${x};\n` },
];
const A = files('1');
const B = files("'b'");

test('3a. same paths in two workspaces: independent, dispose of one keeps the other', async ({ page, errors }) => {
  await openStand(page);
  await page.evaluate(async ([a, b]) => {
    await window.sp05.mount('A', a);
    await window.sp05.mount('B', b);
  }, [A, B]);
  expect(await page.evaluate(() => window.sp05.counts().models)).toBe(4);

  await focusEnd(page, 'A');
  await page.keyboard.type('// only A');
  expect(await value(page, 'A')).toContain('// only A');
  expect(await value(page, 'B')).toBe(B[0].content);

  // Each workspace resolves './utils' inside its own folder.
  await expect.poll(() => markers(page, 'B', 'solution.ts'), { timeout: 30_000 }).toEqual([
    expect.stringMatching(/Type 'string' is not assignable to type 'number'/),
  ]);
  expect(await markers(page, 'A', 'solution.ts')).toEqual([]);

  // A second workspace with a taken id fails loudly and does not touch the existing models.
  const clash = await page.evaluate(
    (a) => window.sp05.mount('A', a).then(() => 'created', (e) => String(e)),
    A,
  );
  expect(clash).toMatch(/Model already exists: file:\/\/\/A\/solution.ts/);
  expect(await value(page, 'A')).toContain('// only A');

  // Dispose A. B keeps its models, editing and diagnostics.
  expect(await page.evaluate(() => window.sp05.unmount('A'))).toBe(0);
  expect(await page.evaluate(() => window.sp05.counts().models)).toBe(2);
  await focusEnd(page, 'B');
  await page.keyboard.type('export const bad: string = 1;\n');
  expect(await value(page, 'B')).toContain('bad: string');
  await expect.poll(() => markers(page, 'B', 'solution.ts'), { timeout: 10_000 }).toHaveLength(2);
  expect(errors).toEqual([]);
});

// Page-global state in Monaco: shown here, not fixed by the adapter.
test('3b. extraLibs are page-global: a lib of workspace A is visible in workspace B', async ({ page }) => {
  await openStand(page);
  await page.evaluate(async () => {
    await window.sp05.mount('A', [{ path: 'solution.ts', content: 'export const a: number = onlyInA;\n' }], {
      libs: [{ path: 'file:///A/globals.d.ts', content: 'declare const onlyInA: number;' }],
    });
    await window.sp05.mount('B', [{ path: 'solution.ts', content: 'export const b: number = onlyInA;\n' }]);
  });
  await expect.poll(() => markers(page, 'A', 'solution.ts'), { timeout: 30_000 }).toEqual([]);
  // B never declared onlyInA, yet there is no "Cannot find name" error.
  await page.waitForTimeout(1000);
  expect(await markers(page, 'B', 'solution.ts')).toEqual([]);
  // After A is disposed its lib is removed and B gets the error it should have had.
  await page.evaluate(() => window.sp05.unmount('A'));
  await expect.poll(() => markers(page, 'B', 'solution.ts'), { timeout: 10_000 }).toEqual([
    expect.stringMatching(/Cannot find name 'onlyInA'/),
  ]);
});

test('3c. script files share one global scope across workspaces', async ({ page }) => {
  await openStand(page);
  // No import/export: TS treats each file as a global script.
  await page.evaluate(async () => {
    await window.sp05.mount('A', [{ path: 'solution.ts', content: 'const answer = 1;\n' }]);
    await window.sp05.mount('B', [{ path: 'solution.ts', content: 'const answer = 2;\n' }]);
  });
  await expect.poll(() => markers(page, 'B', 'solution.ts'), { timeout: 30_000 }).toEqual([
    expect.stringMatching(/Cannot redeclare block-scoped variable 'answer'/),
  ]);
});

test('3d. compiler options are page-global: one workspace changes them for all', async ({ page }) => {
  await openStand(page);
  await page.evaluate(async () => {
    await window.sp05.mount('A', [{ path: 'solution.ts', content: 'export function f(v) { return v; }\n' }]);
  });
  await expect.poll(() => markers(page, 'A', 'solution.ts'), { timeout: 30_000 }).toEqual([
    expect.stringMatching(/implicitly has an 'any' type/),
  ]);
  // "Workspace B" wants a non-strict task and sets options. A loses its strict error.
  await page.evaluate(async () => {
    const { typescriptDefaults } = await window.sp05.load();
    typescriptDefaults.setCompilerOptions({ ...typescriptDefaults.getCompilerOptions(), strict: false });
  });
  await expect.poll(() => markers(page, 'A', 'solution.ts'), { timeout: 10_000 }).toEqual([]);
});

// addExtraLib with the same path and content returns a no-op dispose for the second caller.
// So the first workspace to be disposed removes the lib for everyone who still needs it.
test('3e. a shared extraLib survives disposal of one of its two users', async ({ page }) => {
  test.fail(true, 'Monaco does not ref-count extraLibs: the adapter would have to do it');
  await openStand(page);
  const lib = { path: 'file:///shared/globals.d.ts', content: 'declare const shared: number;' };
  await page.evaluate(async (l) => {
    await window.sp05.mount('A', [{ path: 'solution.ts', content: 'export const a: number = shared;\n' }], { libs: [l] });
    await window.sp05.mount('B', [{ path: 'solution.ts', content: 'export const b: number = shared;\n' }], { libs: [l] });
  }, lib);
  await expect.poll(() => markers(page, 'B', 'solution.ts'), { timeout: 30_000 }).toEqual([]);
  await page.evaluate(() => window.sp05.unmount('A'));
  await page.waitForTimeout(1500);
  expect(await markers(page, 'B', 'solution.ts')).toEqual([]);
});
