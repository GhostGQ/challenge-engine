# Карта проекта

Здесь только то, что уже есть в репозитории. Будущая структура описана в [CHALLENGE_ENGINE.md](CHALLENGE_ENGINE.md), раздел 2.

| Путь | Что это | Состояние |
|---|---|---|
| `packages/protocol` | Формат сообщений между частями системы | Типы, лимиты и проверка данных через `valibot`. Сообщения канала host ↔ sandbox (`wire.ts`) |
| `packages/core` | Ядро без интерфейса | Контракт runner, выбор runner по профилю, запуск с отменой и таймаутом, controller задачи (`createChallengeController`) |
| `packages/test-utils` | Общий набор тестов, который должен пройти каждый runner | Проверки контракта и тесты на сломанные runner |
| `packages/react` | Интеграция с React | `ChallengeProvider` и `useChallenge` поверх controller |
| `packages/runner-js` | Runner для JavaScript: iframe sandbox, рукопожатие, канал | Закрытый пакет, не публикуется до 0.2.0. Код ученика выполняет sandbox, [README](../packages/runner-js/README.md) |
| `apps/sandbox` | Отдельный сайт sandbox: `bootstrap`, harness для worker (`src/harness.js`), проверки `expect` (`src/expect.js`), сборка итога (`src/result.ts`), заголовки, сервер для разработки, тесты Playwright и Vitest | Профиль `js-function@1`. [README](../apps/sandbox/README.md), `pnpm test:e2e` |
| `apps/playground` | Демо страницы задачи | Описание, редактор Monaco и тесты. Код не запускается, ответ задан сценарием |
| `README.md` | Что это, состояние, быстрый старт | Заполнено |
| `docs/USAGE.md` | Как пользоваться библиотекой | Заполнено |
| `docs/INTEGRATION.md` | Как встроить в другой проект | Заполнено |
| `docs/` | Спецификации, карта, backlog | Заполнено |
| `docs/adr/` | Важные решения | ADR-001, ADR-002, ADR-006, ADR-008, ADR-009 приняты |
| `.github/workflows/ci.yml` | Автоматические проверки на GitHub | Работает. Тесты e2e идут в Chromium и Firefox |
| `.github/workflows/pages.yml` | Публикация playground на GitHub Pages | Только ручной запуск, [страница открыта](https://ghostgq.github.io/challenge-engine/) |
| `.github/workflows/release.yml` | Публикация пакетов в npm | Только ручной запуск, ещё не запускался |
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
playground (тесты) → test-utils → core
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
