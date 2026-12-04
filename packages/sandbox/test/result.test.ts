import { LIMITS, parseExecutionResult, type ExecutionRequest } from '@challenge-engine/protocol';
import { describe, expect, test } from 'vitest';
import { createRun, fitResult, MAX_LOG, MAX_MESSAGE, MAX_VALUE } from '../src/result.js';

const request: ExecutionRequest = {
  protocolVersion: 1,
  runId: 'run-1',
  challengeId: 'c',
  revision: 1,
  executionProfileId: 'js-function',
  executionProfileVersion: 1,
  files: [{ path: 'solution.js', content: '' }],
  tests: { id: 'b', files: [], requiredTestIds: ['t1', 't2'], optionalTestIds: ['t3'] },
};

const passed = (id: string) => ({ id, title: id, passed: true, phase: 'answer', ms: 1 });
const failed = (id: string, message = 'toBe: no', expected = '1', actual = '2') =>
  ({ id, title: id, passed: false, phase: 'answer', ms: 1, message, expected, actual });
const threw = (id: string, message = 'Uncaught TypeError: x') => ({ id, title: id, passed: false, phase: 'runtime', ms: 1, message });
/** Each test as it ends, then the end marker. */
const done = (...tests: object[]) => [...tests.map((test) => ({ type: 'test', ...test })), { type: 'done' }];
const log = (text: string, level = 'log') => ({ type: 'log', level, text });

/** Feeds the messages to one run. Returns the forwarded logs and the first result. */
function play(target: ExecutionRequest, messages: unknown[]) {
  const run = createRun(target);
  const forwarded: unknown[] = [];
  for (const message of messages) {
    const out = run.receive(message, 5);
    if (out && 'result' in out) return { result: out.result, forwarded, run };
    if (out) forwarded.push(out.log);
  }
  return { result: null, forwarded, run };
}
/** The result for a list of messages, or for one message. */
function build(data: unknown, target = request) {
  const { result } = play(target, Array.isArray(data) ? data : [data]);
  if (!result) throw new Error('no result');
  return result;
}

describe('status of a finished run', () => {
  test('all required passed: accepted, a failed optional test is allowed', () => {
    const result = build(done(passed('t1'), passed('t2'), failed('t3')));
    expect(result).toMatchObject({
      status: 'accepted',
      trust: 'client_reported',
      incomplete: false,
      truncated: false,
      logs: [],
      diagnostics: [],
      durationMs: 5,
    });
    expect(result.tests).toEqual([
      { testId: 't1', title: 't1', phase: 'answer', status: 'passed', durationMs: 1 },
      { testId: 't2', title: 't2', phase: 'answer', status: 'passed', durationMs: 1 },
      { testId: 't3', title: 't3', phase: 'answer', status: 'failed', durationMs: 1, message: 'toBe: no', expected: '1', actual: '2' },
    ]);
    // An optional test that threw does not change the status either.
    expect(build(done(passed('t1'), passed('t2'), threw('t3')))).toMatchObject({ status: 'accepted', diagnostics: [] });
  });

  test('a failed required test: wrong_answer', () => {
    const result = build(done(passed('t1'), failed('t2')));
    expect(result).toMatchObject({ status: 'wrong_answer', incomplete: false });
    expect(result.tests[1]).toEqual({
      testId: 't2', title: 't2', phase: 'answer', status: 'failed', durationMs: 1, message: 'toBe: no', expected: '1', actual: '2',
    });
  });

  test('a required test that threw: runtime_error with the tests and a diagnostic naming the test', () => {
    const result = build(done(failed('t1'), threw('t2'), passed('t3')));
    expect(result).toMatchObject({
      status: 'runtime_error',
      incomplete: false,
      diagnostics: [{ severity: 'error', code: 'test_threw', message: 'Test t2: Uncaught TypeError: x' }],
    });
    expect(result.tests[1]).toEqual({
      testId: 't2', title: 't2', phase: 'runtime', status: 'failed', durationMs: 1, message: 'Uncaught TypeError: x',
    });
  });

  test('expected and actual of a runtime failure are dropped', () => {
    const result = build(done(passed('t1'), { ...threw('t2'), expected: 'a', actual: 'b' }));
    expect(result.tests[1]).not.toHaveProperty('expected');
    expect(result.tests[1]).not.toHaveProperty('actual');
  });

  test('long texts are capped', () => {
    const long = 'x'.repeat(5000);
    const result = build(done(passed('t1'), failed('t2', long, long, long)));
    expect(result.tests[1]?.message).toHaveLength(MAX_MESSAGE);
    expect(result.tests[1]?.expected).toHaveLength(MAX_VALUE);
    expect(result.tests[1]?.actual).toHaveLength(MAX_VALUE);
    expect(result.truncated).toBe(false);
  });
});

