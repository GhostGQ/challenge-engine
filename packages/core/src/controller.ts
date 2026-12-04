import type {
  ConsoleLog,
  ExecutionRequest,
  ExecutionResult,
  SourceFile,
} from '@challenge-engine/protocol';
import type { ChallengeDefinition } from './challenge.js';
import type { RunnerRegistry } from './registry.js';
import { createRunSession, RunRejectedError, type RunPhase, type RunSession } from './session.js';

/** A frozen snapshot. Every change produces a new object. */
export interface ChallengeState {
  readonly files: readonly SourceFile[];
  readonly activePath: string;
  readonly phase: RunPhase;
  readonly runId: string | null;
  readonly logs: readonly ConsoleLog[];
  /** The result of the current run, or of the last one while idle. */
  readonly result: ExecutionResult | null;
  /** Why the last `run()` did not start (invalid request), until the next change. */
  readonly startError: RunRejectedError | null;
}

export interface ChallengeControllerOptions {
  readonly challenge: ChallengeDefinition;
  /** One registry can serve many controllers: each one gets its own runner. */
  readonly registry: RunnerRegistry;
  /** A saved draft. Only editable paths are used. */
  readonly initialFiles?: readonly SourceFile[];
  readonly onFilesChange?: (files: readonly SourceFile[]) => void | Promise<void>;
  /** Called once per started run, at `terminal`, for every status. */
  readonly onResult?: (result: ExecutionResult) => void | Promise<void>;
  /** Gets host callback errors and everything the session reports. */
  readonly onError: (error: unknown) => void;
}

export interface ChallengeController {
  readonly getState: () => ChallengeState;
  readonly subscribe: (listener: () => void) => () => void;
  /** Throws if `path` is not editable. */
  readonly updateFile: (path: string, content: string) => void;
  /** Throws if `path` is unknown. */
  readonly setActivePath: (path: string) => void;
  /** Resolves with the result after cleanup, or `null` if the run did not start. */
  readonly run: () => Promise<ExecutionResult | null>;
  readonly cancel: () => void;
  /** Restores starter files. Does not cancel a run and keeps the last result. */
  readonly reset: () => void;
  /** Cancels the run and frees the runner. Files and result stay. Idempotent. */
  readonly suspend: () => Promise<void>;
  /** Allows runs again after `suspend`. */
  readonly resume: () => void;
  /** Final: `suspend` and no more listeners. */
  readonly dispose: () => Promise<void>;
}

const copyFiles = (files: readonly SourceFile[]): readonly SourceFile[] =>
  Object.freeze(files.map(({ path, content }) => Object.freeze({ path, content })));

function newRunId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function createChallengeController(options: ChallengeControllerOptions): ChallengeController {
  const { registry, onError } = options;
  const { id, revision, profile, tests } = options.challenge;
  // Resolve first: an unsupported profile throws here.
  registry.resolve(profile);
  const starter = copyFiles(options.challenge.starterFiles);
  const editable = [...options.challenge.editablePaths];
  const paths = new Set(starter.map((file) => file.path));
  if (
    editable.length === 0 ||
    new Set(editable).size !== editable.length ||
    !editable.every((path) => paths.has(path))
  ) {
    throw new Error('editablePaths must be non-empty, unique and present in starterFiles');
  }
  const bundle = {
    id: tests.id,
    files: copyFiles(tests.files),
    requiredTestIds: [...tests.requiredTestIds],
    ...(tests.optionalTestIds ? { optionalTestIds: [...tests.optionalTestIds] } : {}),
  };
  const profileRef = { id: profile.id, version: profile.version };

  const draft = new Map<string, string>();
  for (const { path, content } of options.initialFiles ?? []) {
    if (editable.includes(path)) draft.set(path, content);
    else report(new Error(`initialFiles: path is not editable: ${path}`));
  }

  const listeners = new Set<() => void>();
  let state: ChallengeState = Object.freeze({
    files: copyFiles(starter.map((file) => ({ path: file.path, content: draft.get(file.path) ?? file.content }))),
    activePath: editable[0]!,
    phase: 'idle',
    runId: null,
    logs: [],
    result: null,
    startError: null,
  });
  let session: RunSession | null = null;
  let unsubscribe: (() => void) | null = null;
  // False after `suspend`: the old session may still be finishing.
  let live = true;
  let suspended = false;
  let disposed = false;

  function report(error: unknown): void {
    try {
      onError(error);
    } catch {
      // The error handler itself failed, there is nowhere left to report.
    }
  }

  /** Calls a host callback without awaiting it. Its failure never reaches the run. */
  function callHost<A>(callback: ((arg: A) => void | Promise<void>) | undefined, arg: A): void {
    try {
      void Promise.resolve(callback?.(arg)).catch(report);
    } catch (error) {
      report(error);
    }
  }

  function setState(patch: Partial<ChallengeState>): void {
    state = Object.freeze({ ...state, ...patch });
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (error) {
        report(error);
      }
    }
  }

  function setFiles(files: readonly SourceFile[]): void {
    setState({ files, startError: null });
    callHost(options.onFilesChange, files);
  }

  function open(): RunSession | null {
    if (session && live) return session;
    // The old session is still finishing: wait for it.
    if (session && session.getState().phase !== 'idle') return null;
    unsubscribe?.();
    const next = createRunSession({ registry, profile: profileRef, onError });
    session = next;
    live = true;
    unsubscribe = next.subscribe(() => {
      const { phase, runId, logs, result } = next.getState();
      setState({ phase, runId, logs, result });
      if (phase === 'terminal' && result) callHost(options.onResult, result);
    });
    return next;
  }

  async function run(): Promise<ExecutionResult | null> {
    if (suspended || disposed) return null;
    const current = open();
    if (!current) return null;
    const request: ExecutionRequest = {
      protocolVersion: 1,
      runId: newRunId(),
      challengeId: id,
      revision,
      executionProfileId: profileRef.id,
      executionProfileVersion: profileRef.version,
      files: state.files,
      tests: bundle,
    };
    try {
      return await current.run(request);
    } catch (error) {
      if (!(error instanceof RunRejectedError)) report(error);
      else if (error.code === 'invalid_request') setState({ startError: error });
      return null;
    }
  }

  function suspend(): Promise<void> {
    suspended = true;
    live = false;
    return session ? session.dispose() : Promise.resolve();
  }

  return {
    getState: () => state,

    subscribe(listener) {
      // A wrapper, so the same function can be subscribed twice.
      const entry = () => listener();
      listeners.add(entry);
      return () => listeners.delete(entry);
    },

    updateFile(path, content) {
      if (!editable.includes(path)) throw new Error(`Path is not editable: ${path}`);
      if (state.files.find((file) => file.path === path)?.content === content) return;
      setFiles(copyFiles(state.files.map((file) => (file.path === path ? { path, content } : file))));
    },

    setActivePath(path) {
      if (!paths.has(path)) throw new Error(`Unknown path: ${path}`);
      if (path !== state.activePath) setState({ activePath: path });
    },

    run,

    cancel: () => session?.cancel(),

    reset() {
      const changed = state.files.some((file, i) => file.content !== starter[i]!.content);
      if (changed) setFiles(starter);
      else if (state.startError) setState({ startError: null });
    },

    suspend,

    resume() {
      if (!disposed) suspended = false;
    },

    dispose() {
      const done = suspend();
      disposed = true;
      listeners.clear();
      return done;
    },
  };
}
