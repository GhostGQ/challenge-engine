import {
  createChallengeController,
  createRunnerRegistry,
  RunRejectedError,
  UnsupportedProfileError,
  type ChallengeControllerOptions,
  type ChallengeDefinition,
  type ChallengeRunner,
  type ExecutionRequest,
  type ExecutionResult,
  type RunContext,
} from '@challenge-engine/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const profile = { id: 'js-function-v1', version: 1 };
const limits = { initMs: 1000, totalMs: 3000 };

const challenge: ChallengeDefinition = {
  id: 'c',
  revision: 1,
  profile,
  starterFiles: [
    { path: 'solution.js', content: 'start' },
    { path: 'other.js', content: 'other' },
    { path: 'readonly.js', content: 'ro' },
  ],
  editablePaths: ['solution.js', 'other.js'],
  tests: { id: 'b', files: [], requiredTestIds: ['t1'] },
};

function makeResult(request: ExecutionRequest, patch: Partial<ExecutionResult> = {}): ExecutionResult {
  return {
    protocolVersion: 1,
    runId: request.runId,
    challengeId: request.challengeId,
    revision: request.revision,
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
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
}

class FakeRunner implements ChallengeRunner {
  calls: { request: ExecutionRequest; context: RunContext; result: ReturnType<typeof deferred<ExecutionResult>> }[] = [];
  initialize = vi.fn(() => Promise.resolve());
  dispose = vi.fn(() => Promise.resolve());
  run = vi.fn((request: ExecutionRequest, context: RunContext) => {
    const result = deferred<ExecutionResult>();
    this.calls.push({ request, context, result });
    return result.promise;
  });
}

function setup(
  patch: Partial<ChallengeControllerOptions> = {},
  definition = challenge,
  prepare: (runner: FakeRunner) => void = () => undefined,
) {
  const runners: FakeRunner[] = [];
  const onError = vi.fn<(error: unknown) => void>();
  const onResult = vi.fn<(result: ExecutionResult) => void>();
  const onFilesChange = vi.fn();
  const registry = createRunnerRegistry([
    { profile, limits, createRunner: () => {
        const runner = new FakeRunner();
        prepare(runner);
        runners.push(runner);
        return runner;
      },
    },
  ]);
  const controller = createChallengeController({
    challenge: definition,
    registry,
    onError,
    onResult,
    onFilesChange,
    ...patch,
  });
  return { controller, runners, onError, onResult, onFilesChange, registry };
}

const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

test('creation validates the definition and allocates nothing', () => {
  const t = setup();
  expect(t.runners).toHaveLength(0);
  const state = t.controller.getState();
  expect(state).toMatchObject({ activePath: 'solution.js', phase: 'idle', runId: null, result: null, startError: null });
  expect(Object.isFrozen(state)).toBe(true);
  expect(() => setup({}, { ...challenge, profile: { id: 'x', version: 1 } })).toThrow(UnsupportedProfileError);
  for (const editablePaths of [[], ['solution.js', 'solution.js'], ['missing.js']]) {
    expect(() => setup({}, { ...challenge, editablePaths })).toThrow();
  }
});

test('later changes to the definition have no effect', () => {
  const definition = {
    ...challenge,
    starterFiles: challenge.starterFiles.map((file) => ({ ...file })),
    editablePaths: [...challenge.editablePaths],
  };
  const t = setup({}, definition);
  definition.starterFiles[0]!.content = 'changed';
  definition.editablePaths.length = 0;
  t.controller.updateFile('other.js', 'x');
  t.controller.reset();
  expect(t.controller.getState().files[0]!.content).toBe('start');
});

test('initialFiles apply to editable paths only, the rest goes to onError', () => {
  const t = setup({
    initialFiles: [
      { path: 'solution.js', content: 'draft' },
      { path: 'readonly.js', content: 'hacked' },
      { path: 'gone.js', content: 'old' },
    ],
  });
  expect(t.controller.getState().files.map((file) => file.content)).toEqual(['draft', 'other', 'ro']);
  expect(t.onError).toHaveBeenCalledTimes(2);
});

test('file and active path rules', () => {
  const t = setup();
  const listener = vi.fn();
  t.controller.subscribe(listener);
  expect(() => t.controller.updateFile('readonly.js', 'x')).toThrow();
  expect(() => t.controller.updateFile('nope.js', 'x')).toThrow();
  expect(() => t.controller.setActivePath('nope.js')).toThrow();
  t.controller.updateFile('solution.js', 'start');
  expect(listener).not.toHaveBeenCalled();
  expect(t.onFilesChange).not.toHaveBeenCalled();

  const before = t.controller.getState();
  t.controller.updateFile('solution.js', 'new');
  expect(t.controller.getState()).not.toBe(before);
  expect(before.files[0]!.content).toBe('start');
  expect(t.onFilesChange).toHaveBeenCalledWith(t.controller.getState().files);
  t.controller.setActivePath('readonly.js');
  expect(t.controller.getState().activePath).toBe('readonly.js');
  const calls = listener.mock.calls.length;
  t.controller.setActivePath('readonly.js');
  expect(listener).toHaveBeenCalledTimes(calls);
  t.controller.reset();
  expect(t.controller.getState().files[0]!.content).toBe('start');
  expect(t.onFilesChange).toHaveBeenCalledTimes(2);
  t.controller.reset();
  expect(t.onFilesChange).toHaveBeenCalledTimes(2);
});

test('the run uses a snapshot of the files and a random id', async () => {
  const t = setup();
  const done = t.controller.run();
  await flush();
  t.controller.updateFile('solution.js', 'edited');
  t.controller.reset();
  const { request } = t.runners[0]!.calls[0]!;
  expect(request.files).toEqual(challenge.starterFiles);
  expect(request.runId).toMatch(/^[0-9a-f]{32}$/);
  expect(t.controller.getState().phase).toBe('preparing');
  t.runners[0]!.calls[0]!.result.resolve(makeResult(request));
  expect(await done).toMatchObject({ status: 'accepted' });
  expect(t.controller.getState()).toMatchObject({ phase: 'idle', runId: request.runId });
  t.controller.reset();
  expect(t.controller.getState().result?.status).toBe('accepted');
  expect(t.onResult).toHaveBeenCalledTimes(1);
});

test('run does not start: invalid request sets startError, others return null', async () => {
  const t = setup();
  t.controller.updateFile('solution.js', 'x'.repeat(101 * 1024));
  expect(await t.controller.run()).toBeNull();
  const error = t.controller.getState().startError;
  expect(error).toBeInstanceOf(RunRejectedError);
  expect(error?.code).toBe('invalid_request');
  t.controller.updateFile('solution.js', 'ok');
  expect(t.controller.getState().startError).toBeNull();

  t.controller.updateFile('solution.js', 'x'.repeat(101 * 1024));
  await t.controller.run();
  t.controller.reset();
  expect(t.controller.getState().startError).toBeNull();

  void t.controller.run();
  await flush();
  const states = t.controller.getState();
  expect(await t.controller.run()).toBeNull();
  expect(t.controller.getState()).toBe(states);
  t.controller.cancel();
  await flush();
  expect(t.onResult).toHaveBeenCalledTimes(1);
});

test('onResult fires once for accepted, cancelled, timeout and failure', async () => {
  const t = setup();
  const finish = async (act: (runner: FakeRunner) => void) => {
    const done = t.controller.run();
    await flush();
    act(t.runners[0]!);
    await vi.advanceTimersByTimeAsync(3000);
    return done;
  };
  await finish((r) => r.calls.at(-1)!.result.resolve(makeResult(r.calls.at(-1)!.request)));
  await finish(() => t.controller.cancel());
  await finish(() => undefined);
  expect(t.onResult.mock.calls.map(([r]) => r.status)).toEqual(['accepted', 'cancelled', 'timeout']);

  const failing = setup();
  failing.runners.length = 0;
  const done = failing.controller.run();
  await flush();
  failing.runners[0]!.calls[0]!.result.resolve({ bad: true } as never);
  await done;
  expect(failing.onResult.mock.calls.map(([r]) => r.status)).toEqual(['infrastructure_error']);
  expect(failing.onError).toHaveBeenCalled();
});

test('callback errors, sync and async, go to onError and do not affect the run', async () => {
  const boom = new Error('boom');
  const t = setup({
    onResult: () => {
      throw boom;
    },
    onFilesChange: () => Promise.reject(boom),
  });
  const bad = vi.fn(() => {
    throw boom;
  });
  const good = vi.fn();
  t.controller.subscribe(bad);
  t.controller.subscribe(good);
  t.controller.updateFile('solution.js', 'x');
  await flush();
  expect(t.onError).toHaveBeenCalledWith(boom);
  const done = t.controller.run();
  await flush();
  const call = t.runners[0]!.calls[0]!;
  call.result.resolve(makeResult(call.request));
  expect(await done).toMatchObject({ status: 'accepted' });
  expect(good).toHaveBeenCalled();
  expect(t.onError.mock.calls.filter(([e]) => e === boom).length).toBeGreaterThanOrEqual(4);
});

test.each(['preparing', 'running'] as const)('suspend while %s cancels and disposes the runner', async (stage) => {
  const t = setup({}, challenge, (runner) => {
    if (stage === 'preparing') runner.initialize.mockReturnValue(new Promise(() => undefined));
  });
  const done = t.controller.run();
  await flush();
  expect(t.runners[0]!.run).toHaveBeenCalledTimes(stage === 'running' ? 1 : 0);
  expect(t.controller.getState().phase).toBe('preparing');
  await t.controller.suspend();
  expect(await done).toMatchObject({ status: 'cancelled' });
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);
  expect(t.onResult).toHaveBeenCalledTimes(1);
  expect(t.controller.getState().phase).toBe('idle');
});

