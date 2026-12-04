# Изменения

## Не выпущено

- `protocol`: необязательные тесты `optionalTestIds` (Q-4). Ответ с тестом не из обязательных и не из необязательных отклоняется (`unknown_test_id`).
- `protocol`: сообщения канала host ↔ sandbox и их проверка (`WIRE_VERSION`, `parseSandboxHello` и другие).
- `core`: controller передаёт `optionalTestIds` в запрос.
- Новый закрытый пакет `runner-js` и сайт `apps/sandbox`: iframe, рукопожатие, канал, заголовки. Код ученика пока не выполняется, ответ — `infrastructure_error`.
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
