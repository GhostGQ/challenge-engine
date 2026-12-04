# Backlog

Здесь только статусы. Описание и критерии задач: [ENGINE_ROADMAP.md](ENGINE_ROADMAP.md). Задачи, которых здесь нет, имеют статус TODO.

Статусы: TODO, REVIEW (сделано, ждёт владельца), DONE.

## 0.1.0

| ID | Задача | Статус | Примечание |
|---|---|---|---|
| ENG-001 | Workspace, TypeScript, lint, CI | DONE | [CI прошёл](https://github.com/GhostGQ/challenge-engine/actions/runs/46910645125) |
| ENG-002 | AGENTS.md, ADR, карта, backlog | DONE | ADR-001 принят |
| ENG-003 | Формат данных, схема, registry | DONE | [PR 1](https://github.com/GhostGQ/challenge-engine/pull/1), CI прошёл |
| ENG-004 | Состояния запуска, отмена, таймаут | DONE | [PR 2](https://github.com/GhostGQ/challenge-engine/pull/2), CI прошёл |
| ENG-005 | Playground с демонстрационным runner | DONE | [PR 3](https://github.com/GhostGQ/challenge-engine/pull/3), CI прошёл |
| ENG-006 | Общие тесты для runner | DONE | [PR 4](https://github.com/GhostGQ/challenge-engine/pull/4), CI прошёл |
| ENG-007 | Controller и React Provider | DONE | [PR 5](https://github.com/GhostGQ/challenge-engine/pull/5), CI прошёл |
| ENG-008 | Пробная установка пакетов | DONE | [PR 8](https://github.com/GhostGQ/challenge-engine/pull/8), CI прошёл |
| SP-06 | Установка в отдельный Vite-проект | DONE | [PR 8](https://github.com/GhostGQ/challenge-engine/pull/8), CI прошёл |

## 0.2.0

| ID | Задача | Статус | Примечание |
|---|---|---|---|
| SP-01 | Изолированный JS worker | DONE | Стенд `spikes/sp-01-js-worker`, [ADR-002](adr/002-js-sandbox.md) принят. Chromium: принять, Firefox и Safari: отложить |
| SP-05 | Monaco и модели файлов | DONE | Стенд `spikes/sp-05-monaco`, [ADR-008](adr/008-editor-monaco.md) принят: Monaco с правилами адаптера |
| ENG-010 | Sandbox, CSP и канал связи | DONE | [PR 12](https://github.com/GhostGQ/challenge-engine/pull/12), CI прошёл |
| ENG-011 | Worker и harness | DONE | [PR 13](https://github.com/GhostGQ/challenge-engine/pull/13), CI прошёл. Формат тестов: [ADR-009](adr/009-js-test-format.md) принят |
| ENG-012 | Проверки и «ожидалось / получено» | DONE | [PR 14](https://github.com/GhostGQ/challenge-engine/pull/14), CI прошёл |
| ENG-013 | Логи, ошибки и срок | DONE | [PR 15](https://github.com/GhostGQ/challenge-engine/pull/15), CI прошёл |
| ENG-014 | Редактор Monaco, снимок, запуск, отмена, сброс | DONE | [PR 16](https://github.com/GhostGQ/challenge-engine/pull/16), CI прошёл |
| ENG-015 | Задачи на JS и e2e | DONE | [PR 17](https://github.com/GhostGQ/challenge-engine/pull/17), CI прошёл |
| ENG-016 | Проверка безопасности JS | DONE | [PR 18](https://github.com/GhostGQ/challenge-engine/pull/18), CI прошёл. Открыто: cookie в Firefox, проверки развёртывания ENG-018 |
| ENG-017 | Готовый Workspace в npm | DONE | [PR 19](https://github.com/GhostGQ/challenge-engine/pull/19), CI прошёл. Перед выпуском поднять версию всех пакетов (RELEASE.md) |
| ENG-018 | Сборка sandbox и проверка версии | DONE | [PR 20](https://github.com/GhostGQ/challenge-engine/pull/20): пакет `@challenge-engine/sandbox` с командами `build` и `check`, проверка версии в runner-js, `pnpm test:deployed`, DEPLOY_SANDBOX.md. Развёрнут на Cloudflare Pages workflow `sandbox-deploy.yml`, по https `check` и 19 из 19 тестов в трёх браузерах |

## Решённые вопросы

| ID | Решение |
|---|---|
| Q-1 | Файлы тестов идут в запросе, поле `tests` |
| Q-2 | В результате есть поле `incomplete` |
| Q-3 | Передаётся фабрика. Она создаёт отдельный runner для каждого экрана |
| Q-4 | В запросе есть список необязательных тестов `optionalTestIds`. Ответ с ID не из обязательных и не из необязательных отклоняется |

## Открытые вопросы

Сейчас нет.
