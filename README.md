# Challenge Engine

Challenge Engine помогает встроить упражнение по программированию в своё приложение.
Библиотека хранит код ученика, запускает проверку, отменяет её и отдаёт результат.
Есть готовый экран `ChallengeWorkspace`, а можно сделать свой поверх `useChallenge`.

**Главное ограничение:** код на JavaScript проверяет `@challenge-engine/runner-js`, но только в связке с вашим sandbox на отдельном сайте. Sandbox собирает и проверяет пакет `@challenge-engine/sandbox` ([как развернуть](docs/DEPLOY_SANDBOX.md)). Пакеты `runner-js`, `editor-monaco` и `sandbox` есть в npm с версии 0.2.0.

## Установка

```sh
npm install @challenge-engine/core @challenge-engine/react
npm install -D @challenge-engine/test-utils vitest # только если пишете свой runner
```

Готовый экран с JavaScript (нужен свой sandbox, см. выше):

```sh
npm install @challenge-engine/core @challenge-engine/react @challenge-engine/runner-js @challenge-engine/editor-monaco monaco-editor@0.58.0
npm install -D @challenge-engine/sandbox # команда challenge-engine-sandbox, в приложение не импортируется
```

- Нужен React 19.
- Для pnpm используйте `pnpm add` вместо `npm install`.
- Пакеты только ESM.

## Быстрый старт

### 1. Создайте runner

Runner — часть, которая проверяет ответ ученика. Этот учебный runner только сравнивает текст и ничего не выполняет.

```ts
// src/text-runner.ts
import type { ChallengeRunner } from '@challenge-engine/core';

export const textProfile = { id: 'text-answer', version: 1 };

export function createTextRunner(): ChallengeRunner {
  return {
    initialize: async () => {},
    dispose: async () => {},
    run: async ({ files, tests, ...request }) => {
      const passed = files[0]?.content.trim() === tests.files[0]?.content;
      return {
        ...request,
        status: passed ? 'accepted' : 'wrong_answer',
        trust: 'client_reported',
        durationMs: 0,
        tests: [{ testId: 't1', title: 'Ответ верный', phase: 'answer', status: passed ? 'passed' : 'failed' }],
        diagnostics: [],
        logs: [],
        truncated: false,
        incomplete: false,
      };
    },
  };
}
```

### 2. Опишите задачу

Профиль — название и версия способа проверки. Registry — список, который по профилю находит нужный runner. Создайте его один раз, вне компонентов.

```ts
// src/challenge.ts
import { createRunnerRegistry, type ChallengeDefinition } from '@challenge-engine/core';
import { createTextRunner, textProfile } from './text-runner.ts';

export const registry = createRunnerRegistry([
  { profile: textProfile, limits: { initMs: 1000, totalMs: 2000 }, createRunner: createTextRunner },
]);

export const challenge: ChallengeDefinition = {
  id: 'sum',
  revision: 1,
  profile: textProfile,
  starterFiles: [{ path: 'answer.txt', content: '' }],
  editablePaths: ['answer.txt'],
  tests: {
    id: 'sum-tests',
    files: [{ path: 'answer.txt', content: '4' }],
    requiredTestIds: ['t1'],
  },
};
```

### 3. Подключите экран

Экран показывает поле, кнопку и результат.

```tsx
// src/App.tsx
import { ChallengeProvider, useChallenge } from '@challenge-engine/react';
import { challenge, registry } from './challenge.ts';

function Screen() {
  const { files, updateFile, run, phase, result, startError } = useChallenge();
  return (
    <main>
      <label>
        Сколько будет 2 + 2?{' '}
        <textarea
          value={files[0]?.content ?? ''}
          onChange={(event) => updateFile('answer.txt', event.target.value)}
        />
      </label>
      <button type="button" disabled={phase !== 'idle'} onClick={() => void run()}>
        Проверить
      </button>
      <p role="status">{startError ? 'Запуск не начался' : (result?.status ?? 'Проверки ещё не было')}</p>
    </main>
  );
}

export default function App() {
  return (
    <ChallengeProvider challenge={challenge} registry={registry}>
      <Screen />
    </ChallengeProvider>
  );
}
```

Введите `4` и нажмите «Проверить». Появится `accepted`, то есть «принято».

