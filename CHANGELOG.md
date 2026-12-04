# Изменения

## Не выпущено

- `protocol`: необязательные тесты `optionalTestIds` (Q-4). Ответ с тестом не из обязательных и не из необязательных отклоняется (`unknown_test_id`).
- `protocol`: сообщения канала host ↔ sandbox и их проверка (`WIRE_VERSION`, `parseSandboxHello` и другие).
- `core`: controller передаёт `optionalTestIds` в запрос.
- Новый закрытый пакет `runner-js` и сайт `apps/sandbox`: iframe, рукопожатие, канал, заголовки.
- `apps/sandbox`: harness профиля `js-function@1` (ENG-011). Код ученика из `solution.js` выполняется в новом worker на каждый запуск, каждый тест получает новую копию модуля. Итог: `accepted`, `wrong_answer`, `compile_error`, `runtime_error` или `infrastructure_error`. В CSP sandbox добавлен `blob:` в `script-src` и `worker-src`. Логов пока нет.
- `apps/sandbox`: проверки для тестов `js-function@1` (ENG-012): `expect` с `toBe`, `toEqual`, `toBeCloseTo`, `toThrow`, `.not`, `.resolves`, `.rejects`. Проваленная проверка даёт `expected` и `actual` текстом. Ошибка в тесте не из `expect` теперь `phase: 'runtime'`, и если тест обязательный, весь запуск — `runtime_error` (раньше `wrong_answer`). Ответ больше лимита теперь сокращается (`truncated: true`), а не отклоняется.
- Тесты в браузерах: `pnpm test:e2e`.

## 0.1.0 — 2026-12-03

Первая версия. До 1.0 API может меняться.

Есть:

- `protocol`: формат сообщений, лимиты и проверка данных;
- `core`: выбор runner, запуск, отмена, лимиты времени, controller задачи;
- `react`: `ChallengeProvider` и `useChallenge` для React 19;
- `test-utils`: общие тесты для runner на Vitest 5.

Нет:

- runner, который выполняет код ученика;
- готовых кнопок, редактора и стилей;
- проверки на сервере;
- сборки CommonJS: пакеты только ESM.
