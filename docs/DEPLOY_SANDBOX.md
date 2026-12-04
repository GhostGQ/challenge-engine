# Как развернуть sandbox

Sandbox — отдельный сайт, где `@challenge-engine/runner-js` выполняет код ученика. Его собирает пакет `@challenge-engine/sandbox`: готовый `bootstrap` и команда `challenge-engine-sandbox`. Схема и причины: [ADR-002](adr/002-js-sandbox.md). Модель угроз: [EXECUTION_SECURITY.md](EXECUTION_SECURITY.md).

## Правила

- **Отдельный сайт.** Sandbox на своём registrable domain, не на поддомене приложения. Разные порты и поддомены одного домена cookie не разделяют. `*.pages.dev` и `*.github.io` есть в Public Suffix List: `a.pages.dev` и `b.github.io` — разные сайты. Команда `build` проверяет только простой случай (тот же домен или поддомен), настоящее правило проверяете вы.
- **Никаких cookie на сайте sandbox.** Firefox отправляет cookie сайта sandbox с `SameSite=None` даже из iframe с непрозрачным origin (тест `boundary` b). Не включайте на этом сайте аналитику, вход и Cloudflare Access.
- **Адрес sandbox только из настроек host.** `sandboxUrl` берётся из сборки или сервера приложения, никогда из данных задачи, адреса страницы или ввода ученика.
- **Обновление — новый путь.** Каждая сборка лежит в своей папке `<версия>-<хеш>/`. Файлы по этому пути не меняются, поэтому кэшируются навсегда.
- **Откат — старый путь.** Старые папки остаются на сайте. Чтобы откатиться, верните старый `sandboxUrl` в настройки приложения.
- **Только https.** `--allow-http` — для локальной разработки и тестов.

## Cloudflare Pages

Нужны Node 24+ и аккаунт Cloudflare.

1. Создайте проект Pages: Workers & Pages → Create → Pages → Upload assets. Имя проекта станет адресом, например `ce-sandbox` → `https://ce-sandbox.pages.dev`. Пока ничего не загружайте или загрузите пустую папку.
2. Соберите папку сайта. `--hosts` — точные origin приложений через запятую:

   ```sh
   npx @challenge-engine/sandbox build --url https://ce-sandbox.pages.dev --hosts https://ghostgq.github.io --out sandbox-site
   ```

   Команда печатает адрес страницы sandbox, например `https://ce-sandbox.pages.dev/0.2.0-1a2b3c4d/`. Это `sandboxUrl`.

3. Загрузите **всю** папку `sandbox-site`: в панели (Create deployment → перетащить папку) или так:

   ```sh
   npx wrangler pages deploy sandbox-site --project-name ce-sandbox
   ```

   Каждая загрузка Pages заменяет сайт целиком. Чтобы старые версии остались, собирайте новые в ту же папку `sandbox-site` и храните её.

4. Проверьте развёрнутый сайт:

   ```sh
   npx @challenge-engine/sandbox check https://ce-sandbox.pages.dev/0.2.0-1a2b3c4d/ --host https://ghostgq.github.io
   ```

   `error` — сайт использовать нельзя. `warning` — посмотрите и решите. Например, если Pages добавил `Access-Control-Allow-Origin`, `check` предупредит.

5. Проверьте в браузерах, из корня репозитория:

   ```sh
   CE_SANDBOX_URL=https://ce-sandbox.pages.dev/0.2.0-1a2b3c4d/ CE_HOST_ORIGIN=https://ghostgq.github.io pnpm test:deployed
   ```

   Нужны браузеры Playwright: `pnpm --filter sandbox exec playwright install chromium firefox webkit`.

6. Только после этого укажите `sandboxUrl` в приложении. Для demo на GitHub Pages: Settings → Secrets and variables → Actions → Variables → `SANDBOX_URL`, потом запустите workflow Pages.

## Через GitHub Actions

В этом репозитории всё это делает workflow `sandbox-deploy.yml` (Actions → Deploy sandbox → Run workflow). Нужны секреты репозитория `CLOUDFLARE_API_TOKEN` (право Cloudflare Pages: Edit) и `CLOUDFLARE_ACCOUNT_ID`. Workflow создаёт проект `challenge-engine-sandbox`, если его нет, собирает папку для host `https://ghostgq.github.io`, загружает её, запускает `check` и `pnpm test:deployed` в трёх браузерах. Адрес sandbox пишется в итоги запуска.

Workflow каждый раз собирает папку заново, поэтому новое развёртывание убирает старые папки версий. Если адрес в итогах изменился (новая версия или хеш), обновите `SANDBOX_URL`.

## Что лежит в папке

| Файл | Что это |
|---|---|
| `<версия>-<хеш>/index.html` | Страница sandbox. Загружает только `bootstrap.js` рядом |
| `<версия>-<хеш>/bootstrap.js` | Bootstrap со списком host. Хеш в имени папки — первые 8 знаков sha256 этого файла |
| `<версия>-<хеш>/manifest.json` | Пакет, версия, wire, профили, host, адреса и sha256 файлов. Секретов нет. По нему работает `check` |
| `_headers` | Заголовки для Cloudflare Pages: блок на каждую папку версии. Pages его не отдаёт |
| `nginx.conf` | То же для nginx |

