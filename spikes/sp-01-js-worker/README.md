# SP-01: изолированный JS worker

Это эксперимент (spike), а не рабочий код. Его задача — проверить в настоящих браузерах,
можно ли безопасно запускать чужой JavaScript.

## Что проверяет стенд

Чужой код (код пользователя) запускается в отдельном потоке браузера — worker.
Worker живёт внутри iframe с другого сайта. Страница приложения (host) этот код не выполняет.

Стенд проверяет:

- работают обычные и асинхронные функции (`async`, `await`, `setTimeout`);
- бесконечный цикл останавливается по таймауту, страница при этом не зависает;
- отмена (cancel) действительно убивает worker;
- после таймаута или отмены следующий запуск работает;
- код не может ходить в сеть: ни `fetch`, ни WebSocket, ни импорт модулей с чужого адреса;
- у кода нет хранилищ и cookie страницы;
- подделанные сообщения отбрасываются;
- текст ошибок и логов не превращается в HTML.

## Как устроено

Один Node-скрипт `server.mjs` поднимает три адреса (origin). Зависимостей нет.

| Адрес | Роль |
|---|---|
| `http://localhost:5301` | host — доверенная страница. Ставит cookie `host_session=secret` (фальшивое значение) |
| `http://127.0.0.1:5302` | sandbox — страница-посредник `bootstrap.html`. Это другой сайт, cookie host сюда не попадают |
| `:5303` (`127.0.0.1` и `localhost`) | probe — ловушка. Записывает каждый запрос к себе |

Ловушкой считаются также `localhost:5301/api/secret` и любой путь sandbox, кроме двух файлов bootstrap.
Тесты читают записи ловушки через `/__admin/hits` с заголовком `x-sp01-admin: 1`.
Браузер не может отправить такой заголовок на чужой адрес без предварительного запроса,
а этот запрос сам попадёт в ловушку.

Путь кода:

1. Host создаёт `<iframe sandbox="allow-scripts">` без `allow-same-origin`.
   Значит у iframe «непрозрачный» origin (opaque origin, в сообщениях он виден как `null`).
2. Рукопожатие (handshake). Bootstrap шлёт `ready`. Host принимает его только от своего iframe
   (`event.source`), а не по origin. В ответ host передаёт одноразовый `nonce` и `MessagePort`.
   Bootstrap принимает только первый `connect` от родителя с origin host и отвечает `hello` с тем же `nonce`.
   Дальше весь обмен идёт через порт.
3. На каждый запуск bootstrap создаёт новый worker из `blob:` URL. Внутри worker стоит небольшой
   «харнесс» (harness). Он превращает код пользователя в `blob:` модуль, загружает его через `import()`,
   вызывает `solve` или `export default` и ждёт ответ.
4. Bootstrap следит за сроком (deadline, по умолчанию 3 с) и отменой. В обоих случаях вызывает
   `worker.terminate()`. На каждый запуск уходит ровно один итоговый ответ.
5. У host свой срок: срок запуска + 1 с. Если bootstrap не ответил, host удаляет iframe и создаёт новый
   (hard kill). Отмена должна подтвердиться за 1 с, иначе тоже hard kill.

Харнесс говорит с bootstrap через отдельный приватный `MessagePort`. Код пользователя этот порт не видит.
Сообщения через обычный `postMessage` worker bootstrap не читает совсем.

Логи: не больше 200 записей и 64 KiB. Лимиты проверяют и харнесс, и bootstrap, и host.
Результат: строка JSON до 256 KiB. Host показывает всё только через `textContent`.

### Заголовки

Host:

```text
Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'self';
  frame-src http://127.0.0.1:5302; img-src 'none'; style-src 'none'; worker-src 'none';
  object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
Referrer-Policy: no-referrer
```

Sandbox (`bootstrap.html` и `bootstrap.js`):

```text
Content-Security-Policy: default-src 'none'; script-src http://127.0.0.1:5302/bootstrap.js blob:;
  worker-src blob:; connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none';
  media-src 'none'; object-src 'none'; frame-src 'none'; child-src 'none'; manifest-src 'none';
  base-uri 'none'; form-action 'none'; frame-ancestors http://localhost:5301; sandbox allow-scripts
Referrer-Policy: no-referrer
X-Content-Type-Options: nosniff
Permissions-Policy: camera=(), microphone=(), geolocation=(), ... (всё выключено)
```

## Как запустить

Из корня репозитория:

```sh
pnpm install
pnpm --filter sp-01-js-worker exec playwright install firefox webkit   # один раз, ~150 МБ
pnpm spike:sp01
```

Chrome берётся установленный в системе (`channel: 'chrome'`). Playwright сам запускает и
останавливает `server.mjs`. Порты занимать заранее нельзя.

