import {
  createRunnerRegistry,
  type ChallengeDefinition,
  type ChallengeRunner,
  type ExecutionRequest,
  type ExecutionResult,
} from '@challenge-engine/core';

export const profile = { id: 'js-function-v1', version: 1 };

export const otherProfile = { id: 'other-v1', version: 1 };
export const newerProfile = { id: 'js-function-v1', version: 2 };

export const challenge: ChallengeDefinition = {
  id: 'c',
  revision: 1,
  profile,
  starterFiles: [{ path: 'solution.js', content: 'start' }],
  editablePaths: ['solution.js'],
  tests: { id: 'b', files: [], requiredTestIds: ['t1'] },
};

export function makeResult(
  request: ExecutionRequest,
  patch: Partial<ExecutionResult> = {},
): ExecutionResult {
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

export class FakeRunner implements ChallengeRunner {
  calls: { request: ExecutionRequest; resolve: (result: ExecutionResult) => void }[] = [];
  disposed = 0;
  initialize = () => Promise.resolve();
  dispose = () => {
    this.disposed++;
    return Promise.resolve();
  };
  run = (request: ExecutionRequest) =>
    new Promise<ExecutionResult>((resolve) => this.calls.push({ request, resolve }));
}

/** A registry that counts the runners it created. */
export function makeRegistry() {
  const runners: FakeRunner[] = [];
  const createRunner = () => (runners.push(new FakeRunner()), runners.at(-1)!);
  const limits = { initMs: 1000, totalMs: 3000 };
  const registry = createRunnerRegistry(
    [profile, otherProfile, newerProfile].map((entry) => ({ profile: entry, limits, createRunner })),
  );
  return { registry, runners, disposed: () => runners.filter((runner) => runner.disposed > 0).length };
}
