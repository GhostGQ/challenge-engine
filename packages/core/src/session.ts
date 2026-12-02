import {
  fitsInBytes,
  LIMITS,
  parseExecutionEvent,
  parseExecutionRequest,
  parseExecutionResult,
  type ConsoleLog,
  type ExecutionRequest,
  type ExecutionResult,
  type ProtocolError,
} from '@challenge-engine/protocol';
import type { ExecutionProfileRef, RunnerRegistry } from './registry.js';
import type { ChallengeRunner } from './runner.js';

const CLEANUP_MS = 5000;

export type RunPhase = 'idle' | 'preparing' | 'compiling' | 'running' | 'terminal';

/** A frozen snapshot. Every change produces a new object. */
export interface RunState {
  /** `terminal` means the result is ready and cleanup is in progress. */
  readonly phase: RunPhase;
  readonly runId: string | null;
  readonly logs: readonly ConsoleLog[];
  /** The result of the current run, or of the last one while idle. */
  readonly result: ExecutionResult | null;
}

export interface RunSessionOptions {
  readonly registry: RunnerRegistry;
  readonly profile: ExecutionProfileRef;
  /** Gets raw runner, cleanup and listener errors. They never appear in the result. */
  readonly onError: (error: unknown) => void;
}

export interface RunSession {
  readonly getState: () => RunState;
  readonly subscribe: (listener: () => void) => () => void;
  /**
   * Resolves after cleanup. The result is in the state earlier, at `terminal`.
   * Rejects with `RunRejectedError` if the run did not start.
   */
  readonly run: (request: ExecutionRequest) => Promise<ExecutionResult>;
  readonly cancel: () => void;
  readonly dispose: () => Promise<void>;
}

export class RunRejectedError extends Error {
  constructor(
    readonly code:
      | 'session_disposed'
      | 'run_in_progress'
      | 'invalid_request'
      | 'profile_mismatch',
    readonly detail?: ProtocolError,
  ) {
    super(`Run rejected: ${code}`);
    this.name = 'RunRejectedError';
  }
}

const FAILURES = {
  runner_create_failed: 'The runner could not be created.',
  runner_init_failed: 'The runner could not start.',
  runner_init_timeout: 'The runner did not start in time.',
  runner_failed: 'The runner stopped unexpectedly.',
  invalid_result: 'The runner returned an invalid result.',
} as const;

type FailureCode = keyof typeof FAILURES;

const PHASE_ORDER: readonly RunPhase[] = ['idle', 'preparing', 'compiling', 'running', 'terminal'];

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