test('suspend during cleanup: onResult already fired once, phase becomes idle after cleanup', async () => {
  const t = setup();
  const slow = deferred<void>();
  const done = t.controller.run();
  await flush();
  t.runners[0]!.dispose.mockReturnValue(slow.promise);
  t.controller.cancel();
  await flush();
  // The result is out, the runner is still being released.
  expect(t.controller.getState().phase).toBe('terminal');
  expect(t.onResult).toHaveBeenCalledTimes(1);
  const cleanup = t.controller.suspend();
  await flush();
  expect(t.controller.getState().phase).toBe('terminal');
  slow.resolve();
  await cleanup;
  await done;
  expect(t.controller.getState().phase).toBe('idle');
  expect(t.onResult).toHaveBeenCalledTimes(1);
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);
});

test('suspend keeps files and result, run returns null, resume allows a new session', async () => {
  const t = setup();
  t.controller.updateFile('solution.js', 'mine');
  const done = t.controller.run();
  await flush();
  const first = t.runners[0]!.calls[0]!;
  first.result.resolve(makeResult(first.request));
  await done;
  const result = t.controller.getState().result;

  const cleanup = t.controller.suspend();
  expect(t.controller.suspend()).toBe(cleanup);
  await cleanup;
  expect(await t.controller.run()).toBeNull();
  expect(t.controller.getState().files[0]!.content).toBe('mine');
  expect(t.controller.getState().result).toBe(result);

  t.controller.resume();
  const again = t.controller.run();
  await flush();
  expect(t.runners).toHaveLength(2);
  const second = t.runners[1]!.calls[0]!;
  second.result.resolve(makeResult(second.request));
  expect(await again).toMatchObject({ status: 'accepted' });
  expect(t.onResult).toHaveBeenCalledTimes(2);
});

