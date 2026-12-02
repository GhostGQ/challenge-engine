import {
  createRunnerRegistry,
  createRunSession,
  LIMITS,
  parseExecutionResult,
  UnsupportedProfileError,
  type ChallengeRunner,
  type ExecutionEvent,
  type ExecutionRequest,
  type ExecutionResult,
  type RunContext,
  type RunState,
} from '@challenge-engine/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const profile = { id: 'js-function-v1', version: 1 };
const limits = { initMs: 1000, totalMs: 3000 };
const CLEANUP_MS = 5000;

function makeRequest(runId = 'run-1'): ExecutionRequest {
  return {
    protocolVersion: 1,
    runId,
    challengeId: 'c',
    revision: 1,
    executionProfileId: profile.id,
    executionProfileVersion: profile.version,
    files: [{ path: 'solution.js', content: 'code' }],
    tests: { id: 'b', files: [], requiredTestIds: ['t1'] },
  };
}

function makeResult(runId = 'run-1', patch: Partial<ExecutionResult> = {}): ExecutionResult {
  return {
    protocolVersion: 1,
    runId,
    challengeId: 'c',
    revision: 1,
    executionProfileId: profile.id,
    executionProfileVersion: profile.version,
    status: 'accepted',
    trust: 'client_reported',
    durationMs: 1,
    tests: [{ testId: 't1', title: '', phase: 'runtime', status: 'passed' }],
    diagnostics: [],
    logs: [],
    truncated: false,
    incomplete: false,
    ...patch,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

interface Call {
  request: ExecutionRequest;
  context: RunContext;
  result: ReturnType<typeof deferred<ExecutionResult>>;
}

class FakeRunner implements ChallengeRunner {
  calls: Call[] = [];
  initialize = vi.fn(() => Promise.resolve());
  dispose = vi.fn(() => Promise.resolve());
  run = vi.fn((request: ExecutionRequest, context: RunContext) => {
    const result = deferred<ExecutionResult>();
    this.calls.push({ request, context, result });
    return result.promise;
  });
}

/** Every created runner gets `prepare` applied before use. */
function setup(prepare: (runner: FakeRunner, index: number) => void = () => undefined) {
  const runners: FakeRunner[] = [];
  const onError = vi.fn<(error: unknown) => void>();
  const registry = createRunnerRegistry([
    {
      profile,
      limits,
      createRunner: () => {
        const runner = new FakeRunner();
        prepare(runner, runners.push(runner) - 1);
        return runner;
      },
    },
  ]);
  const session = createRunSession({ registry, profile, onError });
  const states: RunState[] = [];
  session.subscribe(() => states.push(session.getState()));
  return {
    session,
    runners,
    states,
    onError,
    call: (runner = 0, index = 0) => runners[runner]!.calls[index]!,
    terminals: () => states.filter((state) => state.phase === 'terminal'),
  };
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const phaseEvent = (phase: 'preparing' | 'compiling' | 'running', runId = 'run-1'): ExecutionEvent => ({
  type: 'phase',
  runId,
  phase,
});
const logEvent = (text: string, runId = 'run-1'): ExecutionEvent => ({
  type: 'log',
  runId,
  log: { level: 'log', text },
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

test('goes through every phase and ends with one frozen result', async () => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await flush();
  t.call().context.onEvent(phaseEvent('compiling'));
  t.call().context.onEvent(logEvent('hi'));
  t.call().context.onEvent(phaseEvent('running'));
  t.call().result.resolve(makeResult());
  const result = await done;

  expect(result).toEqual(makeResult());
  expect(t.states.map((state) => state.phase)).toEqual([
    'preparing',
    'compiling',
    'compiling',
    'running',
    'terminal',
    'idle',
  ]);
  expect(t.states[2]!.logs).toEqual([{ level: 'log', text: 'hi' }]);
  expect(t.session.getState().result).toBe(result);
  expect(Object.isFrozen(result.tests[0])).toBe(true);
  expect(t.call().context.signal.aborted).toBe(false);
  expect(t.onError).not.toHaveBeenCalled();
});

test('keeps the runner after a normal end, even a wrong answer', async () => {
  const t = setup();
  for (const [index, status] of (['accepted', 'wrong_answer', 'timeout'] as const).entries()) {
    const runId = `run-${index}`;
    const done = t.session.run(makeRequest(runId));
    await flush();
    const incomplete = status === 'timeout';
    t.call(0, index).result.resolve(makeResult(runId, { status, incomplete }));
    expect((await done).status).toBe(status);
  }
  expect(t.runners).toHaveLength(1);
  expect(t.runners[0]!.initialize).toHaveBeenCalledTimes(1);
  expect(t.runners[0]!.dispose).not.toHaveBeenCalled();
});

test('cancel during the run stops at once and the next run works', async () => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await flush();
  t.call().context.onEvent(logEvent('partial'));
  t.session.cancel();
  t.session.cancel();

  expect(t.call().context.signal.aborted).toBe(true);
  expect(t.session.getState()).toMatchObject({ phase: 'terminal', result: { status: 'cancelled' } });
  const result = await done;
  expect(result).toMatchObject({
    status: 'cancelled',
    incomplete: true,
    trust: 'client_reported',
    logs: [{ text: 'partial' }],
  });
  expect(parseExecutionResult(result, makeRequest()).ok).toBe(true);
  expect(t.terminals()).toHaveLength(1);
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);

  const next = t.session.run(makeRequest('run-2'));
  await flush();
  t.call(1).result.resolve(makeResult('run-2'));
  expect((await next).status).toBe('accepted');
});

test('cancel during start never runs the code', async () => {
  const init = deferred<void>();
  const t = setup((runner) => runner.initialize.mockReturnValue(init.promise));
  const done = t.session.run(makeRequest());
  t.session.cancel();
  expect((await done).status).toBe('cancelled');
  init.resolve();
  await flush();
  expect(t.runners[0]!.run).not.toHaveBeenCalled();
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);
});

test('cancel without an active run does nothing', async () => {
  const t = setup();
  t.session.cancel();
  expect(t.states).toEqual([]);
  const done = t.session.run(makeRequest());
  await flush();
  t.call().result.resolve(makeResult());
  await done;
  t.session.cancel();
  expect(t.session.getState()).toMatchObject({ phase: 'idle', result: { status: 'accepted' } });
});

test('deadline ends the run with timeout', async () => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await vi.advanceTimersByTimeAsync(limits.totalMs - 1);
  expect(t.terminals()).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1);
  expect(await done).toMatchObject({
    status: 'timeout',
    incomplete: true,
    durationMs: limits.totalMs,
  });
  expect(t.call().context.signal.aborted).toBe(true);
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);
});

