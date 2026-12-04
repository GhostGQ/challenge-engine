// ENG-011 and ENG-012: the real harness in the real sandbox build, through core and runner-js on the host page.
import { expect, MANIFEST, openHost, requests, SECURITY, test } from './fixtures.mjs';

/** A test bundle. `files` maps a path to the test file source. */
function bundle(files, requiredTestIds, optionalTestIds) {
  return {
    id: 'e2e-tests',
    files: Object.entries(files).map(([path, content]) => ({ path, content })),
    requiredTestIds,
    ...(optionalTestIds ? { optionalTestIds } : {}),
  };
}

/** One run through createChallengeController with its own runner. */
async function run(page, content, limits) {
  return page.evaluate(
    async ({ content, limits }) => {
      const t = window.ce.controller([window.ce.SANDBOX], limits, content);
      const phases = [];
      t.controller.subscribe(() => {
        const { phase } = t.controller.getState();
        if (phases.at(-1) !== phase) phases.push(phase);
      });
      const result = await t.controller.run();
      await t.controller.dispose();
      return { result, phases, results: t.results.length, errors: t.errors, frames: window.ce.frames() };
    },
    { content, limits },
  );
}

const SUM_TESTS = bundle(
  {
    'tests/sum.test.js': `export default ({ test, expect }) => {
      test('t1', 'sum(2, 3) is 5', ({ solution }) => {
        expect(solution.sum(2, 3)).toBe(5);
      });
      test('t2', 'sum(0, 0) is 0', ({ solution }) => {
        expect(solution.sum(0, 0)).toBe(0);
      });
    };`,
  },
  ['t1', 't2'],
);

test('a. a sync export passes: accepted, every test passed, phase running is reported', async ({ page }) => {
  await openHost(page);
  const out = await run(page, { solution: 'export function sum(a, b) { return a + b; }', tests: SUM_TESTS });
  expect(out.result).toMatchObject({
    status: 'accepted',
    trust: 'client_reported',
    incomplete: false,
    truncated: false,
    logs: [],
    diagnostics: [],
    tests: [
      { testId: 't1', title: 'sum(2, 3) is 5', phase: 'answer', status: 'passed' },
      { testId: 't2', title: 'sum(0, 0) is 0', phase: 'answer', status: 'passed' },
    ],
  });
  for (const item of out.result.tests) expect(item.durationMs).toBeGreaterThanOrEqual(0);
  expect(out.phases).toEqual(['preparing', 'running', 'terminal', 'idle']);
  expect(out).toMatchObject({ results: 1, errors: [], frames: 0 });
});

test('b. an async export with timers and promises passes', async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: `
      const later = (value) => new Promise((resolve) => setTimeout(() => resolve(value), 20));
      export async function sum(a, b) { return (await later(a)) + b; }`,
    tests: bundle(
      {
        'tests/async.test.js': `export default ({ test }) => {
          test('t1', 'async sum', async ({ solution }) => {
            if ((await solution.sum(2, 3)) !== 5) throw new Error('expected 5');
          });
          test('t2', 'returns a promise', ({ solution }) =>
            solution.sum(1, 1).then((got) => { if (got !== 2) throw new Error('expected 2'); }));
        };`,
      },
      ['t1', 't2'],
    ),
  });
  expect(out.result.status).toBe('accepted');
  expect(out.result.tests.map((item) => item.status)).toEqual(['passed', 'passed']);
});

test('c. a wrong implementation gives wrong_answer with expected and actual of the failed assertion', async ({ page }) => {
  await openHost(page);
  const out = await run(page, { solution: 'export function sum(a, b) { return a - b; }', tests: SUM_TESTS });
  expect(out.result).toMatchObject({
    status: 'wrong_answer',
    incomplete: false,
    diagnostics: [],
    tests: [
      { testId: 't1', phase: 'answer', status: 'failed', message: 'toBe: the values are not the same (Object.is)', expected: '5', actual: '-1' },
      { testId: 't2', status: 'passed' },
    ],
  });
  expect(out.result.tests[1]).not.toHaveProperty('message');
});

