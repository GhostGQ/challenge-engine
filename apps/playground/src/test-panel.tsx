import type { ConsoleLog, ExecutionResult, RunPhase, RunStatus } from '@challenge-engine/core';
import { useState } from 'react';
import type { Problem } from './problems';
import { Tabs } from './tabs';

export type TestTab = 'cases' | 'result' | 'console';

export const phaseNames: Record<RunPhase, string> = {
  idle: 'Готово к запуску',
  preparing: 'Подготовка',
  compiling: 'Компиляция',
  running: 'Выполнение',
  terminal: 'Очистка',
};

export const statusNames: Record<RunStatus, string> = {
  accepted: 'Решение принято',
  wrong_answer: 'Неверный ответ',
  compile_error: 'Ошибка компиляции',
  runtime_error: 'Ошибка при выполнении',
  timeout: 'Время вышло',
  cancelled: 'Запуск отменён',
  infrastructure_error: 'Сбой системы',
};

const testStatusNames = { passed: 'Прошёл', failed: 'Не прошёл', skipped: 'Пропущен' };

const icons = {
  passed: 'M3.5 8.5l3 3 6-7',
  failed: 'M4 4l8 8M12 4l-8 8',
  skipped: 'M4 8h8',
};

export interface TestPanelProps {
  readonly problem: Problem;
  readonly tab: TestTab;
  readonly onTab: (tab: TestTab) => void;
  readonly phase: RunPhase;
  readonly result: ExecutionResult | null;
  readonly logs: readonly ConsoleLog[];
  readonly startMessage: string | null;
}

export function TestPanel(props: TestPanelProps) {
  return (
    <Tabs
      label="Тесты и результат"
      active={props.tab}
      onChange={props.onTab}
      tabs={[
        { id: 'cases', title: 'Тесты', content: <Cases problem={props.problem} /> },
        { id: 'result', title: 'Результат', content: <Result {...props} /> },
        { id: 'console', title: 'Консоль', content: <Console {...props} /> },
      ]}
    />
  );
}

function Cases({ problem }: { problem: Problem }) {
  const [active, setActive] = useState('t1');
  return (
    <Tabs
      label="Выбор теста"
      variant="small"
      active={active}
      onChange={setActive}
      tabs={problem.tests.map((test, index) => ({
        id: test.id,
        title: `Тест ${index + 1}`,
        content: (
          <>
            <p>{test.title}</p>
            <h3>Что делаем</h3>
            <pre>{test.input}</pre>
            <h3>Ожидается</h3>
            <pre>{test.expected}</pre>
          </>
        ),
      }))}
    />
  );
}

function Result({ problem, phase, result, startMessage }: TestPanelProps) {
  if (startMessage) return <p className="verdict" data-status="failed">{startMessage}</p>;
  if (!result) {
    return phase === 'idle' ? (
      <p className="empty">Результата пока нет. Нажмите «Запустить» или Ctrl+Enter (на Mac ⌘+Enter).</p>
    ) : (
      <p className="verdict">{phaseNames[phase]}…</p>
    );
  }
  return (
    <>
      <p className="verdict" data-status={result.status === 'accepted' ? 'passed' : result.status === 'cancelled' ? 'skipped' : 'failed'}>
        {statusNames[result.status]}
      </p>
      {result.incomplete && <p className="note">Проверено не всё.</p>}
      {result.diagnostics.length > 0 && (
        <>
          <h3>Сообщения об ошибках</h3>
          <ul className="diagnostics">
            {result.diagnostics.map((item, index) => (
              <li key={index}>
                {item.file !== undefined && `${item.file}:${item.line ?? 1}: `}
                {item.message}
                {item.code !== undefined && ` (${item.code})`}
              </li>
            ))}
          </ul>
        </>
      )}
      {result.tests.length > 0 && (
        <ul className="test-results">
          {result.tests.map((test) => (
            <li key={test.testId}>
              <p className="test-status" data-status={test.status}>
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d={icons[test.status]} />
                </svg>
                <strong>{testStatusNames[test.status]}</strong>
                <span>{problem.tests.find(({ id }) => id === test.testId)?.title ?? test.title}</span>
              </p>
              {test.message !== undefined && <p>{test.message}</p>}
              {test.expected !== undefined && (
                <p>
                  Ожидалось: <code>{test.expected}</code>
                </p>
              )}
              {test.actual !== undefined && (
                <p>
                  Получено: <code>{test.actual}</code>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Console({ logs, result }: TestPanelProps) {
  if (!logs.length) return <p className="empty">Записей нет. Они появятся после запуска.</p>;
  return (
    <>
      {result?.truncated && <p className="note">Часть записей не показана: превышен лимит.</p>}
      <pre className="log">{logs.map((log) => `[${log.level}] ${log.text}`).join('\n')}</pre>
    </>
  );
}
