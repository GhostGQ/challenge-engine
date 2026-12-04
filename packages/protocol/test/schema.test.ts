import {
  LIMITS,
  parseExecutionEvent,
  parseExecutionRequest,
  parseExecutionResult,
  type ExecutionRequest,
  type ExecutionResult,
} from '@challenge-engine/protocol';
import { describe, expect, test } from 'vitest';

const request: ExecutionRequest = {
  protocolVersion: 1,
  runId: 'run-1',
  challengeId: 'example_js_once_001',
  revision: 1,
  executionProfileId: 'js-function-v1',
  executionProfileVersion: 1,
  files: [{ path: 'solution.js', content: 'export const once = (fn) => fn;' }],
  tests: {
    id: 'bundle-1',
    files: [{ path: 'tests/once.test.js', content: '' }],
    requiredTestIds: ['t1', 't2'],
  },
};

const accepted: ExecutionResult = {
  protocolVersion: 1,
  runId: 'run-1',
  challengeId: 'example_js_once_001',
  revision: 1,
  executionProfileId: 'js-function-v1',
  executionProfileVersion: 1,
  status: 'accepted',
  trust: 'client_reported',
  durationMs: 1.5,
  tests: [
    {
      testId: 't1',
      title: 'first',
      phase: 'runtime',
      status: 'passed',
      durationMs: 0,
      message: 'm',
      expected: 'e',
      actual: 'a',
    },
    { testId: 't2', title: 'second', phase: 'answer', status: 'passed' },
  ],
  diagnostics: [
    { severity: 'warning', code: 'W1', message: 'm', file: 'solution.js', line: 1, column: 1 },
  ],
  logs: [{ level: 'log', text: 'hi' }],
  truncated: false,
  incomplete: false,
};

const parseResult = (value: unknown) => parseExecutionResult(value, request);
const withFiles = (files: unknown) => parseExecutionRequest({ ...request, files });
const withPath = (path: string) => withFiles([{ path, content: '' }]);

function expectError(parsed: { ok: boolean; error?: unknown }, path: string, rule?: string) {
  expect(parsed).toMatchObject({ ok: false, error: rule ? { path, rule } : { path } });
}

describe('request', () => {
  test('accepts a full request and returns a copy', () => {
    const parsed = parseExecutionRequest(request);
    expect(parsed).toEqual({ ok: true, value: request });
    if (parsed.ok) expect(parsed.value.files[0]).not.toBe(request.files[0]);
  });

  test.each([null, undefined, 1, 'x', [], {}])('rejects %j', (value) => {
    expect(parseExecutionRequest(value).ok).toBe(false);
  });

  test.each(Object.keys(request))('rejects a request without %s', (key) => {
    const value: Record<string, unknown> = { ...request };
    delete value[key];
    expectError(parseExecutionRequest(value), key);
  });

  test('rejects another protocol version', () => {
    expectError(parseExecutionRequest({ ...request, protocolVersion: 2 }), 'protocolVersion');
  });

  test.each([
    '',
    '/a.js',
    '../a.js',
    'a/../b.js',
    './a.js',
    'a//b.js',
    'a/',
    'a\\b.js',
    'a.js\n',
    'https://example.com/a.js',
    'x'.repeat(LIMITS.pathLength + 1),
  ])('rejects path %j', (path) => {
    expectError(withPath(path), 'files.0.path');
  });

  test.each(['a.js', 'src/a-b_c.test.tsx'])('accepts path %j', (path) => {
    expect(withPath(path).ok).toBe(true);
  });

  test('rejects duplicate paths, no files and too many files', () => {
    const file = { path: 'a.js', content: '' };
    const many = Array.from({ length: LIMITS.files + 1 }, (_, i) => ({ ...file, path: `${i}.js` }));
    expectError(withFiles([file, file]), 'files', 'unique_paths');
    expectError(withFiles([]), 'files');
    expectError(withFiles(many), 'files');
    expect(withFiles(many.slice(1)).ok).toBe(true);
  });

  test('counts file size in UTF-8 bytes', () => {
    const half = LIMITS.filesBytes / 2;
    expect(withFiles([{ path: 'a.js', content: 'ж'.repeat(half) }]).ok).toBe(true);
    const tooBig = withFiles([{ path: 'a.js', content: 'ж'.repeat(half) + 'x' }]);
    expectError(tooBig, 'files', 'files_bytes');
  });

  test.each([{ ids: [] }, { ids: ['t1', 't1'] }, { ids: [''] }])('rejects test IDs $ids', ({ ids }) => {
    const tests = { ...request.tests, requiredTestIds: ids };
    expect(parseExecutionRequest({ ...request, tests }).ok).toBe(false);
  });
});

