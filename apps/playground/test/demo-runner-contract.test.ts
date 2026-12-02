import { describeRunnerContract } from '@challenge-engine/test-utils';
import { createDemoRunner, demoLimits, demoProfile } from '../src/demo-runner';

const files = (name: string) => [{ path: 'solution.js', content: `// demo: ${name}` }];

describeRunnerContract('demo runner', {
  profile: demoProfile,
  createRunner: createDemoRunner,
  limits: demoLimits,
  tests: { id: 'b', files: [], requiredTestIds: ['t1', 't2'] },
  fixtures: {
    accepted: files('accepted'),
    wrongAnswer: files('wrong_answer'),
    runtimeError: files('runtime_error'),
    hang: files('timeout'),
    compileError: files('compile_error'),
  },
});
