# Как пользоваться Challenge Engine

Здесь описано то, что есть в коде сейчас. Установка и пошаговая сборка экрана описаны в [INTEGRATION.md](INTEGRATION.md).

Есть готовый экран: [ChallengeWorkspace](#готовый-экран-challengeworkspace). Можно и без него: библиотека даёт данные и действия, а показываете их вы. Такой подход называют headless.

Код на JavaScript выполняет `@challenge-engine/runner-js` в вашем sandbox на отдельном сайте ([профиль JavaScript](#профиль-javascript)). В остальных примерах используется маленький runner, который только сравнивает текст. [Его код](INTEGRATION.md#7-свой-runner).

## Главные слова

| Слово | Что значит |
|---|---|
| Host | Ваше приложение, в которое встроена библиотека |
| Challenge | Задача: начальные файлы, тесты и способ проверки |
| Runner | Часть, которая проверяет ответ. Её пишет или выбирает host |
| Профиль | Название и номер версии способа проверки, например `answer-text`, версия 1 |
| Registry | Список, который по профилю находит нужный runner |
| Controller | Объект одной открытой задачи. Хранит код и управляет запуском |
| Запуск | Одна попытка проверить ответ. У неё есть свой `runId` |

Вот что происходит при запуске:

1. Controller копирует текущие файлы в запрос.
2. Библиотека проверяет запрос. Если он неверный, запуск не начнётся.
3. Registry даёт runner для профиля задачи.
4. Runner отвечает.
5. Библиотека проверяет формат ответа и отдаёт его вам.

## Описание задачи

Тип называется `ChallengeDefinition`.

```ts
// src/usage-challenge.ts
import type { ChallengeDefinition } from '@challenge-engine/core';
import { answerProfile } from './answer-runner.ts';

export const challenge: ChallengeDefinition = {
  id: 'capital',
  revision: 1,
  profile: answerProfile,
  starterFiles: [
    { path: 'answer.txt', content: '' },
    { path: 'hint.txt', content: 'Город стоит на реке Сене.' },
  ],
  editablePaths: ['answer.txt'],
  tests: {
    id: 'capital-tests',
    files: [{ path: 'answer.txt', content: 'Париж' }],
    requiredTestIds: ['answer.txt'],
  },
};
```

| Поле | Что значит |
|---|---|
| `id` | Название задачи для программы. Должно быть уникальным у вас |
| `revision` | Номер версии задачи. Увеличьте его, когда меняете файлы или тесты |
| `profile` | Профиль: `id` и `version`. Оба должны точно совпасть с записью в registry |
| `starterFiles` | Файлы, с которых начинает ученик |
| `editablePaths` | Какие файлы ученик может менять. Нужен хотя бы один, без повторов |
| `tests.id` | Название набора тестов |
| `tests.files` | Файлы тестов. Их формат определяет runner. Список может быть пустым |
| `tests.requiredTestIds` | ID тестов, которые обязаны пройти. Нужен хотя бы один, без повторов |
| `tests.optionalTestIds` | Необязательно. ID тестов, которые могут не пройти. Без повторов и без ID из `requiredTestIds`. Если runner вернёт тест с ID не из этих двух списков, ответ отклоняется |

Файл (`SourceFile`) состоит из двух строк: `path` и `content`. Путь относительный, например `src/app.tsx`. В нём можно использовать латинские буквы, цифры, `_`, `-` и точку. Часть пути не может начинаться с точки.

**Тесты видит ученик.** Они приходят в его браузер, поэтому секретные ответы туда класть нельзя.

Когда проверяются эти данные:

- Профиль и `editablePaths` проверяются сразу. Ошибка появится при создании controller.
- Остальное проверяется при `run()`. Ошибка попадёт в `startError`.

## Фазы запуска

Фаза показывает, что происходит сейчас.

| `phase` | Что значит |
|---|---|
| `idle` | Запуска нет. Можно начинать новый |
| `preparing` | Runner готовится |
| `compiling` | Код переводится в готовый к запуску вид. Этой фазы может не быть |
| `running` | Идёт проверка |
| `terminal` | Результат уже есть, но runner ещё убирает за собой |

Фазы идут только вперёд. `compiling` и `running` присылает runner. Если он их не прислал, фаза остаётся `preparing` до результата.

## Результат

Тип называется `ExecutionResult`.

| Поле | Что значит |
|---|---|
| `status` | Итог. Все значения в таблице ниже |
| `incomplete` | `true`: проверка не дошла до конца |
| `truncated` | `true`: часть вывода обрезана, потому что его слишком много |
| `trust` | Всегда `client_reported`: так сообщил браузер, доверять этому нельзя |
| `durationMs` | Сколько длился запуск, в миллисекундах |
| `tests` | Результаты тестов |
| `diagnostics` | Ошибки, предупреждения и подсказки |
| `logs` | Что код вывел в консоль |
| `runId`, `challengeId`, `revision` | К какому запуску и к какой версии задачи относится ответ |
| `executionProfileId`, `executionProfileVersion` | Какой профиль использован |
| `protocolVersion` | Версия формата. Сейчас всегда `1` |

В типе `Trust` есть ещё слово `server_verified`. Оно оставлено на будущее. Сейчас ответ с таким значением отклоняется.

### Статусы

| `status` | Что значит | `incomplete` |
|---|---|---|
| `accepted` | Все обязательные тесты прошли | Всегда `false` |
| `wrong_answer` | Проверка закончилась, но ответ неверный | Всегда `false` |
| `compile_error` | Код не удалось подготовить к запуску | Решает runner |
| `runtime_error` | Код сломался во время работы | Решает runner |
| `timeout` | Время вышло уже после начала проверки | Всегда `true` |
| `cancelled` | Запуск отменили | Всегда `true` |
| `infrastructure_error` | Сломался runner, а не код ученика | `true`, если сбой нашла библиотека. Иначе решает runner |

Библиотека не примет `accepted`, если обязательный тест не прошёл или в `diagnostics` есть запись уровня `error`.

При отмене и лимите времени `totalMs` список `tests` пустой. Уже пришедшие логи остаются. Runner может закончить запуск раньше своим лимитом времени. Тогда в ответе есть тесты, которые успели пройти, и `incomplete: true`. Так делает runner JavaScript, см. [Логи и время](#логи-и-время).

### Тесты, сообщения и логи

| Что | Обязательные поля | Необязательные поля |
|---|---|---|
| Тест | `testId`, `title`, `phase` (`compile`, `runtime`, `answer`), `status` (`passed`, `failed`, `skipped`) | `durationMs`, `message`, `expected`, `actual` |
| Сообщение в `diagnostics` | `severity` (`error`, `warning`, `info`), `message` | `code`, `file`, `line`, `column` |
| Лог | `level` (`log`, `info`, `warn`, `error`, `debug`), `text` | Нет |

Строки и столбцы считаются с 1. У теста своя `phase`: на каком этапе он проверял код. Это не фаза запуска.

Если запуск сломался, библиотека пишет в `diagnostics` один из этих кодов:

| `code` | Что случилось |
|---|---|
| `runner_create_failed` | Функция `createRunner` выбросила ошибку |
| `runner_init_failed` | `initialize()` завершился с ошибкой |
| `runner_init_timeout` | Runner не успел подготовиться |
| `runner_failed` | `run()` завершился с ошибкой |
| `invalid_result` | Ответ runner не прошёл проверку |

## Лимиты

Значения лежат в константе `LIMITS`. Её можно импортировать из `@challenge-engine/core`.

| Что | Максимум |
|---|---|
| Файлов в запросе | 20 (минимум 1) |
| Текст файлов ученика вместе | 100 КиБ (102 400 байт) |
| Файлов тестов | 20 |
| Текст файлов тестов вместе | 100 КиБ, считается отдельно |
| Обязательных тестов, тестов в результате | 100 и 100 |
| Сообщений в `diagnostics` | 100 |
| Логов | 200 |
| Текст логов вместе | 64 КиБ |
| Весь текст результата вместе | 256 КиБ |
| Длина ID | 200 знаков (минимум 1) |
| Длина пути | 200 знаков |

Размер считается в UTF-8. Русская буква занимает в нём 2 байта.

`revision` и версия профиля: целые числа от 0.

Логи во время запуска библиотека обрезает сама. Итоговые логи присылает runner, и он обязан уложиться в лимит. Иначе весь ответ будет отклонён с кодом `invalid_result`.

## Профиль JavaScript

Runner для JavaScript (`@challenge-engine/runner-js`, профиль `js-function`, версия 1) выйдет в npm с 0.2.0. Ему нужен ваш sandbox на отдельном сайте: как его собрать, развернуть и проверить, написано в [DEPLOY_SANDBOX.md](DEPLOY_SANDBOX.md). Включайте профиль для пользователей только после `check` и `pnpm test:deployed`. Вот как для него пишут задачу.

- Код ученика лежит в файле `solution.js`. Это ES-модуль, тесты получают его экспорты.
- Каждый файл тестов — ES-модуль. Его экспорт по умолчанию регистрирует тесты.
- Функция регистрации получает `test` и `expect`. Проверки пишутся через `expect`.

```js
// tests/sum.test.js
export default ({ test, expect }) => {
  test('t1', 'sum(2, 3) равно 5', ({ solution }) => {
    expect(solution.sum(2, 3)).toBe(5);
  });
  test('t2', 'sum ждёт Promise', async ({ solution }) => {
    await expect(solution.sumLater(1, 1)).resolves.toBe(2);
  });
};
```

Каждый `id` из `test(id, ...)` должен быть в `requiredTestIds` или `optionalTestIds`, а каждый обязательный тест должен быть зарегистрирован. Иначе запуск закончится `infrastructure_error` с кодом `invalid_tests`.

### Попробовать в playground

`pnpm dev` в корне запускает playground на `http://localhost:5173` и sandbox на `http://127.0.0.1:5320`. Это разные сайты, как требует runner. Четыре задачи на JavaScript выполняются по-настоящему: `sum`, `once`, `debounce` и `promiseAll`. У каждой свой файл тестов в формате ADR-009. Задачи на TypeScript и React остаются демо.

То же на готовом экране, как у стороннего проекта: `pnpm --filter js-workspace dev` (страница `http://localhost:5341`, sandbox `http://127.0.0.1:5342`). Код примера: [examples/js-workspace](../examples/js-workspace).

Адрес sandbox playground берёт из `VITE_SANDBOX_URL` при сборке. `pnpm dev` получает его из вывода `challenge-engine-sandbox build`. Без него (`pnpm build`, GitHub Pages без переменной `SANDBOX_URL`) все задачи — демо, и страница пишет об этом. Если sandbox не ответил, запуск заканчивается ошибкой, а не демо-ответом.

### Проверки

| Проверка | Когда проходит |
|---|---|
| `expect(x).toBe(y)` | `Object.is(x, y)`: то же значение или тот же объект. `NaN` равен `NaN`, `0` не равен `-0` |
| `expect(x).toEqual(y)` | Одинаковая структура. Сравнение ниже |
| `expect(x).toBeCloseTo(y, digits = 2)` | Оба числа, разница меньше половины единицы в `digits`-м знаке после точки |
| `expect(fn).toThrow(e?)` | `fn()` бросила ошибку. `e` — часть текста ошибки (строка), `RegExp` для текста или класс ошибки |
| `.not` | Обратная проверка: `expect(x).not.toBe(1)` |
| `await expect(p).resolves.toEqual(y)` | Promise выполнился, значение проходит проверку |
| `await expect(p).rejects.toThrow('x')` | Promise отклонён, причина проходит проверку |

Как работает `toEqual`:

- примитивы сравниваются как в `Object.is`: `NaN` равен `NaN`, `0` не равен `-0`;
- массивы: длина и элементы по порядку, дырка равна `undefined`;
- объекты: собственные перечисляемые ключи. `{ a: undefined }` не равен `{}`. У экземпляров классов должен совпадать прототип, у простых объектов — нет;
- `Map` и `Set`: те же записи в любом порядке, ключи и элементы сравниваются по структуре;
- `Date` по времени, `RegExp` по тексту и флагам, `Error` по `message` и ключам;
- геттеры не вызываются. Два свойства-геттера равны, только если это одна и та же функция;
- циклы допустимы. Слишком глубокое (больше 100 уровней) или большое (больше 10 000 объектов) значение не сравнивается: проверка не проходит с понятным текстом.

`resolves` и `rejects` возвращают Promise. Его лучше ждать через `await` или вернуть из теста. Если `await` забыт, проверка всё равно считается: после теста harness ждёт все такие Promise этого теста. Провал проверки — тест провален в фазе `answer`, другая ошибка — в фазе `runtime`.

Других проверок нет. Сложное условие можно проверить так: `expect(list.every(isValid)).toBe(true)`.

### Ожидалось и получено

Проваленная проверка показывает в результате теста `expected` и `actual`. Это текст до 500 знаков, например `{ a: 1, b: [1, 3] }`. Значение превращается в текст безопасно: геттеры, `toJSON` и `toString` не вызываются, циклы показываются как `[Circular]`, вложенность до 4 уровней, до 20 элементов на уровень. Значение, которое не удалось прочитать (например, `Proxy`), показывается как `<unprintable>`.

Если весь ответ больше лимита, `expected` и `actual`, а потом и `message`, убираются с последних тестов. Тогда `truncated: true`.

### Как проверить, что решение не меняет входные данные

Сохраните копию входа до вызова и сравните после:

```js
test('t3', 'не меняет массив', ({ solution }) => {
  const input = [3, 1, 2];
  const copy = structuredClone(input);
  expect(solution.sortCopy(input)).toEqual([1, 2, 3]);
  expect(input).toEqual(copy);
});
```

Так же проверяется `this`: вызовите функцию как метод своего объекта и проверьте результат.

```js
test('t4', 'использует this', ({ solution }) => {
  const counter = { step: 2, add: solution.add };
  expect(counter.add(1)).toBe(3);
});
```

### Статус запуска

| Что случилось | Статус |
|---|---|
| Все обязательные тесты прошли | `accepted`. Необязательные могут не пройти |
| Обязательный тест не прошёл из-за проверки `expect` | `wrong_answer`. У теста `phase: 'answer'`, есть `expected` и `actual` |
| Обязательный тест бросил ошибку не из `expect`, например `TypeError` из решения | `runtime_error`. У теста `phase: 'runtime'`, текст начинается с `Uncaught`. В `diagnostics` запись `test_threw` с ID первого такого теста. Остальные тесты в ответе есть |
| `solution.js` не загрузился | `compile_error` |
| `solution.js` бросил ошибку при загрузке | `runtime_error`, тестов в ответе нет |
| Ошибка вылетела из таймера или Promise отклонён, и его никто не обработал | `runtime_error`, код `solution_threw`. Текст `Uncaught ...` или `Unhandled rejection: ...`. Тесты, которые успели закончиться, в ответе есть, `incomplete: true` |
| Код работал дольше 3 секунд | `timeout`, код `time_limit`, `incomplete: true`. Законченные тесты в ответе есть, остальных нет |

`runtime_error` важнее `wrong_answer`. Тест, который сам бросает `throw new Error(...)`, тоже считается ошибкой выполнения. Для проверок используйте `expect`.

Каждый запуск идёт в новом worker, каждый тест получает новую копию `solution.js`. Импорт других файлов пока не поддерживается. Подробно: [README пакета sandbox](../packages/sandbox/README.md#профиль-js-function-версия-1).

### Логи и время

`console.log`, `info`, `warn`, `error` и `debug` в коде ученика и в тестах попадают в `logs`. Каждый лог приходит на страницу сразу, во время запуска, и остаётся в итоговом результате.

- Аргументы соединяются пробелом. Строка выводится как есть, остальное — как в «ожидалось / получено»: без геттеров и `toJSON`, циклы как `[Circular]`.
- Один лог — до 1000 знаков. Логов до 200, текста до 64 КиБ. Остальное отбрасывается, тогда `truncated: true`.
- Логи — текст. Показывайте их как текст, не как HTML.

У запуска 3 секунды с момента старта worker. Это лимит профиля, задача его не меняет. Когда время вышло, worker уничтожается, а ответ — `timeout` с кодом `time_limit` и тестами, которые успели закончиться.

`totalMs` в registry должен быть больше: 3 секунды плюс подготовка runner. Советуем 20 000 мс, как в [EXECUTION_SECURITY.md](EXECUTION_SECURITY.md#5-ресурсные-ограничения-начальные-гипотезы). Если `totalMs` меньше 3 секунд, первым сработает лимит core: iframe удаляется, тестов в ответе нет.

## Использование с React

Нужен React 19. Оберните экран в `ChallengeProvider`. Внутри него вызывайте `useChallenge()`. [Полный пример](../README.md#быстрый-старт).

### Что принимает ChallengeProvider

| Свойство | Обязательно | Что делает |
|---|---|---|
| `challenge` | Да | Описание задачи |
| `registry` | Да | Список runner. Создайте его один раз, вне компонента |
| `initialFiles` | Нет | Сохранённый черновик |
| `onFilesChange` | Нет | Вызывается при каждом изменении кода, в том числе на каждую букву. Получает все файлы |
| `onResult` | Нет | Вызывается один раз на каждый начавшийся запуск, при любом статусе |
| `onError` | Нет | Получает внутренние ошибки. По умолчанию это `console.error` |
| `children` | Нет | Ваш экран |

### Что возвращает useChallenge

| Поле | Что это |
|---|---|
| `files` | Все файлы с текущим кодом |
| `activePath` | Путь открытого файла. Сначала это первый из `editablePaths` |
| `phase` | Фаза запуска |
| `runId` | ID текущего или последнего запуска. До первого запуска `null` |
| `logs` | Логи текущего или последнего запуска |
| `result` | Последний результат. Во время запуска `null` |
| `startError` | Почему последний `run()` не начался. Обычно `null` |
| `diagnostics` | То же, что `result.diagnostics`. Без результата пустой список |
| `updateFile(path, content)` | Меняет код |
| `setActivePath(path)` | Открывает другой файл |
| `run()` | Начинает проверку |
| `cancel()` | Отменяет проверку |
| `reset()` | Возвращает начальные файлы |

Методы `suspend`, `resume` и `dispose` здесь не нужны: Provider вызывает первые два сам.

## Готовый экран: ChallengeWorkspace

Редактор, кнопки «Run», «Cancel», «Reset», строка статуса, тесты, сообщения и консоль. Ctrl+Enter (на Mac ⌘+Enter) запускает проверку. Внутри — тот же `ChallengeProvider`, поэтому `onResult` вызывается ровно один раз на запуск, в том числе при отмене.

```tsx
import { createRunnerRegistry } from '@challenge-engine/core';
import { createMonacoEditor } from '@challenge-engine/editor-monaco';
import { ChallengeWorkspace, ruMessages } from '@challenge-engine/react';
import '@challenge-engine/react/styles.css';
import { createJsRunner, jsFunctionProfile } from '@challenge-engine/runner-js';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker';

// Workers Monaco задаёт host, один раз на страницу. Они только читают код.
globalThis.MonacoEnvironment = {
  getWorker: (_, label) =>
    label === 'javascript' || label === 'typescript' ? new TypeScriptWorker() : new EditorWorker(),
};

// Всё ниже — один раз, вне компонентов. Адрес sandbox из настроек сборки, не из задачи:
// его печатает `challenge-engine-sandbox build`, например https://ce-sandbox.pages.dev/0.2.0-1a2b3c4d/
const sandboxUrl = import.meta.env.VITE_SANDBOX_URL;
const limits = { initMs: 15_000, totalMs: 20_000 };
const registry = createRunnerRegistry([
  {
    profile: jsFunctionProfile,
    limits,
    createRunner: () => createJsRunner({ sandboxUrl, initTimeoutMs: limits.initMs }),
  },
]);
const editor = createMonacoEditor();

export function Task({ challenge }) {
  return (
    <ChallengeWorkspace
      challenge={challenge}
      registry={registry}
      editor={editor}
      messages={ruMessages}
      onResult={(result) => saveAttempt(result)}
    />
  );
}
```

В `vite.config.js` для workers нужен `worker: { format: 'es' }`. Рабочий пример целиком: [examples/js-workspace](../examples/js-workspace).

| Свойство | Обязательно | Что делает |
|---|---|---|
| `challenge`, `registry` | Да | Как у `ChallengeProvider` |
| `initialFiles`, `onFilesChange`, `onResult`, `onError` | Нет | Как у `ChallengeProvider` |
| `editor` | Нет | Редактор, например `createMonacoEditor()`. Создайте один раз, вне компонента. Без него — обычный `<textarea>` |
| `messages` | Нет | Тексты. Заменяют английские по одному: `{ ...ruMessages, run: 'Проверить' }` |
| `theme` | Нет | `'light'` или `'dark'`. Без него тема системы |
| `className` | Нет | Ещё один класс на корень |

Что важно:

- Результаты, логи и сообщения показываются только как текст.
- Кнопки файлов появляются, только если редактируемых файлов больше одного. Файлы не из `editablePaths` в редакторе не открываются.
- «Reset» вызывает `reset()`: возвращает начальный код. В Monaco Ctrl+Z возвращает черновик.
- Если редактор не загрузился, ошибка уходит в `onError`, а вместо него появляется `<textarea>`.

### Тексты

`enMessages` — английские тексты, они по умолчанию. `ruMessages` — русские. Тип `WorkspaceMessages` перечисляет все строки, в том числе название каждого статуса (`statuses`) и фазы.

### Стили

`import '@challenge-engine/react/styles.css'` подключает стили явно. В них только классы `ce-*`, глобальных правил нет. Цвета задают свойства `--ce-*` на `.ce-workspace`, например `--ce-accent`. Высоту редактора — `--ce-editor-height` (по умолчанию 320px). Тёмная тема включается по `prefers-color-scheme` или через `theme`.

В TypeScript 6 импорт CSS требует объявления типов. В Vite оно есть в `vite/client`.

### Monaco

`createMonacoEditor({ libs, ariaLabel, editorOptions })` загружает Monaco только при первом показе редактора, в браузере. Импорт пакета на сервере ничего не ломает. Каждый показ создаёт свои модели файлов.

Monaco общий для всей страницы: workers, настройки TypeScript, тема, extraLibs. Тему меняет `editorOptions: { theme: 'vs-dark' }`, но сразу для всех редакторов страницы. Настройки TypeScript задавайте через `typescriptDefaults` из `monaco-editor/languages/features/typescript/register`. Этот импорт сразу загружает Monaco, поэтому делайте его только в браузере. Правила: [ADR-008](adr/008-editor-monaco.md).

### Свой редактор

`ChallengeEditor` показывает активный файл ближайшего `ChallengeProvider`. Ему можно дать любой объект с интерфейсом `EditorAdapter`:

```ts
const editor: EditorAdapter = {
  mount(container, { files, activePath, onChange }) {
    // Создайте редактор в container. Вызывайте onChange(path, content) на каждую правку, сразу.
    return {
      sync({ files, activePath }) {}, // изменения снаружи, например после reset()
      dispose() {},
    };
  },
};
```

`mount` может вернуть Promise. Если экран ушёл раньше, чем он выполнился, `ChallengeEditor` сам вызовет `dispose()` у опоздавшего редактора.

## Использование без React

Создайте controller функцией `createChallengeController`.

```ts
// src/headless.ts
import { createChallengeController, createRunnerRegistry } from '@challenge-engine/core';
import { answerLimits, answerProfile, createAnswerRunner } from './answer-runner.ts';
import { challenge } from './usage-challenge.ts';

const registry = createRunnerRegistry([
  { profile: answerProfile, limits: answerLimits, createRunner: () => createAnswerRunner() },
]);

const controller = createChallengeController({
  challenge,
  registry,
  onError: (error) => console.error(error),
});

const unsubscribe = controller.subscribe(() => {
  console.log('фаза:', controller.getState().phase);
});

controller.updateFile('answer.txt', 'Париж');
const result = await controller.run();
if (result) console.log('итог:', result.status);
else console.log('запуск не начался:', controller.getState().startError?.detail);

unsubscribe();
await controller.dispose();
```

Параметры те же, что у Provider, только без `children`. `onError` здесь обязателен.

| Метод | Что делает |
|---|---|
| `getState()` | Возвращает текущее состояние. При каждом изменении это новый объект. Менять его нельзя |
| `subscribe(listener)` | Вызывает `listener` после изменений. Возвращает функцию отписки |
| `updateFile(path, content)` | Меняет код. Выбрасывает ошибку, если файл менять нельзя |
| `setActivePath(path)` | Открывает файл. Выбрасывает ошибку, если такого файла нет |
| `run()` | Начинает запуск. Возвращает Promise с результатом или `null`. Ждёт конца очистки |
| `cancel()` | Отменяет запуск. Без запуска ничего не делает |
| `reset()` | Возвращает начальные файлы. Запуск не отменяет, прошлый результат не стирает |
| `suspend()` | Отменяет запуск и освобождает runner. Код и результат остаются. Возвращает Promise |
| `resume()` | Снова разрешает запуск после `suspend()` |
| `dispose()` | Закрывает controller насовсем. Снова запускать нельзя. Возвращает Promise |

`getState()` возвращает `files`, `activePath`, `phase`, `runId`, `logs`, `result` и `startError`. Они значат то же, что в `useChallenge`.

## Важное поведение

### Когда run() возвращает null

Запуск не начался. Причины:

- запрос неверный, например код слишком большой. Только в этом случае заполнен `startError`;
- предыдущий запуск ещё идёт или убирает за собой;
- controller остановлен через `suspend()` или `dispose()`.

`run()` не выбрасывает ошибку. Сбой runner даёт обычный результат со статусом `infrastructure_error`.

### startError

В `startError.code` лежит `invalid_request`. В `startError.detail` лежат `path` (какое поле) и `rule` (какое правило нарушено). Слишком большой код даёт `path: 'files'` и `rule: 'files_bytes'`.

Прошлый `result` при этом остаётся. Не показывайте его как свежий. `startError` исчезает после изменения кода или `reset()`.

### Отмена

После `cancel()` сразу наступает фаза `terminal` со статусом `cancelled`. Runner получает сигнал остановки и удаляется. Новый запуск возможен в фазе `idle`.

Библиотека сама не может остановить чужой код. Это делает runner: он обязан уничтожить среду запуска.

### Лимиты времени

Их задаёте вы в registry, в миллисекундах:

- `initMs`: сколько можно готовить runner;
- `totalMs`: сколько можно на весь запуск вместе с подготовкой.

Если время вышло до начала проверки, статус будет `infrastructure_error`. Если после, то `timeout`. На очистку даётся 5 секунд. Если runner не успел, ошибка попадёт в `onError`, и запуск снова разрешён.

Лимиты работают на таймерах. Если runner займёт поток страницы бесконечным циклом, таймер не сработает. Поэтому код ученика нельзя запускать на странице host.

У runner может быть свой, более короткий лимит. У runner JavaScript это 3 секунды, `totalMs` для него ставьте больше, например 20 000 мс. См. [Логи и время](#логи-и-время).

### Когда runner создаётся и удаляется

Runner создаётся при первом запуске, а не при открытии экрана. После обычного ответа он остаётся для следующего запуска. После отмены, лимита времени или сбоя он удаляется. У каждого controller свой runner.

### Когда Provider заменяет controller

Provider создаёт новый controller, если изменилось хотя бы одно: `challenge.id`, `challenge.revision`, `challenge.profile.id`, `challenge.profile.version`.

Старый запуск при этом отменяется. Новый код берётся из `starterFiles` и `initialFiles`. Изменение только `starterFiles`, тестов или `registry` ничего не меняет.

Уход с экрана и скрытие через React `Activity` вызывают `suspend()`. Если шёл запуск, он отменяется, и `onResult` получает `cancelled`.

### Обработчики

- `initialFiles` читается один раз, когда создаётся controller. Неизвестные и закрытые для правки файлы пропускаются, ошибка идёт в `onError`.
- `onResult` вызывается в фазе `terminal`, раньше конца `run()`.
- Ошибки ваших `onFilesChange` и `onResult` идут в `onError`. Запуск они не ломают. Библиотека не ждёт эти функции.
- Provider всегда вызывает обработчики из последнего рендера. Если задачу сменили во время запуска, отменённый результат старой задачи попадёт в новый `onResult`. Смотрите на `result.challengeId` и `result.revision`.

## Частые ошибки

| Ошибка | Как правильно |
|---|---|
| Создавать registry внутри компонента | Создать один раз вне компонента |
| Менять тесты и не менять `revision` | Увеличить `revision` |
| Считать `accepted` доказательством | Это слова браузера. [Почему сервер им не верит](INTEGRATION.md#6-отправка-результата-на-сервер) |
| Показывать логи как HTML | Показывать как обычный текст |
| Не проверять `run()` на `null` | Проверить результат и `startError` |
| Разрешать новый запуск в фазе `terminal` | Ждать `idle` |
| Ждать обновления после смены `initialFiles` | Сменить задачу или `key` у Provider |
| Класть секретные ответы в тесты | Секреты в браузер не отправлять |