describe('errors before the tests finish', () => {
  test('compile and runtime errors point at solution.js', () => {
    const compile = build({ type: 'solution_error', compile: true, message: 'SyntaxError: x', line: 2, column: 13 });
    expect(compile).toMatchObject({
      status: 'compile_error',
      incomplete: true,
      tests: [],
      diagnostics: [{ severity: 'error', code: 'solution_not_loaded', message: 'SyntaxError: x', file: 'solution.js', line: 2, column: 13 }],
    });
    const runtime = build({ type: 'solution_error', compile: false, message: 'Error: boom', line: 0, column: 'x' });
    expect(runtime).toMatchObject({ status: 'runtime_error', incomplete: true });
    // Invalid positions are dropped, not forwarded.
    expect(runtime.diagnostics[0]).toEqual({ severity: 'error', code: 'solution_threw', message: 'Error: boom', file: 'solution.js' });
  });

  test('content and harness errors are infrastructure errors', () => {
    expect(build({ type: 'tests_error', message: 'Unknown test id: t9' })).toMatchObject({
      status: 'infrastructure_error',
      diagnostics: [{ code: 'invalid_tests', message: 'Unknown test id: t9' }],
    });
    expect(build({ type: 'harness_error', message: 'x' }).diagnostics[0]?.code).toBe('harness_failed');
  });
});

describe('an untrusted message never becomes a result as is', () => {
  const invalid: Record<string, unknown> = {
    'not an object': 'done',
    'unknown type': { type: 'result', result: {} },
    'test that is not a test': { type: 'test', id: 't1' },
    'unknown test id': done(passed('t1'), passed('t2'), passed('t9')),
    'duplicate test id': done(passed('t1'), passed('t2'), passed('t1')),
    'missing required test': done(passed('t1')),
    'bad passed flag': done(passed('t1'), { ...passed('t2'), passed: 'yes' }),
    'negative duration': done(passed('t1'), { ...passed('t2'), ms: -1 }),
    'non-string message': done(passed('t1'), { ...failed('t2'), message: 1 }),
    'non-string expected': done(passed('t1'), { ...failed('t2'), expected: {} }),
    'non-string actual': done(passed('t1'), { ...failed('t2'), actual: 1 }),
    'unknown phase': done(passed('t1'), { ...failed('t2'), phase: 'compile' }),
    'missing phase': done(passed('t1'), { ...failed('t2'), phase: undefined }),
    'passed in phase runtime': done(passed('t1'), { ...passed('t2'), phase: 'runtime' }),
    'too many tests': done(...Array.from({ length: LIMITS.tests + 1 }, (_, i) => passed(`t${i}`))),
    'solution error without compile flag': { type: 'solution_error', message: 'x' },
    'error without message': { type: 'tests_error' },
  };
  for (const [name, data] of Object.entries(invalid)) {
    test(name, () => {
      expect(build(data)).toMatchObject({
        status: 'infrastructure_error',
        incomplete: true,
        tests: [],
        diagnostics: [{ code: 'invalid_harness_message' }],
      });
    });
  }

});

describe('the result always fits LIMITS.resultBytes', () => {
  // 3-byte characters at every cap: 100 x (200 + 200 + 3 x 500) x 3 bytes is far over 256 KiB.
  const wide = (n: number) => '\u4e00'.repeat(n);
  const ids = Array.from({ length: LIMITS.tests }, (_, i) => `${i}`.padStart(LIMITS.idLength, '\u4e00'));
  const big = { ...request, tests: { ...request.tests, requiredTestIds: ids, optionalTestIds: [] } };
  const worst = (id: string) => ({ id, title: wide(200), passed: false, phase: 'answer', ms: 1, message: wide(500), expected: wide(500), actual: wide(500) });

  test('over the budget, expected/actual go first, from the last tests', () => {
    // 100 x (600 + 600 + 3 x 1500) bytes: dropping some expected/actual is enough.
    const tests = ids.map((id) => ({ ...worst(id), message: wide(200) }));
    const result = build(done(...tests), big);
    expect(parseExecutionResult(result, big).ok).toBe(true);
    expect(result).toMatchObject({ status: 'wrong_answer', truncated: true, incomplete: false });
    expect(result.tests).toHaveLength(LIMITS.tests);
    expect(result.tests[0]).toMatchObject({ expected: wide(500), actual: wide(500) });
    expect(result.tests.at(-1)).not.toHaveProperty('expected');
    expect(result.tests.at(-1)).not.toHaveProperty('actual');
    // Every message stays.
    expect(result.tests.every((test) => test.message === wide(200))).toBe(true);
    // Details stay for a prefix of the tests only.
    const kept = result.tests.map((test) => test.expected !== undefined);
    expect(kept.slice(kept.indexOf(false))).not.toContain(true);
  });

  test('the worst case also drops messages from the last tests, and still fits', () => {
    const result = build(done(...ids.map(worst)), big);
    expect(parseExecutionResult(result, big).ok).toBe(true);
    expect(result).toMatchObject({ status: 'wrong_answer', truncated: true });
    expect(result.tests.some((test) => test.expected !== undefined)).toBe(false);
    expect(result.tests[0]).toMatchObject({ message: wide(500) });
    expect(result.tests.at(-1)).not.toHaveProperty('message');
  });

  test('a runtime failure in the worst case is still runtime_error', () => {
    const tests = ids.map(worst);
    tests[50] = { ...tests[50]!, phase: 'runtime' };
    const result = build(done(...tests), big);
    expect(result).toMatchObject({ status: 'runtime_error', truncated: true });
    expect(parseExecutionResult(result, big).ok).toBe(true);
  });
});

