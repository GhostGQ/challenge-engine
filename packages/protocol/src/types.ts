export const PROTOCOL_VERSION = 1;

/** Hard ceilings from docs/EXECUTION_SECURITY.md, section 5. Sizes are UTF-8 bytes. */
export const LIMITS = {
  files: 20,
  filesBytes: 100 * 1024,
  tests: 100,
  diagnostics: 100,
  logs: 200,
  logsBytes: 64 * 1024,
  resultBytes: 256 * 1024,
  idLength: 200,
  pathLength: 200,
} as const;

export type RunStatus =
  | 'accepted'
  | 'wrong_answer'
  | 'compile_error'
  | 'runtime_error'
  | 'timeout'
  | 'cancelled'
  | 'infrastructure_error';

export type Phase = 'compile' | 'runtime' | 'answer';

export type Trust = 'client_reported' | 'server_verified';

export interface SourceFile {
  readonly path: string;
  readonly content: string;
}

export interface PublicTestBundle {
  readonly id: string;
  readonly files: readonly SourceFile[];
  readonly requiredTestIds: readonly string[];
  /** Tests that may appear in a result but do not block `accepted`. No overlap with `requiredTestIds`. */
  readonly optionalTestIds?: readonly string[];
}

export interface ExecutionRequest {
  readonly protocolVersion: 1;
  readonly runId: string;
  readonly challengeId: string;
  readonly revision: number;
  readonly executionProfileId: string;
  readonly executionProfileVersion: number;
  readonly files: readonly SourceFile[];
  readonly tests: PublicTestBundle;
}

export interface TestResult {
  readonly testId: string;
  readonly title: string;
  readonly phase: Phase;
  readonly status: 'passed' | 'failed' | 'skipped';
  readonly durationMs?: number;
  readonly message?: string;
  readonly expected?: string;
  readonly actual?: string;
}

export interface Diagnostic {
  readonly severity: 'error' | 'warning' | 'info';
  readonly code?: string;
  readonly message: string;
  readonly file?: string;
  /** 1-based. */
  readonly line?: number;
  /** 1-based. */
  readonly column?: number;
}

export interface ConsoleLog {
  readonly level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  readonly text: string;
}

export interface ExecutionResult {
  readonly protocolVersion: 1;
  readonly runId: string;
  readonly challengeId: string;
  readonly revision: number;
  readonly executionProfileId: string;
  readonly executionProfileVersion: number;
  readonly status: RunStatus;
  readonly trust: Trust;
  readonly durationMs: number;
  readonly tests: readonly TestResult[];
  readonly diagnostics: readonly Diagnostic[];
  readonly logs: readonly ConsoleLog[];
  /** Some output was cut to fit the limits. */
  readonly truncated: boolean;
  /** The check did not run to the end. */
  readonly incomplete: boolean;
}

export type ExecutionEvent =
  | {
      readonly type: 'phase';
      readonly runId: string;
      readonly phase: 'preparing' | 'compiling' | 'running';
    }
  | { readonly type: 'log'; readonly runId: string; readonly log: ConsoleLog };