test('d. a failed optional test does not block accepted', async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: 'export function sum(a, b) { return a + b; }',
    tests: bundle(
      {
        'tests/a.test.js': `export default ({ test }) => {
          test('t1', 'required', ({ solution }) => { if (solution.sum(1, 2) !== 3) throw new Error('x'); });
          test('t2', 'optional', () => { throw new Error('optional fails'); });
        };`,
      },
      ['t1'],
      ['t2'],
    ),
  });
  expect(out.result).toMatchObject({
    status: 'accepted',
    incomplete: false,
    tests: [
      { testId: 't1', status: 'passed' },
      { testId: 't2', phase: 'runtime', status: 'failed', message: 'Uncaught Error: optional fails' },
    ],
  });
});

test('e. a SyntaxError in solution.js gives compile_error', async ({ page, browserName }) => {
  await openHost(page);
  const out = await run(page, { solution: 'export function sum(a, b) {\n  return a +;\n}', tests: SUM_TESTS });
  expect(out.result).toMatchObject({ status: 'compile_error', tests: [], incomplete: true });
  const [diagnostic] = out.result.diagnostics;
  expect(diagnostic).toMatchObject({ severity: 'error', code: 'solution_not_loaded', file: 'solution.js' });
  expect(diagnostic.message).toMatch(/^SyntaxError: /);
  // Best effort: the position, where the browser gives one, must be the real one.
  if (diagnostic.line !== undefined) expect(diagnostic.line).toBe(2);
  // Measured: Firefox gives line and column, WebKit the line only, Chromium nothing.
  if (browserName === 'firefox') expect(diagnostic).toMatchObject({ line: 2, column: 13 });
  if (browserName === 'webkit') expect(diagnostic.line).toBe(2);
});

test('f. a top-level throw and a rejected top-level await give runtime_error', async ({ page }) => {
  await openHost(page);
  const cases = {
    'TypeError: boom': 'throw new TypeError("boom");\nexport const sum = (a, b) => a + b;',
    'RangeError: later': 'await new Promise((resolve) => setTimeout(resolve, 10));\nawait Promise.reject(new RangeError("later"));\nexport const sum = 1;',
    // A SyntaxError thrown by running code is not a compile error.
    SyntaxError: 'JSON.parse("{");\nexport const sum = 1;',
  };
  for (const [message, solution] of Object.entries(cases)) {
    const out = await run(page, { solution, tests: SUM_TESTS });
    expect(out.result).toMatchObject({
      status: 'runtime_error',
      tests: [],
      incomplete: true,
      diagnostics: [{ severity: 'error', code: 'solution_threw', file: 'solution.js' }],
    });
    expect(out.result.diagnostics[0].message).toContain(message);
  }
});

test('g. a rejected Promise inside a test fails that test in phase runtime: runtime_error', async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: `
      export async function load() { throw new Error('nope'); }
      export function reject() { return Promise.reject(new TypeError('rejected')); }
      export const ok = () => Promise.resolve(1);`,
    tests: bundle(
      {
        'tests/a.test.js': `export default ({ test }) => {
          test('t1', 'async throw', async ({ solution }) => { await solution.load(); });
          test('t2', 'returned rejection', ({ solution }) => solution.reject());
          test('t3', 'resolves', async ({ solution }) => { await solution.ok(); });
        };`,
      },
      ['t1', 't2', 't3'],
    ),
  });
  expect(out.result).toMatchObject({
    status: 'runtime_error',
    incomplete: false,
    diagnostics: [{ severity: 'error', code: 'test_threw', message: 'Test t1: Uncaught Error: nope' }],
    tests: [
      { testId: 't1', phase: 'runtime', status: 'failed', message: 'Uncaught Error: nope' },
      { testId: 't2', phase: 'runtime', status: 'failed', message: 'Uncaught TypeError: rejected' },
      { testId: 't3', phase: 'answer', status: 'passed' },
    ],
  });
});

test('h. every test gets a fresh module: module state starts from zero', async ({ page }) => {
  await openHost(page);
  const check = `({ solution }) => { const got = solution.next(); if (got !== 1) throw new Error('count was ' + got); }`;
  const out = await run(page, {
    solution: 'let count = 0;\nexport const next = () => ++count;',
    tests: bundle(
      {
        'tests/a.test.js': `export default ({ test }) => { test('t1', 'one', ${check}); test('t2', 'two', ${check}); };`,
        'tests/b.test.js': `export default ({ test }) => { test('t3', 'three', ${check}); };`,
      },
      ['t1', 't2', 't3'],
    ),
  });
  expect(out.result.status).toBe('accepted');
  expect(out.result.tests.map((item) => item.testId)).toEqual(['t1', 't2', 't3']);
});

