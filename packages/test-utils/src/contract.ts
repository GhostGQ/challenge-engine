import {
  createRunnerRegistry,
  createRunSession,
  parseExecutionEvent,
  parseExecutionResult,
  type ChallengeRunner,
  type ExecutionProfileRef,
  type ExecutionRequest,
  type ExecutionResult,
  type PublicTestBundle,
  type RunLimits,
  type RunnerFactory,
  type RunSession,
  type SourceFile,
} from '@challenge-engine/core';
import { describe, test } from 'vitest';

export interface RunnerContractOptions {
  readonly profile: ExecutionProfileRef;
  readonly createRunner: RunnerFactory;
  readonly limits: RunLimits;
  readonly tests: PublicTestBundle;
  readonly fixtures: {
    readonly accepted: readonly SourceFile[];
    readonly wrongAnswer: readonly SourceFile[];
    readonly runtimeError: readonly SourceFile[];
    readonly hang: readonly SourceFile[];
    readonly compileError?: readonly SourceFile[];
    readonly asyncRejection?: readonly SourceFile[];
  };
}

export interface RunnerContractCase {
  readonly name: string;
  /** Set when the case needs an optional fixture. */
  readonly needs?: 'compileError' | 'asyncRejection';
  /** Throws on violation. */
  readonly run: (options: RunnerContractOptions) => Promise<void>;
}

const SETTLE_MS = 5000;
const QUIET_MS = 200;
const TEST_TIMEOUT_MS = 60_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Time to let a run start before the case aborts or cancels it. */
const startedMs = (o: RunnerContractOptions) => Math.min(500, o.limits.totalMs / 4);

function check(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(`Runner contract violated: ${message}`);
}

function makeRequest(
  o: RunnerContractOptions,
  files: readonly SourceFile[],
  runId = 'run-1',
  tests = o.tests,
): ExecutionRequest {
  return {
    protocolVersion: 1,
    runId,
    challengeId: 'contract',
    revision: 1,
    executionProfileId: o.profile.id,
    executionProfileVersion: o.profile.version,
    files,
    tests,
  };
}

