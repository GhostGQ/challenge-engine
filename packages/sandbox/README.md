# @challenge-engine/sandbox

Сайт sandbox для `@challenge-engine/runner-js`: здесь выполняется код ученика. Пакет даёт готовый `bootstrap` и команду `challenge-engine-sandbox`, которая собирает папку для статического хостинга и проверяет развёрнутый сайт. Зависимостей нет, нужен Node 24+.

```sh
npx @challenge-engine/sandbox build --url https://ce-sandbox.pages.dev --hosts https://app.example.com
npx @challenge-engine/sandbox check https://ce-sandbox.pages.dev/0.2.0-1a2b3c4d/ --host https://app.example.com
```

`build` печатает адрес страницы sandbox. Его передают в `createJsRunner({ sandboxUrl })`. Пошагово для Cloudflare Pages и nginx, заголовки и правила: [DEPLOY_SANDBOX.md](https://github.com/GhostGQ/challenge-engine/blob/main/docs/DEPLOY_SANDBOX.md).

## Команды

`build --url <origin сайта sandbox> --hosts <origin,...> [--out <папка>] [--allow-http]`

- `--url` и `--hosts` — точные origin: схема, домен, порт, без пути. Только https.
- Sandbox не может быть одним из host. Тот же домен или поддомен host — отказ: sandbox нужен свой registrable domain.
- Пишет в `--out` (по умолчанию `sandbox-site`) папку `<версия>-<хеш>/` с `index.html`, `bootstrap.js` и `manifest.json`, а рядом `_headers` (Cloudflare Pages) и `nginx.conf` для всех папок версий в `--out`.
- В stdout только адрес страницы, остальное в stderr: `url=$(challenge-engine-sandbox build ...)`.

`check <адрес страницы> --host <origin> [--allow-http]`

- Скачивает страницу, `bootstrap.js` и `manifest.json`. Код выхода 1 и список ошибок, если что-то не так: заголовки, хеши, версия, host. Предупреждения кода выхода не меняют.

`--allow-http` — только для локальной разработки и тестов.

`@challenge-engine/sandbox/headers` экспортирует `sandboxHeaders` и `parseOrigins`: точные заголовки, по которым работают `build` и `check`.

## Что внутри

- `bootstrap`: делает рукопожатие с host, проверяет запросы и на каждый запуск создаёт новый worker. Сам код ученика не выполняет.
- `harness` (`src/harness.js`): работает внутри worker. Загружает тесты и код ученика, перехватывает `console`, запускает тесты и присылает результат каждого теста, а в конце — итоговое сообщение.
- `expect` (`src/expect.js`): проверки для тестов и безопасный вывод значений. Работает внутри worker.

Схема и причины: [ADR-002](https://github.com/GhostGQ/challenge-engine/blob/main/docs/adr/002-js-sandbox.md).

## Профиль `js-function`, версия 1

### Файл ученика

Код ученика — файл `solution.js`, ES-модуль. Тесты получают его экспорты.

Если в запросе нет `solution.js`, код не запускается: ответ `infrastructure_error` с кодом `missing_entry`.

Другие файлы ученика можно передать в запросе, но импортировать их нельзя: относительный `import './utils.js'` не сработает. Несколько файлов появятся в ENG-031.

### Файл тестов

Каждый файл из `tests.files` — ES-модуль. Файлы загружаются по порядку путей. Экспорт по умолчанию — функция, которая регистрирует тесты:

```js
export default ({ test, expect }) => {
  test('t1', 'sum(2, 3) равно 5', ({ solution }) => {
    expect(solution.sum(2, 3)).toBe(5);
  });
  test('t2', 'работает с Promise', async ({ solution }) => {
    await expect(solution.later()).resolves.toEqual({ ok: true });
  });
};
```

- `test(id, title, fn)`. `id` должен быть в `requiredTestIds` или `optionalTestIds`.
- `fn` может быть обычной или `async`. Тест прошёл, если `fn` завершилась без ошибки. Тест не прошёл, если она бросила ошибку или её Promise отклонён.
- Ошибка проверки `expect` — тест не прошёл в `phase: 'answer'`, с `expected` и `actual`. Любая другая ошибка — тест не прошёл в `phase: 'runtime'`, текст начинается с `Uncaught`.
- `solution` — экспорты `solution.js`.
- Регистрация синхронная: `test` вызывается сразу, а не после `await`.
- Тесты идут по порядку регистрации, по одному.
- Проверки: `toBe`, `toEqual`, `toBeCloseTo`, `toThrow`, `.not`, `.resolves`, `.rejects`. Подробно: [USAGE.md](https://github.com/GhostGQ/challenge-engine/blob/main/docs/USAGE.md#проверки).
- Забытый `await` перед `.resolves` или `.rejects` не теряет проверку: после теста harness ждёт все такие Promise этого теста.

Ошибки в тестах — это ошибки задачи, а не ученика. Ответ `infrastructure_error` с кодом `invalid_tests` и текстом, где назван тест или файл:

- неизвестный `id` или один `id` дважды;
- обязательный тест не зарегистрирован;
- файл тестов не загрузился или его экспорт по умолчанию не функция;
- функция регистрации бросила ошибку.

### Чистое состояние

- Каждый запуск — новый worker, а runner-js ещё и создаёт для него новый iframe. Глобальные переменные, таймеры, модули и `caches` одного запуска не видны следующему.
- Каждый тест получает новую копию модуля `solution.js`. Переменные уровня модуля в каждом тесте начинаются заново.
- Глобальные переменные worker (`self.x = 1`) общие для тестов одного запуска.

### Статусы

| Что случилось | Статус |
|---|---|
| Все обязательные тесты прошли. Необязательные могут не пройти | `accepted` |
| Хотя бы один обязательный тест бросил ошибку не из `expect` | `runtime_error`, код `test_threw`, тесты в ответе есть |
| Хотя бы один обязательный тест не прошёл проверку `expect` | `wrong_answer` |
| `solution.js` не загрузился, его код не начал выполняться: синтаксическая ошибка, импорт, который нельзя загрузить | `compile_error`, код `solution_not_loaded` |
| `solution.js` бросил ошибку при загрузке, в том числе отклонённый `await` верхнего уровня | `runtime_error`, код `solution_threw` |
| Ошибка вылетела из таймера, или отклонённый Promise никто не обработал (`Unhandled rejection: ...`) | `runtime_error`, код `solution_threw`, `incomplete: true`. Законченные тесты в ответе есть |
| Ошибка в тестах, нет `solution.js`, сломан worker или harness | `infrastructure_error` |
| Код работал дольше 3 секунд | `timeout`, код `time_limit`, `incomplete: true`. Это решает bootstrap: worker уничтожается, законченные тесты и логи в ответе есть |
| Вышел общий срок core (`totalMs`) или запуск отменён | `timeout` или `cancelled`. Это решает core, iframe удаляется, тестов в ответе нет |

У `compile_error` и `runtime_error` в `diagnostics` есть `file: 'solution.js'`. Строку и столбец дают не все браузеры: Firefox — строку и столбец, WebKit — только строку, Chromium — ничего.

### Лимиты

- Текст ошибки теста, `expected`, `actual` и сообщения — до 500 знаков, название теста — до 200. Длиннее обрезается.
- Тестов не больше 100, весь ответ не больше 256 КиБ (`LIMITS` из `protocol`). Если ответ не помещается, bootstrap убирает `expected` и `actual`, потом `message`, начиная с последних тестов, и ставит `truncated: true`.
- Логи: `console.log`, `info`, `warn`, `error`, `debug`. Один лог до 1000 знаков, всего до 200 логов и 64 КиБ. Остальное отбрасывается, `truncated: true`. Значения выводятся так же, как `expected` и `actual`: без геттеров и `toJSON`.
- Каждый лог bootstrap сразу пересылает host событием `log`. После лимита не пересылает ничего: поток сообщений на host ограничен.
- Если ответ не помещается в 256 КиБ и подробностей тестов не хватило, bootstrap убирает логи с конца.
- Время: 3 секунды с момента старта worker (`RUNTIME_MS` в `src/result.ts`). Это лимит профиля, из запроса он не берётся. Потом bootstrap вызывает `worker.terminate()` и отвечает `timeout` с тем, что успело закончиться. Так же кончается запуск, если код ученика вызвал `self.close()`.
- `totalMs` у host должен быть больше 3 секунд плюс подготовка, советуем 20 000 мс. Срок core — запасной: он удаляет iframe, если bootstrap не ответил.

### Чему верит bootstrap

Код ученика работает в том же worker, что и harness, и может подменить любые глобальные объекты. Поэтому:

- harness получает свой `MessagePort` до запуска кода ученика и сразу привязывает `postMessage`. Подмена `MessagePort.prototype.postMessage` на него не влияет;
- сообщения через `self.postMessage` bootstrap не слушает;
- bootstrap проверяет каждое сообщение worker и сам собирает итог (`src/result.ts`). Готовый результат из worker не пересылается. Лимиты логов bootstrap проверяет сам, даже если harness их уже соблюл. Неверное сообщение — `infrastructure_error` (`invalid_harness_message`). После итога worker уничтожается;
- результат всё равно `client_reported`: ученик управляет своим браузером и может подделать ответ.

### Как harness попадает в worker

`bootstrap.ts` импортирует `src/harness.js` как текст (`?raw` в Vite). Файл попадает в сборку как есть, без минификации и без связей с остальным кодом. Bootstrap создаёт из этого текста `blob:` и запускает обычный (classic) worker. Поэтому в `harness.js` нельзя использовать `import` и имена извне файла.

`src/expect.js` — ES-модуль без импортов. Bootstrap передаёт его текст (`?raw`) в worker вместе с запуском. Harness импортирует его из `blob:` до тестов и кода ученика, поэтому модуль запоминает встроенные функции (`Object.is`, `Map.prototype.entries` и другие) раньше, чем их можно подменить. Unit-тесты Vitest импортируют тот же файл напрямую: в тестах и в worker работает один и тот же код.

## Сборка пакета

```sh
pnpm --filter @challenge-engine/sandbox build
```

Vite собирает шаблон в `dist/`: `index.html`, `bootstrap.js` и `template.json` (версия, wire, профили). `bootstrap.js` — один обычный скрипт (не модуль), без встроенных скриптов, текст harness внутри. Вместо списка host в нём одна строка-заглушка. Сборка падает, если после минификации заглушка встречается не ровно один раз; `build` проверяет это ещё раз и вставляет точный список `--hosts`. Из адреса страницы и из сообщений список не берётся.

## Разработка и тесты

Сервер для разработки, тесты Playwright и поддельные sandbox лежат в [apps/sandbox](https://github.com/GhostGQ/challenge-engine/blob/main/apps/sandbox/README.md). Unit-тесты: `test/` (`pnpm test` в корне).