test('a slow start is an infrastructure error, not a timeout of the code', async () => {
  const t = setup((runner) => runner.initialize.mockReturnValue(new Promise(() => undefined)));
  const done = t.session.run(makeRequest());
  await vi.advanceTimersByTimeAsync(limits.initMs);
  expect(await done).toMatchObject({
    status: 'infrastructure_error',
    diagnostics: [{ code: 'runner_init_timeout' }],
  });
});

test('a slow start stays an infrastructure error when only the total limit applies', async () => {
  const runner = new FakeRunner();
  runner.initialize.mockReturnValue(new Promise(() => undefined));
  const registry = createRunnerRegistry([
    { profile, limits: { initMs: 9000, totalMs: 500 }, createRunner: () => runner },
  ]);
  const session = createRunSession({ registry, profile, onError: () => undefined });
  const done = session.run(makeRequest());
  await vi.advanceTimersByTimeAsync(500);
  expect((await done).status).toBe('infrastructure_error');
});

type Setup = ReturnType<typeof setup>;
const actions = {
  cancel: (t: Setup) => t.session.cancel(),
  deadline: () => vi.advanceTimersByTime(limits.totalMs),
  result: async (t: Setup) => {
    t.call().result.resolve(makeResult());
    await flush();
  },
  reject: async (t: Setup) => {
    t.call().result.reject(new Error('boom'));
    await flush();
  },
  dispose: (t: Setup) => void t.session.dispose(),
};
const winners = {
  cancel: 'cancelled',
  deadline: 'timeout',
  result: 'accepted',
  reject: 'infrastructure_error',
  dispose: 'cancelled',
} as const;
const names = Object.keys(actions) as (keyof typeof actions)[];
const races = names.flatMap((first) =>
  names.filter((second) => second !== first).map((second) => [first, second] as const),
);

test.each(races)('%s then %s gives one terminal result', async (first, second) => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await flush();
  await actions[first](t);
  await actions[second](t);
  expect((await done).status).toBe(winners[first]);
  expect(t.terminals()).toHaveLength(1);
  await flush();
  expect(t.session.getState().result!.status).toBe(winners[first]);
  // A late rejection is the expected answer to the abort, not an error.
  expect(t.onError).toHaveBeenCalledTimes(first === 'reject' ? 1 : 0);
});

test('cancel wins over a result sent in the same tick but not yet received', async () => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await flush();
  t.call().result.resolve(makeResult());
  t.session.cancel();
  expect((await done).status).toBe('cancelled');
  expect(t.terminals()).toHaveLength(1);
});