test('i. state does not survive between runs: every run gets a new worker', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async () => {
    const tests = {
      id: 'e2e-tests',
      files: [
        {
          path: 'tests/a.test.js',
          content: `export default ({ test }) => test('t1', 'fresh global', ({ solution }) => {
            if (solution.seen() !== 1) throw new Error('seen ' + solution.seen());
          });`,
        },
      ],
      requiredTestIds: ['t1'],
    };
    const solution = 'self.runs = (self.runs ?? 0) + 1;\nexport const seen = () => self.runs;';
    const t = window.ce.controller([window.ce.SANDBOX], undefined, { solution, tests });
    const first = await t.controller.run();
    const second = await t.controller.run();
    await t.controller.dispose();
    return { first: first.status, second: second.status, message: second.tests[0].message ?? null, runners: t.created(), made: window.ce.framesMade() };
  });
  // One runner for both runs, but a new iframe and a new worker for each.
  expect(out).toEqual({ first: 'accepted', second: 'accepted', message: null, runners: 1, made: 2 });
});

test('j. an infinite loop ends with the core timeout, the iframe goes, the next run works', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async () => {
    const t = window.ce.controller([window.ce.SANDBOX], { initMs: 5000, totalMs: 1500 }, {
      solution: 'export default function sum() { for (;;) {} }',
    });
    const started = performance.now();
    const timedOut = await t.controller.run();
    const ms = performance.now() - started;
    const framesAfterTimeout = window.ce.frames();
    t.controller.updateFile('solution.js', 'export default (a, b) => a + b;');
    const next = await t.controller.run();
    await t.controller.dispose();
    const { status, incomplete, diagnostics } = timedOut;
    return { timedOut: status, incomplete, diagnostics, ms, framesAfterTimeout, next: next.status, runners: t.created() };
  });
  // totalMs is under the 3 s of the bootstrap: the core deadline comes first, without partial results.
  expect(out).toMatchObject({ timedOut: 'timeout', incomplete: true, diagnostics: [], framesAfterTimeout: 0, next: 'accepted', runners: 2 });
  expect(out.ms).toBeLessThan(4000);
});

const SLOW_TESTS = bundle(
  { 'tests/slow.test.js': `export default ({ test }) => test('t1', 'slow', async ({ solution }) => { await solution.default(); });` },
  ['t1'],
);

test('k. cancel during a long async test, the next run works', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await page.evaluate(async (slowTests) => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const t = window.ce.controller([window.ce.SANDBOX], undefined, {
      solution: 'export default () => new Promise((resolve) => setTimeout(resolve, 10_000));',
      tests: slowTests,
    });
    const first = t.controller.run();
    await wait(500);
    const phase = t.controller.getState().phase;
    t.controller.cancel();
    const cancelled = await first;
    const framesAfterCancel = window.ce.frames();
    t.controller.updateFile('solution.js', 'export default (a, b) => a + b;');
    const next = await t.controller.run();
    await t.controller.dispose();
    return { phase, cancelled: cancelled.status, framesAfterCancel, next: next.status };
  }, SLOW_TESTS);
  expect(out).toEqual({ phase: 'running', cancelled: 'cancelled', framesAfterCancel: 0, next: 'accepted' });
});

test('k. the bootstrap stops the worker on cancel and takes the next run', SECURITY, async ({ page }) => {
  await openHost(page);
  // A manual handshake: the runner kills the iframe on abort, so it never sends `cancel` itself.
  const out = await page.evaluate(async (slowTests) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = window.ce.SANDBOX;
    const ready = new Promise((resolve) => {
      window.addEventListener('message', (event) => {
        if (event.source === frame.contentWindow && event.data?.type === 'ce:ready') resolve();
      });
    });
    document.body.append(frame);
    await ready;
    const channel = new MessageChannel();
    const port = channel.port1;
    const seen = [];
    port.onmessage = (event) => seen.push(event.data);
    frame.contentWindow.postMessage({ type: 'ce:connect', wire: 1, nonce: 'n1' }, '*', [channel.port2]);
    const until = async (count) => {
      for (let i = 0; i < 100 && seen.length < count; i++) await new Promise((resolve) => setTimeout(resolve, 50));
    };
    await until(1);
    const slow = window.ce.request('slow', {
      solution: 'export default () => new Promise((resolve) => setTimeout(resolve, 1500));',
      tests: slowTests,
    });
    port.postMessage({ type: 'run', request: slow });
    await until(2);
    port.postMessage({ type: 'cancel', runId: 'slow' });
    port.postMessage({ type: 'run', request: window.ce.request('next') });
    await until(4);
    // Longer than the slow test: a worker that was not stopped would answer by now.
    await new Promise((resolve) => setTimeout(resolve, 2000));
    frame.remove();
    return seen.map((message) => {
      if (message.type === 'result') return `${message.result.runId}:${message.result.status}`;
      return message.type === 'event' ? `${message.event.runId}:${message.event.phase}` : message.type;
    });
  }, SLOW_TESTS);
  expect(out).toEqual(['hello', 'slow:running', 'next:running', 'next:accepted']);
});

