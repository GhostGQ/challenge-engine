# @challenge-engine/runner-js

Runner для задач на JavaScript. Пакет пока закрытый (`private`) и не публикуется до версии 0.2.0.

**Главное ограничение:** код ученика пока не выполняется. Sandbox на каждый запуск отвечает `infrastructure_error`: «harness ещё нет». Harness появится в ENG-011.

## Как это устроено

- Runner создаёт скрытый iframe с `sandbox="allow-scripts"`. Iframe загружает `bootstrap.html` с отдельного сайта (`apps/sandbox`).
- Код ученика никогда не выполняется на странице host.
- Связь идёт через `MessagePort`. Host передаёт его один раз, вместе со случайным `nonce`.
- Runner принимает `ce:ready` только от своего iframe. На `origin` он не смотрит: у iframe он равен `null`.
- Если версия протокола или профиль не совпадают, запуска нет. Упрощённого запуска тоже нет.
- Каждое сообщение от sandbox проверяется. Чужой `runId`, неверная форма, дубли и поздние ответы отбрасываются.
- При отмене iframe удаляется сразу. Такой runner больше не работает, core создаёт новый.

## Пример

```ts
import { createRunnerRegistry } from '@challenge-engine/core';
import { createJsRunner, jsFunctionProfile } from '@challenge-engine/runner-js';

const registry = createRunnerRegistry([
  {
    profile: jsFunctionProfile,
    limits: { initMs: 15_000, totalMs: 20_000 },
    // Адрес берётся из настроек host, никогда из данных задачи.
    createRunner: () => createJsRunner({ sandboxUrl: 'https://sandbox.example.net/bootstrap.html' }),
  },
]);
```

`createJsRunner` бросает ошибку, если адрес не `http(s)`, содержит логин и пароль или находится на том же origin, что и host.

Параметры:

| Параметр | Что значит |
|---|---|
| `sandboxUrl` | Адрес `bootstrap.html` на сайте sandbox |
| `container` | Куда вставить iframe. По умолчанию `document.body` |
| `initTimeoutMs` | Сколько ждать загрузки и рукопожатия. По умолчанию 15 с |

Как развернуть sandbox и какие нужны заголовки: [apps/sandbox/README.md](../../apps/sandbox/README.md).

Лицензия: MIT.
