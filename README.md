# Challenge Engine

Challenge Engine помогает встроить упражнение по программированию в своё приложение.
Библиотека хранит код ученика, запускает проверку, отменяет её и отдаёт результат.
Внешний вид экрана вы делаете сами.

**Главное ограничение: проверить настоящий код пока нельзя.** Для этого нужен runner, то есть часть, которая запускает код и проверяет ответ. Готового runner ещё нет. Он запланирован на версию 0.2.0.

## Что уже есть

| Возможность | Состояние |
|---|---|
| Управление запуском: старт, отмена, лимит времени | Работает |
| Хранение кода на экране и сброс к началу | Работает |
| Проверка формата запроса и ответа | Работает |
| React: `ChallengeProvider` и `useChallenge` | Работает |
| Использование без React | Работает |
| Общие тесты для своего runner | Работают |
| Демо с редактором Monaco | Работает, но код не выполняет |
| Запуск кода на JavaScript, TypeScript, React | Нет |
| Готовые компоненты: экран, кнопки, редактор, стили | Нет |
| Проверка на сервере | Нет |
| Пакеты в npm | Готовы к публикации, но ещё не опубликованы. Есть [временный способ установки](docs/INTEGRATION.md#1-установка) |

Раздел 7 в [CHALLENGE_ENGINE.md](docs/CHALLENGE_ENGINE.md) показывает готовые компоненты. Это план на будущее: в коде их нет.

## Посмотреть демо

[Открыть демо в браузере](https://ghostgq.github.io/challenge-engine/).

Чтобы запустить его у себя, нужны Node версии из файла `.nvmrc` и pnpm версии из `package.json`. Команды запускайте в корне репозитория:

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` запускает демо для разработки и печатает его адрес. `pnpm preview` собирает готовую страницу и сам открывает её в браузере.

Результат запуска в демо выбирают в списке. Код при этом не выполняется.

## Минимальный пример на React

Сначала [установите пакеты](docs/INTEGRATION.md#1-установка).
Затем создайте файл `src/answer-runner.ts`: [его полный код здесь](docs/INTEGRATION.md#7-свой-runner). Это маленький runner, который сравнивает текст и ничего не выполняет.

```tsx
// src/App.tsx
import { createRunnerRegistry, type ChallengeDefinition } from '@challenge-engine/core';
import { ChallengeProvider, useChallenge } from '@challenge-engine/react';
import { answerLimits, answerProfile, createAnswerRunner } from './answer-runner.ts';

const registry = createRunnerRegistry([
  { profile: answerProfile, limits: answerLimits, createRunner: () => createAnswerRunner() },
]);

const challenge: ChallengeDefinition = {
  id: 'sum',
  revision: 1,
  profile: answerProfile,
  starterFiles: [{ path: 'answer.txt', content: '' }],
  editablePaths: ['answer.txt'],
  tests: {
    id: 'sum-tests',
    files: [{ path: 'answer.txt', content: '4' }],
    requiredTestIds: ['answer.txt'],
  },
};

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

Введите `4` и нажмите кнопку. Появится `accepted`, то есть «принято».

## Пакеты

| Пакет | Когда нужен |
|---|---|
| `@challenge-engine/core` | Всегда: создаёт список runner, управляет запуском |
| `@challenge-engine/react` | Если приложение на React 19 |
| `@challenge-engine/test-utils` | Если пишете свой runner. Только для тестов |
| `@challenge-engine/protocol` | Отдельно не импортируют: `core` отдаёт всё его содержимое |

## Куда идти дальше

- [Как пользоваться](docs/USAGE.md): данные, поля, методы, поведение.
- [Как встроить в проект](docs/INTEGRATION.md): установка, редактор, черновики, сервер, свой runner.
- [Правила безопасности](docs/EXECUTION_SECURITY.md): прочитать до запуска чужого кода.
- [Изменения](CHANGELOG.md), [как выпустить пакеты](docs/RELEASE.md).
- [Карта проекта](docs/PROJECT_MAP.md), [статус задач](docs/BACKLOG.md), [правила для разработчиков](AGENTS.md).

## Лицензия

[MIT](LICENSE).
