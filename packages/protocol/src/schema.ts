import * as v from 'valibot';
import {
  LIMITS,
  type ConsoleLog,
  type ExecutionEvent,
  type ExecutionRequest,
  type ExecutionResult,
  type SourceFile,
} from './types.js';

/** `path` and `rule` never contain the rejected value, so they are safe to log. */
export interface ProtocolError {
  readonly path: string;
  readonly rule: string;
}

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ProtocolError };

const encoder = new TextEncoder();

export function fitsInBytes(texts: Iterable<string>, limit: number): boolean {
  let total = 0;
  for (const text of texts) {
    // UTF-8 is never shorter than the string length, so huge text is not encoded.
    if (total + text.length > limit) return false;
    total += encoder.encode(text).length;
    if (total > limit) return false;
  }
  return true;
}

function* textsIn(value: unknown): Generator<string> {
  if (typeof value === 'string') yield value;
  else if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) yield* textsIn(child);
  }
}

function unique(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

/** Checks the length before looking at the items. */
function list<T>(item: v.GenericSchema<unknown, T>, max: number) {
  return v.pipe(v.array(v.unknown()), v.maxLength(max), v.array(item));
}

const id = v.pipe(v.string(), v.minLength(1), v.maxLength(LIMITS.idLength));
const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const position = v.pipe(v.number(), v.safeInteger(), v.minValue(1));
const duration = v.pipe(v.number(), v.finite(), v.minValue(0));

const path = v.pipe(
  v.string(),
  v.maxLength(LIMITS.pathLength),
  v.regex(/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/, 'path'),
);

const files = v.pipe(
  list(v.strictObject({ path, content: v.string() }), LIMITS.files),
  v.check((all) => unique(all.map((file) => file.path)), 'unique_paths'),
  v.check((all) => fitsInBytes(all.map((file) => file.content), LIMITS.filesBytes), 'files_bytes'),
) satisfies v.GenericSchema<unknown, readonly SourceFile[]>;

const identity = {
  protocolVersion: v.literal(1),
  runId: id,
  challengeId: id,
  revision: count,
  executionProfileId: id,
  executionProfileVersion: count,
};

const requestSchema: v.GenericSchema<unknown, ExecutionRequest> = v.strictObject({
  ...identity,
  files: v.pipe(files, v.minLength(1)),
  tests: v.strictObject({
    id,
    files,
    requiredTestIds: v.pipe(
      list(id, LIMITS.tests),
      v.minLength(1),
      v.check((ids) => unique(ids), 'unique_test_ids'),
    ),
  }),
});

const log: v.GenericSchema<unknown, ConsoleLog> = v.pipe(
  v.strictObject({
    level: v.picklist(['log', 'info', 'warn', 'error', 'debug']),
    text: v.string(),
  }),
  v.check((entry) => fitsInBytes([entry.text], LIMITS.logsBytes), 'logs_bytes'),
);

const testResult = v.strictObject({
  testId: id,
  title: v.string(),
  phase: v.picklist(['compile', 'runtime', 'answer']),
  status: v.picklist(['passed', 'failed', 'skipped']),
  durationMs: v.exactOptional(duration),
  message: v.exactOptional(v.string()),
  expected: v.exactOptional(v.string()),
  actual: v.exactOptional(v.string()),
});

const diagnostic = v.strictObject({
  severity: v.picklist(['error', 'warning', 'info']),
  code: v.exactOptional(v.string()),
  message: v.string(),
  file: v.exactOptional(path),
  line: v.exactOptional(position),
  column: v.exactOptional(position),
});

const resultSchema: v.GenericSchema<unknown, ExecutionResult> = v.pipe(
  v.strictObject({
    ...identity,
    status: v.picklist([
      'accepted',
      'wrong_answer',
      'compile_error',
      'runtime_error',
      'timeout',
      'cancelled',
      'infrastructure_error',
    ]),
    // `server_verified` is reserved: nothing that comes from a browser may claim it.
    trust: v.literal('client_reported'),
    durationMs: duration,
    tests: v.pipe(
      list(testResult, LIMITS.tests),
      v.check((all) => unique(all.map((test) => test.testId)), 'unique_test_ids'),
    ),
    diagnostics: list(diagnostic, LIMITS.diagnostics),
    logs: v.pipe(
      list(log, LIMITS.logs),
      v.check((all) => fitsInBytes(all.map((entry) => entry.text), LIMITS.logsBytes), 'logs_bytes'),
    ),
    truncated: v.boolean(),
    incomplete: v.boolean(),
  }),
  v.check((result) => fitsInBytes(textsIn(result), LIMITS.resultBytes), 'result_bytes'),
);

const eventSchema: v.GenericSchema<unknown, ExecutionEvent> = v.variant('type', [
  v.strictObject({
    type: v.literal('phase'),
    runId: id,
    phase: v.picklist(['preparing', 'compiling', 'running']),
  }),
  v.strictObject({ type: v.literal('log'), runId: id, log }),
]);

function fail(path: string, rule: string): { ok: false; error: ProtocolError } {
  return { ok: false, error: { path, rule } };
}

function parse<T>(schema: v.GenericSchema<unknown, T>, value: unknown): ParseResult<T> {
  // Default valibot messages quote the received value. Ours must not: it may be user code.
  const parsed = v.safeParse(schema, value, { abortEarly: true, message: (issue) => issue.type });
  if (parsed.success) return { ok: true, value: parsed.output };
  const [issue] = parsed.issues;
  const unknownKey = issue.type === 'strict_object' && issue.expected === 'never';
  const keys = (issue.path ?? []).map((item) => String(item.key));
  if (unknownKey) keys.splice(-1, 1, '?');
  return fail(keys.join('.'), issue.message);
}

export function parseExecutionRequest(value: unknown): ParseResult<ExecutionRequest> {
  return parse(requestSchema, value);
}

/** Checks the result on its own and against the request it must answer. */
export function parseExecutionResult(
  value: unknown,
  request: ExecutionRequest,
): ParseResult<ExecutionResult> {
  const parsed = parse(resultSchema, value);
  if (!parsed.ok) return parsed;
  const result = parsed.value;

  const keys = [
    'runId',
    'challengeId',
    'revision',
    'executionProfileId',
    'executionProfileVersion',
  ] as const;
  for (const key of keys) {
    if (result[key] !== request[key]) return fail(key, 'request_mismatch');
  }

  const stopped = result.status === 'timeout' || result.status === 'cancelled';
  const finished = result.status === 'accepted' || result.status === 'wrong_answer';
  if ((stopped && !result.incomplete) || (finished && result.incomplete)) {
    return fail('incomplete', 'status_mismatch');
  }

  if (result.status === 'accepted') {
    const passed = new Set(
      result.tests.filter((test) => test.status === 'passed').map((test) => test.testId),
    );
    if (!request.tests.requiredTestIds.every((testId) => passed.has(testId))) {
      return fail('tests', 'required_tests_not_passed');
    }
    if (result.diagnostics.some((item) => item.severity === 'error')) {
      return fail('diagnostics', 'accepted_with_errors');
    }
  }
  return parsed;
}

/** Rejects events that belong to another run. */
export function parseExecutionEvent(value: unknown, runId: string): ParseResult<ExecutionEvent> {
  const parsed = parse(eventSchema, value);
  if (parsed.ok && parsed.value.runId !== runId) return fail('runId', 'request_mismatch');
  return parsed;
}
