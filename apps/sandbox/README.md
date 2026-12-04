# sandbox (стенд)

Закрытый стенд для разработки и тестов sandbox. Сам sandbox — пакет [`@challenge-engine/sandbox`](../../packages/sandbox/README.md). Здесь он собирается той же командой, что и для настоящего сайта: `challenge-engine-sandbox build --allow-http`.

| Файл | Что это |
|---|---|
| `serve.mjs` | Сервер папки из `challenge-engine-sandbox build`. Отдаёт каждую версию по её пути с заголовками из `@challenge-engine/sandbox/headers`, всё остальное 404. Адрес и порт берёт из `manifest.json` |
| `e2e/` | Тесты Playwright и gate безопасности (`@security`). Поддельные sandbox (`e2e/fake`) только для тестов |
| `deployed/` | `pnpm test:deployed`: проверка настоящего развёртывания ([DEPLOY_SANDBOX.md](../../docs/DEPLOY_SANDBOX.md)) |

## Локальный запуск

```sh
pnpm dev                          # из корня: playground на localhost:5173, sandbox на 127.0.0.1:5320
pnpm --filter sandbox dev         # только sandbox
```

`CE_SANDBOX_DIR` — другая папка для `serve.mjs`.

## Тесты

- `pnpm test:e2e`, `pnpm test:security`: собирают sandbox для тестового host `http://localhost:5321` в `e2e/dist/sandbox` и проверяют его в Chromium, Firefox и WebKit. Порты: 5321 host, 5322 sandbox, 5323 поддельные sandbox, 5324 журнал запросов.
- `pnpm test:deployed` с `CE_SANDBOX_URL` и `CE_HOST_ORIGIN`: сначала `challenge-engine-sandbox check`, потом браузеры против развёрнутого сайта. Страницу host Playwright сам отдаёт по адресу `CE_HOST_ORIGIN`, запросы к sandbox идут в сеть. Без переменных тесты пропускаются.
- `pnpm --filter sandbox test:deployed:local`: тот же набор против локальной сборки по http (порты 5351 host, 5352 sandbox). Это проверка самих тестов. Здесь Chromium запускается без проверки Local Network Access: иначе он не пустит страницу, которую отдаёт Playwright, к `127.0.0.1`.