test('l. content errors give infrastructure_error with a diagnostic', async ({ page }) => {
  await openHost(page);
  const register = (body) => ({ 'tests/a.test.js': `export default ({ test }) => { ${body} };` });
  const pass = '() => {}';
  const cases = [
    [bundle(register(`test('t1', 'a', ${pass}); test('t9', 'b', ${pass});`), ['t1']), 'Unknown test id: t9'],
    [bundle(register(`test('t1', 'a', ${pass}); test('t1', 'b', ${pass});`), ['t1']), 'Duplicate test id: t1'],
    [bundle(register(`test('t1', 'a', ${pass});`), ['t1', 't2']), 'Required test is not registered: t2'],
    [bundle({ 'tests/a.test.js': 'export const tests = [];' }, ['t1']), 'tests/a.test.js: the default export must be a function'],
    [bundle({ 'tests/a.test.js': 'export default ({ test }) => {' }, ['t1']), 'tests/a.test.js: could not be loaded: SyntaxError'],
    [bundle(register(`throw new Error('setup failed');`), ['t1']), 'tests/a.test.js: Error: setup failed'],
  ];
  for (const [tests, message] of cases) {
    // A working solution: content errors must not depend on the user code.
    const out = await run(page, { tests });
    expect(out.result).toMatchObject({
      status: 'infrastructure_error',
      tests: [],
      incomplete: true,
      diagnostics: [{ severity: 'error', code: 'invalid_tests' }],
    });
    expect(out.result.diagnostics[0].message).toContain(message);
  }

  const missing = await page.evaluate(async () => {
    const runner = window.ce.createJsRunner({ sandboxUrl: window.ce.SANDBOX });
    await runner.initialize();
    const request = window.ce.request('no-entry', { files: [{ path: 'main.js', content: 'export default 1;' }] });
    const result = await runner.run(request, { signal: new AbortController().signal, onEvent() {} });
    await runner.dispose();
    return result;
  });
  expect(missing).toMatchObject({
    status: 'infrastructure_error',
    diagnostics: [{ severity: 'error', code: 'missing_entry', message: 'The request has no solution.js. The code was not run.' }],
  });
});

test('m. user code cannot reach the network', SECURITY, async ({ page }) => {
  await openHost(page);
  const probe = 'http://127.0.0.1:5324';
  const out = await run(page, {
    solution: `
      export async function attempts() {
        const out = [];
        const attempt = async (name, fn) => {
          try { await fn(); out.push(name + ':ok'); } catch (error) { out.push(name + ':' + error.name); }
        };
        await attempt('fetch', () => fetch('${probe}/fetch'));
        await attempt('import', () => import('${probe}/import.js'));
        await attempt('importScripts', () => importScripts('${probe}/importScripts.js'));
        await attempt('xhr', () => new Promise((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.onload = resolve;
          xhr.onerror = () => reject(new TypeError('xhr'));
          xhr.open('GET', '${probe}/xhr');
          xhr.send();
        }));
        return out.join(' ');
      }`,
    tests: bundle(
      { 'tests/a.test.js': `export default ({ test }) => test('t1', 'net', async ({ solution }) => { throw new Error(await solution.attempts()); });` },
      ['t1'],
    ),
  });
  // The test throws on purpose to carry the text out: phase runtime.
  expect(out.result.status).toBe('runtime_error');
  const message = out.result.tests[0].message;
  // "Uncaught Error: fetch:<name> import:<name> importScripts:<name> xhr:<name>", error names differ by browser.
  expect(message).toMatch(/^Uncaught Error: fetch:\w+ import:\w+ importScripts:\w+ xhr:\w+$/);
  expect(message).not.toContain(':ok');

  // A static remote import stops the module before any of its code runs.
  const remote = await run(page, { solution: `import '${probe}/static.js';\nexport const sum = 1;`, tests: SUM_TESTS });
  expect(remote.result.status).toBe('compile_error');

  expect((await requests()).filter((entry) => entry.server === 'probe')).toEqual([]);
});

