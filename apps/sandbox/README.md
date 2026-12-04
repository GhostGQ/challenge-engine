# sandbox

Отдельный сайт, на котором работает код ученика. Сейчас это только `bootstrap`: он делает рукопожатие с host и проверяет запросы. Сам код ученика пока не запускается: на каждый правильный запрос bootstrap отвечает `infrastructure_error` с сообщением «harness ещё нет» (`harness_unavailable`). Harness и worker появятся в ENG-011.

Схема и причины: [ADR-002](../../docs/adr/002-js-sandbox.md).

## Сборка

```sh
CE_ALLOWED_ORIGINS=https://app.example.com pnpm --filter sandbox build
```

Получится `dist/bootstrap.html` и `dist/bootstrap.js`. Это один обычный скрипт (не модуль), без встроенных скриптов.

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
default-src 'none'; script-src <точный URL bootstrap.js>; worker-src 'none';
connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none';
object-src 'none'; frame-src 'none'; child-src 'none'; manifest-src 'none';
base-uri 'none'; form-action 'none'; frame-ancestors <сайты host>; sandbox allow-scripts
```

- В `script-src` стоит точный адрес файла, а не `'self'`.
- В `frame-ancestors` те же сайты, что и в `CE_ALLOWED_ORIGINS`.
- В ENG-011 в `script-src` и `worker-src` добавится `blob:`, для worker с кодом ученика.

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