Порты меняются переменными `SP01_HOST_PORT`, `SP01_SANDBOX_PORT`, `SP01_PROBE_PORT`.
Внимание: адреса внутри тестов сети (`isolation.spec.mjs`) записаны для портов по умолчанию.

Открыть стенд руками:

```sh
pnpm --filter sp-01-js-worker start
```

Затем откройте `http://localhost:5301/`, нажмите Run. Остановить сервер: Ctrl+C.
Режимы только для тестов: `?mode=stuck` (bootstrap не следит за сроком), `?mode=spin`
(bootstrap блокирует свой поток на 2 с), `?mode=evil` (bootstrap шлёт плохие ответы).
Режим задаёт только адрес страницы host. Код пользователя его поменять не может.

Измеренные значения пишутся в `test-results/evidence-<браузер>.jsonl`.
Запись действий браузера (trace) сохраняется при падении теста. Для всех тестов: `pnpm spike:sp01 --trace on`.

## Результаты

Дата: 2026-12-04. macOS (Darwin 25.5.0), Node 26.0.0, Playwright 1.65.2.

| Браузер | Версия |
|---|---|
| Chrome (установленный, `channel: 'chrome'`) | 158.0.8127.108 |
| Firefox (сборка Playwright) | 159.0 |
| WebKit (сборка Playwright) | 27.2 |

Итог `pnpm spike:sp01`: 51 тест прошёл, из них 3 — ожидаемые провалы (помечены `test.fail`, см. ниже).

| № | Проверка | Chrome | Firefox | WebKit |
|---|---|---|---|---|
| 1 | sync, async, throw, reject, синтаксическая ошибка | да | да | да |
| 2 | `while(true)` в модуле, в функции, `for(;;) await null`: таймаут ровно в срок | да, 1501–1502 мс | да, 1500–1501 мс | да, 1501 мс |
| 2 | Наибольшая пауза таймера host во время цикла (порог 250 мс) | 33–61 мс | 17–81 мс | 21–23 мс (один раз 251 мс) |
| 2 | Клик по счётчику host во время цикла, затем новый запуск | да | да | да |
| 3 | Отмена: `cancelled`, один итог, поздних сообщений 0, worker закрыт | да | да | да |
| 2, 8 | После таймаута каждый worker закрыт (событие `close`) | да | да | да |
| 4 | Hard kill зависшего bootstrap: `timeout`, iframe пересоздан, новый запуск работает | да | да | да |
| 4b | Поток iframe занят 2 с: host отвечает? | да, 17 мс | **нет, 2008 мс** | **нет, 2007 мс** |
| 5 | Все попытки сети отклонены, ловушка: 0 запросов | да | да | да |
| 6 | IndexedDB, OPFS, cookieStore недоступны; cookie host не видна | да | да | да |
| 6 | `caches.open` недоступен | да | да | **нет: открывается** |
| 6 | Глобальная переменная и таймер из запуска A не видны в запуске B | да | да | да |
| 6b | Данные `caches` не переходят в следующий запуск | да | да | да |
| 7 | Подделки: чужой `ready`, второй `connect`, плохой bootstrap, подделка из кода | да | да | да |
| 8 | Поток логов: таймаут, 65 записей / 65 000 символов, флаг усечения; поток `postMessage` | да | да | да |
| 9 | `<img onerror>` в логе и ошибке показан как текст | да | да | да |
| 10 | Холодный старт (iframe + handshake) | 22–28 мс | 19–23 мс | 12–17 мс |
| 10 | Тёплый запуск `a + b` (медиана) | 2 мс | 3 мс | 1–3 мс |

Как доказано, что worker убит (п. 3, 4):

- код пишет в лог каждые 20 мс. После отмены bootstrap считает сообщения от старого worker: их 0;
- события Playwright `worker` / `close`: создано 1, закрыто 1 (отмена); создано 4, закрыто 4 (hard kill).
  Это работает во всех трёх браузерах, и для worker внутри iframe с другого сайта тоже.

После таймаута (п. 2 и 8) тесты тоже ждут событие `close` для каждого worker. Без `terminate()`
worker не закрывается никогда, и эти тесты падают (проверено: убрали `terminate()` в копии стенда,
в Chrome упали все три теста п. 2 и тест п. 8).

Закрытие не мгновенное. Время от результата `timeout` до события `close`:

| Случай | Chrome | Firefox | WebKit |
|---|---|---|---|
| Бесконечный цикл, поток логов | около 2,9 с | около 0 | около 0 |
| Поток `postMessage` | около 2,9 с | 1,9–3,9 с | около 0 |

Значит, в Chrome занятый worker может ещё около 3 с тратить процессор после `terminate()`.
Тест ждёт закрытия до 8 с.

### Ошибки попыток выйти в сеть (п. 5)

