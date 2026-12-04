# sandbox

Отдельный сайт, на котором работает код ученика. Здесь два файла:

- `bootstrap`: делает рукопожатие с host, проверяет запросы и на каждый запуск создаёт новый worker. Сам код ученика не выполняет.
- `harness` (`src/harness.js`): работает внутри worker. Загружает тесты и код ученика, перехватывает `console`, запускает тесты и присылает результат каждого теста, а в конце — итоговое сообщение.
- `expect` (`src/expect.js`): проверки для тестов и безопасный вывод значений. Работает внутри worker.

Схема и причины: [ADR-002](../../docs/adr/002-js-sandbox.md).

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
- Проверки: `toBe`, `toEqual`, `toBeCloseTo`, `toThrow`, `.not`, `.resolves`, `.rejects`. Подробно: [USAGE.md](../../docs/USAGE.md#проверки).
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

## Сборка

```sh
CE_ALLOWED_ORIGINS=https://app.example.com pnpm --filter sandbox build
```

Получится `dist/bootstrap.html` и `dist/bootstrap.js`. Это один обычный скрипт (не модуль), без встроенных скриптов. Текст harness лежит внутри `bootstrap.js`.

`CE_ALLOWED_ORIGINS` — список сайтов host через запятую. Каждый — точный origin: схема, домен и порт, без пути. Bootstrap принимает `ce:connect` только от этих сайтов. Список зашит в сборку. Из адреса страницы и из сообщений он не берётся.

Без `CE_ALLOWED_ORIGINS` сборка не примет ни один host.

## Заголовки

Это контракт развёртывания. Окончательно его закрепит ENG-018.

Оба файла, `bootstrap.html` и `bootstrap.js`, отдаются с такими заголовками:

| Заголовок | Значение |
|---|---|
| `Content-Security-Policy` | См. ниже |
| `Referrer-Policy` | `no-referrer` |
| `X-Content-Type-Options` | `nosniff` |
| `Permissions-Policy` | Всё выключено: `camera=()`, `microphone=()`, `geolocation=()` и другие |
| `Cache-Control` | `no-store` |

CSP:

```text
default-src 'none'; script-src <точный URL bootstrap.js> blob:; worker-src blob:;
connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none';
object-src 'none'; frame-src 'none'; child-src 'none'; manifest-src 'none';
base-uri 'none'; form-action 'none'; frame-ancestors <сайты host>; sandbox allow-scripts
```

- В `script-src` стоит точный адрес файла, а не `'self'`.
- В `frame-ancestors` те же сайты, что и в `CE_ALLOWED_ORIGINS`.
- `blob:` в `script-src` и `worker-src` нужен для worker и модулей запуска: harness, `solution.js`, файлы тестов. Их создаёт только bootstrap.
- Worker наследует этот CSP. Поэтому `connect-src 'none'` закрывает сеть и для кода ученика. Это проверяет тест.

Точные заголовки собирает [headers.mjs](headers.mjs). Его используют `serve.mjs` и тесты.

Правила для сайта sandbox:

- Отдельный домен, не поддомен приложения. Разные порты одного домена cookie не разделяют.
- Никаких cookie на этом домене. Firefox (сборка Playwright) отправляет cookie сайта sandbox с `SameSite=None` даже из iframe с непрозрачным origin. Это показал тест.
- Сервер отдаёт только эти два файла. Всё остальное — 404, без CORS.

## Локальный запуск

```sh
pnpm --filter sandbox build
CE_ALLOWED_ORIGINS=http://localhost:5173 pnpm --filter sandbox serve
```

Сервер слушает `http://127.0.0.1:5320`. Порт меняется через `CE_SANDBOX_PORT`, публичный адрес — через `CE_SANDBOX_ORIGIN`. Список сайтов на сервере и в сборке должен совпадать.

## Тесты

```sh
pnpm test:e2e
```

Тесты Playwright лежат в `e2e/`. Они собирают sandbox для тестового host `http://localhost:5321` в `e2e/dist` и проверяют его в Chromium, Firefox и WebKit. Поддельные sandbox (`e2e/fake`) нужны только тестам и в сборку не попадают.

Порты тестов: 5321 host, 5322 sandbox, 5323 поддельные sandbox, 5324 журнал запросов.
