# Как выпустить пакеты в npm

До первой публикации этот порядок целиком не проверен: для него нужен аккаунт владельца.

Публикуются семь пакетов: `protocol`, `core`, `react`, `test-utils`, `runner-js`, `editor-monaco`, `sandbox`. Версия у них одна. Корень, `apps/*` и `examples/*` не публикуются: у них стоит `private`.

**`runner-js`, `editor-monaco` и `sandbox` ещё не были в npm.** Версия 0.1.0 первых четырёх уже опубликована, а `runner-js` нужен `core` новее 0.1.0. Поэтому перед их первым выпуском поднимите версию всех семи (раздел «Следующие выпуски»), например до 0.2.0, и вместе с ней `MIN_SANDBOX_RUNTIME` в `packages/runner-js/src/index.ts` (до `'0.2.0'`). Первую публикацию этих трёх делайте со своего компьютера, как в разделе «Первая публикация»: trusted publishing настраивается только для уже существующего пакета.

**Главное: опубликованную версию нельзя заменить.** Даже после удаления этот номер нельзя использовать снова.

## Перед первым разом

1. Создайте аккаунт на [npmjs.com](https://www.npmjs.com/signup).
2. Включите 2FA, то есть подтверждение входа вторым способом.
3. Создайте организацию `challenge-engine`: картинка профиля → Add an Organization → бесплатный план Unlimited public packages.
4. На GitHub откройте Settings → Environments. Создайте окружение `npm`. Разрешите в нём только ветку `main`. Если можно, добавьте обязательное подтверждение человеком.
5. Проверьте, что ADR-006 принят.

### Если имя организации занято

Не публикуйте пакеты под чужим именем. Выберите новое имя организации и замените `@challenge-engine/` здесь:

- `packages/*/package.json`: поля `name` и `dependencies`;
- `packages/*/src` и `packages/*/test`: импорты;
- `packages/*/README.md`;
- `apps/playground/package.json`, `apps/playground/src` и `apps/playground/test`;
- `scripts/smoke.mjs`: в том числе строка, которая собирает имена пакетов;
- `README.md`, `AGENTS.md`, `docs/`. Имена архивов `challenge-engine-*.tgz` тоже изменятся;
- `pnpm-lock.yaml`: руками не менять, запустить `pnpm install`.

Найти все места: `git grep -n "@challenge-engine"`. Адрес репозитория менять не нужно. После замены запустите все проверки.

## Первая публикация

Её делают со своего компьютера.

1. Влейте изменения в `main` через PR. Дождитесь зелёного CI.
2. Проверьте в PR: дата версии в `CHANGELOG.md` указана, а пометки о том, что пакеты не опубликованы, в `README.md` и `docs/INTEGRATION.md` убраны (для 0.1.0 это сделано). Если день публикации другой, сначала поменяйте дату в `CHANGELOG.md`.
3. Подготовьте копию:

   ```sh
   git switch main
   git pull
   pnpm install --frozen-lockfile
   ```

4. Войдите в npm и проверьте имя:

   ```sh
   npm login --registry=https://registry.npmjs.org/
   npm whoami --registry=https://registry.npmjs.org/
   ```

5. Сделайте пробу. Она запустит все проверки, включая `pnpm audit` и gate безопасности `pnpm test:security`, и ничего не опубликует. Для gate нужны браузеры: `pnpm --filter sandbox exec playwright install chromium firefox webkit`.

   ```sh
   pnpm release --dry-run
   ```

   В выводе должны быть пакеты с новой версией: все семь, если версия новая. Уже опубликованные версии pnpm пропускает.

6. Опубликуйте:

   ```sh
   pnpm release
   ```

   npm попросит второй способ подтверждения, возможно, для каждого пакета.

Если pnpm пишет про другую ветку и спрашивает, продолжать ли, отвечайте «нет». Если папка не чистая или `main` отстаёт, pnpm откажется сам.

Если публикация остановилась на середине, исправьте причину и запустите `pnpm release` снова. pnpm пропустит уже опубликованные пакеты этой версии.

## Настроить trusted publishing

Trusted publishing позволяет npm принять пакет от конкретного workflow GitHub. Постоянный токен не нужен.

Настроить его можно только для уже существующего пакета. На npmjs.com для **каждого** из семи пакетов откройте Settings → Trusted publishing, выберите GitHub Actions и заполните:

| Поле | Значение |
|---|---|
| Organization or user | `GhostGQ` |
| Repository | `challenge-engine` |
| Workflow filename | `release.yml` |
| Environment name | `npm` |
| Allowed actions | Включить `npm publish` |

Важно:

- Большие и маленькие буквы должны совпасть. npm не проверяет поля при сохранении.
- По умолчанию разрешён только `npm stage publish`. Наш workflow использует `npm publish`, поэтому разрешение надо включить.
- **После настройки есть 2 дня на первую успешную публикацию.** Иначе настройка истекает, и её надо создать заново. Настраивайте её прямо перед следующим выпуском. Проба с `dry_run` публикацией не считается.
- Поля готовой настройки изменить нельзя. Удалите её и создайте новую.

Когда публикация через workflow сработает, в каждом пакете включите Settings → Publishing access → «Require two-factor authentication and disallow tokens».

Нужны npm 11.5.1 или новее и Node 22.14.0 или новее. pnpm 10.33.2 публикует через установленный npm. В Node 26.0.0, проверенном здесь, идёт npm 11.12.1.

## Следующие выпуски

1. Создайте ветку и поменяйте версию всех семи пакетов. Пример для 0.1.1:

   ```sh
   pnpm --filter "./packages/*" exec npm pkg set version=0.1.1
   ```

2. Проверьте, что изменились ровно семь строк: `git diff`. Если меняется minor (0.1 → 0.2), поднимите и `MIN_SANDBOX_RUNTIME` в `packages/runner-js/src/index.ts` до новой `x.y.0`: runner новой линии не примет старый sandbox, тест `packages/runner-js/test/runtime.test.ts` это проверяет. После выпуска соберите sandbox новой версией и обновите `sandboxUrl` ([DEPLOY_SANDBOX.md](DEPLOY_SANDBOX.md#совместимость)).
3. Допишите `CHANGELOG.md`. Обновите номер в именах архивов в `docs/INTEGRATION.md`.
4. Создайте PR, дождитесь CI и влейте его.
5. На GitHub откройте Actions → Release → Run workflow. Выберите `main`, оставьте `dry_run` включённым.
6. Посмотрите вывод. Если всё верно, запустите ещё раз с выключенным `dry_run`.

Настоящая публикация возможна только из `main`. До 1.0 несовместимые изменения тоже записывайте в `CHANGELOG.md`.

## Как проверить выпуск

```sh
npm view @challenge-engine/protocol version
npm view @challenge-engine/core version
npm view @challenge-engine/react version
npm view @challenge-engine/test-utils version
npm view @challenge-engine/runner-js version
npm view @challenge-engine/editor-monaco version
npm view @challenge-engine/sandbox version
```

Поставьте пакеты в новый проект [по инструкции](INTEGRATION.md#1-установка). На странице пакета должны быть README и лицензия MIT. После выпуска через workflow там же должна быть отметка provenance: из какого кода собран пакет.

## Если версия сломана

1. Выпустите исправление с новым номером.
2. Пометьте плохую версию в каждом пакете, где она есть:

   ```sh
   npm deprecate @challenge-engine/core@0.1.0 "Broken, use 0.1.1"
   ```

Плохая версия останется доступной, но при установке будет предупреждение. Это лучше удаления: чужие проекты не ломаются.

Удалить через `npm unpublish` можно не всегда:

- новый пакет: в первые 72 часа, если от него не зависят другие пакеты;
- позже: если от него никто не зависит, за неделю меньше 300 скачиваний и владелец один.

Наши пакеты зависят друг от друга, поэтому `protocol` и `core` могут не удалиться, пока не удалены остальные.

## Что нельзя отменить

- Номер версии нельзя использовать второй раз.
- Удаление нельзя отменить. После удаления всех версий новую можно выпустить только через 24 часа.
- Скачанные копии остаются у людей. Если в пакет попал секрет, сразу отзовите его: удаления мало.

## Источники

Проверено 2026-12-03: [trusted publishing](https://docs.npmjs.com/trusted-publishers), [npm trust](https://docs.npmjs.com/cli/v11/commands/npm-trust), [удаление](https://docs.npmjs.com/policies/unpublish), [организации](https://docs.npmjs.com/creating-an-organization), [pnpm publish](https://pnpm.io/10.x/cli/publish).

Не проверено на деле: вход в npm, 2FA, свободно ли имя организации, публикация через OIDC, запуск `release.yml` на GitHub.
