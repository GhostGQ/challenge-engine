// Turns the messages of the harness into logs and one ExecutionResult. No timers or ports, so it is
// unit tested. The worker runs user code, so its messages are untrusted: every field is checked here,
// and the result is built here. Nothing from the worker is forwarded as is.
import {
  LIMITS,
  parseExecutionResult,
  type ConsoleLog,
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
/** Cap of one log entry. The harness caps it too, longer ones are invalid. */
export const MAX_LOG = 1000;
/** Run time of `js-function@1` after the worker starts (EXECUTION_SECURITY.md, section 5). Not from the request. */
export const RUNTIME_MS = 3000;
const LEVELS: ReadonlySet<unknown> = new Set(['log', 'info', 'warn', 'error', 'debug']);

type Failure = 'infrastructure_error' | 'compile_error' | 'runtime_error' | 'timeout';

/** What the run gave before its end: kept in every terminal result. */
interface Output {
  readonly tests: readonly TestResult[];
  readonly logs: readonly ConsoleLog[];
  readonly truncated: boolean;
}
const NONE: Output = { tests: [], logs: [], truncated: false };

const cap = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const isPosition = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 1;
const isDuration = (value: unknown): value is number => Number.isFinite(value) && (value as number) >= 0;

function base(request: ExecutionRequest, durationMs: number, output: Output) {
  return {
    protocolVersion: 1,
    runId: request.runId,
    challengeId: request.challengeId,
    revision: request.revision,
    executionProfileId: request.executionProfileId,
    executionProfileVersion: request.executionProfileVersion,
    trust: 'client_reported',
    durationMs,
    logs: output.logs,
    truncated: output.truncated,
  } as const;
}

/** A run that did not reach the end of the tests. It keeps the tests and logs that came before. */
function failure(
  request: ExecutionRequest,
  durationMs: number,
  status: Failure,
  diagnostic: Omit<Diagnostic, 'severity'>,
  output: Output,
): ExecutionResult {
  return {
    ...base(request, durationMs, output),
    status,
    tests: output.tests,
    diagnostics: [{ severity: 'error', ...diagnostic, message: cap(diagnostic.message, MAX_MESSAGE) }],
    incomplete: true,
  };
}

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
 * last tests first, then logs from the end. Without them the worst case (100 tests, every id and
 * title at its cap) fits.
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
  const logs = [...result.logs];
  while (over > 0 && logs.length) {
    const log = logs.pop()!;
    over -= bytes(log.level) + bytes(log.text);
  }
  return { ...result, tests, logs, truncated: true };
}

