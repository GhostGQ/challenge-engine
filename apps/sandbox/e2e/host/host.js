// Test-only host page. Exposes hooks on window.ce for Playwright. Never runs user code.
import { createChallengeController, createRunnerRegistry } from '@challenge-engine/core';
import { createJsRunner, jsFunctionProfile } from '@challenge-engine/runner-js';

// Host config from the page, never from challenge data.
const SANDBOX = document.querySelector('meta[name="ce-sandbox"]').content;
const FAKES = 'http://127.0.0.1:5323';

const SUM_TEST = `export default ({ test }) => {
  test('t1', 'sum(2, 3) is 5', ({ solution }) => {
    if (solution.default(2, 3) !== 5) throw new Error('expected 5');
  });
};`;

/** The default challenge passes. `content` replaces the solution and the test bundle. */
function challenge(content = {}) {
  return {
    id: 'e2e',
    revision: 1,
    profile: jsFunctionProfile,
    starterFiles: [{ path: 'solution.js', content: content.solution ?? 'export default (a, b) => a + b;' }],
    editablePaths: ['solution.js'],
    tests: content.tests ?? { id: 'e2e-tests', files: [{ path: 'tests/sum.test.js', content: SUM_TEST }], requiredTestIds: ['t1'] },
  };
}

function request(runId = 'run-1', content = {}) {
  const { id, revision, starterFiles, tests } = challenge(content);
  return {
    protocolVersion: 1,
    runId,
    challengeId: id,
    revision,
    executionProfileId: jsFunctionProfile.id,
    executionProfileVersion: jsFunctionProfile.version,
    files: content.files ?? starterFiles,
    tests,
  };
}

/** Text only: everything from the sandbox is untrusted. */
function show(state) {
  const { result, logs } = state;
  document.getElementById('status').textContent = result
    ? `${result.status}: ${result.diagnostics.map((item) => item.message).join('; ')}`
    : '';
  // Failed tests with expected/actual, one line each.
  const tests = document.getElementById('tests');
  tests.textContent = '';
  for (const test of result?.tests ?? []) {
    if (test.status !== 'failed') continue;
    const line = document.createElement('div');
    const details = 'expected' in test ? ` | expected: ${test.expected} | actual: ${test.actual}` : '';
    line.textContent = `${test.testId} [${test.phase}] ${test.message ?? ''}${details}`;
    tests.append(line);
  }
  const out = document.getElementById('logs');
  out.textContent = '';
  for (const log of logs) {
    const line = document.createElement('div');
    line.textContent = `[${log.level}] ${log.text}`;
    out.append(line);
  }
}

/** Each new runner takes the next URL; the last one repeats. */
function controller(urls, limits = { initMs: 5000, totalMs: 5000 }, content = {}) {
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
    challenge: challenge(content),
    registry,
    onResult: (result) => results.push(result),
    onError: (error) => errors.push(String(error)),
  });
  instance.subscribe(() => show(instance.getState()));
  return { controller: instance, results, errors, created: () => created };
}

const frames = () => document.querySelectorAll('iframe[title="Challenge Engine sandbox"]').length;
// Every sandbox iframe ever added to the page: a new run must bring a new one.
let made = 0;
new window.MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) if (node.title === 'Challenge Engine sandbox') made++;
  }
}).observe(document.body, { childList: true, subtree: true });
const framesMade = () => made;

// Responsiveness of the host page: the largest gap between ticks of a 16 ms interval (as in SP-01).
let lastTick = performance.now();
let maxGap = 0;
setInterval(() => {
  const now = performance.now();
  maxGap = Math.max(maxGap, now - lastTick);
  lastTick = now;
}, 16);
const ticker = {
  reset: () => {
    lastTick = performance.now();
    maxGap = 0;
  },
  maxGap: () => Math.round(Math.max(maxGap, performance.now() - lastTick)),
};

window.ce = { SANDBOX, FAKES, createJsRunner, jsFunctionProfile, request, controller, frames, framesMade, ticker };
