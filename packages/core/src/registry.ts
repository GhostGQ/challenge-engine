import type { RunnerFactory } from './runner.js';

export interface ExecutionProfileRef {
  readonly id: string;
  readonly version: number;
}

export interface RunnerRegistration {
  readonly profile: ExecutionProfileRef;
  readonly createRunner: RunnerFactory;
}

export interface RunnerRegistry {
  /** Throws `UnsupportedProfileError` unless both id and version match exactly. */
  resolve(profile: ExecutionProfileRef): RunnerFactory;
}

export class UnsupportedProfileError extends Error {
  readonly code = 'unsupported_profile';

  constructor(readonly profile: ExecutionProfileRef) {
    super(`Unsupported execution profile: ${profile.id}@${profile.version}`);
    this.name = 'UnsupportedProfileError';
  }
}

function keyOf({ id, version }: ExecutionProfileRef): string {
  return JSON.stringify([id, version]);
}

export function createRunnerRegistry(registrations: readonly RunnerRegistration[]): RunnerRegistry {
  const factories = new Map<string, RunnerFactory>();
  for (const { profile, createRunner } of registrations) {
    const key = keyOf(profile);
    if (factories.has(key)) {
      throw new Error(`Execution profile registered twice: ${profile.id}@${profile.version}`);
    }
    factories.set(key, createRunner);
  }
  return {
    resolve(profile) {
      const factory = factories.get(keyOf(profile));
      if (!factory) throw new UnsupportedProfileError(profile);
      return factory;
    },
  };
}
