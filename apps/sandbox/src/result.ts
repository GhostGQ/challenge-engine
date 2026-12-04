// Turns the one message of the harness into an ExecutionResult. Pure, so it is unit tested.
// The worker runs user code, so its message is untrusted: every field is checked here, and the
// result is built here. Nothing from the worker is forwarded as is.
import {
  LIMITS,
  parseExecutionResult,
  type Diagnostic,
  type ExecutionRequest,
  type ExecutionResult,
  type TestResult,
} from '@challenge-engine/protocol';

/** The user entry of `js-function@1`. */
export const ENTRY = 'solution.js';
export const MAX_MESSAGE = 500;
export const MAX_TITLE = 200;
/** Cap of expected and actual. */
export const MAX_VALUE = 500;

type Failure = 'infrastructure_error' | 'compile_error' | 'runtime_error';

const cap = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isPosition = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isDuration = (value: unknown): value is number => Number.isFinite(value) && (value as number) >= 0;

function base(request: ExecutionRequest, durationMs: number) {
  return {
    protocolVersion: 1,
    runId: request.runId,
    challengeId: request.challengeId,
    revision: request.revision,
    executionProfileId: request.executionProfileId,
    executionProfileVersion: request.executionProfileVersion,
    trust: 'client_reported',
    durationMs,
    logs: [],
    truncated: false,
  } as const;
}

/** A run that did not reach the end of the tests. */
export function failure(
  request: ExecutionRequest,
  durationMs: number,
  status: Failure,
  diagnostic: Omit<Diagnostic, 'severity'>,
): ExecutionResult {
  return {
    ...base(request, durationMs),
    status,
    tests: [],
    diagnostics: [{ severity: 'error', ...diagnostic, message: cap(diagnostic.message, MAX_MESSAGE) }],
    incomplete: true,
  };
}

const broken = (request: ExecutionRequest, durationMs: number) =>
  failure(request, durationMs, 'infrastructure_error', {
    code: 'invalid_harness_message',
    message: 'The test harness sent an invalid message.',
  });

/** Text bytes of a result, counted like the protocol does: every string value in UTF-8. */
const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;
function textBytes(value: unknown): number {
  if (typeof value === 'string') return bytes(value);
  if (!isRecord(value)) return 0;
  let total = 0;
  for (const child of Object.values(value)) total += textBytes(child);
  return total;
}

/**
 * Keeps the result within LIMITS.resultBytes. Drops expected and actual, then messages, from the
 * last tests first. Without them the worst case (100 tests, every id and title at its cap) fits.
 */
export function fitResult(result: ExecutionResult): ExecutionResult {
  let over = textBytes(result) - LIMITS.resultBytes;
  if (over <= 0) return result;
  const tests = result.tests.map((test) => ({ ...test }));
  for (const fields of [['expected', 'actual'], ['message']] as const) {
    for (let i = tests.length - 1; i >= 0 && over > 0; i--) {
      const test = tests[i]!;
      for (const field of fields) {
        const text = test[field];
        if (text === undefined) continue;
        over -= bytes(text);
        delete test[field];
      }
    }
  }
  return { ...result, tests, truncated: true };
}

function testsResult(request: ExecutionRequest, durationMs: number, raw: unknown): ExecutionResult {
  if (!Array.isArray(raw) || raw.length > LIMITS.tests) return broken(request, durationMs);
  const required = request.tests.requiredTestIds;
  const known = new Set([...required, ...(request.tests.optionalTestIds ?? [])]);
  const tests: TestResult[] = [];
  const seen = new Set<string>();
  const text = (value: unknown) => value === undefined || typeof value === 'string';
  for (const item of raw as unknown[]) {
    if (!isRecord(item)) return broken(request, durationMs);
    const { id, title, passed, phase, ms, message, expected, actual } = item;
    if (typeof id !== 'string' || !known.has(id) || seen.has(id)) return broken(request, durationMs);
    if (typeof title !== 'string' || typeof passed !== 'boolean' || !isDuration(ms)) return broken(request, durationMs);
    // A passed test checked the answer. A failed one failed an assertion (answer) or threw (runtime).
    if (phase !== 'answer' && (passed || phase !== 'runtime')) return broken(request, durationMs);
    if (!text(message) || !text(expected) || !text(actual)) return broken(request, durationMs);
    seen.add(id);
    const failed = !passed && phase === 'answer';
    tests.push({
      testId: id,
      title: cap(title, MAX_TITLE),
      phase,
      status: passed ? 'passed' : 'failed',
      durationMs: ms,
      ...(!passed && message !== undefined ? { message: cap(message, MAX_MESSAGE) } : {}),
      ...(failed && expected !== undefined ? { expected: cap(expected, MAX_VALUE) } : {}),
      ...(failed && actual !== undefined ? { actual: cap(actual, MAX_VALUE) } : {}),
    });
  }
  // A required test that did not run can never give `accepted`.
  if (!required.every((id) => seen.has(id))) return broken(request, durationMs);
  const isRequired = new Set(required);
  const failedRequired = tests.filter((test) => test.status === 'failed' && isRequired.has(test.testId));
  // Code that threw outranks a wrong answer. Optional tests never change the status.
  const threw = failedRequired.find((test) => test.phase === 'runtime');
  return fitResult({
    ...base(request, durationMs),
    status: threw ? 'runtime_error' : failedRequired.length ? 'wrong_answer' : 'accepted',
    tests,
    diagnostics: threw
      ? [{ severity: 'error', code: 'test_threw', message: cap(`Test ${threw.testId}: ${threw.message ?? 'threw'}`, MAX_MESSAGE) }]
      : [],
    incomplete: false,
  });
}

function build(request: ExecutionRequest, durationMs: number, data: unknown): ExecutionResult {
  if (!isRecord(data)) return broken(request, durationMs);
  const { type, message } = data;
  if (type === 'done') return testsResult(request, durationMs, data.tests);
  if (typeof message !== 'string') return broken(request, durationMs);
  if (type === 'tests_error') {
    return failure(request, durationMs, 'infrastructure_error', { code: 'invalid_tests', message });
  }
  if (type === 'harness_error') {
    return failure(request, durationMs, 'infrastructure_error', { code: 'harness_failed', message });
  }
  if (type === 'solution_error' && typeof data.compile === 'boolean') {
    const { line, column } = data;
    const position = isPosition(line) ? { line, ...(isPosition(column) ? { column } : {}) } : {};
    return failure(request, durationMs, data.compile ? 'compile_error' : 'runtime_error', {
      code: data.compile ? 'solution_not_loaded' : 'solution_threw',
      message,
      file: ENTRY,
      ...position,
    });
  }
  return broken(request, durationMs);
}

/** The result for the first message of the harness. Always valid for `request`. */
export function resultFromHarness(request: ExecutionRequest, durationMs: number, data: unknown): ExecutionResult {
  const result = build(request, durationMs, data);
  // The last guard: the same check the host does, including the size of the whole result.
  if (parseExecutionResult(result, request).ok) return result;
  return failure(request, durationMs, 'infrastructure_error', {
    code: 'invalid_result',
    message: 'The test results do not fit the limits of the protocol.',
  });
}
