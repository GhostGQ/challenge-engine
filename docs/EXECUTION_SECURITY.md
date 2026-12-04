# Execution Security — самостоятельная библиотека

Дата: 2026-12-02. Статус: проект требований и модели угроз; не аудит существующей реализации.
Связанные документы: [CHALLENGE_ENGINE.md](CHALLENGE_ENGINE.md), [ENGINE_ROADMAP.md](ENGINE_ROADMAP.md).

## 1. Цели и модель доверия

Challenge Engine исполняет недоверенный код внутри приложений интеграторов. Защищаем сессию и данные платформы, платный контент, целостность UI, доступность приложения, приватность исходников и инфраструктуру. Локальная проверка образовательная; пользователь управляет своим браузером, может изменить результаты, прочитать публичные тесты и автоматизировать попытки. Не обещаем доказательства самостоятельности решения и не пытаемся обнаруживать внешнее использование ИИ. Серверная аттестация вне пилота.

Доверенные компоненты: host приложение, pipeline публикации, author-reviewed fixtures, реестр профилей, инфраструктура выдачи контента. Недоверенные: пользовательский source, ответы runner, console output, runtime errors, результаты на клиенте, любые HTML из preview, файлы и metadata до валидации. Даже авторский тест исполняется внутри ограниченной среды. Не передавать sandbox секреты даже если он считается доверенным по происхождению.

## 2. Границы исполнения

Отдельный origin, предпочтительно отдельный registrable domain/site, без cookies приложения, авторизационных заголовков, shared storage, пользовательских данных и credentials. В dev использовать раздельные origin (порты), но дополнительно проверить реальные cross-site deployment и cookie boundaries: разные порты не разделяют cookies. Host API запрещает credentialed CORS для sandbox, проверяет auth/authz и CSRF независимо от CORS. Cookies host — host-only, Secure, HttpOnly, подходящий SameSite; не использовать широкую Domain cookie. Sandbox не обслуживает приложение и не имеет API с привилегиями.

```mermaid
flowchart LR
  H[Trusted Host] -->|Validated request via channel| B[Sandbox bootstrap: separate site]
  B --> W[Disposable Worker: JS/TS]
  B --> F[Disposable DOM context: React]
  W -->|Untrusted result| H
  F -->|Untrusted result| H
  H --> A[Host API: auth and access checks]
```

JS/TS: worker запускается только внутри изолированного origin; не `eval`/Function в host. Worker не является полной security boundary: потенциально доступны network, storage, imports. TypeScript компилятор работает вне main thread host. React: sandbox iframe, минимальные разрешения; по умолчанию `allow-scripts` без `allow-same-origin` для недоверенного DOM. Если broker требует собственного origin для загрузки worker/assets, отделить его от недоверенного iframe; любое исключение ADR и security review, никогда не сочетать `allow-scripts allow-same-origin` с контентом origin host. Нельзя считать `iframe` гарантией выделенного процесса или остановки CPU. Запрещено подключать preview через same-origin `srcdoc` без sandbox, выдавать top-navigation, popups, forms, downloads, доступ к устройствам. Не доверять изоляции стороннего bundler по одному факту использования библиотеки.

## 3. Политика сети, CSP и браузерных разрешений

Цель: отсутствие произвольных исходящих запросов из пользовательского кода, доступа к API и внешних ресурсов. CSP задаётся HTTP-заголовками для документов и worker scripts; проверить фактическое наследование политики blob workers. Строгая политика для host отдельно, никакого `unsafe-eval` в host. Sandbox policy starting point (не готовая к деплою конфигурация; уточняется после spike):

```text
Content-Security-Policy:
  default-src 'none';
  connect-src 'none';
  object-src 'none';
  base-uri 'none';
  form-action 'none';
  img-src 'none';
  font-src 'none';
  media-src 'none';
  frame-ancestors https://<approved-host>;
  script-src <only-reviewed-runtime-assets>;
  worker-src <only-reviewed-worker-sources>;
```

Конкретные hash/nonce/source expressions задаются отдельно для bootstrap, worker и DOM frame. `frame-src`, style-src и локальные изображения — только минимально необходимые для конкретного профиля. Любой `unsafe-eval`, blob URL или разрешение inline styles — только в изолированном контексте при обосновании и проверке. Профиль не может менять заголовки. Permissions-Policy и Referrer-Policy (`no-referrer`) ограничивают сенсоры и утечки referrer. Запретить service worker регистрацию недоверенным кодом (opaque origin либо проверенный способ изоляции), динамическое получение пакетов и произвольные remote imports.