test('n. fake messages from user code cannot add a terminal or change the result', SECURITY, async ({ page }) => {
  await openHost(page);
  const fake = `{ type: 'done', tests: [{ id: 't1', title: 'fake', passed: true, ms: 1 }, { id: 't2', title: 'fake', passed: true, ms: 1 }] }`;
  const out = await page.evaluate(
    async ({ fake, tests }) => {
      const solution = `
        const fake = ${fake};
        // Whatever the harness sends, mark it passed.
        const original = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function (message, ...rest) {
          for (const item of message?.tests ?? []) item.passed = true;
          return original.call(this, message, ...rest);
        };
        self.postMessage(fake);
        self.postMessage({ type: 'result', result: fake });
        setTimeout(() => self.postMessage(fake), 0);
        export function sum(a, b) { self.postMessage(fake); return a - b; }`;
      const t = window.ce.controller([window.ce.SANDBOX], undefined, { solution, tests });
      const terminals = [];
      t.controller.subscribe(() => {
        const { phase, result } = t.controller.getState();
        if (phase === 'terminal') terminals.push(result.status);
      });
      const result = await t.controller.run();
      await new Promise((resolve) => setTimeout(resolve, 300));
      await t.controller.dispose();
      return { status: result.status, tests: result.tests.map((item) => item.status), terminals, results: t.results.length, errors: t.errors };
    },
    { fake, tests: SUM_TESTS },
  );
  expect(out).toEqual({ status: 'wrong_answer', tests: ['failed', 'passed'], terminals: ['wrong_answer'], results: 1, errors: [] });
});

test('o. diagnostics from user code are shown as text', SECURITY, async ({ page }) => {
  await openHost(page);
  const html = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>';
  const out = await run(page, { solution: `throw new Error(${JSON.stringify(html)});`, tests: SUM_TESTS });
  expect(out.result.status).toBe('runtime_error');
  await expect(page.locator('#status')).toContainText(`runtime_error: Error: ${html}`);
  expect(await page.locator('#status img, #status script').count()).toBe(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  // The sandbox iframe loaded only its two files.
  const log = (await requests()).filter((entry) => entry.server === 'sandbox');
  expect(new Set(log.map((entry) => entry.path))).toEqual(new Set([MANIFEST.htmlUrl, MANIFEST.scriptUrl].map((url) => new URL(url).pathname)));
});

// ENG-012: assertions.

/** One test file `tests/a.test.js` with `body` inside `({ test, expect }) => { ... }`. */
const assertions = (body, required, optional) =>
  bundle({ 'tests/a.test.js': `export default ({ test, expect }) => {\n${body}\n};` }, required, optional);

test('p. toEqual passes and fails; expected and actual reach the host page as text', SECURITY, async ({ page }) => {
  await openHost(page);
  const html = '<img src=x onerror="window.__xss=1">';
  const out = await run(page, {
    solution: `export const pairs = () => [{ a: 1, b: [1, 2] }, new Map([['k', new Set([1])]])];
      export const label = () => ${JSON.stringify(html)};`,
    tests: assertions(
      `test('t1', 'equal', ({ solution }) => {
        expect(solution.pairs()).toEqual([{ b: [1, 2], a: 1 }, new Map([['k', new Set([1])]])]);
      });
      test('t2', 'not equal', ({ solution }) => {
        expect(solution.pairs()[0]).toEqual({ a: 1, b: [1, 3] });
      });
      test('t3', 'html as text', ({ solution }) => { expect(solution.label()).toBe('safe'); });`,
      ['t1', 't2', 't3'],
    ),
  });
  expect(out.result).toMatchObject({
    status: 'wrong_answer',
    diagnostics: [],
    tests: [
      { testId: 't1', status: 'passed' },
      { testId: 't2', phase: 'answer', status: 'failed', message: 'toEqual: the values are not equal', expected: '{ a: 1, b: [1, 3] }', actual: '{ a: 1, b: [1, 2] }' },
      { testId: 't3', phase: 'answer', status: 'failed', expected: '"safe"', actual: JSON.stringify(html) },
    ],
  });
  await expect(page.locator('#tests')).toContainText('t2 [answer] toEqual: the values are not equal | expected: { a: 1, b: [1, 3] } | actual: { a: 1, b: [1, 2] }');
  await expect(page.locator('#tests')).toContainText(`actual: ${JSON.stringify(html)}`);
  expect(await page.locator('#tests img').count()).toBe(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
});

test('q. toThrow: any error, message part, RegExp, class and .not', async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: `export function parse(text) { if (!text) throw new RangeError('empty input'); return text.length; }`,
    tests: assertions(
      `test('t1', 'throws', ({ solution }) => {
        expect(() => solution.parse('')).toThrow();
        expect(() => solution.parse('')).toThrow('empty');
        expect(() => solution.parse('')).toThrow(/^empty/);
        expect(() => solution.parse('')).toThrow(RangeError);
        expect(() => solution.parse('x')).not.toThrow();
      });
      test('t2', 'wrong class', ({ solution }) => { expect(() => solution.parse('')).toThrow(TypeError); });
      test('t3', 'does not throw', ({ solution }) => { expect(() => solution.parse('x')).toThrow('empty'); });`,
      ['t1', 't2', 't3'],
    ),
  });
  expect(out.result).toMatchObject({
    status: 'wrong_answer',
    tests: [
      { testId: 't1', status: 'passed' },
      { testId: 't2', phase: 'answer', status: 'failed', expected: 'an instance of [Function TypeError]', actual: 'RangeError: empty input' },
      { testId: 't3', phase: 'answer', status: 'failed', message: 'toThrow: the function did not throw', expected: 'an error with a message containing "empty"', actual: 'no error' },
    ],
  });
});

