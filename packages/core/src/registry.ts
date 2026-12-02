import type { RunnerFactory } from './runner.js';

export interface ExecutionProfileRef {
  readonly id: string;
  readonly version: number;
}

export interface RunLimits {
  /** Time to start the runner. */
  readonly initMs: number;
  /** Time for the whole run, including the start. */
  readonly totalMs: number;
}

export interface RunnerRegistration {
  readonly profile: ExecutionProfileRef;
  readonly limits: RunLimits;
  readonly createRunner: RunnerFactory;
}

export interface RunnerRegistry {
  /** Throws `UnsupportedProfileError` unless both id and version match exactly. */
  resolve(profile: ExecutionProfileRef): RunnerRegistration;
}

export class UnsupportedProfileError extends Error {
  readonly code = 'unsupported_profile';

  constructor(readonly profile: ExecutionProfileRef) {
    super(`Unsupported execution profile: ${profile.id}@${profile.version}`);
    this.name = 'UnsupportedProfileError';
  }
}

const MAX_TIMER_MS = 2 ** 31 - 1;

function keyOf({ id, version }: ExecutionProfileRef): string {
  return JSON.stringify([id, version]);
}

export function createRunnerRegistry(registrations: readonly RunnerRegistration[]): RunnerRegistry {
  const entries = new Map<string, RunnerRegistration>();
  for (const { profile, limits, createRunner } of registrations) {
    const name = `${profile.id}@${profile.version}`;
    const key = keyOf(profile);
    if (entries.has(key)) throw new Error(`Execution profile registered twice: ${name}`);
    for (const ms of [limits.initMs, limits.totalMs]) {
      // A timer with any other value fires at once.
      if (!(ms >= 1 && ms <= MAX_TIMER_MS)) throw new Error(`Invalid time limit: ${name}`);
    }
    entries.set(key, { profile: { ...profile }, limits: { ...limits }, createRunner });
  }
  return {
    resolve(profile) {
      const entry = entries.get(keyOf(profile));
      if (!entry) throw new UnsupportedProfileError(profile);
      return entry;
    },
  };
}
