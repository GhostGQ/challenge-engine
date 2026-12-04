# @challenge-engine/runner-js

Runner для задач на JavaScript. Работает только в браузере.

**Ограничения:**

- Нужен свой sandbox на **отдельном сайте** (другой домен, не поддомен приложения). Его вы размещаете сами: [apps/sandbox/README.md](https://github.com/GhostGQ/challenge-engine/blob/main/apps/sandbox/README.md).
- Профиль `js-function@1` пока только для локальной разработки: проверки развёртывания sandbox (ENG-018) ещё не готовы.
- Результат из браузера всегда `client_reported`. Это не проверка на сервере.

```sh
npm install @challenge-engine/core @challenge-engine/runner-js
```

Код ученика выполняется в sandbox: новый iframe и новый worker на каждый запуск. Профиль `js-function@1`, формат тестов и статусы описаны в [apps/sandbox/README.md](https://github.com/GhostGQ/challenge-engine/blob/main/apps/sandbox/README.md#профиль-js-function-версия-1).

Логи `console` приходят на host сразу, событиями `log`. У запуска 3 секунды. `totalMs` в registry ставьте больше, например 20 000 мс, иначе первым сработает срок core и частичных результатов не будет.

## Как это устроено

- На каждый запуск runner создаёт новый скрытый iframe с `sandbox="allow-scripts"` и заново делает рукопожатие. Iframe загружает `bootstrap.html` с отдельного сайта (`apps/sandbox`) и удаляется после итога своего запуска. Iframe первого запуска создаёт `initialize`. Почему так: [ADR-002](https://github.com/GhostGQ/challenge-engine/blob/main/docs/adr/002-js-sandbox.md#дополнение-eng-016-2026-12-04).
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

Как развернуть sandbox и какие нужны заголовки: [apps/sandbox/README.md](https://github.com/GhostGQ/challenge-engine/blob/main/apps/sandbox/README.md).

Лицензия: MIT.