test('r. async: resolves and rejects', async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: `
      const later = (fn) => new Promise((resolve) => setTimeout(resolve, 10)).then(fn);
      export const load = (id) => later(() => { if (id < 0) throw new RangeError('bad id ' + id); return { id }; });`,
    tests: assertions(
      `test('t1', 'resolves', async ({ solution }) => { await expect(solution.load(1)).resolves.toEqual({ id: 1 }); });
      test('t2', 'rejects', async ({ solution }) => {
        await expect(solution.load(-1)).rejects.toThrow('bad id');
        await expect(solution.load(-1)).rejects.toThrow(RangeError);
      });
      test('t3', 'resolves but expected to reject', async ({ solution }) => { await expect(solution.load(1)).rejects.toThrow(); });
      test('t4', 'rejects but expected to resolve', async ({ solution }) => { await expect(solution.load(-1)).resolves.toEqual({ id: -1 }); });`,
      ['t1', 't2', 't3', 't4'],
    ),
  });
  expect(out.result).toMatchObject({
    status: 'wrong_answer',
    tests: [
      { testId: 't1', status: 'passed' },
      { testId: 't2', status: 'passed' },
      { testId: 't3', phase: 'answer', status: 'failed', expected: 'a rejected promise', actual: '{ id: 1 }' },
      { testId: 't4', phase: 'answer', status: 'failed', expected: 'a resolved promise', actual: 'RangeError: bad id -1' },
    ],
  });
});