describe('result', () => {
  test('accepts a full result', () => {
    expect(parseResult(accepted)).toEqual({ ok: true, value: accepted });
  });

  test.each(Object.keys(accepted))('rejects a result without %s', (key) => {
    const value: Record<string, unknown> = { ...accepted };
    delete value[key];
    expectError(parseResult(value), key);
  });

  test.each([
    ['runId', 'run-2'],
    ['challengeId', 'other'],
    ['revision', 2],
    ['executionProfileId', 'other'],
    ['executionProfileVersion', 2],
  ])('rejects a result with another %s', (key, value) => {
    expectError(parseResult({ ...accepted, [key]: value }), key, 'request_mismatch');
  });

  test('a browser result cannot claim to be server verified', () => {
    expectError(parseResult({ ...accepted, trust: 'server_verified' }), 'trust');
  });

  test.each([NaN, Infinity, -1, '1'])('rejects duration %s', (durationMs) => {
    expectError(parseResult({ ...accepted, durationMs }), 'durationMs');
  });

  test('rejects accepted when a required test is missing, skipped or failed', () => {
    const [first, second] = accepted.tests;
    for (const tests of [
      [first],
      [first, { ...second, status: 'skipped' }],
      [first, { ...second, status: 'failed' }],
    ]) {
      expectError(parseResult({ ...accepted, tests }), 'tests', 'required_tests_not_passed');
    }
  });

  test('allows accepted when only an optional test failed', () => {
    const extra = { testId: 'bonus', title: '', phase: 'runtime', status: 'failed' };
    // Q-4: the test must be declared optional in the request.
    const withBonus: ExecutionRequest = { ...request, tests: { ...request.tests, optionalTestIds: ['bonus'] } };
    expect(parseExecutionResult({ ...accepted, tests: [...accepted.tests, extra] }, withBonus).ok).toBe(true);
  });

  test('rejects accepted with an error diagnostic', () => {
    const diagnostics = [{ severity: 'error', message: 'm' }];
    expectError(parseResult({ ...accepted, diagnostics }), 'diagnostics', 'accepted_with_errors');
  });

  test.each([
    ['accepted', false],
    ['wrong_answer', false],
    ['timeout', true],
    ['cancelled', true],
  ])('%s requires incomplete=%s', (status, incomplete) => {
    expect(parseResult({ ...accepted, status, incomplete }).ok).toBe(true);
    const opposite = parseResult({ ...accepted, status, incomplete: !incomplete });
    expectError(opposite, 'incomplete', 'status_mismatch');
  });

  test.each(['compile_error', 'runtime_error', 'infrastructure_error'])(
    '%s allows any incomplete value',
    (status) => {
      for (const incomplete of [true, false]) {
        expect(parseResult({ ...accepted, status, incomplete }).ok).toBe(true);
      }
    },
  );

  test('limits the number of tests, diagnostics and logs', () => {
    const repeat = (n: number, make: (i: number) => unknown) => Array.from({ length: n }, (_, i) => make(i));
    const test = (i: number) => ({ ...accepted.tests[1], testId: `t${i}` });
    const log = () => ({ level: 'log', text: '' });
    const diagnostic = () => ({ severity: 'info', message: '' });
    expectError(parseResult({ ...accepted, tests: repeat(LIMITS.tests + 1, test) }), 'tests');
    expectError(parseResult({ ...accepted, logs: repeat(LIMITS.logs + 1, log) }), 'logs');
    const diagnostics = repeat(LIMITS.diagnostics + 1, diagnostic);
    expectError(parseResult({ ...accepted, diagnostics }), 'diagnostics');
    expect(parseResult({ ...accepted, logs: repeat(LIMITS.logs, log) }).ok).toBe(true);
  });

  test('limits the total size of logs and of the whole result', () => {
    const text = 'x'.repeat(LIMITS.logsBytes / 2 + 1);
    const logs = [1, 2].map(() => ({ level: 'log', text }));
    expectError(parseResult({ ...accepted, logs }), 'logs', 'logs_bytes');
    const diagnostics = [{ severity: 'info', message: 'x'.repeat(LIMITS.resultBytes) }];
    expectError(parseResult({ ...accepted, diagnostics }), '', 'result_bytes');
  });

  test('rejects duplicate test IDs', () => {
    const tests = [accepted.tests[0], accepted.tests[0]];
    expectError(parseResult({ ...accepted, tests }), 'tests', 'unique_test_ids');
  });
});

