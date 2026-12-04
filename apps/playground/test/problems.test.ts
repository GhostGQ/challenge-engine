import { createChallengeController, createRunnerRegistry, type ExecutionRequest } from '@challenge-engine/core';
import { jsFunctionProfile } from '@challenge-engine/runner-js';
import { afterAll, expect, test, vi } from 'vitest';

// With a sandbox URL the JS problems get the real profile and their real test files.
vi.stubEnv('VITE_SANDBOX_URL', 'http://127.0.0.1:5332/bootstrap.html');
const { isDemo, problems } = await import('../src/problems');
afterAll(() => vi.unstubAllEnvs());

const jsProblems = problems.filter((problem) => !isDemo(problem));

test('JS problems come first and run for real, the rest stay demo', () => {
  expect(jsProblems.map((problem) => problem.id)).toEqual([
    'example_js_sum_001',
    'example_js_once_001',
    'example_js_debounce_001',
    'example_js_promise_all_001',
  ]);
  expect(problems.slice(0, jsProblems.length)).toEqual(jsProblems);
});

test.each(jsProblems.map((problem) => [problem.id, problem] as const))('%s is valid for js-function@1', async (_, problem) => {
  const { challenge, tests } = problem;
  const ids = tests.map((item) => item.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(challenge.profile).toEqual(jsFunctionProfile);
  expect(challenge.starterFiles.map((file) => file.path)).toEqual(['solution.js']);
  expect(challenge.editablePaths).toEqual(['solution.js']);
  expect(challenge.tests.requiredTestIds).toEqual(ids);
  // The ids the test file registers are the ids on screen, in the same order.
  const [file] = challenge.tests.files;
  expect(challenge.tests.files).toHaveLength(1);
  expect([...file!.content.matchAll(/\btest\('([^']+)'/g)].map((match) => match[1])).toEqual(ids);

  // The real controller checks the definition, the real session checks the request.
  let request: ExecutionRequest | undefined;
  const registry = createRunnerRegistry([
    {
      profile: jsFunctionProfile,
      limits: { initMs: 1000, totalMs: 1000 },
      createRunner: () => ({
        initialize: () => Promise.resolve(),
        run: (input) => {
          request = input;
          return Promise.reject(new Error('not a real runner'));
        },
        dispose: () => Promise.resolve(),
      }),
    },
  ]);
  const controller = createChallengeController({ challenge, registry, onError: () => {} });
  await controller.run();
  expect(controller.getState().startError).toBeNull();
  expect(request?.files).toEqual([{ path: 'solution.js', content: problem.starterCode }]);
  await controller.suspend();
});