test('messages of a finished run change nothing, even during the next run', async () => {
  const t = setup();
  const first = t.session.run(makeRequest());
  await flush();
  t.session.cancel();
  await first;
  const second = t.session.run(makeRequest('run-2'));
  await flush();
  const before = t.session.getState();

  const stale = t.call(0);
  stale.context.onEvent(logEvent('late'));
  stale.context.onEvent(phaseEvent('running'));
  stale.context.onEvent(logEvent('late', 'run-2'));
  stale.result.resolve(makeResult('run-2'));
  t.call(1).context.onEvent(logEvent('wrong run', 'run-1'));
  await flush();
  expect(t.session.getState()).toBe(before);

  t.call(1).result.resolve(makeResult('run-2'));
  expect((await second).logs).toEqual([]);
});

test('ignores invalid events and phases that go back or repeat', async () => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await flush();
  const { onEvent } = t.call().context;
  onEvent(phaseEvent('running'));
  const before = t.session.getState();
  for (const event of [
    phaseEvent('running'),
    phaseEvent('compiling'),
    phaseEvent('preparing'),
    null,
    { type: 'phase', runId: 'run-1', phase: 'terminal' },
    { type: 'log', runId: 'run-1', log: { level: 'log', text: { html: '<b>' } } },
  ]) {
    onEvent(event as ExecutionEvent);
  }
  expect(t.session.getState()).toBe(before);
  t.call().result.resolve(makeResult());
  await done;
});

test.each([
  ['count', LIMITS.logs + 50, 'x', LIMITS.logs],
  ['size', 10, 'x'.repeat(Math.floor(LIMITS.logsBytes / 3.5)), 3],
] as const)('limits live logs by %s', async (_, sent, text, kept) => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await flush();
  for (let i = 0; i < sent; i += 1) t.call().context.onEvent(logEvent(text));
  t.call().context.onEvent(logEvent('after the limit'));
  expect(t.session.getState().logs).toHaveLength(kept);
  t.session.cancel();
  const result = await done;
  expect(result).toMatchObject({ truncated: true });
  expect(parseExecutionResult(result, makeRequest()).ok).toBe(true);
});

const secret = 'SECRET';
const boom = () => {
  throw new Error(secret);
};
const answer = (value: unknown) => (runner: FakeRunner) =>
  runner.run.mockResolvedValue(value as ExecutionResult);

test.each<[string, string, (runner: FakeRunner) => void]>([
  ['runner_create_failed', 'the factory throws', boom],
  ['runner_init_failed', 'start rejects', (r) => r.initialize.mockRejectedValue(new Error(secret))],
  ['runner_init_failed', 'start throws', (r) => r.initialize.mockImplementation(boom)],
  ['runner_failed', 'run rejects', (r) => r.run.mockRejectedValue(new Error(secret))],
  ['runner_failed', 'run throws', (r) => r.run.mockImplementation(boom)],
  ['invalid_result', 'the result is empty', answer(undefined)],
  ['invalid_result', 'the result is for another run', answer(makeResult('run-9'))],
  ['invalid_result', 'trust is faked', answer(makeResult('run-1', { trust: 'server_verified' }))],
  ['invalid_result', 'a required test is missing', answer(makeResult('run-1', { tests: [] }))],
  [
    'invalid_result',
    'it claims a cancel nobody asked for',
    answer(makeResult('run-1', { status: 'cancelled', incomplete: true })),
  ],
])('%s when %s, and the next run works', async (code, _, breakRunner) => {
  const t = setup((runner, index) => {
    if (index === 0) breakRunner(runner);
  });
  const result = await t.session.run(makeRequest());
  expect(result).toMatchObject({ status: 'infrastructure_error', diagnostics: [{ code }] });
  expect(JSON.stringify(result)).not.toContain(secret);
  expect(parseExecutionResult(result, makeRequest()).ok).toBe(true);
  expect(t.onError).toHaveBeenCalledTimes(1);

  const next = t.session.run(makeRequest('run-2'));
  await flush();
  t.call(1).result.resolve(makeResult('run-2'));
  expect((await next).status).toBe('accepted');
});

test('rejects a second run until cleanup is over', async () => {
  const cleanup = deferred<void>();
  const t = setup((runner) => runner.dispose.mockReturnValue(cleanup.promise));
  const busy = { code: 'run_in_progress' };
  const done = t.session.run(makeRequest());
  await expect(t.session.run(makeRequest('run-2'))).rejects.toMatchObject(busy);
  t.session.cancel();
  await flush();
  expect(t.session.getState().phase).toBe('terminal');
  await expect(t.session.run(makeRequest('run-2'))).rejects.toMatchObject(busy);
  cleanup.resolve();
  expect((await done).runId).toBe('run-1');
  expect(t.session.getState().phase).toBe('idle');
});

