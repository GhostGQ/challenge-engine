# ADR-002: где и как запускается код JavaScript

Дата: 2026-12-04. Статус: **предложено**. Принимает владелец проекта.

Здесь решена только часть ADR-002 из [общего списка](../CHALLENGE_ENGINE.md#11-открытые-решения--adr): схема изоляции и CSP. Формат тестов (test DSL) решим в ENG-011 и ENG-012.

Основание: эксперимент SP-01. Стенд, тесты и полная таблица результатов лежат в [spikes/sp-01-js-worker](../../spikes/sp-01-js-worker/README.md).

## Проблема

Код ученика нельзя выполнять на странице приложения (host). Нужна среда, в которой код:

- не видит cookie, хранилища и DOM приложения;
- не может ходить в сеть;
- останавливается по таймауту и отмене, даже если завис;
- не оставляет следов для следующего запуска.

Страница приложения при этом не должна зависать.

## Решение

```text
host (сайт приложения)
  └─ iframe sandbox="allow-scripts", другой сайт, строгий CSP в HTTP-заголовках
       └─ bootstrap: наш маленький скрипт, сам код ученика не выполняет
            └─ новый worker на каждый запуск (blob:, обычный, не module)
                 └─ код ученика как ES-модуль: blob: + import()
```

1. **Iframe с другого сайта.** Атрибут `sandbox="allow-scripts"` без `allow-same-origin`. Origin получается «непрозрачным» (opaque): нет cookie, IndexedDB, OPFS, а в Chrome и Firefox нет и `caches`.
2. **Новый worker на каждый запуск.** Создаётся из `blob:` URL, код harness встроен в `bootstrap.js`. Worker обычный (classic): module worker из `blob:` в таком iframe Chrome 158 не запускает. Код ученика всё равно загружается как ES-модуль через `import()`.
3. **Остановка в два уровня.**
   - Bootstrap следит за сроком и отменой и вызывает `worker.terminate()`.
   - У host свой срок, длиннее на 1 с. Если bootstrap не ответил, host удаляет iframe и создаёт новый.
   - На каждый запуск приходит ровно один итоговый ответ. Поздние ответы и ответы с чужим `runId` отбрасываются.
4. **Рукопожатие.**
   - Bootstrap шлёт `ready`. Host принимает его только от своего iframe (`event.source`), а не по origin: у iframe origin равен `null`.
   - Host передаёт одноразовый `nonce` и свой `MessagePort`.
   - Bootstrap принимает только первый `connect` от родителя с точным origin host и отвечает `hello` с тем же `nonce`.
   - Дальше весь обмен идёт через порт. Обе стороны проверяют форму и размер каждого сообщения.
5. **CSP sandbox в HTTP-заголовках**, для `bootstrap.html` и `bootstrap.js`:

   ```text
   default-src 'none'; script-src <точный URL bootstrap.js> blob:; worker-src blob:;
   connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none';
   object-src 'none'; frame-src 'none'; child-src 'none'; manifest-src 'none';
   base-uri 'none'; form-action 'none'; frame-ancestors <origin host>; sandbox allow-scripts
   ```

   Плюс `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff` и `Permissions-Policy`, где всё выключено.
   В `script-src` стоит точный адрес файла, а не `'self'`.
6. **CSP host** без `unsafe-eval`. Host не вызывает `eval`, `Function` и не создаёт скрипты из `blob:`.

## Почему

| Вариант | Итог |
|---|---|
| Worker прямо в host | Запрещено правилами: код ученика попадает на origin приложения |
| Iframe с `allow-same-origin` | Отказ: worker получает хранилища sandbox, данные одного запуска видны следующему |
| Module worker из `blob:` | Отказ: в Chrome 158 не запускается (`Refused to cross-origin redirects of the top-level worker script`) |
| `script-src 'self'` | Отказ: в Chrome и Firefox код ученика загрузил модуль с адреса sandbox, ловушка записала запрос |
| Один worker на все запуски | Отказ: глобальные переменные и таймеры переживают запуск |

Что подтвердил стенд в Chrome 158, Firefox 159 и WebKit 27.2 (сборки Playwright):

- `fetch`, XHR, WebSocket, EventSource, `import()`, `importScripts`, вложенные worker и WebTransport не прошли. Ловушка не получила ни одного запроса.
- CSP документа наследуют и worker, и вложенные blob-worker.
- Три вида бесконечного цикла остановлены вовремя, через 1500 мс. Следующий запуск работает.
- Отмена и hard kill host работают. Поздние и поддельные сообщения отброшены.
- Логи ограничены, текст ошибок не превращается в HTML.
- Холодный старт 12–28 мс, повторный запуск 1–3 мс.

## Итог по браузерам

| Браузер | Решение | Почему |
|---|---|---|
| Chromium (Chrome 158) | **Принять** | Все проверки прошли. Iframe работает в отдельном процессе: занятый bootstrap не тормозит host |
| Firefox | **Отложить** | Сеть и хранилища закрыты. Но в сборке Playwright iframe делит главный поток с host: если bootstrap занят 2 с, host тоже стоит 2 с. Нужна проверка в обычном Firefox с Fission |
| WebKit / Safari | **Отложить** | То же с потоком. Плюс `caches.open` в worker открывается. Между запусками данные не сохранились, но настоящий Safari не проверен |

Отдельная находка: `terminate()` останавливает занятый worker не мгновенно. Между ответом `timeout` и закрытием worker прошло около 2,85 с в Chrome (бесконечный цикл, поток логов) и до 3,9 с в Firefox (поток `postMessage`). Ответ ученику приходит вовремя, но процессор ещё несколько секунд занят. Тест падает, если worker не закрылся за 8 с.

Код ученика в bootstrap не выполняется, поэтому общий поток не даёт ему выйти наружу. Но отсюда правило: bootstrap должен оставаться маленьким, без тяжёлой работы на своём потоке.

## Последствия

- ENG-010, ENG-011, ENG-013 и ENG-016 строятся по этой схеме. Код стенда в пакеты не копируется как есть.
- Тестовые режимы стенда (`?mode=stuck|spin|evil`, `stats`) в рабочий код не попадают.
- Перед выпуском JS-профиля нужно ещё проверить:
  - развёртывание по https на настоящем отдельном домене. На http Chrome скрывает `caches` и WebTransport, на https их нужно перепроверить;
  - обычные Firefox и Safari;
  - нехватку памяти и огромные сообщения. Стенд их не проверял;
  - самостоятельную навигацию iframe;
  - несколько host на одной странице.
- Результат по-прежнему `client_reported`: ученик управляет своим браузером и может подделать ответ.

## Когда пересмотреть

- Chrome начнёт запускать module worker из `blob:` в opaque iframe.
- Обычный Firefox или Safari не пройдут проверку отзывчивости host.
- Понадобится доступ к сети для задач. Тогда нужно новое решение, а не ослабление CSP.