test('resume during old cleanup: run is null until the old session is idle, old updates are ignored', async () => {
  const t = setup();
  const slow = deferred<void>();
  const done = t.controller.run();
  await flush();
  t.runners[0]!.dispose.mockReturnValue(slow.promise);
  void t.controller.suspend();
  t.controller.resume();
  await flush();
  expect(t.controller.getState().phase).toBe('terminal');
  expect(await t.controller.run()).toBeNull();
  slow.resolve();
  await done;
  expect(t.controller.getState().phase).toBe('idle');

  const next = t.controller.run();
  await flush();
  const state = t.controller.getState();
  expect(state.phase).toBe('preparing');
  await flush();
  expect(t.controller.getState()).toBe(state);
  t.controller.cancel();
  await next;
  expect(t.runners).toHaveLength(2);
});

test('dispose is final', async () => {
  const t = setup();
  const listener = vi.fn();
  t.controller.subscribe(listener);
  const done = t.controller.run();
  await flush();
  await t.controller.dispose();
  await done;
  expect(t.onResult.mock.calls.map(([r]) => r.status)).toEqual(['cancelled']);
  expect(t.runners[0]!.dispose).toHaveBeenCalledTimes(1);
  const calls = listener.mock.calls.length;
  t.controller.resume();
  expect(await t.controller.run()).toBeNull();
  t.controller.updateFile('solution.js', 'late');
  expect(listener).toHaveBeenCalledTimes(calls);
  expect(t.runners).toHaveLength(1);
});