/** Resolves when `work` does, rejects if it takes too long. Does not stop `work`. */
async function waitAtMost(work: Promise<void>, ms: number): Promise<void> {
  let timer: number | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Runner cleanup did not finish in time')), ms);
  });
  try {
    await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** Runs one request at a time for one profile. Throws `UnsupportedProfileError`. */
export function createRunSession(options: RunSessionOptions): RunSession {
  const { profile, limits, createRunner } = options.registry.resolve(options.profile);
  const listeners = new Set<() => void>();
  let state: RunState = Object.freeze({ phase: 'idle', runId: null, logs: [], result: null });
  let runner: ChallengeRunner | null = null;
  let active: { cancel(): void; finished: Promise<ExecutionResult> } | null = null;
  let disposal: Promise<void> | null = null;

  function report(error: unknown): void {
    try {
      options.onError(error);
    } catch {
      // The error handler itself failed, there is nowhere left to report.
    }
  }

  function setState(next: RunState): void {
    state = Object.freeze(next);
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        report(error);
      }
    }
  }

  async function releaseRunner(): Promise<void> {
    const old = runner;
    runner = null;
    if (!old) return;
    try {
      await waitAtMost(old.dispose(), CLEANUP_MS);
    } catch (error) {
      report(error);
    }
  }

  function start(request: ExecutionRequest): Promise<ExecutionResult> {
    const { runId } = request;
    const startedAt = performance.now();
    const abort = new AbortController();
    let phase: RunPhase = 'preparing';
    let logs: readonly ConsoleLog[] = [];
    let truncated = false;
    let runStarted = false;
    let result: ExecutionResult | null = null;
    let resolveFinished: (result: ExecutionResult) => void;
    const finished = new Promise<ExecutionResult>((resolve) => {
      resolveFinished = resolve;
    });

    const initTimer = setTimeout(() => fail('runner_init_timeout'), limits.initMs);
    const totalTimer = setTimeout(() => {
      // A slow start is our failure, not a problem in the user's code.
      if (runStarted) stop('timeout');
      else fail('runner_init_timeout');
    }, limits.totalMs);

    /** The only way to end a run. The first call wins, the rest do nothing. */
    function settle(value: ExecutionResult, keepRunner: boolean): void {
      if (result) return;
      result = deepFreeze(value);
      clearTimeout(initTimer);
      clearTimeout(totalTimer);
      if (!keepRunner) abort.abort();
      setState({ phase: 'terminal', runId, logs: value.logs, result });
      void finish(value, keepRunner);
    }

    async function finish(value: ExecutionResult, keepRunner: boolean): Promise<void> {
      // Let `drive` store a runner it may be creating right now, so it is released too.
      await Promise.resolve();
      if (!keepRunner) await releaseRunner();
      active = null;
      setState({ phase: 'idle', runId, logs: value.logs, result: value });
      resolveFinished(value);
    }

    function stop(
      status: 'timeout' | 'cancelled' | 'infrastructure_error',
      diagnostics: ExecutionResult['diagnostics'] = [],
    ): void {
      const { protocolVersion, challengeId, revision } = request;
      settle(
        {
          protocolVersion,
          runId,
          challengeId,
          revision,
          executionProfileId: request.executionProfileId,
          executionProfileVersion: request.executionProfileVersion,
          status,
          trust: 'client_reported',
          durationMs: performance.now() - startedAt,
          tests: [],
          diagnostics,
          logs,
          truncated,
          incomplete: true,
        },
        false,
      );
    }

    function fail(code: FailureCode): void {
      stop('infrastructure_error', [{ severity: 'error', code, message: FAILURES[code] }]);
    }

    function onEvent(raw: unknown): void {
      if (result) return;
      const parsed = parseExecutionEvent(raw, runId);
      if (!parsed.ok) return;
      const event = parsed.value;
      if (event.type === 'phase') {
        if (PHASE_ORDER.indexOf(event.phase) <= PHASE_ORDER.indexOf(phase)) return;
        phase = event.phase;
      } else {
        if (truncated) return;
        const next = [...logs, event.log];
        const texts = next.map((log) => log.text);
        truncated = next.length > LIMITS.logs || !fitsInBytes(texts, LIMITS.logsBytes);
        if (truncated) return;
        logs = Object.freeze(next);
      }
      setState({ phase, runId, logs, result: null });
    }

    async function drive(): Promise<void> {
      if (result) return;
      let step: FailureCode = 'runner_create_failed';
      try {
        let current = runner;
        if (!current) {
          current = runner = createRunner();
          if (result) return;
          step = 'runner_init_failed';
          await current.initialize();
          if (result) return;
        }
        clearTimeout(initTimer);
        runStarted = true;
        step = 'runner_failed';
        const raw: unknown = await current.run(request, { signal: abort.signal, onEvent });
        if (result) return;
        const parsed = parseExecutionResult(raw, request);
        // Only this session can cancel a run, so a runner must not claim it.
        if (parsed.ok && parsed.value.status !== 'cancelled') return settle(parsed.value, true);
        report(new Error(`Invalid runner result: ${JSON.stringify(parsed.ok ? 'cancelled' : parsed.error)}`));
        fail('invalid_result');
      } catch (error) {
        // After the end of the run a rejection is the expected answer to the abort.
        if (result) return;
        report(error);
        fail(step);
      }
    }

    active = { cancel: () => stop('cancelled'), finished };
    setState({ phase, runId, logs, result: null });
    void drive();
    return finished;
  }

  return {
    getState: () => state,

    subscribe(listener) {
      // A wrapper, so the same function can be subscribed twice.
      const entry = () => listener();
      listeners.add(entry);
      return () => listeners.delete(entry);
    },

    async run(input) {
      if (disposal) throw new RunRejectedError('session_disposed');
      if (active) throw new RunRejectedError('run_in_progress');
      const parsed = parseExecutionRequest(input);
      if (!parsed.ok) throw new RunRejectedError('invalid_request', parsed.error);
      const request = deepFreeze(parsed.value);
      if (
        request.executionProfileId !== profile.id ||
        request.executionProfileVersion !== profile.version
      ) {
        throw new RunRejectedError('profile_mismatch');
      }
      return start(request);
    },

    cancel() {
      active?.cancel();
    },

    dispose() {
      if (!disposal) {
        const previous: Promise<unknown> = active?.finished ?? Promise.resolve();
        disposal = previous.then(releaseRunner).then(() => listeners.clear());
        active?.cancel();
      }
      return disposal;
    },
  };
}