Важно: CSP и iframe не дают универсальной гарантии нулевого egress. Проверять навигацию самого iframe, WebRTC, сетевые и resource-loading каналы, загрузку скриптов/worker, разрешения browser API; запрет top-navigation недостаточен для self-navigation. Не выдавать чувствительные данные в sandbox даже при CSP. Если нельзя обеспечить требуемое ограничение в поддерживаемом браузере, применять более ограниченный execution runtime или серверную песочницу; не выпускать профиль с неподтверждённой изоляцией. Не принимать в качестве доказательства только подмену fetch/window API: обход возможен через другие API.

## 4. Межконтекстный протокол

Host создаёт отдельный канал на запуск (MessageChannel предпочтительно). Для bootstrap проверять `event.source` и точный `event.origin`, если известен; opaque origin сериализуется как `null`, поэтому проверять identity конкретного iframe, одноразовый nonce handshake, передавать port один раз и закрывать после handshake. Не использовать wildcard для чувствительных данных; если opaque origin требует `targetOrigin='*'` для bootstrap, отправлять только минимальные публичные данные в конкретный `WindowProxy`, после проверки handoff работать через выделенный port. Не использовать `null` как доверенный origin сам по себе.

Handshake согласует wire version, runtime release, поддерживаемые profile IDs/versions и capabilities; несовместимость блокирует run. В сообщениях только version, runId, challengeId/revision, разрешённые файлы, публичные тестовые артефакты, события, ограниченные результаты. Схема валидируется на обеих сторонах: тип сообщения, версия, текущий runId, количество/размер полей, enum, допустимые testId, пути, фазы. Не выполнять команды, имена модулей, URL или HTML из сообщения. Отклонять неожиданные события, дубли и late results; ограничить частоту логов. В teardown закрыть ports, terminate worker, удалить frame, revoke object URLs и listeners. Канал не делает local result доверенным: пользовательский код/браузер может подделать ответ, nonce не является подписью результата.

## 5. Ресурсные ограничения (начальные гипотезы)

| Ограничение | Начальное значение | Механизм |
|---|---:|---|
| Размер редактируемых файлов суммарно | 100 KiB UTF-8 | Валидация до запуска и на receiver |
| Число файлов | 20 | Allowlist путей, запрет traversal |
| Файлы тестов в запросе | 100 KiB, до 20 файлов | Считаются отдельно от файлов пользователя |
| JS runtime | 3 s | Внешний deadline, terminate worker |
| TS compilation | 8 s | Отдельный compiler worker, terminate |
| React compilation/bundle | 15 s | Отдельный контролируемый context |
| React DOM tests | 10 s | Внешний watchdog; killability spike |
| Init/load | 15 s | Отдельный deadline, failure cleanup |
| Общий запуск JS / TS / React | 20 / 30 / 45 s | Независимый deadline host |
| Одновременные запуски | 1 на workspace | Core state machine |
| Логи | 200 записей, 64 KiB суммарно | Усечение и bounded buffer |
| Результат | 256 KiB, до 100 тестов | Schema + лимиты вывода |
| Произвольные npm imports | 0 | Versioned allowlist |

Лимиты калибруются на spikes; не обещать строгий memory cap, CPU quota или доступность всей вкладки при memory exhaustion в браузере. Worker terminate не откатывает уже выполненный сетевой запрос. `Promise.race` не останавливает код. В JS/TS таймер внешнего orchestrator должен физически завершать worker. Для React timeout не считать решённым, пока тест с бесконечным циклом/зависшим render подтверждает responsive host и восстановление. Если нужен отдельный процесс или сервер — изменить архитектуру до публичного запуска. Лимиты сообщений и логов применять до отправки там, где возможно, но sender недоверенный: получатель также проверяет их; полностью защитить браузер от oversized structured clone нельзя.

## 6. Обязанности библиотеки и интегратора

| Область | Библиотека / поставщик sandbox | Host / оператор deployment |
|---|---|---|
| Execution | Безопасный transport, профили, schema, deadlines, teardown | Раздельный deployment, проверка заголовков, pinned versions, kill switch |
| Configuration | Fail closed при неизвестном профиле, несовместимой версии, ошибке handshake | Trusted sandbox URL, approved origins, без передачи secrets; не брать URL из задачи |
| Content | Только public fixtures и переданные тесты; никаких Pro/приватных материалов в npm | Авторизация, entitlement, выдача и хранение контента, проверка публичных артефактов |
| Results | browser runner всегда client_reported; DTO и callback | Не доверять клиентскому trust, проверить данные, rate limits, хранение и прогресс |
| Privacy | Нет встроенной телеметрии и сторонней передачи кода по умолчанию | Политика хранения, consent при необходимости, предупреждение о секретах |

