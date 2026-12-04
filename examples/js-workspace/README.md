# Пример: готовый экран для JavaScript

Проект, который пользуется пакетами так же, как сторонний: только публичные имена и exports, ничего из `apps/`.

- `ChallengeWorkspace` из `@challenge-engine/react` со стилями `styles.css`.
- Редактор `createMonacoEditor()` из `@challenge-engine/editor-monaco`. Workers Monaco задаёт страница (`src/main.tsx`).
- `createJsRunner` из `@challenge-engine/runner-js`. Адрес sandbox берётся из `VITE_SANDBOX_URL` при сборке.
- Две задачи (`src/challenges.ts`) — обычные объекты `ChallengeDefinition`, как будто пришли с сервера.
- Список под экраном показывает каждый вызов `onResult`.

## Запуск

В корне репозитория:

```sh
pnpm install --frozen-lockfile
pnpm --filter js-workspace dev
```

Страница: `http://localhost:5341`, sandbox: `http://127.0.0.1:5342`. Это разные сайты, как требует runner.

## Тесты

`pnpm --filter js-workspace test:e2e` собирает sandbox и страницу и проверяет их в Chromium, Firefox и WebKit. Эталонные решения лежат только в `e2e/`. Входят в корневой `pnpm test:e2e`.
