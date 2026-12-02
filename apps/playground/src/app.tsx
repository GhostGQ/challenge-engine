import type { ChallengeDefinition, RunPhase, RunStatus } from '@challenge-engine/core';
import { useChallenge } from '@challenge-engine/react';
import { useState, type ComponentType } from 'react';
import { demoProfile, scenarios, type Scenario } from './demo-runner';
import type { EditorProps } from './editor';

const phaseNames: Record<RunPhase, string> = {
  idle: 'Готово к запуску',
  preparing: 'Подготовка',
  compiling: 'Компиляция',
  running: 'Выполнение',
  terminal: 'Очистка',
};

const statusNames: Record<RunStatus, string> = {
  accepted: 'Решение принято',
  wrong_answer: 'Неверный ответ',
  compile_error: 'Ошибка компиляции',
  runtime_error: 'Ошибка при выполнении',
  timeout: 'Время вышло',
  cancelled: 'Запуск отменён',
  infrastructure_error: 'Сбой системы',
};

const testStatusNames = { passed: 'Прошёл', failed: 'Не прошёл', skipped: 'Пропущен' };

function starterFor(scenario: Scenario): string {
  return `// demo: ${scenario}\nexport function once(fn) {\n  return fn;\n}\n`;
}

export const demoChallenge: ChallengeDefinition = {
  id: 'example_js_once_001',
  revision: 1,
  profile: demoProfile,
  starterFiles: [{ path: 'solution.js', content: starterFor('accepted') }],
  editablePaths: ['solution.js'],
  tests: { id: 'demo-tests', files: [], requiredTestIds: ['t1', 't2', 't3'] },
};

export interface AppProps {
  readonly Editor: ComponentType<EditorProps>;
}

export function App({ Editor }: AppProps) {
  const challenge = useChallenge();
  const [scenario, setScenario] = useState<Scenario>('accepted');
  const { activePath, phase, startError } = challenge;
  const code = challenge.files.find((file) => file.path === activePath)?.content ?? '';
  // After a rejected start the previous result would be misleading.
  const result = startError ? null : challenge.result;
  const logs = startError ? [] : challenge.logs;
  const busy = phase !== 'idle';
  const startMessage = startError && 'Запуск не начался: код больше 100 КБ';

  function load(next: Scenario) {
    setScenario(next);
    challenge.updateFile(activePath, starterFor(next));
  }

  return (
    <main>
      <h1>Challenge Engine Playground</h1>
      <p className="notice">Демонстрация. Код не запускается, ответ задан сценарием.</p>

      <label>
        Сценарий{' '}
        <select value={scenario} onChange={(event) => load(event.target.value as Scenario)}>
          {Object.entries(scenarios).map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </select>
      </label>

      <Editor value={code} onChange={(value) => challenge.updateFile(activePath, value)} />

      <div className="buttons">
        <button type="button" onClick={() => void challenge.run()} disabled={busy}>
          Запустить
        </button>
        <button
          type="button"
          onClick={challenge.cancel}
          disabled={!busy || phase === 'terminal'}
        >
          Отменить
        </button>
        <button type="button" onClick={() => load(scenario)}>
          Сбросить код
        </button>
      </div>

      <p role="status" className="status" data-status={result?.status}>
        {startMessage || (result ? statusNames[result.status] : phaseNames[phase])}
        {result?.incomplete && ', проверено не всё'}
      </p>

      <section aria-labelledby="tests">
        <h2 id="tests">Тесты</h2>
        {result?.tests.length ? (
          <ul>
            {result.tests.map((test) => (
              <li key={test.testId} data-status={test.status}>
                <strong>{testStatusNames[test.status]}:</strong> {test.title}
                {test.message !== undefined && <div>{test.message}</div>}
                {test.expected !== undefined && <div>Ожидалось: {test.expected}</div>}
                {test.actual !== undefined && <div>Получено: {test.actual}</div>}
              </li>
            ))}
          </ul>
        ) : (
          <p>Результатов нет</p>
        )}
      </section>

      <section aria-labelledby="diagnostics">
        <h2 id="diagnostics">Диагностика</h2>
        {result?.diagnostics.length ? (
          <ul>
            {result.diagnostics.map((item, index) => (
              <li key={index}>
                {item.file !== undefined && `${item.file}:${item.line ?? 1}: `}
                {item.message}
                {item.code !== undefined && ` (${item.code})`}
              </li>
            ))}
          </ul>
        ) : (
          <p>Сообщений нет</p>
        )}
      </section>

      <section aria-labelledby="logs">
        <h2 id="logs">Логи</h2>
        {logs.length ? (
          <pre tabIndex={0} aria-labelledby="logs">
            {logs.map((log) => `[${log.level}] ${log.text}`).join('\n')}
          </pre>
        ) : (
          <p>Логов нет</p>
        )}
        {result?.truncated && <p>Часть логов не показана: превышен лимит.</p>}
      </section>
    </main>
  );
}