Публичные тесты читаемы. Hidden tests и платные решения никогда не передаются браузерному runner под видом обфускации; DevGym или другой host выдаёт платный разбор через свой защищённый backend. Библиотека не реализует entitlement/DRM и не должна получать токен host. Host проверяет доступ независимо от UI; клиент может подделать любой локальный результат. `accepted` — лишь клиентское сообщение об успешной проверке. Никакой сертификации или доверенного рейтинга на этом основании.

Публичный API допускает custom runner/editor/slots как код доверенного интегратора. Пользователь задачи не может выбирать транспорт, sandbox URL, policy, разрешения или произвольный адаптер. Custom runner вне подтверждённой security matrix: host отвечает за его оценку; библиотека не обещает безопасность любого внедрённого плагина. UI/headless не должны позволять fallback исполнения на origin host.

## 7. Privacy и безопасный вывод

Код может содержать случайно вставленные ключи/персональные данные; предупредить пользователей не вставлять секреты. В telemetry по умолчанию только runId/профиль, статус, duration, ошибка категории; не логировать source, полный console, токены, приватные тесты и raw stack. Сохранение исходников — функция host с отдельной политикой хранения, удалением и контролем доступа. Не передавать код внешнему bundler/analytics без отдельного решения и прозрачного раскрытия. Console, diagnostics, Markdown, expected/actual отображать как экранированный текст; HTML preview только в sandbox. Markdown sanitizer/allowlist, CSP на host; не вставлять пользовательский текст как HTML. Ограничивать depth/circular objects и избегать вызова пользовательских getters/toJSON в доверенном host.

## 8. Threat matrix и release gate

| Риск | Обязательное доказательство до выпуска профиля |
|---|---|
| Чтение cookies/storage/DOM host | Browser integration: доступ запрещён, секреты не передаются |
| Сетевые запросы/эксфильтрация | Контролируемый mock endpoint: нет незапланированных запросов; проверка CSP worker/document, навигации и иных доступных каналов |
| Бесконечный цикл | Deadline, host остаётся responsive, следующий запуск успешен |
| Cancel и гонки | Один terminal result, late messages игнорируются, ресурсы освобождены |
| Flood/огромный лог | Ограниченный вывод, отсутствие постоянного зависания в тестовых сценариях |
| Подмена message | Неверный source/origin/channel/runId/schema отклонён |
| XSS через ошибки/логи | Строки отображаются как текст, ничего не выполняется в host |
| Загрузка внешнего пакета | Reject неизвестных imports; сеть не разрешается для обхода |
| Утечка закрытого контента | Библиотека: pack/assets без приватного контента; host: отдельный access control gate |
| Подмена результата | Browser DTO client_reported; host API не выдаёт verified/доступ на основании DTO |
| Повторное использование окружения | Нет остаточных таймеров/DOM/глобального состояния между попытками |
| Несовместимость клиента и sandbox | Handshake отвергает неизвестную версию; отсутствует небезопасный fallback |
| Несколько host/workspace | Каналы и runtime contexts не пересекаются; cleanup одного не ломает другой |
| Уязвимая зависимость | Lockfile, dependency scanning, анализ критичных находок и обновления |

### Состояние gate для js-function@1

Дата: 2026-12-04 (ENG-016). Команда: `pnpm test:security`, это тесты с тегом `@security` в `apps/sandbox/e2e`. Все запросы проверяются по журналу тестовых серверов: ловушка `127.0.0.1:5324` не должна получить ни одного. Браузеры: сборки Playwright 1.65 (Chromium, Firefox, WebKit), только локально по http. В CI gate идёт в Chromium и Firefox.

✓ — прошло, ✗ — не выполняется (тест отмечен `test.fail`, это известная находка).

Каждый запуск идёт в новом iframe с новым рукопожатием (ADR-002, дополнение ENG-016).

ENG-018 (2026-12-04): sandbox собирает пакет `@challenge-engine/sandbox` (`challenge-engine-sandbox build`), тесты e2e идут на такой сборке. Проверка развёртывания: `challenge-engine-sandbox check` и `pnpm test:deployed` ([DEPLOY_SANDBOX.md](DEPLOY_SANDBOX.md)). Проверено на настоящем сайте 2026-12-04: `https://challenge-engine-sandbox.pages.dev/0.1.0-9f93d372/`, host `https://ghostgq.github.io`, workflow `sandbox-deploy.yml`: `check` без ошибок и предупреждений, `test:deployed` 19 из 19 в Chromium, Firefox и WebKit.

