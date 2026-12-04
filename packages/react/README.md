# @challenge-engine/react

Challenge Engine для React 19:

- `ChallengeWorkspace`: готовый экран задачи. Редактор, кнопки «Запустить», «Отменить», «Сбросить», статус, тесты и консоль.
- `ChallengeEditor`: только редактор. Без адаптера это обычный `<textarea>`, с адаптером, например `@challenge-engine/editor-monaco`, — Monaco.
- `ChallengeProvider` и hook `useChallenge`: свой интерфейс поверх controller.

Пакет не выполняет код. Это делает runner, например `@challenge-engine/runner-js`.

## Установка

```sh
npm install @challenge-engine/core @challenge-engine/react
```

## Пример

```tsx
import { ChallengeWorkspace, ruMessages } from '@challenge-engine/react';
import '@challenge-engine/react/styles.css';

<ChallengeWorkspace challenge={challenge} registry={registry} messages={ruMessages} onResult={save} />;
```

Стили: только классы `ce-*` и свойства `--ce-*`. Тема светлая или тёмная по системе, или `theme="light"` / `theme="dark"`.

## Документация

- [Как пользоваться](https://github.com/GhostGQ/challenge-engine/blob/main/docs/USAGE.md)
- [Как встроить в проект](https://github.com/GhostGQ/challenge-engine/blob/main/docs/INTEGRATION.md)
- [Правила безопасности](https://github.com/GhostGQ/challenge-engine/blob/main/docs/EXECUTION_SECURITY.md)

Лицензия: MIT.