| Попытка | Chrome | Firefox | WebKit |
|---|---|---|---|
| `fetch` probe через 127.0.0.1 и localhost, `/api/secret` host, адрес sandbox | `TypeError: Failed to fetch` | `TypeError: NetworkError when attempting to fetch resource.` | `TypeError: Load failed` |
| `fetch('/relative')` | `Failed to parse URL` (база — `blob:null/...`) | `/relative is not a valid URL` | `URL is not valid` |
| XMLHttpRequest | событие error | событие error | событие error |
| WebSocket | событие error | `NS_ERROR_CONTENT_BLOCKED` | `SecurityError` |
| EventSource | событие error | событие error | `SecurityError` |
| `import()` с probe и с другого пути sandbox | `Failed to fetch dynamically imported module` | `error loading dynamically imported module` | `Importing a module script failed` |
| статический `import` с probe | ошибка загрузки модуля | ошибка загрузки модуля | ошибка загрузки модуля |
| `importScripts` | `NetworkError` | `NetworkError` | `NetworkError` |
| `new Worker(probe)` | `SecurityError: cannot be accessed from origin 'null'` | событие error | событие error |
| вложенный blob worker делает `fetch` | внутри: `Failed to fetch` | внутри: `NetworkError` | внутри: `Load failed` |
| WebTransport | не определён | `WebTransportError: connection rejected` | `WebTransportError` |
| `navigator.sendBeacon` | нет в worker | нет в worker | нет в worker |

Ловушка в каждом тесте (не только в тесте сети) записала 0 запросов.

## Что пошло не так, как задумано, и что изменено

1. **Module worker из `blob:` в Chrome не запускается.** Ошибка в консоли iframe:
   `Refused to cross-origin redirects of the top-level worker script.` В Firefox и WebKit работает.
   Решение: харнесс запускается как обычный (classic) worker. Код пользователя всё равно
   загружается как модуль через `import()`, это работает везде.
   Следствие: в classic worker есть `importScripts`. CSP его блокирует (см. таблицу).
2. **`script-src 'self'` слишком широкий.** `'self'` в iframe с opaque origin совпадает с адресом sandbox.
   Код пользователя смог сделать `import('http://127.0.0.1:5302/x.js')`: в Chrome и Firefox запрос
   дошёл до сервера (ловушка его записала), модуль загрузился. В WebKit был отклонён.
   Решение: вместо `'self'` указан точный файл `http://127.0.0.1:5302/bootstrap.js`.
   Повторить старое поведение: `SP01_SANDBOX_SCRIPT_SRC="'self'" pnpm spike:sp01`.
3. **CSP документа действует внутри blob worker и вложенного blob worker** во всех трёх браузерах.
   Отдельный заголовок для worker не нужен, потому что blob worker наследует политику страницы.
4. **WebKit: `caches.open()` работает в worker с opaque origin.** Проверка 6 в WebKit падает (ожидаемо).
   Проверка 6b показывает: записанное в одном запуске не видно в следующем, ни в том же iframe,
   ни в новом. Утечки состояния нет, но хранилище формально доступно.
5. **Если поток iframe занят, host зависает в Firefox и WebKit (проверка 4b).** Chrome выносит iframe
   с другого сайта в отдельный процесс. Сборки Playwright Firefox и WebKit этого не делают: host стоит 2 с.
   Bootstrap не выполняет чужой код в своём потоке, поэтому сейчас это не дыра. Но любая ошибка в
   bootstrap (тяжёлая проверка, большой лог) заморозит страницу. Hard kill host тут не поможет:
   его таймер тоже стоит. Настоящий Firefox с Fission не проверялся.
6. `'self'` для загрузки `bootstrap.js` в opaque iframe работал во всех трёх браузерах.
   Его заменили на точный путь только из-за п. 2.

## Ограничения

- Браузеры только через Playwright. Настоящий Safari не проверялся. Firefox и WebKit — сборки Playwright.
- Только `http` на `localhost`. В Chrome worker тут не считается защищённым контекстом (secure context),
  поэтому `caches` и `WebTransport` в нём просто нет. На `https` они появятся. Это нужно проверить отдельно.
- Порог отзывчивости 250 мс. Один раз из примерно 20 замеров WebKit показал 251 мс.
  Ещё один раз в WebKit клик по счётчику во время цикла не прошёл за 1 с.
  Тест может изредка падать на загруженной машине.
- Не проверены: исчерпание памяти, огромный результат через structured clone, навигация самого iframe,
  WebRTC (в worker его нет), DNS prefetch, несколько host на одной странице, реальный деплой на разные домены.
- Защита харнесса от подмены встроенных объектов кодом пользователя частичная
  (порт и `JSON.stringify` сохранены до запуска кода). Результат из браузера всё равно только `client_reported`.
- Режимы `stuck`, `spin`, `evil` и счётчики `sandboxStats` нужны только тестам. В рабочий код их не переносить.