describe('optional tests (Q-4)', () => {
  const withOptional = (optionalTestIds: unknown, requiredTestIds: unknown = request.tests.requiredTestIds) =>
    parseExecutionRequest({ ...request, tests: { ...request.tests, requiredTestIds, optionalTestIds } });
  const optionalRequest: ExecutionRequest = { ...request, tests: { ...request.tests, optionalTestIds: ['o1'] } };
  const optionalTest = { testId: 'o1', title: 'optional', phase: 'runtime', status: 'failed' } as const;

  test('accepts a request with and without optional test IDs', () => {
    expect(parseExecutionRequest(optionalRequest)).toEqual({ ok: true, value: optionalRequest });
    expect(withOptional([]).ok).toBe(true);
  });

  test.each([{ ids: ['o1', 'o1'] }, { ids: [''] }, { ids: 'o1' }, { ids: undefined }])(
    'rejects optional test IDs $ids',
    ({ ids }) => {
      expect(withOptional(ids).ok).toBe(false);
    },
  );

  test('rejects optional IDs that are also required', () => {
    expectError(withOptional(['o1', 't2']), 'tests', 'overlapping_test_ids');
  });

  test('limits required and optional IDs together', () => {
    const ids = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);
    expect(withOptional(ids('o', LIMITS.tests - 2)).ok).toBe(true);
    expectError(withOptional(ids('o', LIMITS.tests - 1)), 'tests', 'tests_count');
  });

  test('a result may report an optional test, and stays accepted if it fails', () => {
    const tests = [...accepted.tests, optionalTest];
    expect(parseExecutionResult({ ...accepted, tests }, optionalRequest).ok).toBe(true);
  });

  test('rejects a result with a test ID that is neither required nor optional', () => {
    const unknown = { ...optionalTest, testId: 'x1' };
    expectError(parseExecutionResult({ ...accepted, tests: [...accepted.tests, unknown] }, optionalRequest), 'tests', 'unknown_test_id');
    // Without optionalTestIds in the request, an optional ID is unknown too.
    expectError(parseResult({ ...accepted, tests: [...accepted.tests, optionalTest] }), 'tests', 'unknown_test_id');
    const failed = { ...accepted, status: 'wrong_answer', tests: [unknown] };
    expectError(parseExecutionResult(failed, optionalRequest), 'tests', 'unknown_test_id');
  });

  test('rejects a result that repeats an optional test ID', () => {
    const tests = [...accepted.tests, optionalTest, optionalTest];
    expectError(parseExecutionResult({ ...accepted, tests }, optionalRequest), 'tests', 'unique_test_ids');
  });
});

describe('event', () => {
  const phase = { type: 'phase', runId: 'run-1', phase: 'running' };
  const log = { type: 'log', runId: 'run-1', log: { level: 'warn', text: 'x' } };

  test.each([phase, log])('accepts a $type event', (event) => {
    expect(parseExecutionEvent(event, 'run-1')).toEqual({ ok: true, value: event });
  });

  test('rejects events of another run', () => {
    expectError(parseExecutionEvent(phase, 'run-2'), 'runId', 'request_mismatch');
  });

  test.each([{ ...phase, type: 'exec' }, { ...phase, phase: 'done' }, { ...phase, log: log.log }])(
    'rejects %j',
    (event) => {
      expect(parseExecutionEvent(event, 'run-1').ok).toBe(false);
    },
  );

  test('limits a single log', () => {
    const big = { ...log, log: { level: 'log', text: 'x'.repeat(LIMITS.logsBytes + 1) } };
    expect(parseExecutionEvent(big, 'run-1').ok).toBe(false);
  });
});

test('errors never repeat the rejected data', () => {
  const secret = 'SECRET_VALUE';
  const parsed = [
    parseExecutionRequest({ ...request, [secret]: 1 }),
    parseExecutionRequest({ ...request, runId: { secret } }),
    parseExecutionRequest({ ...request, protocolVersion: secret }),
    parseExecutionRequest({ ...request, files: [{ path: `../${secret}`, content: secret }] }),
    parseResult({ ...accepted, status: secret }),
    parseResult({ ...accepted, runId: secret }),
    parseExecutionEvent({ type: secret }, 'run-1'),
  ];
  for (const result of parsed) {
    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(secret);
  }
});