/** Collects the messages of one run. `receive` gives a log to forward, the final result, or null. */
export function createRun(request: ExecutionRequest) {
  const required = request.tests.requiredTestIds;
  const known = new Set([...required, ...(request.tests.optionalTestIds ?? [])]);
  const tests: TestResult[] = [];
  const seen = new Set<string>();
  const logs: ConsoleLog[] = [];
  let logBytes = 0;
  let truncated = false;
  const output = (): Output => ({ tests: [...tests], logs: [...logs], truncated });

  /** The last guard: the same check the host does, including the size of the whole result. */
  const checked = (durationMs: number, result: ExecutionResult): ExecutionResult => {
    const fitted = fitResult(result);
    if (parseExecutionResult(fitted, request).ok) return fitted;
    return failure(request, durationMs, 'infrastructure_error', {
      code: 'invalid_result',
      message: 'The test results do not fit the limits of the protocol.',
    }, NONE);
  };
  const fail = (durationMs: number, status: Failure, diagnostic: Omit<Diagnostic, 'severity'>) =>
    checked(durationMs, failure(request, durationMs, status, diagnostic, output()));
  // An invalid message means the harness broke or was tampered with: its tests are not kept.
  const broken = (durationMs: number) =>
    checked(durationMs, failure(request, durationMs, 'infrastructure_error', {
      code: 'invalid_harness_message',
      message: 'The test harness sent an invalid message.',
    }, { ...output(), tests: [] }));

  /** False if the message is invalid. */
  function addTest(item: Record<string, unknown>): boolean {
    const { id, title, passed, phase, ms, message, expected, actual } = item;
    const text = (value: unknown) => value === undefined || typeof value === 'string';
    if (typeof id !== 'string' || !known.has(id) || seen.has(id)) return false;
    if (typeof title !== 'string' || typeof passed !== 'boolean' || !isDuration(ms)) return false;
    // A passed test checked the answer. A failed one failed an assertion (answer) or threw (runtime).
    if (phase !== 'answer' && (passed || phase !== 'runtime')) return false;
    if (!text(message) || !text(expected) || !text(actual)) return false;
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
    return true;
  }

  function finished(durationMs: number): ExecutionResult {
    // A required test that did not run can never give `accepted`.
    if (!required.every((id) => seen.has(id))) return broken(durationMs);
    const isRequired = new Set(required);
    const failedRequired = tests.filter((test) => test.status === 'failed' && isRequired.has(test.testId));
    // Code that threw outranks a wrong answer. Optional tests never change the status.
    const threw = failedRequired.find((test) => test.phase === 'runtime');
    return checked(durationMs, {
      ...base(request, durationMs, output()),
      status: threw ? 'runtime_error' : failedRequired.length ? 'wrong_answer' : 'accepted',
      tests: [...tests],
      diagnostics: threw
        ? [{ severity: 'error', code: 'test_threw', message: cap(`Test ${threw.testId}: ${threw.message ?? 'threw'}`, MAX_MESSAGE) }]
        : [],
      incomplete: false,
    });
  }

  type Out = { readonly log: ConsoleLog } | { readonly result: ExecutionResult } | null;

  function receive(data: unknown, durationMs: number): Out {
    if (!isRecord(data)) return { result: broken(durationMs) };
    const { type, message } = data;
    if (type === 'log') {
      const { level, text } = data;
      if (!LEVELS.has(level) || typeof text !== 'string' || text.length > MAX_LOG) return { result: broken(durationMs) };
      // The harness stops at the same caps, but the worker is not trusted: they are enforced here.
      // After the first dropped log nothing more is kept, so the logs never have gaps.
      if (truncated) return null;
      const size = bytes(text);
      if (logs.length >= LIMITS.logs || logBytes + size > LIMITS.logsBytes) {
        truncated = true;
        return null;
      }
      const log = { level, text } as ConsoleLog;
      logs.push(log);
      logBytes += size;
      return { log };
    }
    if (type === 'logs_truncated') {
      truncated = true;
      return null;
    }
    if (type === 'test') return addTest(data) ? null : { result: broken(durationMs) };
    if (type === 'done') return { result: finished(durationMs) };
    if (typeof message !== 'string') return { result: broken(durationMs) };
    if (type === 'tests_error') return { result: fail(durationMs, 'infrastructure_error', { code: 'invalid_tests', message }) };
    if (type === 'harness_error') return { result: fail(durationMs, 'infrastructure_error', { code: 'harness_failed', message }) };
    if (type === 'solution_error' && typeof data.compile === 'boolean') {
      const { line, column } = data;
      const position = isPosition(line) ? { line, ...(isPosition(column) ? { column } : {}) } : {};
      return {
        result: fail(durationMs, data.compile ? 'compile_error' : 'runtime_error', {
          code: data.compile ? 'solution_not_loaded' : 'solution_threw',
          message,
          file: ENTRY,
          ...position,
        }),
      };
    }
    return { result: broken(durationMs) };
  }

  return {
    receive,
    /** The soft deadline: what finished so far, `incomplete: true`. */
    timeout: (durationMs: number) =>
      fail(durationMs, 'timeout', { code: 'time_limit', message: `The code ran longer than ${RUNTIME_MS / 1000} s.` }),
    fail,
  };
}