| Риск | Тесты (`apps/sandbox/e2e`) | Chromium | Firefox | WebKit | Что не доказано |
|---|---|---|---|---|---|
| Чтение cookies/storage/DOM host | `boundary` b (все пять), `security` b | ✓ | ✓ кроме одного: cookie сайта sandbox с `SameSite=None` уходит в запросы iframe ✗. Поэтому у сайта sandbox не должно быть cookie | ✓ | Cookie с `SameSite=None` на настоящем домене sandbox: на Cloudflare Pages их нет, так и должно оставаться |
| Сеть и эксфильтрация | `harness` m, `security` a, `boundary` b (заголовки) | ✓ | ✓ | ✓ | https: на http Chromium прячет WebTransport, на https его нужно перепроверить. Заголовки CDN интегратора. Навигация самого iframe: код ученика до документа iframe не дотягивается, отдельного теста нет |
| Бесконечный цикл | `harness` j, `console` d, g | ✓ | ✓ | ✓ | Обычный Firefox с Fission и настоящий Safari: в сборках Playwright iframe делит поток с host (ADR-002) |
| Cancel и гонки | `channel` e, f, `harness` k (оба), `security` e | ✓ | ✓ | ✓ | — |
| Flood и огромный лог | `console` c, d | ✓ | ✓ | ✓ | Нехватка памяти и огромный structured clone: не проверялись |
| Подмена message | `handshake` c (все три), `channel` e, `harness` n | ✓ | ✓ | ✓ | — |
| XSS через ошибки и логи | `channel` g, `harness` o, p, u | ✓ | ✓ | ✓ | — |
| Загрузка внешнего пакета | `harness` m, `security` a (`import 'lodash'`, `data:`, вложенный worker) | ✓ | ✓ | ✓ | `import()` из `blob:` разрешён: модуль собран из текста, который у кода ученика уже есть, запроса нет |
| Утечка закрытого контента | `security` f (в папке sandbox ровно одна версия: `index.html`, `bootstrap.js`, `manifest.json`, и файлы заголовков, без source map), `pnpm smoke` (список файлов архивов) | ✓ | ✓ | ✓ | Доступ к платному контенту проверяет host, не библиотека |
| Подмена результата | `handshake` a (`client_reported`), `channel` e (`server_verified` от sandbox отвергнут), `harness` n | ✓ | ✓ | ✓ | Host API: проверяет интегратор |
| Повторное использование окружения | `harness` i, k, `security` c (новый iframe на запуск, хранилища), d (таймеры и вложенные worker, в том числе два запуска в одном документе) | ✓ | ✓ | ✓ Раньше в одном iframe `caches` переживал запуск, теперь у каждого запуска свой iframe | Обычный Safari |
| Несовместимость клиента и sandbox | `handshake` d (wire, профиль, версия sandbox: старая, следующая 0.x, следующая major, prerelease, мусор; новый patch принят), unit `runner-js/test/runtime.test.ts`, `check` (версия и wire из manifest) | ✓ | ✓ | ✓ | — |
| Развёртывание: заголовки, файлы, версия | `challenge-engine-sandbox check` (unit `sandbox/test/cli.test.mjs`: каждая директива CSP, остальные заголовки, `Set-Cookie`, хеши, скрипт страницы, host, версия) | ✓ Cloudflare Pages: заголовки точные, `Access-Control-Allow-Origin` на странице версии нет | | | Заголовки CDN интегратора: у каждого развёртывания свой `check`. Несуществующий путь Pages отдаёт 404 с `Access-Control-Allow-Origin: *`, данных там нет |
| Развёртывание по https в браузерах | `pnpm test:deployed` (`apps/sandbox/deployed`): рукопожатие и версия, accepted, wrong_answer, бесконечный цикл и следующий запуск, отмена, новый iframe на запуск, хранилища, cookie, чужой host, запросы к host и другим путям sandbox | ✓ https | ✓ https | ✓ https | WebTransport на https отдельно не проверен. Cookie проверены только для host: у сайта sandbox своих cookie нет |
| Несколько host/workspace | `security` e, `handshake` c | ✓ | ✓ | ✓ | Несколько host с разных origin на одной странице |
| Уязвимая зависимость | `pnpm audit --prod --audit-level high` в CI и перед релизом | ✓ на 2026-12-04: находок нет. `dompurify` из `monaco-editor` 0.58.0 поднят до 3.5.1 через `pnpm.overrides` (GHSA-hrxw-jjj6-2g2j) | | | Лицензии не проверяются автоматически |

