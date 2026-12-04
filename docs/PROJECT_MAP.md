# Карта проекта

Здесь только то, что уже есть в репозитории. Будущая структура описана в [CHALLENGE_ENGINE.md](CHALLENGE_ENGINE.md), раздел 2.

| Путь | Что это | Состояние |
|---|---|---|
| `packages/protocol` | Формат сообщений между частями системы | Типы, лимиты и проверка данных через `valibot`. Сообщения канала host ↔ sandbox (`wire.ts`) |
| `packages/core` | Ядро без интерфейса | Контракт runner, выбор runner по профилю, запуск с отменой и таймаутом, controller задачи (`createChallengeController`) |
| `packages/test-utils` | Общий набор тестов, который должен пройти каждый runner | Проверки контракта и тесты на сломанные runner |
| `packages/react` | Интеграция с React | `ChallengeProvider` и `useChallenge` поверх controller. Готовый экран `ChallengeWorkspace` (`src/workspace.tsx`), `ChallengeEditor` и контракт редактора `EditorAdapter` (`src/editor.tsx`), тексты `enMessages`/`ruMessages` (`src/messages.ts`), стили `styles.css` (классы `ce-*`) |
| `packages/runner-js` | Runner для JavaScript: iframe sandbox, рукопожатие, канал | Публикуемый, в npm с 0.2.0. Код ученика выполняет sandbox, [README](../packages/runner-js/README.md) |
| `packages/editor-monaco` | Адаптер редактора Monaco по ADR-008: один редактор, модель на файл, сразу передаёт каждую правку, сброс через правку модели | Публикуемый, в npm с 0.2.0. Без React. Вход `src/index.ts` (`createMonacoEditor`) без Monaco, Monaco грузится лениво из `src/workspace.ts` (`createMonacoWorkspace`, путь `/workspace`). Тесты: `packages/editor-monaco/test` |
| `apps/sandbox` | Отдельный сайт sandbox: `bootstrap`, harness для worker (`src/harness.js`), проверки `expect` (`src/expect.js`), сборка итога (`src/result.ts`), заголовки, сервер для разработки, тесты Playwright и Vitest | Профиль `js-function@1`. [README](../apps/sandbox/README.md), `pnpm test:e2e`. Gate безопасности: тесты с тегом `@security` во всех `e2e/*.spec.mjs`, свои проверки в `e2e/security.spec.mjs`, `pnpm test:security` |
| `apps/playground` | Демо страницы задачи | Описание, редактор (`editor-monaco`) и тесты. Без `VITE_SANDBOX_URL` (GitHub Pages, `pnpm build`) код не запускается, ответ задан сценарием. С ним задачи на JavaScript (`src/js-problems.tsx`: sum, once, debounce, promiseAll) идут в настоящий runner (`pnpm dev`). Тесты Playwright в `e2e/`, эталонные решения только там (`e2e/fixtures.spec.mjs`) |
| `examples/js-workspace` | Отдельный потребитель пакетов: `ChallengeWorkspace` + Monaco + `runner-js`, две задачи на JavaScript как данные с сервера | Только публичные имена пакетов. `pnpm --filter js-workspace dev`. Тесты Playwright в `e2e/`, эталонные решения только там |
| `README.md` | Что это, состояние, быстрый старт | Заполнено |
| `docs/USAGE.md` | Как пользоваться библиотекой | Заполнено |
| `docs/INTEGRATION.md` | Как встроить в другой проект | Заполнено |
| `docs/` | Спецификации, карта, backlog | Заполнено |
| `docs/adr/` | Важные решения | ADR-001, ADR-002, ADR-006, ADR-008, ADR-009 приняты |
| `.github/workflows/ci.yml` | Автоматические проверки на GitHub | Работает. `pnpm audit` (high и выше), тесты e2e в Chromium и Firefox, в том числе gate `@security` |
| `.github/workflows/pages.yml` | Публикация playground на GitHub Pages | Только ручной запуск, [страница открыта](https://ghostgq.github.io/challenge-engine/) |
| `.github/workflows/release.yml` | Публикация пакетов в npm | Только ручной запуск, ещё не запускался. Перед публикацией `pnpm audit` и `pnpm test:security` в Chromium и Firefox |
| `spikes/sp-01-js-worker` | Эксперимент SP-01: запуск чужого JS в изолированном worker | Стенд и тесты Playwright, `pnpm spike:sp01`. Не в CI, не в пакетах |
| `spikes/sp-05-monaco` | Эксперимент SP-05: редактор Monaco, модели файлов, снимок, очистка | Стенд и тесты Playwright, `pnpm spike:sp05`. Не в CI, не в пакетах |
| `scripts/smoke.mjs` | Проверка архивов в новом проекте | Запускается через `pnpm smoke` |
| `docs/RELEASE.md` | Как выпустить пакеты | Заполнено |
| `CHANGELOG.md`, `LICENSE` | Изменения и лицензия MIT | Последняя версия в списке: 0.1.0 |
| `AGENTS.md` | Правила работы | Заполнено |
| `CLAUDE.md` | Подключает AGENTS.md в Claude Code | Одна строка |

## Связи

```text
playground → react → core → protocol
playground → core
playground → editor-monaco → core
playground → runner-js → core
playground (тесты) → test-utils → core
js-workspace → react, editor-monaco, runner-js, core
react → core → protocol
runner-js → core
sandbox → protocol
sandbox (тесты e2e) → runner-js, core
```

## Как собирается

- `tsc -b` собирает пакеты по порядку и кладёт результат в `dist/`.
- Пакеты видят друг друга через `exports`, то есть через `dist/`, а не через исходники.
- Поэтому команды `lint`, `test`, `typecheck`, `build` и `dev` сначала запускают `tsc -b`.
- Тесты лежат в `packages/*/test` и в `dist/` не попадают. Их типы проверяет `tsconfig.check.json`.
- Новый пакет нужно добавить в `references` файла `tsconfig.check.json`.
- `apps/sandbox` собирается через Vite в один скрипт `dist/bootstrap.js`. `src/harness.js` и `src/expect.js` попадают в него как текст (`?raw`). Тесты e2e собирают свою копию в `apps/sandbox/e2e/dist`.
- Тесты Vitest для sandbox лежат в `apps/sandbox/test`, их типы проверяет `tsconfig.json` самого sandbox.
- Тесты e2e playground собирают sandbox и playground в `apps/playground/e2e/dist`. Страница на `localhost:5331`, sandbox на `127.0.0.1:5332`.
- Тесты e2e `examples/js-workspace` собирают sandbox и страницу в `examples/js-workspace/e2e/dist`. Страница на `localhost:5341`, sandbox на `127.0.0.1:5342`.
- `react/styles.css` не проходит через `tsc`: он лежит в корне пакета и публикуется как есть.
- `pnpm dev`: sandbox собирается с `CE_ALLOWED_ORIGINS=http://localhost:5173` и работает на `127.0.0.1:5320`, playground получает `VITE_SANDBOX_URL`.
