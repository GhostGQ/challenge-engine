import type {
  ChallengeRunner,
  ConsoleLog,
  ExecutionRequest,
  ExecutionResult,
  RunContext,
  RunnerFactory,
} from '@challenge-engine/core';
import { runnerContractCases, type RunnerContractOptions } from '@challenge-engine/test-utils';
import { describe, expect, test } from 'vitest';

type Flaw =
  | 'wrong-status'
  | 'invalid-result'
  | 'foreign-event'
  | 'late-event'
  | 'event-after-abort'
  | 'event-after-dispose'
  | 'ignore-abort'
  | 'hang-on-aborted'
  | 'hang-finishes'
  | 'poisoned'
  | 'shared-logs'
  | 'shared-abort'
  | 'ignore-dispose'
  | 'throw-on-second-dispose';

const WORK_MS = 400;
const fixture = (name: string) => [{ path: 'solution.js', content: `fixture:${name}` }];
const profile = { id: 'fake', version: 1 };

function sleep(ms: number, aborts: { signal: AbortSignal }[]) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    for (const { signal } of aborts) {
      const stop = () => {
        clearTimeout(timer);
        reject(new Error('aborted'));
      };
      if (signal.aborted) stop();
      else signal.addEventListener('abort', stop, { once: true });
    }
  });
}

/** A quick fake runner. The flaw, if any, breaks exactly one rule of the contract. */
function makeFactory(flaw?: Flaw): RunnerFactory {
  const sharedAbort = new AbortController();
  const sharedLogs: ConsoleLog[] = [];
  return (): ChallengeRunner => {
    const own = new AbortController();
    let poisoned = false;
    let disposals = 0;
    return {
      initialize: () => Promise.resolve(),
      dispose() {
        disposals++;
        if (flaw === 'throw-on-second-dispose' && disposals > 1) return Promise.reject(new Error('twice'));
        if (flaw !== 'ignore-dispose') own.abort();
        // Slow dispose: the aborted run rejects while this is still pending.
        return new Promise<void>((resolve) => setTimeout(resolve, 20));
      },
      async run(request: ExecutionRequest, { signal, onEvent }: RunContext) {
        const kind = /fixture:(\w+)/.exec(request.files[0]!.content)?.[1];
        const { runId } = request;
        if (flaw === 'hang-on-aborted' && signal.aborted) return new Promise<never>(() => undefined);
        const aborts = [{ signal }, own, ...(flaw === 'shared-abort' ? [sharedAbort] : [])];
        if (flaw === 'shared-abort') {
          signal.addEventListener('abort', () => sharedAbort.abort(), { once: true });
        }
        const late = () =>
          setTimeout(() => onEvent({ type: 'log', runId, log: { level: 'log', text: 'late' } }), 30);
        if (flaw === 'event-after-abort') signal.addEventListener('abort', late, { once: true });
        if (flaw === 'event-after-dispose') own.signal.addEventListener('abort', late, { once: true });
        onEvent({ type: 'phase', runId: flaw === 'foreign-event' ? 'other' : runId, phase: 'running' });
        if (kind === 'hang' && flaw !== 'hang-finishes') {
          if (flaw === 'ignore-abort') return new Promise<never>(() => undefined);
          await sleep(10 * 60_000, aborts);
        }
        if (flaw !== 'hang-finishes' || kind !== 'hang') await sleep(WORK_MS, aborts);

        const text = 'log';
        const logs: ConsoleLog[] = flaw === 'shared-logs' ? sharedLogs : [];
        logs.push({ level: 'log', text });
        onEvent({ type: 'log', runId, log: { level: 'log', text } });
        if (flaw === 'late-event') setTimeout(() => onEvent({ type: 'log', runId, log: { level: 'log', text } }), 50);

        const failed = kind !== 'accepted' && kind !== 'hang';
        const status: ExecutionResult['status'] =
          flaw === 'wrong-status' && kind === 'wrong' ? 'accepted'
          : flaw === 'poisoned' && poisoned ? 'wrong_answer'
          : kind === 'wrong' ? 'wrong_answer'
          : kind === 'compile' ? 'compile_error'
          : kind === 'runtime' || kind === 'rejection' ? 'runtime_error'
          : 'accepted';
        if (failed) poisoned = true;
        const result: ExecutionResult = {
          protocolVersion: 1,
          runId,
          challengeId: request.challengeId,
          revision: request.revision,
          executionProfileId: request.executionProfileId,
          executionProfileVersion: request.executionProfileVersion,
          status,
          trust: 'client_reported',
          durationMs: WORK_MS,
          tests: request.tests.requiredTestIds.map((testId) => ({
            testId,
            title: testId,
            phase: 'runtime',
            status: status === 'accepted' ? 'passed' : 'failed',
          })),
          diagnostics: [],
          logs: [...logs],
          truncated: false,
          incomplete: status !== 'accepted' && status !== 'wrong_answer',
        };
        if (flaw === 'invalid-result' && kind === 'accepted') return { ...result, trust: 'oops' } as never;
        return result;
      },
    };
  };
}

