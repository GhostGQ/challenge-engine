# Изменения

## 0.2.0 — 2026-12-04

Первый выпуск с запуском JavaScript: runner работает в отдельном sandbox, есть готовый экран `ChallengeWorkspace` и редактор Monaco. Пакеты `runner-js`, `editor-monaco` и `sandbox` впервые в npm.

- `protocol`: необязательные тесты `optionalTestIds` (Q-4). Ответ с тестом не из обязательных и не из необязательных отклоняется (`unknown_test_id`).
- `protocol`: сообщения канала host ↔ sandbox и их проверка (`WIRE_VERSION`, `parseSandboxHello` и другие).
- `core`: controller передаёт `optionalTestIds` в запрос.
- Новый пакет `runner-js` и сайт `apps/sandbox`: iframe, рукопожатие, канал, заголовки.
- `apps/sandbox`: harness профиля `js-function@1` (ENG-011). Код ученика из `solution.js` выполняется в новом worker на каждый запуск, каждый тест получает новую копию модуля. Итог: `accepted`, `wrong_answer`, `compile_error`, `runtime_error` или `infrastructure_error`. В CSP sandbox добавлен `blob:` в `script-src` и `worker-src`. Логов пока нет.
- `apps/sandbox`: проверки для тестов `js-function@1` (ENG-012): `expect` с `toBe`, `toEqual`, `toBeCloseTo`, `toThrow`, `.not`, `.resolves`, `.rejects`. Проваленная проверка даёт `expected` и `actual` текстом. Ошибка в тесте не из `expect` теперь `phase: 'runtime'`, и если тест обязательный, весь запуск — `runtime_error` (раньше `wrong_answer`). Ответ больше лимита теперь сокращается (`truncated: true`), а не отклоняется.
- `apps/sandbox`: логи, время и ошибки (ENG-013). `console.log` и другие уровни попадают в `logs` и сразу приходят на host событиями: до 1000 знаков в логе, до 200 логов и 64 КиБ. У запуска 3 секунды: потом worker уничтожается, ответ `timeout` (`time_limit`) с тестами, которые успели закончиться. Необработанный отклонённый Promise даёт `runtime_error` (`Unhandled rejection: ...`). Забытый `await` перед `.resolves` и `.rejects` больше не теряет проверку. Совет: `totalMs` для JavaScript не меньше 20 000 мс.
- Новый пакет `editor-monaco` (ENG-014): адаптер Monaco по ADR-008.
- `runner-js`: каждый запуск идёт в новом iframe с новым рукопожатием (ENG-016). Причина: в WebKit данные Cache Storage одного запуска были видны следующему. Цена около 5 мс на запуск.
- Проверка безопасности: `pnpm test:security`. Её проходит и выпуск пакетов. В CI добавлен `pnpm audit`.
- `dompurify` поднят до 3.5.1 через override: monaco-editor 0.58.0 тянет уязвимую 3.4.17.
- Тесты в браузерах: `pnpm test:e2e`.
- `react`: готовый экран `ChallengeWorkspace` (ENG-017): редактор, «Run», «Cancel», «Reset», Ctrl+Enter, статус, тесты, сообщения и консоль, всё текстом. `ChallengeEditor` и контракт редактора `EditorAdapter`; без адаптера — `<textarea>`. Тексты `enMessages` (по умолчанию) и `ruMessages`, свойство `messages`. Стили `@challenge-engine/react/styles.css`: классы `ce-*`, свойства `--ce-*`, светлая и тёмная тема.
- `editor-monaco`: `createMonacoEditor()` для `ChallengeWorkspace`. Monaco загружается лениво, вход пакета можно импортировать на сервере. **Несовместимо:** `createMonacoWorkspace` теперь в `@challenge-engine/editor-monaco/workspace`.
- `runner-js` и `editor-monaco` больше не `private` и теперь в npm.
- Пример стороннего проекта `examples/js-workspace` с тестами Playwright; `pnpm smoke` проверяет все шесть пакетов и рендеринг `ChallengeWorkspace` на сервере.
- Новый пакет `@challenge-engine/sandbox` (ENG-018): sandbox из `apps/sandbox` переехал в `packages/sandbox` и теперь в npm. Команда `challenge-engine-sandbox build` собирает папку для статического хостинга: `<версия>-<хеш>/` с `index.html`, `bootstrap.js` (список host вшит при сборке) и `manifest.json`, плюс `_headers` для Cloudflare Pages и `nginx.conf`. `challenge-engine-sandbox check` проверяет развёрнутый сайт. Как развернуть: `docs/DEPLOY_SANDBOX.md`. `apps/sandbox` остался стендом для тестов.
- **Несовместимо:** адрес sandbox теперь страница версии, например `https://sandbox.example.com/0.2.0-1a2b3c4d/`, а не `.../bootstrap.html`. `CE_ALLOWED_ORIGINS` и `vite build` в `apps/sandbox` больше нет: список host задаёт `--hosts`. Заголовок `Cache-Control` файлов sandbox теперь `public, max-age=31536000, immutable` вместо `no-store`.
- `runner-js`: проверка версии sandbox при рукопожатии. `hello.runtime` должен входить в `^MIN_SANDBOX_RUNTIME` (сейчас `0.2.0`), иначе `Incompatible sandbox`. Экспорт `MIN_SANDBOX_RUNTIME` и `isSupportedSandboxRuntime`.
- `pnpm test:deployed`: проверка настоящего развёртывания sandbox в Chromium, Firefox и WebKit. Workflow Pages берёт адрес sandbox из переменной репозитория `SANDBOX_URL`, без неё demo как раньше.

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
