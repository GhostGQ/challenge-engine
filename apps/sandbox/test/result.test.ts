import { LIMITS, parseExecutionResult, type ExecutionRequest } from '@challenge-engine/protocol';
import { describe, expect, test } from 'vitest';
import { MAX_MESSAGE, MAX_VALUE, resultFromHarness } from '../src/result.js';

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
const done = (...tests: unknown[]) => ({ type: 'done', tests });
const build = (data: unknown) => resultFromHarness(request, 5, data);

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
    'tests not an array': { type: 'done', tests: {} },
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
    const result = resultFromHarness(big, 1, done(...tests));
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
    const result = resultFromHarness(big, 1, done(...ids.map(worst)));
    expect(parseExecutionResult(result, big).ok).toBe(true);
    expect(result).toMatchObject({ status: 'wrong_answer', truncated: true });
    expect(result.tests.some((test) => test.expected !== undefined)).toBe(false);
    expect(result.tests[0]).toMatchObject({ message: wide(500) });
    expect(result.tests.at(-1)).not.toHaveProperty('message');
  });

  test('a runtime failure in the worst case is still runtime_error', () => {
    const tests = ids.map(worst);
    tests[50] = { ...tests[50]!, phase: 'runtime' };
    const result = resultFromHarness(big, 1, done(...tests));
    expect(result).toMatchObject({ status: 'runtime_error', truncated: true });
    expect(parseExecutionResult(result, big).ok).toBe(true);
  });
});