/** Waits for a promise to resolve or reject, fails if it does neither in time. */
async function settles(work: Promise<unknown>, what: string): Promise<void> {
  let timer: number | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Runner contract violated: ${what}`)), SETTLE_MS);
  });
  try {
    await Promise.race([work.then(() => undefined, () => undefined), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Gives a runner a fresh instance and always disposes it. */
async function withRunner(
  o: RunnerContractOptions,
  body: (runner: ChallengeRunner) => Promise<void>,
): Promise<void> {
  const runner = o.createRunner();
  try {
    await body(runner);
  } finally {
    await settles(runner.dispose(), 'cleanup dispose did not settle');
  }
}

async function withSessions(
  o: RunnerContractOptions,
  count: number,
  body: (sessions: RunSession[]) => Promise<void>,
): Promise<void> {
  const registry = createRunnerRegistry([
    { profile: o.profile, limits: o.limits, createRunner: o.createRunner },
  ]);
  const sessions = Array.from({ length: count }, () =>
    createRunSession({ registry, profile: o.profile, onError: () => undefined }),
  );
  try {
    await body(sessions);
  } finally {
    await Promise.all(sessions.map((session) => settles(session.dispose(), 'cleanup dispose did not settle')));
  }
}

/** Starts a run on the runner and records everything it reports. */
function start(
  runner: ChallengeRunner,
  request: ExecutionRequest,
  controller = new AbortController(),
) {
  const events: unknown[] = [];
  const done = runner.run(request, {
    signal: controller.signal,
    onEvent: (event) => events.push(event),
  });
  // A case may await something else first, so a rejection must not look unhandled.
  done.catch(() => undefined);
  return { events, done, controller };
}

function checkEvents(events: readonly unknown[], runId: string): void {
  for (const event of events) {
    check(parseExecutionEvent(event, runId).ok, 'an event is invalid or has another runId');
  }
}

async function expectStatus(
  o: RunnerContractOptions,
  files: readonly SourceFile[],
  status: ExecutionResult['status'],
): Promise<void> {
  await withRunner(o, async (runner) => {
    await runner.initialize();
    const request = makeRequest(o, files);
    const run = start(runner, request);
    const result = await run.done;
    const parsed = parseExecutionResult(result, request);
    check(parsed.ok, 'the result does not pass parseExecutionResult');
    check(parsed.value.status === status, `expected ${status}, got ${parsed.value.status}`);
  });
}

const statusCase = (
  name: string,
  fixture: keyof RunnerContractOptions['fixtures'],
  status: ExecutionResult['status'],
): RunnerContractCase => ({
  name,
  ...(fixture === 'compileError' || fixture === 'asyncRejection' ? { needs: fixture } : {}),
  run: (o) => expectStatus(o, o.fixtures[fixture] ?? [], status),
});

export const runnerContractCases: readonly RunnerContractCase[] = [
  statusCase('accepted code gives accepted', 'accepted', 'accepted'),
  statusCase('wrong answer gives wrong_answer', 'wrongAnswer', 'wrong_answer'),
  statusCase('runtime error gives runtime_error', 'runtimeError', 'runtime_error'),
  statusCase('compile error gives compile_error', 'compileError', 'compile_error'),
  statusCase('async rejection gives runtime_error', 'asyncRejection', 'runtime_error'),
  {
    name: 'every event is valid for its run',
    run: (o) =>
      withRunner(o, async (runner) => {
        await runner.initialize();
        const run = start(runner, makeRequest(o, o.fixtures.accepted, 'run-events'));
        await run.done;
        checkEvents(run.events, 'run-events');
      }),
  },
  {
    name: 'no events after settle, abort or dispose',
    run: async (o) => {
      const quiet = async (events: unknown[], before: number, what: string) => {
        await sleep(QUIET_MS);
        check(events.length === before, `an event arrived after ${what}`);
      };
      await withRunner(o, async (runner) => {
        await runner.initialize();
        const run = start(runner, makeRequest(o, o.fixtures.accepted));
        await run.done;
        await quiet(run.events, run.events.length, 'the run settled');
      });
      await withRunner(o, async (runner) => {
        await runner.initialize();
        const run = start(runner, makeRequest(o, o.fixtures.hang));
        await sleep(startedMs(o));
        run.controller.abort();
        const before = run.events.length;
        await settles(run.done, 'the run did not settle after abort');
        await quiet(run.events, before, 'abort');
      });
      await withRunner(o, async (runner) => {
        await runner.initialize();
        const run = start(runner, makeRequest(o, o.fixtures.hang));
        await sleep(startedMs(o));
        await settles(runner.dispose(), 'dispose did not settle');
        const before = run.events.length;
        await settles(run.done, 'the run did not settle after dispose');
        await quiet(run.events, before, 'dispose');
      });
    },
  },
  {
    name: 'the run settles after abort',
    run: (o) =>
      withRunner(o, async (runner) => {
        await runner.initialize();
        const run = start(runner, makeRequest(o, o.fixtures.hang));
        await sleep(startedMs(o));
        run.controller.abort();
        await settles(run.done, 'the run did not settle after abort');
      }),
  },
  {
    name: 'the run settles with an already aborted signal',
    run: (o) =>
      withRunner(o, async (runner) => {
        await runner.initialize();
        const controller = new AbortController();
        controller.abort();
        const run = start(runner, makeRequest(o, o.fixtures.hang), controller);
        await settles(run.done, 'the run did not settle with an aborted signal');
      }),
  },
  {
    name: 'hang gives timeout through a session',
    run: (o) =>
      withSessions(o, 1, async ([session]) => {
        const result = await session!.run(makeRequest(o, o.fixtures.hang));
        check(result.status === 'timeout', `expected timeout, got ${result.status}`);
        check(result.incomplete, 'a timeout must be incomplete');
        check(result.durationMs <= o.limits.totalMs + 1000, 'the timeout came too late');
      }),
  },
  {
    name: 'cancel gives one cancelled terminal state',
    run: (o) =>
      withSessions(o, 1, async ([session]) => {
        let terminals = 0;
        session!.subscribe(() => {
          if (session!.getState().phase === 'terminal') terminals++;
        });
        const done = session!.run(makeRequest(o, o.fixtures.hang));
        await sleep(startedMs(o));
        session!.cancel();
        session!.cancel();
        const result = await done;
        session!.cancel();
        await sleep(QUIET_MS);
        check(result.status === 'cancelled', `expected cancelled, got ${result.status}`);
        check(terminals === 1, `expected one terminal state, got ${terminals}`);
      }),
  },
  {
    name: 'accepted works again after wrong answer, runtime error, timeout and cancel',
    run: (o) =>
      withSessions(o, 1, async ([session]) => {
        const failures: [string, readonly SourceFile[], boolean][] = [
          ['wrong_answer', o.fixtures.wrongAnswer, false],
          ['runtime_error', o.fixtures.runtimeError, false],
          ['timeout', o.fixtures.hang, false],
          ['cancelled', o.fixtures.hang, true],
        ];
        for (const [status, files, cancel] of failures) {
          const failed = session!.run(makeRequest(o, files, `run-${status}`));
          if (cancel) {
            await sleep(startedMs(o));
            session!.cancel();
          }
          const first = await failed;
          check(first.status === status, `expected ${status}, got ${first.status}`);
          const next = await session!.run(makeRequest(o, o.fixtures.accepted, `retry-${status}`));
          check(next.status === 'accepted', `after ${status} the next run gave ${next.status}`);
        }
      }),
  },
  {
    name: 'two runs in a row do not mix state',
    run: (o) =>
      withRunner(o, async (runner) => {
        await runner.initialize();
        const outcomes = [];
        for (const runId of ['run-a', 'run-b']) {
          const request = makeRequest(o, o.fixtures.accepted, runId, { ...o.tests, id: runId });
          const run = start(runner, request);
          const result = parseExecutionResult(await run.done, request);
          check(result.ok, 'the result does not pass parseExecutionResult');
          checkEvents(run.events, runId);
          outcomes.push({ logs: result.value.logs, tests: result.value.tests, events: run.events.length });
        }
        check(
          JSON.stringify(outcomes[0]) === JSON.stringify(outcomes[1]),
          'the second run differs from the first one',
        );
      }),
  },
  {
    name: 'cancelling one session does not affect another',
    run: (o) =>
      withSessions(o, 2, async ([a, b]) => {
        const first = a!.run(makeRequest(o, o.fixtures.hang, 'run-a'));
        const second = b!.run(makeRequest(o, o.fixtures.hang, 'run-b'));
        await sleep(startedMs(o));
        a!.cancel();
        check((await first).status === 'cancelled', 'the cancelled session did not end cancelled');
        await sleep(50);
        check(b!.getState().phase !== 'terminal' && b!.getState().phase !== 'idle', 'the other session ended after the cancel');
        const result = await second;
        check(result.status === 'timeout', `expected timeout, got ${result.status}`);
        const next = await b!.run(makeRequest(o, o.fixtures.accepted, 'run-c'));
        check(next.status === 'accepted', `the other session then gave ${next.status}`);
      }),
  },
  {
    name: 'dispose is safe twice and before initialize',
    run: async (o) => {
      const runner = o.createRunner();
      await runner.dispose();
      await runner.dispose();
      await withRunner(o, async (second) => {
        await second.initialize();
        await second.dispose();
        await second.dispose();
      });
    },
  },
  {
    name: 'dispose settles a hanging run',
    run: (o) =>
      withRunner(o, async (runner) => {
        await runner.initialize();
        const run = start(runner, makeRequest(o, o.fixtures.hang));
        await sleep(startedMs(o));
        await runner.dispose();
        await settles(run.done, 'the run did not settle after dispose');
      }),
  },
];

/** Registers the cases as vitest tests. A case without its fixture is shown as skipped. */
export function describeRunnerContract(name: string, options: RunnerContractOptions): void {
  describe.concurrent(name, () => {
    for (const { name: caseName, needs, run } of runnerContractCases) {
      const register = needs && !options.fixtures[needs] ? test.skip : test;
      register(caseName, () => run(options), TEST_TIMEOUT_MS);
    }
  });
}
