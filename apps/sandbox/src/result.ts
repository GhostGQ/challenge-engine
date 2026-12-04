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

function testsResult(request: ExecutionRequest, durationMs: number, raw: unknown): ExecutionResult {
  if (!Array.isArray(raw) || raw.length > LIMITS.tests) return broken(request, durationMs);
  const required = request.tests.requiredTestIds;
  const known = new Set([...required, ...(request.tests.optionalTestIds ?? [])]);
  const tests: TestResult[] = [];
  const seen = new Set<string>();
  for (const item of raw as unknown[]) {
    if (!isRecord(item)) return broken(request, durationMs);
    const { id, title, passed, ms, message } = item;
    if (typeof id !== 'string' || !known.has(id) || seen.has(id)) return broken(request, durationMs);
    if (typeof title !== 'string' || typeof passed !== 'boolean' || !isDuration(ms)) return broken(request, durationMs);
    if (message !== undefined && typeof message !== 'string') return broken(request, durationMs);
    seen.add(id);
    tests.push({
      testId: id,
      title: cap(title, MAX_TITLE),
      phase: 'answer',
      status: passed ? 'passed' : 'failed',
      durationMs: ms,
      ...(!passed && message !== undefined ? { message: cap(message, MAX_MESSAGE) } : {}),
    });
  }
  // A required test that did not run can never give `accepted`.
  if (!required.every((id) => seen.has(id))) return broken(request, durationMs);
  const passed = new Set(tests.filter((test) => test.status === 'passed').map((test) => test.testId));
  return {
    ...base(request, durationMs),
    status: required.every((id) => passed.has(id)) ? 'accepted' : 'wrong_answer',
    tests,
    diagnostics: [],
    incomplete: false,
  };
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
