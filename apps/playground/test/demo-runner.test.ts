import { createRunnerRegistry, createRunSession, type ExecutionRequest } from '@challenge-engine/core';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createDemoRunner, demoLimits, demoProfile, scenarios } from '../src/demo-runner';

const expected: Record<string, string> = {
  accepted: 'accepted',
  wrong_answer: 'wrong_answer',
  compile_error: 'compile_error',
  runtime_error: 'runtime_error',
  timeout: 'timeout',
  crash: 'infrastructure_error',
  many_logs: 'accepted',
  unknown: 'wrong_answer',
  constructor: 'wrong_answer',
};

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

function start(scenario: string) {
  const onError = vi.fn();
  const session = createRunSession({
    registry: createRunnerRegistry([
      { profile: demoProfile, limits: demoLimits, createRunner: createDemoRunner },
    ]),
    profile: demoProfile,
    onError,
  });
  const request: ExecutionRequest = {
    protocolVersion: 1,
    runId: 'run-1',
    challengeId: 'c',
    revision: 1,
    executionProfileId: demoProfile.id,
    executionProfileVersion: demoProfile.version,
    files: [{ path: 'solution.js', content: `// demo: ${scenario}` }],
    tests: { id: 'b', files: [], requiredTestIds: ['t1', 't2'] },
  };
  return { session, onError, done: session.run(request) };
}

test('every scenario is checked', () => {
  expect(Object.keys(expected)).toEqual(expect.arrayContaining(Object.keys(scenarios)));
});

test.each(Object.entries(expected))('%s gives %s every time', async (scenario, status) => {
  const runs = [start(scenario), start(scenario)];
  await vi.advanceTimersByTimeAsync(demoLimits.totalMs);
  const results = await Promise.all(runs.map((run) => run.done));
  expect(results[0]).toEqual(results[1]);
  expect(results[0]!.status).toBe(status);
  expect(runs[0]!.onError).toHaveBeenCalledTimes(scenario === 'crash' ? 1 : 0);
});

test('extra logs are cut and marked', async () => {
  const { done } = start('many_logs');
  await vi.advanceTimersByTimeAsync(demoLimits.totalMs);
  const result = await done;
  expect(result.truncated).toBe(true);
  expect(result.logs).toHaveLength(200);
});

test.each(Object.keys(scenarios))('%s can be cancelled', async (scenario) => {
  const { session, done } = start(scenario);
  await vi.advanceTimersByTimeAsync(100);
  session.cancel();
  expect((await done).status).toBe('cancelled');
});
