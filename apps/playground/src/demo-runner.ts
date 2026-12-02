import type {
  ChallengeRunner,
  ConsoleLog,
  ExecutionRequest,
  ExecutionResult,
  RunContext,
  TestResult,
} from '@challenge-engine/core';

/**
 * DEMO ONLY. Does not execute or check any code.
 * The answer depends only on the `demo: <scenario>` marker in the source.
 */
export const scenarios = {
  accepted: 'Все тесты прошли',
  wrong_answer: 'Неверный ответ',
  compile_error: 'Ошибка компиляции',
  runtime_error: 'Ошибка при выполнении',
  timeout: 'Зависший код',
  crash: 'Сбой runner',
  many_logs: 'Слишком много логов',
} as const;

export type Scenario = keyof typeof scenarios;

export const demoProfile = { id: 'demo', version: 1 };
export const demoLimits = { initMs: 2000, totalMs: 3000 };

const STEP_MS = 400;
const MAX_LOGS = 200;

function findScenario(request: ExecutionRequest): Scenario | null {
  const source = request.files.map((file) => file.content).join('\n');
  const name = /demo: (\w+)/.exec(source)?.[1];
  return name !== undefined && Object.hasOwn(scenarios, name) ? (name as Scenario) : null;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(new Error('aborted'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

async function runDemo(
  request: ExecutionRequest,
  { signal, onEvent }: RunContext,
): Promise<ExecutionResult> {
  const { runId } = request;
  const scenario = findScenario(request);
  const answer = (
    status: ExecutionResult['status'],
    rest: Partial<ExecutionResult> = {},
  ): ExecutionResult => ({
    protocolVersion: 1,
    runId,
    challengeId: request.challengeId,
    revision: request.revision,
    executionProfileId: request.executionProfileId,
    executionProfileVersion: request.executionProfileVersion,
    status,
    trust: 'client_reported',
    durationMs: STEP_MS * 2,
    tests: [],
    diagnostics: [],
    logs: [],
    truncated: false,
    incomplete: false,
    ...rest,
  });
  const tests = (last: Partial<TestResult>): TestResult[] =>
    request.tests.requiredTestIds.map((testId, index, all) => ({
      testId,
      title: `Демо-тест ${index + 1}`,
      phase: 'runtime',
      status: 'passed',
      ...(index === all.length - 1 ? last : {}),
    }));

  onEvent({ type: 'phase', runId, phase: 'compiling' });
  await sleep(STEP_MS, signal);
  if (scenario === 'compile_error') {
    const solution = request.files.at(-1);
    return answer('compile_error', {
      diagnostics: [
        {
          severity: 'error',
          code: 'DEMO1',
          message: 'Демо: ошибка в коде',
          ...(solution && { file: solution.path, line: 2, column: 1 }),
        },
      ],
      incomplete: true,
    });
  }

  onEvent({ type: 'phase', runId, phase: 'running' });
  const count = scenario === 'many_logs' ? MAX_LOGS + 100 : 1;
  const sent: ConsoleLog[] = Array.from({ length: count }, (_, index) => ({
    level: 'log',
    text: count === 1 ? '<b>Это текст, а не HTML</b>' : `Запись ${index + 1}`,
  }));
  for (const log of sent) onEvent({ type: 'log', runId, log });
  const logs = sent.slice(0, MAX_LOGS);
  const truncated = sent.length > MAX_LOGS;
  if (scenario === 'timeout') await new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
  await sleep(STEP_MS, signal);

  switch (scenario) {
    case 'crash':
      throw new Error('Демо: runner сломался');
    case 'runtime_error':
      return answer('runtime_error', {
        diagnostics: [{ severity: 'error', message: 'Демо: код выбросил исключение' }],
        logs,
        incomplete: true,
      });
    case 'accepted':
    case 'many_logs':
      return answer('accepted', { tests: tests({}), logs, truncated });
    default:
      return answer('wrong_answer', {
        tests: tests({
          status: 'failed',
          message: scenario ? 'Демо: ответы не совпали' : 'В коде нет пометки demo',
          expected: '1',
          actual: '2',
        }),
        logs,
      });
  }
}

export function createDemoRunner(): ChallengeRunner {
  const disposed = new AbortController();
  return {
    initialize: () => Promise.resolve(),
    // Dispose stops a pending run the same way as the run's own abort.
    run: (request, context) =>
      runDemo(request, { ...context, signal: AbortSignal.any([context.signal, disposed.signal]) }),
    dispose: () => {
      disposed.abort();
      return Promise.resolve();
    },
  };
}
