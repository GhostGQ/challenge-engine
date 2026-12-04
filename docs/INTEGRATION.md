# Как встроить Challenge Engine в проект

Пример собран для проекта на Vite, React 19 и TypeScript. Что значат слова «runner», «профиль» и «registry», написано в [USAGE.md](USAGE.md#главные-слова).

Здесь используется учебный runner: он сравнивает введённый текст с правильным и ничего не выполняет. Готовый экран с настоящим runner для JavaScript: [раздел 3.1](#31-готовый-экран-для-javascript).

План:

1. [Установить пакеты](#1-установка).
2. [Описать задачу и подключить runner](#2-задача-и-registry).
3. [Подключить редактор](#3-редактор).
4. [Показать результат](#4-показ-результата).
5. [Сохранять черновики](#5-черновики).
6. [Отправлять результат на сервер](#6-отправка-результата-на-сервер).
7. [Написать свой runner](#7-свой-runner).

В конце: [Next.js](#8-nextjs-и-рендеринг-на-сервере), [список для безопасности](#9-список-для-безопасности), [ошибки и решения](#10-ошибки-и-решения).

В импортах указано расширение `.ts` или `.tsx`. Шаблон Vite это разрешает. Если ваш проект не разрешает, уберите расширение.

## 1. Установка

### Поставить из npm

```sh
npm install @challenge-engine/core @challenge-engine/react
npm install -D @challenge-engine/test-utils vitest
```

Вторая команда нужна, только если пишете runner. Для pnpm замените `npm install` на `pnpm add`.

### Поставить из архивов

Нужно, только чтобы попробовать изменения, которых ещё нет в npm.

### Собрать архивы

В корне репозитория Challenge Engine. Замените `/path/to/app` на полный путь к вашему проекту:

```sh
pnpm install --frozen-lockfile
pnpm build
mkdir -p /path/to/app/vendor
pnpm --filter @challenge-engine/protocol pack --pack-destination /path/to/app/vendor
pnpm --filter @challenge-engine/core pack --pack-destination /path/to/app/vendor
pnpm --filter @challenge-engine/react pack --pack-destination /path/to/app/vendor
pnpm --filter @challenge-engine/test-utils pack --pack-destination /path/to/app/vendor
# Для готового экрана с JavaScript (в npm их пока нет):
pnpm --filter @challenge-engine/runner-js pack --pack-destination /path/to/app/vendor
pnpm --filter @challenge-engine/editor-monaco pack --pack-destination /path/to/app/vendor
pnpm --filter @challenge-engine/sandbox pack --pack-destination /path/to/app/vendor
```

Ставятся они так же, как `react`. Для `editor-monaco` нужен ещё `monaco-editor@0.58.0`. `sandbox` ставьте в dev-зависимости: это команда `challenge-engine-sandbox`, в приложение его не импортируют.

### Поставить через pnpm

Пакеты зависят друг от друга. Без `overrides` pnpm берёт `protocol` и `core` из npm, а не из ваших архивов. Создайте в своём проекте файл `pnpm-workspace.yaml` или добавьте в него:

```yaml
overrides:
  '@challenge-engine/protocol': file:./vendor/challenge-engine-protocol-0.1.0.tgz
  '@challenge-engine/core': file:./vendor/challenge-engine-core-0.1.0.tgz
```

Затем выполните в своём проекте:

```sh
pnpm add ./vendor/challenge-engine-core-0.1.0.tgz ./vendor/challenge-engine-react-0.1.0.tgz
pnpm add -D vitest ./vendor/challenge-engine-test-utils-0.1.0.tgz
```

Вторая команда нужна, только если пишете runner. Требуется Vitest `^5.1.2`.

### Поставить через npm

Здесь подсказка не нужна. Перечислите архивы в одной команде:

```sh
npm install ./vendor/challenge-engine-protocol-0.1.0.tgz ./vendor/challenge-engine-core-0.1.0.tgz ./vendor/challenge-engine-react-0.1.0.tgz
npm install -D vitest ./vendor/challenge-engine-test-utils-0.1.0.tgz
```

### Обновить пакеты

Пока версия не изменилась, имена архивов те же. Соберите архивы заново в ту же папку `vendor`. Затем:

- pnpm: выполните `pnpm install`;
- npm: повторите обе команды установки выше. Одного `npm install` мало: он оставит старый код.

### Что проверено

Этот список относится к установке из архивов. Проверено вручную: macOS, Node 26.0.0, pnpm 10.33.2, npm 11.12.1, Vite 8.4.1, React 19.3.1, TypeScript 7.0.2, Vitest 5.1.2. Проект создан шаблоном Vite `react-ts`. Примеры из документов прошли проверку типов, сборку и тесты.

Не проверено: Yarn, Bun, Windows, Linux, монорепозиторий, React старше 19.3.1. Автоматическую проверку архивов запускает `pnpm smoke`. Статус приёмки: задачи ENG-008 и SP-06 в [BACKLOG.md](BACKLOG.md).

## 2. Задача и registry

Создайте `src/answer-runner.ts` из [раздела 7](#7-свой-runner). Затем опишите задачу:

```ts
// src/challenge.ts
import type { ChallengeDefinition } from '@challenge-engine/core';
import { answerProfile } from './answer-runner.ts';

export const challenge: ChallengeDefinition = {
  id: 'capital',
  revision: 1,
  profile: answerProfile,
  starterFiles: [{ path: 'answer.txt', content: '' }],
  editablePaths: ['answer.txt'],
  tests: {
    id: 'capital-tests',
    files: [{ path: 'answer.txt', content: 'Париж' }],
    requiredTestIds: ['answer.txt'],
  },
};
```

Registry связывает профиль с runner. Создайте его один раз, в отдельном файле:

```ts
// src/registry.ts
import { createRunnerRegistry } from '@challenge-engine/core';
import { answerLimits, answerProfile, createAnswerRunner } from './answer-runner.ts';

export const registry = createRunnerRegistry([
  { profile: answerProfile, limits: answerLimits, createRunner: () => createAnswerRunner() },
]);
```

`createRunner` — функция. Она должна каждый раз возвращать новый runner: у каждого экрана он свой.

## 3. Редактор

Библиотека не знает, какой у вас редактор. Ему нужны текущий текст и функция для изменений. Самый простой вариант:

```tsx
// src/code-editor.tsx
export interface CodeEditorProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
}

export function CodeEditor({ value, onChange }: CodeEditorProps) {
  return (
    <textarea
      aria-label="Ваш ответ"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      spellCheck={false}
    />
  );
}
```

### Если нужен Monaco

Monaco — редактор из VS Code. Проще всего взять `createMonacoEditor()` из `@challenge-engine/editor-monaco` и передать его в `ChallengeWorkspace` или `ChallengeEditor`: [USAGE.md](USAGE.md#monaco). Он сам загружает Monaco лениво, создаёт и удаляет модели и делает сброс правкой.

Если пишете свою обёртку (ADR-008), `createMonacoWorkspace` лежит в `@challenge-engine/editor-monaco/workspace`. Пример для React: [monaco.tsx](../apps/playground/src/monaco.tsx), загрузка и запасной вариант: [editor.tsx](../apps/playground/src/editor.tsx). Обёртка должна:

- создавать редактор в эффекте React, то есть только в браузере, и загружать Monaco лениво;
- передавать каждое изменение в `onChange` сразу, без задержки;
- не записывать в редактор тот же самый текст, иначе прыгает курсор;
- менять текст редактора, если он изменился снаружи, например после `reset()`. Правкой модели, чтобы Ctrl+Z вернул черновик;
- удалять редактор, модели текста и подписки при уходе с экрана;
- давать каждой модели уникальный адрес: `file:///<id рабочей области>/<путь>`;
- настраивать worker, то есть отдельный поток для подсказок. Он только читает код;
- оставлять простое текстовое поле, если Monaco не загрузился.

Monaco общий для всей страницы: одни настройки TypeScript, один worker на всё время жизни страницы. Monaco вставляет стили без nonce, поэтому CSP страницы должен разрешать `style-src 'self' 'unsafe-inline'`.

`monaco-editor` 0.58.0 закрепляет `dompurify` 3.4.17 с уязвимостью GHSA-hrxw-jjj6-2g2j (high). Если вы собираете Monaco у себя, переопределите `dompurify` на `>=3.5.0`, пока Monaco его не обновит. У нас это `pnpm.overrides` в корневом `package.json`.

## 3.1. Готовый экран для JavaScript

`ChallengeWorkspace` + `createMonacoEditor` + `createJsRunner`: код в [USAGE.md](USAGE.md#готовый-экран-challengeworkspace), рабочий проект в [examples/js-workspace](../examples/js-workspace).

Что вы размещаете и настраиваете сами:

1. **Sandbox на отдельном сайте.** Папку для статического хостинга собирает `npx @challenge-engine/sandbox build --url <сайт sandbox> --hosts <origin приложения>`, проверяет `npx @challenge-engine/sandbox check`. Отдельный registrable domain, не поддомен приложения, без cookie. Пошагово для Cloudflare Pages и nginx, заголовки: [DEPLOY_SANDBOX.md](DEPLOY_SANDBOX.md).
2. **Адрес sandbox** — тот, что напечатал `build`, из настроек сборки или сервера, например `VITE_SANDBOX_URL`. Никогда из данных задачи, адреса страницы или ввода ученика. `createJsRunner` откажет, если адрес на том же origin, что приложение.
3. **CSP приложения.** Monaco вставляет стили без nonce: нужен `style-src 'self' 'unsafe-inline'`. `frame-src` (или `child-src`) должен разрешать сайт sandbox. Сборка Vite кладёт workers Monaco отдельными файлами на ваш сайт: `worker-src 'self'`. Пример `examples/js-workspace` работает без CSP, сочетание этих правил вместе не проверено.
4. **Workers Monaco** (`MonacoEnvironment`) и, если нужно, настройки TypeScript — один раз на страницу.
5. **Лимиты в registry.** У sandbox 3 секунды на запуск, `totalMs` ставьте около 20 000 мс.

Ограничения сейчас:

- Включайте JS профиль для пользователей только после `check` и `pnpm test:deployed` против вашего развёрнутого sandbox. Версия `@challenge-engine/sandbox` должна быть в той же линии, что `runner-js` (0.2.x с 0.2.x), иначе `Incompatible sandbox`: [совместимость](DEPLOY_SANDBOX.md#совместимость).
- Результат из браузера всегда `client_reported`. Сервер не должен считать его доказательством.

## 4. Показ результата

Текст из результата приходит от чужого кода. Показывайте его как текст: `{log.text}`. Обычный вывод React делает именно это. Не превращайте его в HTML.

```tsx
// src/result-view.tsx
import type { ExecutionResult } from '@challenge-engine/react';
import { useChallenge } from '@challenge-engine/react';

const names: Record<ExecutionResult['status'], string> = {
  accepted: 'Верно',
  wrong_answer: 'Неверно',
  compile_error: 'Ошибка в коде',
  runtime_error: 'Код сломался во время работы',
  timeout: 'Время вышло',
  cancelled: 'Отменено',
  infrastructure_error: 'Проверка не сработала. Попробуйте ещё раз',
};

export function ResultView() {
  const { phase, result, diagnostics, logs, startError } = useChallenge();
  if (startError) {
    const tooBig = startError.detail?.rule === 'files_bytes';
    return <p role="alert">{tooBig ? 'Ответ слишком большой' : 'Запуск не начался'}</p>;
  }
  return (
    <section aria-label="Результат">
      <p role="status">{result ? names[result.status] : phase === 'idle' ? 'Запусков ещё не было' : 'Проверяем…'}</p>
      {result?.incomplete && <p>Проверка не дошла до конца.</p>}
      {result?.truncated && <p>Показан не весь вывод.</p>}
      <ul>
        {result?.tests.map((test) => (
          <li key={test.testId}>
            {test.title}: {test.status} {test.message}
          </li>
        ))}
      </ul>
      <ul>
        {diagnostics.map((item, index) => (
          <li key={index}>
            {item.severity}: {item.message} {item.file} {item.line}
          </li>
        ))}
      </ul>
      <pre>{logs.map((log) => log.text).join('\n')}</pre>
    </section>
  );
}
```

## 5. Черновики

Библиотека ничего не сохраняет. Она сообщает о каждом изменении через `onFilesChange` и один раз читает `initialFiles`.

Ключ должен содержать `id` и `revision`. Тогда старый черновик не попадёт в новую версию задачи.

```ts
// src/drafts.ts
import type { ChallengeDefinition, SourceFile } from '@challenge-engine/core';

const keyOf = ({ id, revision }: ChallengeDefinition) => `draft:${JSON.stringify([id, revision])}`;

function isFile(value: unknown): value is SourceFile {
  return (
    typeof value === 'object' &&
    value !== null &&
    'path' in value &&
    typeof value.path === 'string' &&
    'content' in value &&
    typeof value.content === 'string'
  );
}

export function loadDraft(challenge: ChallengeDefinition): SourceFile[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(keyOf(challenge)) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter(isFile).filter((file) => challenge.editablePaths.includes(file.path));
  } catch {
    return []; // Черновик испорчен или хранилище закрыто.
  }
}

export function saveDraft(challenge: ChallengeDefinition, files: readonly SourceFile[]): void {
  const mine = files.filter((file) => challenge.editablePaths.includes(file.path));
  localStorage.setItem(keyOf(challenge), JSON.stringify(mine));
}
```

Если `saveDraft` не сможет записать, ошибка придёт в `onError`. Код на экране останется.

`onFilesChange` срабатывает на каждую букву. Если сохраняете на сервер, отправляйте с паузой.

## 6. Отправка результата на сервер

**Сервер не должен верить этому результату.** Проверка шла в браузере ученика. Ученик может изменить страницу или сам отправить запрос со словом `accepted`. Поэтому `trust` всегда равен `client_reported`.

Такой результат годится для подсказки и личного прогресса. Для оценок, сертификатов, рейтинга и платного доступа он не годится. Для них нужна отдельная проверка на сервере, которой в библиотеке пока нет.

```ts
// src/send-result.ts
import type { ExecutionResult } from '@challenge-engine/core';

export async function sendResult(result: ExecutionResult): Promise<void> {
  const { runId, challengeId, revision, status, durationMs } = result;
  const response = await fetch('/api/attempts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ runId, challengeId, revision, status, durationMs }),
  });
  if (!response.ok) throw new Error(`Attempt was not saved: ${response.status}`);
}
```

`/api/attempts` — пример адреса. Этот обработчик пишете вы. На сервере:

- проверьте, кто прислал запрос и есть ли у него доступ к задаче;
- проверьте тип и размер каждого поля;
- ограничьте частоту запросов;
- пометьте запись как непроверенную, даже если клиент прислал другое;
- не принимайте повтор одного `runId` от одного пользователя.

Не отправляйте код и логи без необходимости: в них могут оказаться личные данные.

### Собираем экран

```tsx
// src/challenge-screen.tsx
import type { ChallengeDefinition, RunnerRegistry } from '@challenge-engine/react';
import { ChallengeProvider, useChallenge } from '@challenge-engine/react';
import { useState } from 'react';
import { CodeEditor } from './code-editor.tsx';
import { loadDraft, saveDraft } from './drafts.ts';
import { ResultView } from './result-view.tsx';
import { sendResult } from './send-result.ts';

function Workspace() {
  const { files, activePath, updateFile, run, cancel, reset, phase } = useChallenge();
  const value = files.find((file) => file.path === activePath)?.content ?? '';
  return (
    <main>
      <CodeEditor value={value} onChange={(text) => updateFile(activePath, text)} />
      <button type="button" disabled={phase !== 'idle'} onClick={() => void run()}>
        Проверить
      </button>
      <button type="button" disabled={phase === 'idle' || phase === 'terminal'} onClick={cancel}>
        Отменить
      </button>
      <button type="button" onClick={reset}>
        Начать заново
      </button>
      <ResultView />
    </main>
  );
}

interface ScreenProps {
  readonly challenge: ChallengeDefinition;
  readonly registry: RunnerRegistry;
}

function ChallengeSession({ challenge, registry }: ScreenProps) {
  const [draft] = useState(() => loadDraft(challenge));
  return (
    <ChallengeProvider
      challenge={challenge}
      registry={registry}
      initialFiles={draft}
      onFilesChange={(files) => saveDraft(challenge, files)}
      onResult={sendResult}
      onError={(error) => console.error(error)}
    >
      <Workspace />
    </ChallengeProvider>
  );
}

export function ChallengeScreen(props: ScreenProps) {
  const { id, revision, profile } = props.challenge;
  return <ChallengeSession key={JSON.stringify([id, revision, profile.id, profile.version])} {...props} />;
}
```

`key` создаёт экран заново при смене задачи. Так черновик одной задачи не попадёт в другую.

Теперь подключите экран:

```tsx
// src/challenge-page.tsx
'use client';

import { challenge } from './challenge.ts';
import { ChallengeScreen } from './challenge-screen.tsx';
import { registry } from './registry.ts';

export default function ChallengePage() {
  return <ChallengeScreen challenge={challenge} registry={registry} />;
}
```

Строка `'use client'` нужна для [Next.js](#8-nextjs-и-рендеринг-на-сервере). В Vite её можно убрать.

Если профиля нет в registry или `editablePaths` неверный, Provider выбросит ошибку во время рендера. Чтобы показать своё сообщение, поставьте выше Error Boundary — компонент React, который ловит такие ошибки.

## 7. Свой runner

Runner — объект с тремя методами:

| Метод | Что должен делать |
|---|---|
| `initialize()` | Подготовиться. Вызывается один раз, перед первым запуском |
| `run(request, context)` | Проверить ответ и вернуть `ExecutionResult` |
| `dispose()` | Всё остановить и удалить. Должен работать при повторном вызове и во время `initialize` или `run` |

В `context` лежат:

- `signal`: сигнал остановки. По нему runner обязан уничтожить среду запуска, а не только перестать ждать;
- `onEvent`: сюда отправляют фазу или лог, пока идёт запуск.

Правила ответа:

- Верните те же `runId`, `challengeId`, `revision` и профиль, что пришли в запросе.
- Верните `trust: 'client_reported'`.
- Не возвращайте `cancelled`: отменять может только библиотека.
- Верните логи в результате, даже если уже отправляли их через `onEvent`. Итоговый список заменит промежуточный.
- Если обрезали вывод, поставьте `truncated: true`.
- Соблюдайте [лимиты](USAGE.md#лимиты).

Если `run` выбросит ошибку, ученик увидит статус `infrastructure_error`. Поэтому ошибку в коде ученика возвращайте как `runtime_error`.

### Полный пример

Этот runner сравнивает текст. Он не выполняет код ученика. ID теста здесь совпадает с путём файла: `answer.txt` ученика сравнивается с `answer.txt` из тестов.

```ts
// src/answer-runner.ts
import type {
  ChallengeRunner,
  ExecutionRequest,
  ExecutionResult,
  RunContext,
  SourceFile,
  TestResult,
} from '@challenge-engine/core';

export const answerProfile = { id: 'answer-text', version: 1 };
export const answerLimits = { initMs: 1000, totalMs: 2000 };

function textOf(files: readonly SourceFile[], path: string): string {
  const file = files.find((item) => item.path === path);
  if (!file) throw new Error(`File not found: ${path}`);
  return file.content.trim();
}

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
}

async function check(
  request: ExecutionRequest,
  { signal, onEvent }: RunContext,
  simulate: boolean,
): Promise<ExecutionResult> {
  signal.throwIfAborted();
  const startedAt = performance.now();
  const answer = (
    status: ExecutionResult['status'],
    rest: Partial<ExecutionResult> = {},
  ): ExecutionResult => ({
    protocolVersion: 1,
    runId: request.runId,
    challengeId: request.challengeId,
    revision: request.revision,
    executionProfileId: request.executionProfileId,
    executionProfileVersion: request.executionProfileVersion,
    status,
    trust: 'client_reported',
    durationMs: performance.now() - startedAt,
    tests: [],
    diagnostics: [],
    logs: [],
    truncated: false,
    incomplete: false,
    ...rest,
  });

  onEvent({ type: 'phase', runId: request.runId, phase: 'running' });

  if (simulate) {
    // Только для общих тестов: сравнение текста само не зависает и не ломается.
    const text = request.files[0]?.content;
    if (text === 'demo: hang') await waitForAbort(signal);
    if (text === 'demo: error') {
      return answer('runtime_error', {
        diagnostics: [{ severity: 'error', message: 'Пример ошибки' }],
        incomplete: true,
      });
    }
  }

  const tests = request.tests.requiredTestIds.map((path): TestResult => {
    const passed = textOf(request.files, path) === textOf(request.tests.files, path);
    return {
      testId: path,
      title: `Ответ в файле ${path}`,
      phase: 'answer',
      status: passed ? 'passed' : 'failed',
    };
  });
  return answer(tests.every((test) => test.status === 'passed') ? 'accepted' : 'wrong_answer', { tests });
}

export function createAnswerRunner(simulate = false): ChallengeRunner {
  const disposed = new AbortController();
  return {
    initialize: () => Promise.resolve(),
    run: (request, context) =>
      check(
        request,
        { ...context, signal: AbortSignal.any([context.signal, disposed.signal]) },
        simulate,
      ),
    dispose: () => {
      disposed.abort();
      return Promise.resolve();
    },
  };
}
```

Здесь хватает сигнала остановки, потому что чужой код не запускается. Если runner запускает код, одного сигнала мало. Код должен работать в отдельной среде, которую можно уничтожить. Сначала прочитайте [EXECUTION_SECURITY.md](EXECUTION_SECURITY.md).

Подключение к registry показано в [разделе 2](#2-задача-и-registry).

### Общие тесты

Пакет `test-utils` проверяет, что runner соблюдает контракт, то есть общие правила: отмену, лимит времени, очистку и повторный запуск. Нужен Vitest.

```ts
// test/answer-runner.test.ts
import { describeRunnerContract } from '@challenge-engine/test-utils';
import { answerLimits, answerProfile, createAnswerRunner } from '../src/answer-runner.ts';

const files = (content: string) => [{ path: 'answer.txt', content }];

describeRunnerContract('answer runner', {
  profile: answerProfile,
  createRunner: () => createAnswerRunner(true),
  limits: answerLimits,
  tests: {
    id: 'contract',
    files: files('4'),
    requiredTestIds: ['answer.txt'],
  },
  fixtures: {
    accepted: files('4'),
    wrongAnswer: files('5'),
    runtimeError: files('demo: error'),
    hang: files('demo: hang'),
  },
});
```

```sh
pnpm exec vitest run
```

`fixtures` — примеры ответов ученика. Четыре из примера обязательны. Ещё можно передать `compileError` (код не собрался) и `asyncRejection` (ошибка в Promise). Без них две проверки будут пропущены.

Примеры должны приводить к этим исходам по-настоящему. `hang` в runner для кода — это бесконечный цикл. В учебном runner исходы изображает режим `simulate`.

Два запуска одного ответа должны вернуть одинаковые тесты и логи. Не добавляйте в тесты `durationMs`, если время каждый раз разное.

Прошедшие тесты не доказывают, что runner изолирует код. Изоляцию проверяют отдельно: [список обязательных проверок](EXECUTION_SECURITY.md#8-threat-matrix-и-release-gate).

## 8. Next.js и рендеринг на сервере

Пакеты `core`, `react`, `runner-js` и `editor-monaco` можно импортировать на сервере: страница браузера им не нужна. При рендеринге на сервере runner не создаётся, а `ChallengeWorkspace` рисует пустое место под редактор. Monaco загружается уже в браузере. Импорт `@challenge-engine/editor-monaco/workspace` и самого `monaco-editor` на сервере падает.

В пакете `react` нет строки `'use client'`. Если импортировать его прямо в серверный компонент Next.js, сборка падает с ошибкой `createContext is not a function`. Что делать:

1. Поставьте `'use client'` первой строкой своего файла, как в `challenge-page.tsx` выше.
2. Создавайте registry на стороне клиента. В нём есть функция, поэтому его нельзя передать из серверного компонента.
3. Если черновик лежит в `localStorage`, отключите рендеринг экрана на сервере. Иначе сервер нарисует пустое поле, а браузер возьмёт черновик, и они не совпадут.

Отключить рендеринг можно так. Это файл для проекта Next.js:

```tsx
// src/next-challenge.tsx
'use client';

import dynamic from 'next/dynamic';

const ChallengePage = dynamic(() => import('./challenge-page.tsx'), { ssr: false });

export default function NextChallenge() {
  return <ChallengePage />;
}
```

Импортируйте этот компонент в страницу Next.js.

Проверено: Next.js 16.5.0, App Router. Сборка проходит, страница открывается. В режиме разработки черновик загружается, кнопка «Проверить» работает. Не проверено: Pages Router, остальные кнопки, другие серверные фреймворки.

## 9. Список для безопасности

Это короткая памятка. Полные правила: [EXECUTION_SECURITY.md](EXECUTION_SECURITY.md).

- [ ] Код ученика не выполняется на странице host, даже как запасной вариант.
- [ ] Runner запускает код в отдельной среде и на отдельном домене, без cookies и данных приложения.
- [ ] При отмене и лимите времени среда уничтожается, а не просто забывается.
- [ ] Неизвестный профиль даёт отказ, а не упрощённый запуск.
- [ ] Runner, адрес среды и лимиты задаёт приложение, а не задача и не ученик.
- [ ] Логи, ошибки и результаты показаны как текст.
- [ ] В задаче и тестах нет секретов, закрытых ответов и платных материалов.
- [ ] Сервер не доверяет результату браузера.
- [ ] Код и логи не отправляются в аналитику.
- [ ] Runner прошёл общие тесты и проверки изоляции.

## 10. Ошибки и решения

### Сообщения в коде

| Сообщение | Причина | Решение |
|---|---|---|
| `Unsupported execution profile: id@version` | Профиля нет в registry | Сверить `id` и `version`. Оба совпадают точно |
| `Execution profile registered twice: id@version` | Профиль указан в registry два раза | Убрать повтор |
| `Invalid time limit: id@version` | Лимит меньше 1, больше 2 147 483 647 или не число | Исправить `initMs` или `totalMs` |
| `editablePaths must be non-empty, unique and present in starterFiles` | Список пустой, есть повтор или нет такого файла | Исправить `editablePaths` |
| `Path is not editable: path` | `updateFile` получил закрытый файл | Менять только файлы из `editablePaths` |
| `initialFiles: path is not editable: path` | В черновике лишний файл. Он пропущен | Отфильтровать черновик |
| `Unknown path: path` | `setActivePath` получил неизвестный файл | Взять путь из `files` |
| `useChallenge must be used inside <ChallengeProvider>` | Hook вызван вне Provider | Обернуть компонент |
| `Run rejected: invalid_request` | Запрос не прошёл проверку. Лежит в `startError` | Посмотреть `startError.detail` |
| `Invalid runner result: …` | Ответ runner не прошёл проверку. Лежит в `onError` | Посмотреть `path` и `rule` в сообщении. Текст `"cancelled"` значит, что runner сам вернул этот статус |
| `Runner cleanup did not finish in time` | `dispose()` длился больше 5 секунд | Исправить `dispose()` |
| `Runner contract violated: …` | Runner нарушил общее правило | Причина написана после двоеточия |
| `Incompatible sandbox` (в `onError`, в diagnostics `runner_init_failed`) | Версия sandbox, wire или профиль не подходят этому `runner-js` | Собрать sandbox той же линией версий: [совместимость](DEPLOY_SANDBOX.md#совместимость) |
| `The sandbox did not start in time` | Sandbox недоступен, его `frame-ancestors` не пускает этот сайт или сайта нет в `--hosts` | `challenge-engine-sandbox check <адрес> --host <origin приложения>` |

### Сообщения пользователю в diagnostics

| Сообщение | Код | Что проверить |
|---|---|---|
| `The runner could not be created.` | `runner_create_failed` | Функцию `createRunner`. Исходная ошибка в `onError` |
| `The runner could not start.` | `runner_init_failed` | Метод `initialize`. Исходная ошибка в `onError` |
| `The runner did not start in time.` | `runner_init_timeout` | Скорость `initialize` и `initMs`, а также `totalMs` |
| `The runner stopped unexpectedly.` | `runner_failed` | Метод `run`. Исходная ошибка в `onError` |
| `The runner returned an invalid result.` | `invalid_result` | Подробности в `onError` |

### Установка и поведение

| Что видно | Причина | Решение |
|---|---|---|
| `ERR_PNPM_FETCH_404` для `@challenge-engine/core` или `protocol` | Этой версии нет в npm | [Проверить номер версии или добавить `overrides` для архивов](#поставить-через-pnpm) |
| `createContext is not a function` в Next.js | Пакет импортирован в серверный компонент | [Добавить `'use client'`](#8-nextjs-и-рендеринг-на-сервере) |
| После обновления архивов работает старый код | Версия не изменилась, npm оставил прежнюю копию | [Повторить установку](#обновить-пакеты) |
| `run()` вернул `null`, `startError` пустой | Прошлый запуск не закончен или controller остановлен | Ждать `idle`, вызвать `resume()` |
| Задача изменилась, а экран нет | `revision` прежний | Увеличить `revision` |
