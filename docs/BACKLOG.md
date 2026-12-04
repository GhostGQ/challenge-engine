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
| SP-01 | Изолированный JS worker | REVIEW | Стенд `spikes/sp-01-js-worker`, [ADR-002](adr/002-js-sandbox.md) предложен. Chromium: принять, Firefox и Safari: отложить |
| SP-05 | Monaco и модели файлов | REVIEW | Стенд `spikes/sp-05-monaco`, [ADR-008](adr/008-editor-monaco.md) предложен: принять Monaco с правилами адаптера |

## Решённые вопросы

| ID | Решение |
|---|---|
| Q-1 | Файлы тестов идут в запросе, поле `tests` |
| Q-2 | В результате есть поле `incomplete` |
| Q-3 | Передаётся фабрика. Она создаёт отдельный runner для каждого экрана |

## Открытые вопросы

Решений пока нет, ниже только предложения.

| ID | Вопрос | Предложение | Нужно для |
|---|---|---|---|
| Q-4 | Какие ID разрешены необязательным тестам? Запрос перечисляет только обязательные, поэтому чужой ID не отличить | Добавить в запрос список необязательных тестов | ENG-010 |