Чтобы проверять настоящий код ученика, напишите свой runner. См. [раздел о своём runner](docs/INTEGRATION.md#7-свой-runner) и [правила безопасности](docs/EXECUTION_SECURITY.md).

### Готовый экран для JavaScript

```tsx
import { createRunnerRegistry } from '@challenge-engine/core';
import { createMonacoEditor } from '@challenge-engine/editor-monaco';
import { ChallengeWorkspace } from '@challenge-engine/react';
import '@challenge-engine/react/styles.css';
import { createJsRunner, jsFunctionProfile } from '@challenge-engine/runner-js';

// Адрес sandbox из настроек приложения, никогда из данных задачи.
const sandboxUrl = import.meta.env.VITE_SANDBOX_URL;
const registry = createRunnerRegistry([
  {
    profile: jsFunctionProfile,
    limits: { initMs: 15_000, totalMs: 20_000 },
    createRunner: () => createJsRunner({ sandboxUrl }),
  },
]);
const editor = createMonacoEditor();

<ChallengeWorkspace challenge={challenge} registry={registry} editor={editor} onResult={save} />;
```

Workers Monaco, тексты, тема и что разместить у себя: [USAGE.md](docs/USAGE.md#готовый-экран-challengeworkspace). Рабочий пример: [examples/js-workspace](examples/js-workspace).

## Что уже есть

| Возможность | Состояние |
|---|---|
| Управление запуском: старт, отмена, лимит времени | Работает |
| Хранение кода на экране и сброс к началу | Работает |
| Проверка формата запроса и ответа | Работает |
| React: `ChallengeProvider` и `useChallenge` | Работает |
| Готовый экран `ChallengeWorkspace`: редактор, кнопки, тесты, консоль, стили | Работает |
| Редактор Monaco (`editor-monaco`) | Работает |
| Запуск кода на JavaScript (`runner-js` и свой sandbox) | Работает. Проверено на развёртывании по https в Chromium, Firefox и WebKit (`pnpm test:deployed`) |
| Использование без React | Работает |
| Общие тесты для своего runner | Работают |
| Демо с редактором Monaco | Работает. Код на JavaScript выполняется в настоящем sandbox |
| Запуск кода на TypeScript и React | Нет |
| Проверка на сервере | Нет |
| Пакеты в npm | Версия 0.2.0, все семь пакетов, [как поставить](#установка) |

Раздел 7 в [CHALLENGE_ENGINE.md](docs/CHALLENGE_ENGINE.md) показывает компоненты шире, чем есть. В коде пока `ChallengeWorkspace` и `ChallengeEditor`, без отдельных кнопок, preview и панели diagnostics.

## Посмотреть демо

[Открыть демо в браузере](https://ghostgq.github.io/challenge-engine/).

Чтобы запустить его у себя, нужны Node версии из файла `.nvmrc` и pnpm версии из `package.json`. Команды запускайте в корне репозитория:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` запускает демо для разработки и печатает его адрес. `pnpm preview` собирает готовую страницу и сам открывает её в браузере.

В онлайн-демо и после `pnpm preview` код не выполняется: результат запуска выбирают в списке. После `pnpm dev` задача на JavaScript выполняется по-настоящему, в отдельном sandbox. Задачи на TypeScript и React пока остаются демо.

## Пакеты

| Пакет | Когда нужен |
|---|---|
| `@challenge-engine/core` | Всегда: создаёт список runner, управляет запуском |
| `@challenge-engine/react` | Если приложение на React 19. Готовый экран и стили |
| `@challenge-engine/runner-js` | Чтобы выполнять JavaScript. Нужен свой sandbox на отдельном сайте |
| `@challenge-engine/sandbox` | Чтобы собрать и проверить этот sandbox: `npx @challenge-engine/sandbox build`, потом `check`. В приложение не импортируют |
| `@challenge-engine/editor-monaco` | Если нужен редактор Monaco. Без него будет обычный `<textarea>` |
| `@challenge-engine/test-utils` | Если пишете свой runner. Только для тестов |
| `@challenge-engine/protocol` | Отдельно не импортируют: `core` отдаёт всё его содержимое |

## Куда идти дальше

- [Как пользоваться](docs/USAGE.md): данные, поля, методы, поведение.
- [Как встроить в проект](docs/INTEGRATION.md): установка, редактор, черновики, сервер, свой runner.
- [Правила безопасности](docs/EXECUTION_SECURITY.md): прочитать до запуска чужого кода.
- [Как развернуть sandbox](docs/DEPLOY_SANDBOX.md): Cloudflare Pages, nginx, заголовки, проверка.
- [Изменения](CHANGELOG.md), [как выпустить пакеты](docs/RELEASE.md).
- [Карта проекта](docs/PROJECT_MAP.md), [статус задач](docs/BACKLOG.md), [правила для разработчиков](AGENTS.md).

## Лицензия

[MIT](LICENSE).