describe('logs', () => {
  test('a checked log is forwarded at once and kept for the result, in order', () => {
    const { result, forwarded } = play(request, [log('a'), log('b', 'warn'), ...done(passed('t1'), passed('t2'))]);
    const logs = [{ level: 'log', text: 'a' }, { level: 'warn', text: 'b' }];
    expect(forwarded).toEqual(logs);
    expect(result).toMatchObject({ status: 'accepted', logs, truncated: false });
  });

  test('an invalid log is an invalid harness message', () => {
    for (const bad of [log('x', 'trace'), log('x'.repeat(MAX_LOG + 1)), { type: 'log', level: 'log', text: 1 }]) {
      expect(build(bad).diagnostics[0]?.code).toBe('invalid_harness_message');
    }
    expect(build([log('x'.repeat(MAX_LOG)), ...done(passed('t1'), passed('t2'))]).status).toBe('accepted');
  });

  test('the bootstrap keeps at most LIMITS.logs entries itself, whatever the worker sends', () => {
    const many = Array.from({ length: LIMITS.logs + 50 }, (_, i) => log(`${i}`));
    const { result, forwarded } = play(request, [...many, ...done(passed('t1'), passed('t2'))]);
    expect(forwarded).toHaveLength(LIMITS.logs);
    expect(result?.logs).toHaveLength(LIMITS.logs);
    expect(result?.logs.at(-1)?.text).toBe(`${LIMITS.logs - 1}`);
    expect(result).toMatchObject({ status: 'accepted', truncated: true });
    expect(parseExecutionResult(result, request).ok).toBe(true);
  });

  test('the byte cap counts UTF-8; after the first dropped log nothing more is kept', () => {
    // 1000 two-byte letters: 2000 bytes, 32 fit in 64 KiB.
    const wide = Array.from({ length: 40 }, () => log('я'.repeat(MAX_LOG)));
    const { result, forwarded } = play(request, [...wide, log('small'), ...done(passed('t1'), passed('t2'))]);
    expect(forwarded).toHaveLength(32);
    expect(result?.logs).toHaveLength(32);
    expect(result?.truncated).toBe(true);
  });

  test('logs_truncated from the harness sets truncated and keeps the logs', () => {
    const result = build([log('a'), { type: 'logs_truncated' }, log('b'), ...done(passed('t1'), passed('t2'))]);
    expect(result).toMatchObject({ status: 'accepted', truncated: true, logs: [{ level: 'log', text: 'a' }] });
  });
});

describe('a run cut short keeps what finished', () => {
  test('timeout: the finished tests and the logs, incomplete, time_limit', () => {
    const { run } = play(request, [log('started'), { type: 'test', ...passed('t1') }]);
    const result = run.timeout(3001);
    expect(result).toEqual({
      ...result,
      status: 'timeout',
      incomplete: true,
      durationMs: 3001,
      logs: [{ level: 'log', text: 'started' }],
      tests: [{ testId: 't1', title: 't1', phase: 'answer', status: 'passed', durationMs: 1 }],
      diagnostics: [{ severity: 'error', code: 'time_limit', message: 'The code ran longer than 3 s.' }],
    });
    expect(parseExecutionResult(result, request).ok).toBe(true);
  });

  test('an error after a test (unhandled rejection, timer): runtime_error with that test', () => {
    const message = 'Unhandled rejection: Error: late';
    const result = build([{ type: 'test', ...passed('t1') }, { type: 'solution_error', compile: false, message }]);
    expect(result).toMatchObject({
      status: 'runtime_error',
      incomplete: true,
      tests: [{ testId: 't1', status: 'passed' }],
      diagnostics: [{ code: 'solution_threw', message }],
    });
  });
});

describe('fitResult and logs', () => {
  test('logs go from the end after the test details, the first ones stay', () => {
    const base = build(done(passed('t1'), passed('t2')));
    const logs = Array.from({ length: 200 }, (_, i) => ({ level: 'log' as const, text: `${i}`.padEnd(1000, '一') }));
    const result = fitResult({ ...base, logs });
    const encoder = new TextEncoder();
    const textBytes = (value: unknown): number =>
      typeof value === 'string' ? encoder.encode(value).length
        : typeof value === 'object' && value !== null ? Object.values(value).reduce((sum: number, item) => sum + textBytes(item), 0) : 0;
    expect(result.truncated).toBe(true);
    expect(result.logs[0]).toEqual(logs[0]);
    // As many logs as fit: one more would be over the budget.
    expect(textBytes(result)).toBeLessThanOrEqual(LIMITS.resultBytes);
    expect(textBytes(result) + 3005).toBeGreaterThan(LIMITS.resultBytes);
    expect(result.tests).toEqual(base.tests);
  });
});
