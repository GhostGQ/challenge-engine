import { LIMITS, type ExecutionRequest } from '@challenge-engine/protocol';
import { describe, expect, test } from 'vitest';
import { MAX_MESSAGE, resultFromHarness } from '../src/result.js';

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

const passed = (id: string) => ({ id, title: id, passed: true, ms: 1 });
const failed = (id: string, message = 'Error: no') => ({ id, title: id, passed: false, ms: 1, message });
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
      { testId: 't3', title: 't3', phase: 'answer', status: 'failed', durationMs: 1, message: 'Error: no' },
    ]);
  });

  test('a failed required test: wrong_answer', () => {
    const result = build(done(passed('t1'), failed('t2')));
    expect(result).toMatchObject({ status: 'wrong_answer', incomplete: false });
    expect(result.tests[1]).toMatchObject({ testId: 't2', status: 'failed', message: 'Error: no' });
  });

  test('long texts are capped', () => {
    const result = build(done(passed('t1'), failed('t2', 'x'.repeat(5000))));
    expect(result.tests[1]?.message).toHaveLength(MAX_MESSAGE);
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

  test('a result over the protocol size limit is refused', () => {
    // 3-byte characters at every cap: 100 x (200 + 200 + 500) x 3 bytes is over LIMITS.resultBytes.
    const wide = (n: number) => '\u4e00'.repeat(n);
    const ids = Array.from({ length: LIMITS.tests }, (_, i) => `${i}`.padStart(LIMITS.idLength, '\u4e00'));
    const tooBig = { ...request, tests: { ...request.tests, requiredTestIds: ids, optionalTestIds: [] } };
    const data = done(...ids.map((id) => ({ id, title: wide(200), passed: false, ms: 1, message: wide(MAX_MESSAGE) })));
    expect(resultFromHarness(tooBig, 1, data)).toMatchObject({
      status: 'infrastructure_error',
      diagnostics: [{ code: 'invalid_result' }],
    });
  });
});
