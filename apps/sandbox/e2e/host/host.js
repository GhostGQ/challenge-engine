// Test-only host page. Exposes hooks on window.ce for Playwright. Never runs user code.
import { createChallengeController, createRunnerRegistry } from '@challenge-engine/core';
import { createJsRunner, jsFunctionProfile } from '@challenge-engine/runner-js';

const SANDBOX = 'http://127.0.0.1:5322/bootstrap.html';
const FAKES = 'http://127.0.0.1:5323';

const challenge = {
  id: 'e2e',
  revision: 1,
  profile: jsFunctionProfile,
  starterFiles: [{ path: 'solution.js', content: 'export default (a, b) => a + b;' }],
  editablePaths: ['solution.js'],
  tests: { id: 'e2e-tests', files: [{ path: 'tests/sum.test.js', content: '' }], requiredTestIds: ['t1'] },
};

function request(runId = 'run-1') {
  return {
    protocolVersion: 1,
    runId,
    challengeId: challenge.id,
    revision: challenge.revision,
    executionProfileId: jsFunctionProfile.id,
    executionProfileVersion: jsFunctionProfile.version,
    files: challenge.starterFiles,
    tests: challenge.tests,
  };
}

/** Text only: everything from the sandbox is untrusted. */
function show(state) {
  const { result, logs } = state;
  document.getElementById('status').textContent = result
    ? `${result.status}: ${result.diagnostics.map((item) => item.message).join('; ')}`
    : '';
  const out = document.getElementById('logs');
  out.textContent = '';
  for (const log of logs) {
    const line = document.createElement('div');
    line.textContent = `[${log.level}] ${log.text}`;
    out.append(line);
  }
}

/** Each new runner takes the next URL; the last one repeats. */
function controller(urls, limits = { initMs: 5000, totalMs: 5000 }) {
  let created = 0;
  const results = [];
  const errors = [];
  const registry = createRunnerRegistry([
    {
      profile: jsFunctionProfile,
      limits,
      createRunner: () => createJsRunner({ sandboxUrl: urls[Math.min(created++, urls.length - 1)], initTimeoutMs: limits.initMs }),
    },
  ]);
  const instance = createChallengeController({
    challenge,
    registry,
    onResult: (result) => results.push(result),
    onError: (error) => errors.push(String(error)),
  });
  instance.subscribe(() => show(instance.getState()));
  return { controller: instance, results, errors, created: () => created };
}

const frames = () => document.querySelectorAll('iframe[title="Challenge Engine sandbox"]').length;

window.ce = { SANDBOX, FAKES, createJsRunner, jsFunctionProfile, request, controller, frames };