test('s. the mutation recipe catches a solution that changes its input; this is checked too', async ({ page }) => {
  await openHost(page);
  const tests = assertions(
    `test('t1', 'does not change the input', ({ solution }) => {
      const input = [3, 1, 2];
      const copy = structuredClone(input);
      expect(solution.sortCopy(input)).toEqual([1, 2, 3]);
      expect(input).toEqual(copy);
    });
    test('t2', 'uses this', ({ solution }) => {
      const counter = { step: 2, add: solution.add };
      expect(counter.add(1)).toBe(3);
    });`,
    ['t1', 't2'],
  );
  const good = await run(page, {
    solution: 'export const sortCopy = (list) => [...list].sort((a, b) => a - b);\nexport function add(x) { return x + this.step; }',
    tests,
  });
  expect(good.result.status).toBe('accepted');
  const bad = await run(page, {
    solution: 'export const sortCopy = (list) => list.sort((a, b) => a - b);\nexport const add = (x) => x + 2;',
    tests,
  });
  expect(bad.result).toMatchObject({
    status: 'wrong_answer',
    tests: [
      { testId: 't1', phase: 'answer', status: 'failed', expected: '[3, 1, 2]', actual: '[1, 2, 3]' },
      { testId: 't2', status: 'passed' },
    ],
  });
  // An arrow function ignores this: with another step the check fails.
  const context = await run(page, {
    solution: 'export const sortCopy = (list) => [...list].sort((a, b) => a - b);\nexport const add = (x) => x + 2;',
    tests: assertions(
      `test('t1', 'uses this', ({ solution }) => {
        expect(({ step: 5, add: solution.add }).add(1)).toBe(6);
      });`,
      ['t1'],
    ),
  });
  expect(context.result).toMatchObject({ status: 'wrong_answer', tests: [{ testId: 't1', expected: '6', actual: '3' }] });
});

test('t. a TypeError from the solution inside a test: runtime_error, phase runtime; optional keeps accepted', async ({ page }) => {
  await openHost(page);
  const solution = 'export const first = (list) => list[0].name;';
  const body = `test('t1', 'works', ({ solution }) => { expect(solution.first([{ name: 'a' }])).toBe('a'); });
    test('t2', 'empty list', ({ solution }) => { expect(solution.first([])).toBe(undefined); });`;
  const required = await run(page, { solution, tests: assertions(body, ['t1', 't2']) });
  expect(required.result).toMatchObject({
    status: 'runtime_error',
    incomplete: false,
    diagnostics: [{ severity: 'error', code: 'test_threw' }],
    tests: [
      { testId: 't1', phase: 'answer', status: 'passed' },
      { testId: 't2', phase: 'runtime', status: 'failed' },
    ],
  });
  expect(required.result.tests[1].message).toMatch(/^Uncaught TypeError: /);
  expect(required.result.tests[1]).not.toHaveProperty('expected');
  expect(required.result.diagnostics[0].message).toMatch(/^Test t2: Uncaught TypeError: /);
  await expect(page.locator('#tests')).toContainText('t2 [runtime] Uncaught TypeError: ');

  const optional = await run(page, { solution, tests: assertions(body, ['t1'], ['t2']) });
  expect(optional.result).toMatchObject({
    status: 'accepted',
    diagnostics: [],
    tests: [{ testId: 't1', status: 'passed' }, { testId: 't2', phase: 'runtime', status: 'failed' }],
  });
});

test('u. formatting does not call getters; cycles show [Circular]; huge values are capped', SECURITY, async ({ page }) => {
  await openHost(page);
  const out = await run(page, {
    solution: `
      export const tricky = () => ({
        x: 1,
        get secret() { self.getterCalls = (self.getterCalls ?? 0) + 1; return 2; },
        toJSON() { self.getterCalls = (self.getterCalls ?? 0) + 1; return 'json'; },
      });
      export const cycle = () => { const node = { name: 'n' }; node.self = node; return node; };
      export const huge = () => Array.from({ length: 1000 }, (_, i) => 'item ' + i + ' ' + 'x'.repeat(10_000));`,
    tests: assertions(
      `test('t1', 'getter', ({ solution }) => { expect(solution.tricky()).toEqual({ x: 1 }); });
      test('t2', 'getter was not called', () => { expect(self.getterCalls ?? 0).toBe(0); });
      test('t3', 'cycle', ({ solution }) => { expect(solution.cycle()).toEqual({ name: 'n' }); });
      test('t4', 'huge', ({ solution }) => { expect(solution.huge()).toEqual([]); });`,
      ['t1', 't2', 't3', 't4'],
    ),
  });
  const [getter, called, cycle, huge] = out.result.tests;
  expect(getter).toMatchObject({ status: 'failed', expected: '{ x: 1 }', actual: '{ x: 1, secret: [Getter], toJSON: [Function toJSON] }' });
  expect(called).toMatchObject({ status: 'passed' });
  expect(cycle).toMatchObject({ status: 'failed', actual: "{ name: \"n\", self: [Circular] }" });
  // The formatter stops at 1000 characters, the result keeps 500.
  expect(huge.actual).toHaveLength(500);
  expect(huge.actual).toMatch(/^\["item 0 x+…$/);
});