Не правьте файлы руками: `check` сверит хеши и заголовки и откажет.

## Заголовки

Все файлы папки версии отдаются с такими заголовками. Их собирает `sandboxHeaders` из `@challenge-engine/sandbox/headers`. Тот же код пишет `_headers` и `nginx.conf`, и с ним сравнивает `check`.

| Заголовок | Значение | Зачем |
|---|---|---|
| `Content-Security-Policy` | См. ниже | Закрывает сеть и загрузку чего-либо, кроме `bootstrap.js` |
| `Referrer-Policy` | `no-referrer` | Адрес host не уходит дальше |
| `X-Content-Type-Options` | `nosniff` | Браузер не угадывает тип файла |
| `Permissions-Policy` | Всё выключено: `camera=()`, `microphone=()`, `geolocation=()` и другие | Код ученика не получит устройства |
| `Cache-Control` | `public, max-age=31536000, immutable` | Путь версии не меняется |

```text
default-src 'none'; script-src <URL bootstrap.js> blob:; worker-src blob:;
connect-src 'none'; img-src 'none'; style-src 'none'; font-src 'none'; media-src 'none';
object-src 'none'; frame-src 'none'; child-src 'none'; manifest-src 'none';
base-uri 'none'; form-action 'none'; frame-ancestors <host>; sandbox allow-scripts
```

- В `script-src` точный адрес `bootstrap.js`, а не `'self'`: иначе код ученика мог бы загрузить любой файл сайта sandbox.
- `frame-ancestors` — те же host, что в `--hosts`. Тот же список зашит в `bootstrap.js`.
- `blob:` нужен для worker и модулей запуска. Их создаёт только bootstrap.
- Worker наследует этот CSP, поэтому `connect-src 'none'` закрывает сеть и коду ученика.

`check` проверяет: https, статус 200 без редиректа, `Content-Type`, CSP по каждой директиве, остальные заголовки, отсутствие `Set-Cookie`, sha256 файлов, что страница грузит ровно один скрипт, host в списке, поддерживаемые версию и wire. Предупреждает о лишних заголовках CORS, другом `Cache-Control`, подозрении на один сайт и ответе не 404 на несуществующий файл.

Кэш. Runner делает новый iframe на каждый запуск (ADR-002, ENG-016). С `immutable` браузер берёт `index.html` и `bootstrap.js` из своего кэша: измерено локально, в Chromium, Firefox и WebKit четыре запуска дают те же два запроса, что и один. Обновление не застрянет в кэше: новая сборка — новый путь.

Cloudflare Pages сам ставит `Content-Type` и может добавлять свои заголовки. `_headers` отключает `Access-Control-Allow-Origin` строкой `! Access-Control-Allow-Origin`: так Cloudflare документирует отключение заголовка. Снимает ли она заголовок самой платформы, не проверено: смотрите предупреждения `check`. Адрес страницы заканчивается на `/`, а не на `.html`: Pages перенаправляет `*.html` на адрес без расширения, а `check` редирект не принимает.

## nginx

1. Соберите папку так же, с `--url https://<ваш домен sandbox>`.
2. Положите её на сервер, например в `/srv/sandbox-site`.
3. В блоке `server` сайта sandbox: `root /srv/sandbox-site;` и `include /srv/sandbox-site/nginx.conf;`. Файл задаёт `location` для каждой папки версии и 404 для всего остального.
4. Не добавляйте `add_header` уровнем выше: nginx отбрасывает их в `location`, где есть свои, но лучше не путать.
5. Запустите `check` и `pnpm test:deployed`, как в шагах 4–5 выше.

## Совместимость

Runner принимает sandbox, только если совпали wire и профиль, а версия sandbox (`hello.runtime`) входит в `^MIN_SANDBOX_RUNTIME` из `runner-js`. Иначе `initialize` отвечает `Incompatible sandbox`, и ничего не запускается.

| `runner-js` | Версия sandbox | Wire | Профили |
|---|---|---|---|
| 0.1.x | 0.1.0 и новее в 0.1.x | 1 | `js-function@1` |
| 0.2.x | 0.2.0 и новее в 0.2.x | 1 | `js-function@1` |

До 1.0 каждая новая minor-версия — новая линия: runner 0.2 не примет sandbox 0.1, и наоборот. Пакеты выходят с одной версией. При выпуске поднимите `MIN_SANDBOX_RUNTIME` вместе с версией: тест `packages/runner-js/test/runtime.test.ts` проверяет, что major.minor совпадают. После выпуска новой версии пакетов соберите sandbox новой версией и обновите `sandboxUrl`.

## Локально

- `pnpm dev`: sandbox на `http://127.0.0.1:5320` для playground на `http://localhost:5173`.
- `pnpm --filter sandbox test:deployed:local`: тот же набор, что `test:deployed`, против локальной сборки по http. Это проверка самих тестов, а не развёртывания.