function options(flaw?: Flaw): RunnerContractOptions {
  return {
    profile,
    createRunner: makeFactory(flaw),
    limits: { initMs: 500, totalMs: 1000 },
    tests: { id: 'b', files: [], requiredTestIds: ['t1'] },
    fixtures: {
      accepted: fixture('accepted'),
      wrongAnswer: fixture('wrong'),
      runtimeError: fixture('runtime'),
      hang: fixture('hang'),
      compileError: fixture('compile'),
      asyncRejection: fixture('rejection'),
    },
  };
}

const byName = (part: string) => runnerContractCases.find((item) => item.name.includes(part))!;
const OVER = 30_000;

describe('contract cases', () => {
  test.concurrent.each(runnerContractCases.map((item) => item.name))('a good runner passes: %s', async (name) => {
    await byName(name).run(options());
  }, OVER);

  const broken: [string, Flaw, string, string][] = [
    ['1 wrong status', 'wrong-status', 'wrong answer gives', 'expected wrong_answer, got accepted'],
    ['1 invalid result', 'invalid-result', 'accepted code gives', 'does not pass parseExecutionResult'],
    ['2 event with a foreign runId', 'foreign-event', 'every event is valid', 'has another runId'],
    ['3 event after settle', 'late-event', 'no events after', 'an event arrived after the run settled'],
    ['3 event after abort', 'event-after-abort', 'no events after', 'an event arrived after abort'],
    ['3 event after dispose', 'event-after-dispose', 'no events after', 'an event arrived after dispose'],
    ['4 ignores abort', 'ignore-abort', 'settles after abort', 'did not settle after abort'],
    ['5 hangs on an aborted signal', 'hang-on-aborted', 'already aborted', 'did not settle with an aborted signal'],
    ['6 hang does not time out', 'hang-finishes', 'hang gives timeout', 'expected timeout, got accepted'],
    ['7 hang cannot be cancelled', 'hang-finishes', 'cancel gives', 'expected cancelled, got accepted'],
    ['8 stays broken after a failure', 'poisoned', 'works again after', 'the next run gave wrong_answer'],
    ['9 shares logs between runs', 'shared-logs', 'do not mix state', 'the second run differs'],
    ['10 shares abort between sessions', 'shared-abort', 'does not affect another', 'the other session ended'],
    ['11 ignores dispose', 'ignore-dispose', 'dispose settles a hanging run', 'did not settle after dispose'],
    ['11 throws on second dispose', 'throw-on-second-dispose', 'safe twice', 'twice'],
  ];

  test.concurrent.each(broken)('case %s is rejected', async (_, flaw, name, message) => {
    await expect(byName(name).run(options(flaw))).rejects.toThrow(message);
  }, OVER);
});
