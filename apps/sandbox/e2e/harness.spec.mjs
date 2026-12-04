// ENG-011: the real harness in the real sandbox build, through core and runner-js on the host page.
import { expect, openHost, requests, test } from './fixtures.mjs';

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
    'tests/sum.test.js': `export default ({ test }) => {
      test('t1', 'sum(2, 3) is 5', ({ solution }) => {
        const got = solution.sum(2, 3);
        if (got !== 5) throw new Error('expected 5, got ' + got);
      });
      test('t2', 'sum(0, 0) is 0', ({ solution }) => {
        if (solution.sum(0, 0) !== 0) throw new Error('expected 0');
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

test('c. a wrong implementation gives wrong_answer with the message of the failed test', async ({ page }) => {
  await openHost(page);
  const out = await run(page, { solution: 'export function sum(a, b) { return a - b; }', tests: SUM_TESTS });
  expect(out.result).toMatchObject({
    status: 'wrong_answer',
    incomplete: false,
    diagnostics: [],
    tests: [
      { testId: 't1', status: 'failed', message: 'Error: expected 5, got -1' },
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
      { testId: 't2', status: 'failed', message: 'Error: optional fails' },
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

test('g. a rejected Promise inside a test fails that test only', async ({ page }) => {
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
    status: 'wrong_answer',
    incomplete: false,
    tests: [
      { testId: 't1', status: 'failed', message: 'Error: nope' },
      { testId: 't2', status: 'failed', message: 'TypeError: rejected' },
      { testId: 't3', status: 'passed' },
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

test('i. state does not survive between runs: every run gets a new worker', async ({ page }) => {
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
    return { first: first.status, second: second.status, message: second.tests[0].message ?? null, runners: t.created() };
  });
  // One runner and one iframe for both runs: only the worker is new.
  expect(out).toEqual({ first: 'accepted', second: 'accepted', message: null, runners: 1 });
});

test('j. an infinite loop ends with the core timeout, the iframe goes, the next run works', async ({ page }) => {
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
    return { timedOut: timedOut.status, incomplete: timedOut.incomplete, ms, framesAfterTimeout, next: next.status, runners: t.created() };
  });
  expect(out).toMatchObject({ timedOut: 'timeout', incomplete: true, framesAfterTimeout: 0, next: 'accepted', runners: 2 });
  expect(out.ms).toBeLessThan(4000);
});

const SLOW_TESTS = bundle(
  { 'tests/slow.test.js': `export default ({ test }) => test('t1', 'slow', async ({ solution }) => { await solution.default(); });` },
  ['t1'],
);

test('k. cancel during a long async test, the next run works', async ({ page }) => {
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

test('k. the bootstrap stops the worker on cancel and takes the next run', async ({ page }) => {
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

test('m. user code cannot reach the network', async ({ page }) => {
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
  expect(out.result.status).toBe('wrong_answer');
  const message = out.result.tests[0].message;
  // "Error: fetch:<name> import:<name> importScripts:<name> xhr:<name>", error names differ by browser.
  expect(message).toMatch(/^Error: fetch:\w+ import:\w+ importScripts:\w+ xhr:\w+$/);
  expect(message).not.toContain(':ok');

  // A static remote import stops the module before any of its code runs.
  const remote = await run(page, { solution: `import '${probe}/static.js';\nexport const sum = 1;`, tests: SUM_TESTS });
  expect(remote.result.status).toBe('compile_error');

  expect((await requests()).filter((entry) => entry.server === 'probe')).toEqual([]);
});

test('n. fake messages from user code cannot add a terminal or change the result', async ({ page }) => {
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

test('o. diagnostics from user code are shown as text', async ({ page }) => {
  await openHost(page);
  const html = '<img src=x onerror="window.__xss=1"><script>window.__xss=2</script>';
  const out = await run(page, { solution: `throw new Error(${JSON.stringify(html)});`, tests: SUM_TESTS });
  expect(out.result.status).toBe('runtime_error');
  await expect(page.locator('#status')).toContainText(`runtime_error: Error: ${html}`);
  expect(await page.locator('#status img, #status script').count()).toBe(0);
  expect(await page.evaluate(() => window.__xss)).toBeUndefined();
  // The sandbox iframe served only its two files.
  const log = (await requests()).filter((entry) => entry.server === 'sandbox');
  expect(new Set(log.map((entry) => entry.path))).toEqual(new Set(['/bootstrap.html', '/bootstrap.js']));
});