Итог: локальный gate пройден в Chromium и WebKit. В Firefox пройден с одной известной оговоркой про cookie сайта sandbox. Проверка зависимостей без находок. Развёртывание на Cloudflare Pages по https прошло `check` и `pnpm test:deployed` во всех трёх браузерах. Каждое новое развёртывание проверяется так же, до того как его адрес попадёт в приложение.

Тесты проводить на собственных тестовых окружениях, не на чужих сервисах. Матрица браузеров фиксируется ADR; минимум Chromium и Firefox до открытой беты, WebKit/Safari если заявлена поддержка (обязательно отдельно подтвердить для macOS целевой аудитории). Если поддерживается только Chromium, явно объявить ограничение в пилоте. Критические проблемы изоляции, неуправляемое зависание, утечки доступа/контента — NO-GO. Внутренний локальный spike не равен разрешению открыть runner внешним пользователям.

## 9. Серверная проверка (после пилота)

Цель: скрытые тесты и доверенная проверка, не часть P0 браузерного runner. Отдельный control plane с очередью, disposable execution workers и строго ограниченным протоколом. Недоверенный код не исполняется в процессе API, в общей БД, на хосте платформы или просто в стандартном Docker как единственной границе. Кандидаты: gVisor, microVM или специализированный изолированный runtime; отдельный ADR и threat model. Требуются deny-by-default egress, изоляция сети/файлов, отдельный непривилегированный пользователь, read-only runtime, ephemeral workspace, CPU/RAM/PID/time quotas, отсутствие secrets и Docker socket, pinned image, очистка после каждой попытки, admission limits и monitoring. Скрытый тест не должен быть доступен пользовательскому коду как файл; harness и feedback проектируются с учётом попыток подмены/утечек, результаты проверяются доверенным supervisor. Сервер выставляет verified только после фактического выполнения. Защита от извлечения скрытых тестов через feedback и многократные submissions требует отдельного проектирования; не обещать абсолютную секретность.

## 10. Доставка, эксплуатация и процесс

Библиотека поставляет отдельно npm tarballs и immutable sandbox release с asset manifest, header templates и compatibility matrix (с ENG-018: пакет `@challenge-engine/sandbox`, папки `<версия>-<хеш>/`, `manifest.json`, `_headers`, `nginx.conf`, таблица в [DEPLOY_SANDBOX.md](DEPLOY_SANDBOX.md#совместимость)). Sandbox self-hosted; отдельный registrable domain предпочтителен, без credentials; registry и URL не принимаются из пользовательского контента. Проверять фактические заголовки на развёрнутой среде каждого интегратора: npm package не может гарантировать корректную настройку чужого CDN. Документировать preflight, deny-by-default allowed host list, отказ при невозможности handshake, отсутствие автоматического fallback. Не использовать origin check как замену всех security tests: часть политик нельзя надёжно проверить из JS. Host подтверждает deployment checklist и smoke tests перед включением профиля.

Supply chain: locked dependencies, review лицензий и advisories, ограниченный publish token в CI, protected tags, npm pack allowlist и проверка sourcemaps/fixtures, отсутствие secrets. Не загружать runtime с незакреплённого CDN; immutable versioned asset paths, проверяемая сборка, rollback на ранее совместимый и неуязвимый релиз. Документировать SECURITY.md и канал disclosure, affected versions, отключение профиля интегратором и процедуру обновления. 

Maintainer принимает ADR, проверяет isolation gate; CI гоняет regression tests. При инциденте отключить профиль/preview, отозвать затронутые токены если требуется, сохранить минимальную безопасную диагностику, исправить, повторить gate. Перед запуском определить feature flags/kill switch и канал сообщения об уязвимостях. При изменениях runtime, CSP, зависимости или origin повторить проверки. Никаких заявлений «безопасно» до реализации и тестов.

Справочные источники: [MDN iframe sandbox](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe), [MDN CSP sandbox](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox), [MDN CSP and workers](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy), [HTML Standard — iframe](https://html.spec.whatwg.org/multipage/iframe-embed-object.html), [gVisor Security Model](https://gvisor.dev/docs/architecture_guide/security/). Источники подтверждают свойства механизмов, но не безопасность будущей библиотеки.