test('two controllers are independent', async () => {
  const a = setup();
  const b = setup();
  const done = a.controller.run();
  await flush();
  a.controller.updateFile('solution.js', 'a');
  expect(b.controller.getState().phase).toBe('idle');
  expect(b.controller.getState().files[0]!.content).toBe('start');
  expect(b.runners).toHaveLength(0);
  a.controller.cancel();
  await done;
  expect(b.onResult).not.toHaveBeenCalled();
});

test('onResult fires at terminal, while cleanup is still pending', async () => {
  const t = setup();
  const done = t.controller.run();
  await flush();
  t.runners[0]!.dispose.mockReturnValue(deferred<void>().promise);
  t.controller.cancel();
  await flush();
  expect(t.controller.getState().phase).toBe('terminal');
  expect(t.onResult).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(5000);
  await done;
  expect(t.onResult).toHaveBeenCalledTimes(1);
});

test('reset clears startError even when the files already equal the starter', async () => {
  const big = { ...challenge, starterFiles: [{ path: 'solution.js', content: 'x'.repeat(101 * 1024) }, ...challenge.starterFiles.slice(1)] };
  const t = setup({}, big);
  expect(await t.controller.run()).toBeNull();
  expect(t.controller.getState().startError).not.toBeNull();
  t.controller.reset();
  expect(t.controller.getState().startError).toBeNull();
  expect(t.onFilesChange).not.toHaveBeenCalled();
});

test('the test bundle is copied: later changes by the host do not reach the request', async () => {
  const requiredTestIds = ['t1'];
  const t = setup({}, { ...challenge, tests: { id: 'b', files: [], requiredTestIds } });
  requiredTestIds.push('t2');
  const done = t.controller.run();
  await flush();
  expect(t.runners[0]!.calls[0]!.request.tests.requiredTestIds).toEqual(['t1']);
  t.controller.cancel();
  await done;
});

test('optional test IDs are copied into the request, and left out when absent', async () => {
  const optionalTestIds = ['o1'];
  const t = setup({}, { ...challenge, tests: { id: 'b', files: [], requiredTestIds: ['t1'], optionalTestIds } });
  optionalTestIds.push('o2');
  const done = t.controller.run();
  await flush();
  expect(t.runners[0]!.calls[0]!.request.tests.optionalTestIds).toEqual(['o1']);
  t.controller.cancel();
  await done;
  const plain = setup();
  const second = plain.controller.run();
  await flush();
  expect(plain.runners[0]!.calls[0]!.request.tests).not.toHaveProperty('optionalTestIds');
  plain.controller.cancel();
  await second;
});
