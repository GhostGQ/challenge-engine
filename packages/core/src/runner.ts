import type { ExecutionEvent, ExecutionRequest, ExecutionResult } from '@challenge-engine/protocol';

export interface RunContext {
  readonly signal: AbortSignal;
  onEvent(event: ExecutionEvent): void;
}

export interface ChallengeRunner {
  initialize(): Promise<void>;
  /** Must destroy the execution context when `signal` aborts, not just stop waiting. */
  run(request: ExecutionRequest, context: RunContext): Promise<ExecutionResult>;
  /** Safe to call more than once. */
  dispose(): Promise<void>;
}

export type RunnerFactory = () => ChallengeRunner;
