import type { Phase, RunPhase, RunStatus, TestResult } from '@challenge-engine/core';

/** Every text that `ChallengeWorkspace` shows. Results, logs and diagnostics come as is. */
export interface WorkspaceMessages {
  readonly run: string;
  readonly cancel: string;
  readonly reset: string;
  /** Hint for Ctrl+Enter / Cmd+Enter on the Run button. */
  readonly runShortcut: string;
  readonly editor: string;
  readonly files: string;
  readonly ready: string;
  readonly phases: Readonly<Record<Exclude<RunPhase, 'idle'>, string>>;
  readonly statuses: Readonly<Record<RunStatus, string>>;
  readonly tests: string;
  readonly testStatuses: Readonly<Record<TestResult['status'], string>>;
  readonly testPhases: Readonly<Record<Phase, string>>;
  readonly expected: string;
  readonly actual: string;
  readonly incomplete: string;
  readonly diagnostics: string;
  readonly logs: string;
  readonly truncated: string;
}

export const enMessages: WorkspaceMessages = {
  run: 'Run',
  cancel: 'Cancel',
  reset: 'Reset',
  runShortcut: 'Ctrl+Enter or ⌘+Enter',
  editor: 'Solution code',
  files: 'Files',
  ready: 'Ready to run',
  phases: { preparing: 'Preparing…', compiling: 'Compiling…', running: 'Running…', terminal: 'Finishing…' },
  statuses: {
    accepted: 'Accepted',
    wrong_answer: 'Wrong answer',
    compile_error: 'Compile error',
    runtime_error: 'Runtime error',
    timeout: 'Time limit exceeded',
    cancelled: 'Cancelled',
    infrastructure_error: 'System error',
  },
  tests: 'Tests',
  testStatuses: { passed: 'Passed', failed: 'Failed', skipped: 'Skipped' },
  testPhases: { compile: 'compile', runtime: 'runtime', answer: 'answer' },
  expected: 'Expected',
  actual: 'Received',
  incomplete: 'Not every check ran.',
  diagnostics: 'Messages',
  logs: 'Console',
  truncated: 'Some output is not shown: it went over the limit.',
};

export const ruMessages: WorkspaceMessages = {
  run: 'Запустить',
  cancel: 'Отменить',
  reset: 'Сбросить',
  runShortcut: 'Ctrl+Enter или ⌘+Enter',
  editor: 'Код решения',
  files: 'Файлы',
  ready: 'Готово к запуску',
  phases: { preparing: 'Подготовка…', compiling: 'Компиляция…', running: 'Выполнение…', terminal: 'Завершение…' },
  statuses: {
    accepted: 'Решение принято',
    wrong_answer: 'Неверный ответ',
    compile_error: 'Ошибка компиляции',
    runtime_error: 'Ошибка при выполнении',
    timeout: 'Время вышло',
    cancelled: 'Запуск отменён',
    infrastructure_error: 'Сбой системы',
  },
  tests: 'Тесты',
  testStatuses: { passed: 'Прошёл', failed: 'Не прошёл', skipped: 'Пропущен' },
  testPhases: { compile: 'компиляция', runtime: 'выполнение', answer: 'ответ' },
  expected: 'Ожидалось',
  actual: 'Получено',
  incomplete: 'Проверено не всё.',
  diagnostics: 'Сообщения',
  logs: 'Консоль',
  truncated: 'Часть вывода не показана: превышен лимит.',
};