test('cleanup that hangs or fails is reported and does not block the next run', async () => {
  const t = setup((runner, index) => {
    if (index === 0) runner.dispose.mockReturnValue(new Promise(() => undefined));
    if (index === 1) runner.dispose.mockRejectedValue(new Error('cleanup'));
  });
  const first = t.session.run(makeRequest());
  t.session.cancel();
  await vi.advanceTimersByTimeAsync(CLEANUP_MS);
  await first;
  expect(t.onError).toHaveBeenCalledTimes(1);

  const second = t.session.run(makeRequest('run-2'));
  t.session.cancel();
  await second;
  expect(t.onError).toHaveBeenCalledTimes(2);

  const third = t.session.run(makeRequest('run-3'));
  await flush();
  t.call(2).result.resolve(makeResult('run-3'));
  expect((await third).status).toBe('accepted');
});

test('rejects invalid requests and other profiles without starting', async () => {
  const t = setup();
  await expect(t.session.run({ ...makeRequest(), files: [] })).rejects.toMatchObject({
    code: 'invalid_request',
    detail: { path: 'files' },
  });
  for (const patch of [{ executionProfileId: 'x' }, { executionProfileVersion: 2 }]) {
    const run = t.session.run({ ...makeRequest(), ...patch });
    await expect(run).rejects.toMatchObject({ code: 'profile_mismatch' });
  }
  expect(t.runners).toHaveLength(0);
  expect(t.states).toEqual([]);
});

test('an unsupported profile fails when the session is created', () => {
  const registry = createRunnerRegistry([]);
  const create = () => createRunSession({ registry, profile, onError: () => undefined });
  expect(create).toThrow(UnsupportedProfileError);
});

test('the run uses a snapshot of the request', async () => {
  const t = setup();
  const file = { path: 'solution.js', content: 'before' };
  const done = t.session.run({ ...makeRequest(), files: [file] });
  file.content = 'after';
  await flush();
  expect(t.call().request.files[0]!.content).toBe('before');
  expect(Object.isFrozen(t.call().request.files[0])).toBe(true);
  t.call().result.resolve(makeResult());
  await done;
});

test('dispose cancels the run, releases the runner once and is final', async () => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await flush();
  const disposed = t.session.dispose();
  expect(t.call().context.signal.aborted).toBe(true);
  expect(t.session.dispose()).toBe(disposed);
  await disposed;
  expect((await done).status).toBe('cancelled');
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);
  await expect(t.session.run(makeRequest())).rejects.toMatchObject({ code: 'session_disposed' });
});

test('dispose of an idle session releases the kept runner', async () => {
  const t = setup();
  const done = t.session.run(makeRequest());
  await flush();
  t.call().result.resolve(makeResult());
  await done;
  await t.session.dispose();
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);
});

test('a broken listener does not affect the run or other listeners', async () => {
  const t = setup();
  t.session.subscribe(boom);
  const after = vi.fn();
  t.session.subscribe(after);
  t.onError.mockImplementation(boom);
  const done = t.session.run(makeRequest());
  await flush();
  t.call().result.resolve(makeResult());
  expect((await done).status).toBe('accepted');
  expect(after).toHaveBeenCalledTimes(3);
});

test('an unsubscribed listener is not called', async () => {
  const t = setup();
  const listener = vi.fn();
  const keep = t.session.subscribe(listener);
  t.session.subscribe(listener)();
  const done = t.session.run(makeRequest());
  expect(listener).toHaveBeenCalledTimes(1);
  keep();
  t.session.cancel();
  await done;
  expect(listener).toHaveBeenCalledTimes(1);
});

test('a listener may cancel at the first change', async () => {
  const t = setup();
  t.session.subscribe(() => {
    if (t.session.getState().phase === 'preparing') t.session.cancel();
  });
  expect((await t.session.run(makeRequest())).status).toBe('cancelled');
  expect(t.runners).toHaveLength(0);
  expect(t.terminals()).toHaveLength(1);
});

test('a cancel while the runner is being created still releases it', async () => {
  const t: Setup = setup(() => t.session.cancel());
  expect((await t.session.run(makeRequest())).status).toBe('cancelled');
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);
  expect(t.runners[0]!.initialize).not.toHaveBeenCalled();
});

test('a listener may start the next run when the session becomes idle', async () => {
  const t = setup();
  let next: Promise<ExecutionResult> | undefined;
  t.session.subscribe(() => {
    if (t.session.getState().phase === 'idle') next ??= t.session.run(makeRequest('run-2'));
  });
  const done = t.session.run(makeRequest());
  await flush();
  t.call().result.resolve(makeResult());
  await done;
  await flush();
  t.call(0, 1).result.resolve(makeResult('run-2'));
  expect((await next)!.runId).toBe('run-2');
});

test('two sessions do not affect each other', async () => {
  const a = setup();
  const b = setup();
  const doneA = a.session.run(makeRequest());
  const doneB = b.session.run(makeRequest());
  await flush();
  a.session.cancel();
  await a.session.dispose();
  b.call().result.resolve(makeResult());
  expect((await doneA).status).toBe('cancelled');
  expect((await doneB).status).toBe('accepted');
});
