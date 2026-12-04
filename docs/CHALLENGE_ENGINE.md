# Challenge Engine — архитектура самостоятельной библиотеки

Дата: 2026-12-02. Статус: согласованное направление, пересмотренная техническая спецификация v0.2; реализация и проверки ещё не выполнены.
Связанные документы: [EXECUTION_SECURITY.md](EXECUTION_SECURITY.md), [ENGINE_ROADMAP.md](ENGINE_ROADMAP.md). Этот набор самодостаточен; продуктовые спецификации DevGym находятся в другом репозитории.

## 1. Решение и границы

Challenge Engine — самостоятельная устанавливаемая npm-библиотека для интеграции интерактивного редактора и автоматической проверки пользовательских решений в произвольное приложение. DevGym — первый внешний потребитель, не владелец runtime-контракта. Два независимых репозитория и цикла релизов. Саму библиотеку организуем в monorepo. Host импортирует готовые компоненты, композиционные компоненты или headless API, передаёт описание задачи и выбранный адаптер, получает результат и самостоятельно распоряжается им.

Scope 1.0: JavaScript, TypeScript, React; клиентское исполнение для образовательной практики, тесты, редактор, диагностика, отмена, отдельный deployable sandbox, документация интеграции. Не входят: аккаунты, образовательный каталог, подписки, прогресс, теория, Pro-решения, хранение попыток, AI, удалённая аттестация, пользовательские npm-зависимости, универсальная IDE. Серверный runner — будущий адаптер с отдельной моделью угроз, либо отдельное решение при блокере React. Не обещать open source: лицензия и private/public registry согласуются отдельно. Scope `@challenge-engine` — условное имя, доступность не проверена.

## 2. Репозитории и пакеты

Предлагаемый workspace: pnpm + TypeScript; React/Vite для примеров; Monaco — кандидат редактора. Пакеты создаются по мере необходимости, без пустых заготовок.

```text
challenge-engine/               # самостоятельный репозиторий библиотеки
├── packages/
│   ├── core/                   # framework-agnostic controller, registry
│   ├── protocol/               # DTO, schema, wire version, transport contract
│   ├── react/                  # Provider, hooks, compound UI, Workspace
│   ├── editor-monaco/          # Monaco adapter, model lifecycle
│   ├── runner-js/              # browser JS runner client + harness assets
│   ├── runner-ts/              # TS compiler, JS integration
│   ├── runner-react/           # React bundling, preview, DOM harness
│   ├── themes/                 # опциональные стили и design tokens
│   └── test-utils/             # общие contract suites (internal до необходимости)
├── apps/
│   ├── playground/             # внутренний stand, не обязательная зависимость
│   ├── sandbox/                # отдельный развёртываемый runtime
│   └── docs/                   # документация и интерактивные примеры (позже)
├── examples/                   # чистые внешние consumer apps / fixtures
├── docs/                       # спецификации, ADR, PROJECT_MAP
└── AGENTS.md

devgym/                         # отдельный репозиторий, не часть workspace
└── ...                         # импорт опубликованных версий библиотеки
```

Зависимости: protocol не зависит от UI/runner; core → protocol; runners → core/protocol; runner-ts может переиспользовать runner-js; react → core, принимает editor adapter и runner через конфигурацию; editor-monaco реализует editor contract, не зависит от DevGym и не исполняет код; themes — опциональный CSS. Sandbox собирает закреплённые runtime assets. Не создавать циклические зависимости. Не тянуть все компиляторы через импорт core или react. DevGym не импортирует исходники workspace и внутренние пути.

Артефакты: npm-пакеты с JS, декларациями типов и явно экспортированным CSS; отдельный versioned static sandbox artifact с инструкцией деплоя и заголовками. Установка npm сама по себе не разворачивает изолированное окружение. Не размещать sandbox на origin приложения.

## 3. Состав и ответственность

| Компонент | Ответственность | Не делает |
|---|---|---|
| Workspace UI | Условие, editor, Run/Cancel, вкладки тестов/логов/preview | Не оценивает корректность сам |
| Editor | Модели файлов, редактирование, диагностика для UX, снимок, reset | Не загружает приватный контент |
| Core | Registry, валидация запроса, состояние запуска, deadline, отмена, нормализация результатов | Не компилирует и не знает DOM |
| Runner | Создание изолированной среды, подготовка, компиляция, запуск тестового harness, очистка | Не знает тарифов и пользователей |
| Harness | Выполнение авторских проверок в разрешённом профиле, вывод структурированных результатов | Не является защитой от подмены в клиенте |
| Challenge input adapter (host) | Преобразует собственные данные в generic ChallengeDefinition | Библиотека не знает формата каталога host |
| Host | Черновики, попытки, история, прогресс, доступы | Не доверяет локальному результату как аттестации |

```mermaid
flowchart TD
  UI[Workspace / Playground] --> E[Editor snapshot]
  E --> C[Challenge Core]
  L[Host challenge definition] --> C
  C --> R[Runner Registry]
  R --> J[JS Runner]
  R --> T[TS Runner]
  R --> D[React Runner]
  J --> S[Isolated execution]
  T --> S
  D --> S
  S --> H[Test harness]
  H --> N[Normalized result]
  N --> UI
  N --> P[Host progress: client-reported]
```

## 4. Контракты (проект)

Сохраняем имена статусов исходной спецификации для совместимости с предполагаемым первым потребителем. Контракт не зависит от CONTENT_MODEL.md. `runId` уникален для каждой попытки. Все wire-объекты сериализуемы; ошибки в виде DTO, не Error instance. Runtime schema validation обязательна на межконтекстной границе. Пример TypeScript — проект API, не реализованный код.

```ts
type RunStatus = 'accepted' | 'wrong_answer' | 'compile_error'
  | 'runtime_error' | 'timeout' | 'cancelled' | 'infrastructure_error';
type Phase = 'compile' | 'runtime' | 'answer';
type Trust = 'client_reported' | 'server_verified';
interface SourceFile { path: string; content: string }
interface PublicTestBundle {
  id: string;
  files: readonly SourceFile[]; // только публичные авторские тесты
  requiredTestIds: readonly string[]; // минимум один
}
interface ExecutionRequest {
  protocolVersion: 1;
  runId: string;
  challengeId: string;
  revision: number;
  executionProfileId: string;
  executionProfileVersion: number;
  files: readonly SourceFile[];
  tests: PublicTestBundle; // файлы публичных тестов идут вместе с запросом
}
interface TestResult {
  testId: string;
  title: string;
  phase: Phase;
  status: 'passed' | 'failed' | 'skipped';
  durationMs?: number;
  message?: string;
  expected?: string;
  actual?: string;
}
interface Diagnostic {
  severity: 'error' | 'warning' | 'info';
  code?: string;
  message: string;
  file?: string;
  line?: number;   // 1-based
  column?: number; // 1-based
}
interface ConsoleLog {
  level: 'log' | 'info' | 'warn' | 'error' | 'debug';
  text: string;
}
interface ExecutionResult {
  protocolVersion: 1;
  runId: string;
  challengeId: string;
  revision: number;
  executionProfileId: string;
  executionProfileVersion: number;
  status: RunStatus;
  trust: Trust;
  durationMs: number;
  tests: readonly TestResult[];
  diagnostics: readonly Diagnostic[];
  logs: readonly ConsoleLog[];
  truncated: boolean;  // часть вывода обрезана по лимиту
  incomplete: boolean; // проверка не дошла до конца
}
interface RunContext {
  readonly signal: AbortSignal;
  readonly onEvent: (event: ExecutionEvent) => void;
}
type ExecutionEvent =
  | { type: 'phase'; runId: string; phase: 'preparing' | 'compiling' | 'running' }
  | { type: 'log'; runId: string; log: ConsoleLog };
interface ChallengeRunner {
  initialize(): Promise<void>;
  run(request: ExecutionRequest, context: RunContext): Promise<ExecutionResult>;
  dispose(): Promise<void>;
}
```

Registry выбирает адаптер по разрешённому executionProfileId/version, не по пользовательскому пути или произвольному модулю. Core оборачивает `run` общим дедлайном и AbortController; адаптер обязан принудительно уничтожать контекст при abort, а не только прекращать ожидание Promise. `dispose` идемпотентен. Инициализация ограничена отдельным дедлайном. `server_verified` зарезервирован для будущего доверенного backend; browser adapter всегда client_reported. Host не доверяет полю trust из клиента. Quiz/code_output и оценка свободного ответа не обязательны для библиотеки: host реализует их сам или через будущий адаптер.

## 5. Жизненный цикл

`idle → preparing → compiling? → running → terminal → idle`. Терминальный результат неизменяем; ровно один на runId. Повторный запуск допускается после завершения очистки; в P0 одна активная попытка на workspace. Запрос содержит immutable snapshot; изменения во время запуска относятся к следующей попытке. Устаревшие события, ответы другого runId и дубли игнорируются. При уходе с экрана отменить запуск и очистить ресурсы. При ошибке init возвращать infrastructure_error; неправильный код не маскирует сбой окружения.

Приоритет terminal: внешняя отмена/дедлайн фиксируются оркестратором при первом терминальном событии; compile error — до runtime; исключение пользовательского entry вне отдельного assertion — runtime_error; корректно завершённый harness с проваленными assertions — wrong_answer; недоступный harness — infrastructure_error. accepted только если все обязательные тесты выполнены и прошли, без compile/runtime errors. Пропущенные обязательные тесты не дают accepted. При timeout/отмене допускаются частичные результаты, явно помеченные `incomplete: true`. `accepted` и `wrong_answer` всегда имеют `incomplete: false`. durationMs — wall time по монотонным часам, не сравнительный рейтинг скорости.

Правила запуска (ENG-004):

- Итог задаёт первое событие: ответ runner, отмена, таймаут или ошибка. Остальные игнорируются.
- Долгий старт runner — это `infrastructure_error`. `timeout` означает, что время вышло уже после начала запуска кода.
- После нормального ответа runner остаётся для следующего запуска. После отмены, таймаута или сбоя он удаляется, следующий запуск создаёт новый.
- Новый запуск возможен после очистки. Если очистка не закончилась за 5 секунд, о ней сообщает `onError`, и запуск снова разрешён.
- Неверный запрос не запускается: `run` возвращает ошибку `RunRejectedError`.

## 6. Профили исполнения

| Profile ID (предложение) | Entry / задача | Проверки | Изоляция |
|---|---|---|---|
| js-function-v1 | Экспорт функции из solution.js | Runtime assertions, async | Отдельный sandbox + disposable worker |
| ts-function-v1 | Экспорт функции из solution.ts | Полная typecheck + runtime | Compiler worker + JS runtime |
| ts-type-v1 | Экспорт типа из solution.ts | Compiler diagnostics / type assertions | Compiler worker |
| react-component-v1 | Экспорт компонента; preview entry | Bundle + DOM assertions; TS typecheck если профиль TSX | Disposable isolated frame/preview |

Точные версии React/TS, ESM entry protocol, runner и зависимости фиксируются lockfile и ADR по результатам spikes; не использовать `latest` при запуске. Profile определяет compiler options, разрешённые файлы и imports, тестовый API, лимиты, capabilities. Пользователь и контент не могут расширять разрешения. Неподдерживаемый профиль выдаёт явную ошибку. Профили не меняются несовместимо на месте; изменение требует версии и регрессионного прогона контента.

### 6.1 JavaScript

Поддержка функций с явным export, синхронных/Promise результатов, rejection, таймеров и ограниченного console. Запуск в свежем worker, созданном из изолированного контекста; нельзя запускать на origin приложения. Harness получает публичные тесты из доверенного загрузчика, выполняет их в детерминированном порядке с документированным reset fixtures. Предпочтение независимым тестам; состояние между тестами допустимо только внутри явно заданного сценария. Никакого доступа к глобальным данным платформы. В P0 DOM и произвольные импорты вне профиля не поддерживаются.

Тестовый DSL — минимальный, по итогам spike: равенство примитивов/структур, исключения, async, проверки мутаций и контекста; авторские fixtures. Не писать полный аналог Vitest. Формат публичных тестовых файлов определяет версия профиля; внешний контент адаптируется на стороне host. Тесты на сам движок выполняются отдельно полноценным test runner.

### 6.2 TypeScript

Compiler API в worker, виртуальная файловая система и разрешённые декларации, `strict` и явно закреплённые options. `transpileModule` недостаточен для семантической проверки. Для type challenge — compile assertions (включая negative cases, где отсутствие ожидаемой ошибки само является ошибкой), типы `any` не должны автоматически проходить тесты; обязательны проверки на типичные обходные реализации. Диагностика связывается с исходным файлом и строкой; не выводить приватный исходник теста. Для runtime-профиля только после успешной typecheck эмитируется JS и передаётся в JS runner. Отдельные бюджеты подготовки/компиляции/исполнения, общий hard deadline. Не разрешать произвольный tsconfig, compiler plugins или загрузку типов из сети.

### 6.3 React

Кандидат сборки: Sandpack; это не утверждённая зависимость. Spike сравнивает self-hosted/локальную сборку и Sandpack по CSP, отсутствию произвольной сети, доступу к DOM-тестам, очистке и killability. Если кандидат требует ослабить security gate, исключить его. В MVP: несколько файлов, закреплённые React/ReactDOM и тестовые зависимости, preview, mount/unmount, пользовательские события, асинхронный UI с fixtures/mocks. Проверки по наблюдаемому DOM, ролям, тексту и событиям; не по внутренней реализации hooks. React Testing Library — кандидат для harness; не обещать прямую совместимость без spike.

Preview и test execution независимы; тесты не используют состояние открытого preview. Каждый запуск создаёт новый контекст, очищает таймеры и DOM. Preview запускается явно либо после debounce только в безопасном окружении; на первом этапе предпочтителен ручной запуск. Внешние запросы заменяются заранее определёнными fixtures. Запрещены произвольные зависимости и внешние URL. Особый блокер: обычный iframe не гарантирует прерывание бесконечного JS в DOM-контексте. До подтверждения responsive host, остановки/восстановления и ограничений сети не открывать React runner пользователям; если браузерная изоляция не позволяет выполнить требования, переносить DOM-исполнение в отдельную серверную песочницу либо согласовать уменьшение пилота.

## 7. Публичная интеграция: три уровня

API ниже — целевой проект, не работающий код. Имена уточняются после первого вертикального среза. Все уровни используют один controller, одну state machine и одинаковый runner contract; нельзя реализовывать отдельную логику проверки для готовой кнопки.

```ts
interface ChallengeDefinition {
  id: string;
  revision: number;
  profile: { id: string; version: number };
  starterFiles: readonly SourceFile[];
  editablePaths: readonly string[];
  tests: PublicTestBundle;
}
```

Controller принимает immutable definition, snapshots редактируемых файлов, доверенную конфигурацию registry/transport. Все поля проверяются по профилю; тестовый bundle передаётся файлами вместе с запросом, не ссылкой от пользователя. Required IDs проверяются, но локальная проверка не становится доверенной. Test code не editable. ID задачи/ревизия — opaque strings/number для корреляции, не сущности каталога.

### 7.1 Ready-to-use

```tsx
import { ChallengeWorkspace } from '@challenge-engine/react';
import { createMonacoEditor } from '@challenge-engine/editor-monaco';
import { createJavaScriptRunner } from '@challenge-engine/runner-js';
import '@challenge-engine/react/styles.css';

// Вне render; URL выбирает интегратор, не учащийся.
// Registry хранит фабрики runner: каждый экран получает свой runner.
const registry = createRunnerRegistry([
  {
    profile: { id: 'js-function-v1', version: 1 },
    limits,
    createRunner: () => createJavaScriptRunner({ sandboxUrl: config.sandboxUrl }),
  },
]);
const editor = createMonacoEditor();

<ChallengeWorkspace
  challenge={definition}
  registry={registry}
  editor={editor}
  theme="dark"
  messages={ruMessages}
  onResult={handleResult}
/>;
```

Готовый Workspace включает редактор, file tabs, Run/Cancel/Reset, тесты, diagnostics, console, опциональный preview. Условие задачи и учебные материалы — слот host, не обязательная модель ядра. Callback onResult вызывается ровно один раз для принятого runId, включая failure/cancel; не заменяет механизм хранения.

### 7.2 Compound components

```tsx
<ChallengeProvider challenge={definition} registry={registry} editor={editor}>
  <MyLayout>
    <FileTabs />
    <ChallengeEditor />
    <RunButton />
    <CancelButton />
    <ResetButton />
    <TestResults />
    <Diagnostics />
    <ConsoleOutput />
    <Preview /> {/* только при capability preview */}
  </MyLayout>
</ChallengeProvider>
```

Компоненты подключаются независимо, не требуют layout Workspace. Provider владеет controller с явно документированным lifecycle; callback refs актуальны; unmount/смена revision отменяет активный run и освобождает owned ресурсы. Эффект Provider вызывает `resume()`, а cleanup — `suspend()` (не `dispose()`): StrictMode и `<Activity>` повторно запускают эффекты на том же состоянии. Новый controller создаётся при смене `challenge.id`, `revision` или профиля. Runner создаётся фабрикой из registry: на первом этапе отдельная сессия и отдельный runner на controller, ресурсы не разделяются между workspace. React StrictMode mount/unmount и два одновременных workspace не должны конфликтовать. Компоненты без Provider выдают понятную ошибку.

### 7.3 Headless

```tsx
const { files, activePath, setActivePath, updateFile,
  run, cancel, reset, phase, result, logs, diagnostics,
  startError, capabilities } = useChallenge();
```

Core также предоставляет `createChallengeController(options)` со snapshot/subscription, run/cancel/reset/suspend/resume/dispose, без React. Если запуск не начался из-за неверного запроса (например, код слишком большой), причина лежит в `startError`; `run()` в таком случае возвращает `null`. React binding использует подписку на store; пользователь может написать собственный editor, кнопки, тестовый результат и console. Hook не вызывает код в host. Состояние mutable только через публичные методы. Controlled draft API (initialFiles/onFilesChange) поддерживает интеграцию с local storage или backend без собственной базы данных библиотеки. Не сбрасывать несохранённый код без явного reset/revision policy со стороны host. Асинхронный callback host не блокирует завершение runner; ошибки интегратора не маскируются под ошибки кода.

### 7.4 Кастомизация и доступность

- Темы light/dark/system, CSS custom properties (`--ce-*`), scope styles на root, classNames/slots; без глобального reset, зависимости от Tailwind или UI-кита host. Default CSS импортируется явно; headless не импортирует CSS. Пользовательские layout/компоненты сохраняют управление из controller.
- i18n через typed messages и locale host; stable error codes, отображаемые строки отдельно; fallback en. Русский пример для первого потребителя. Библиотека не содержит платёжной/учебной локализации. Логи и diagnostics отображаются как текст.
- Keyboard shortcuts с scope workspace, focus management, aria labels, live announcements результатов без спама, поддержка keyboard-only для controls. Редактор: подсветка, IntelliSense без AI, диагностика, переключение файлов, форматирование (если профиль поддерживает), model disposal. Стабильные URI учитывают workspace/revision/path.
- Конфиг runner/profile только доверенным host; theme, slots или кастомный editor не меняют sandbox policy. Неподдерживаемые capabilities скрываются или отображают объяснение; отсутствие preview не ошибка JS/TS.

## 8. Интеграция, доставка и совместимость

### 8.1 Контент и обязанности host

Host загружает публичный starter/test bundle, преобразует свой формат (например DevGym content model) в ChallengeDefinition, сохраняет черновики/попытки и подписки. Библиотека не импортирует контент DevGym и не обращается к его API. Новый пример добавляется декларацией и тестами, без изменений core/UI. Pro-разборы/закрытые тесты не являются частью npm tarball, публичного playground или runtime assets; защита выдачи — ответственность host. Generic fixtures библиотеки оригинальные, не содержат реальных данных.

### 8.2 npm packaging

Предлагаемая первая поставка: ESM, TypeScript declarations, package exports, явные subpaths (`./styles.css`, если есть); CommonJS не обещаем без потребности. React/react-dom — peerDependencies с проверенной матрицей; Monaco и compiler dependencies — отдельные пакеты/адаптеры. React host peer отличается от закреплённого React внутри sandbox. Assets workers, WASM, type declarations и CSS явно включаются в tarball; пути разрешаются относительно задокументированного asset base, а не исходников repo. Side effects отмечаются корректно для CSS/worker bootstrap. Browser only execution, SSR import smoke: отсутствие доступа к window/document на import; инициализация на клиенте. Полная SSR-поддержка редактора не заявляется.

CI строит пакеты, выполняет `npm pack`/эквивалент и устанавливает tarballs в чистый внешний Vite consumer (без workspace alias/link). Проверяем три уровня API, типы, assets, CSS, lazy loading, два экземпляра, отсутствие DevGym/Playground в зависимостях. Lockfile, лицензии зависимостей, package files allowlist, provenance при поддержке выбранного registry. Scope и license — ADR; до решения допускается private registry или локальные tarballs. Публичную публикацию не выполнять автоматически.

### 8.3 Sandbox deployment

Отдельный versioned artifact из packages/sandbox (`@challenge-engine/sandbox`); статическая доставка при подтверждённой архитектуре, без auth/cookies. Consumer настраивает URL и разрешённые профили. Документировать заголовки CSP для host/broker/runtime, allowed embed origins, health/compatibility handshake, asset manifests и rollback. Runtime version / protocolVersion / поддерживаемые profile versions возвращаются до запуска; mismatch — infrastructure_error с actionable сообщением; никакого автоматического downgrade ослабляющего политику. Self-hosted default; никакой обязательной облачной службы или передачи кода вендору. Пакеты и sandbox выпускаются согласованно, consumer pin versions.

### 8.4 Версионирование

До 1.0 API экспериментальный, изменения документируются. На первом этапе единая версия пакетов + sandbox manifest упрощает release train. После 1.0 публичный API следует SemVer; protocol version и execution profile versions отдельны. Совместимость означает проверяемые сочетания клиента и sandbox, не предположение о любых версиях. Новые optional поля wire schema принимаются только по документированной совместимости; несовместимые изменения требуют новой версии. Changelog, migration guide, deprecated API с объявленным сроком удаления. Сохраняем старые профили пока поддерживаются; consumer может закрепить старую версию sandbox. Проверка API surface, pack diff, consumer smoke на каждом релизе.

## 9. Лимиты и производительность

Предварительные значения и обязательные проверки описаны в EXECUTION_SECURITY.md. Измерять отдельно cold initialization, compilation и runtime. Не задавать performance SLA без измерений; для базовой JS-задачи целевой warm run < 1 сек на референсной машине, не release guarantee. Вывод ограничен по количеству и байтам, объекты безопасно сериализуются, циклические структуры не ломают harness. Запуск не блокирует UI; отмена освобождает ресурсы. Не выполнять произвольный код в main thread платформы.

## 10. Тестирование и готовность

Unit: registry, state transitions, schema, cancellation, timeout, result normalization, revision mapping. Contract suite для каждого runner: success, wrong answer, syntax/type error (если применимо), runtime throw, async rejection, timeout, cancel, stale message, retry after failure, cleanup. Integration: реальные worker/frame, challenge input adapter, editor snapshot, lifecycle. Browser E2E: пользователь пишет код, запускает, исправляет, получает accepted; повторный запуск и отмена; React preview и DOM tests. Security suite — отдельный обязательный gate. CI: lint, typecheck, unit, integration, build, browser E2E и security regression по матрице поддерживаемых браузеров. Дополнительно: чистый внешний consumer, React StrictMode, два workspace, custom layout/headless, CSS scope, locale, pack/exports, SSR import, version mismatch. Документация API, self-host sandbox guide и пример нового адаптера обязательны перед 1.0.0.

## 11. Открытые решения / ADR

- ADR-001 workspace/package manager, dependency rules и CI.
- ADR-002 JS sandbox topology, CSP и test DSL/ESM entry.
- ADR-003 TS compiler, virtual FS, type assertions и диагностика.
- ADR-004 React bundler, DOM test harness и гарантия остановки.
- ADR-005 browser compatibility, лимиты, правила телеметрии и хранение черновиков host.
- ADR-006 public API, ownership и lifecycle, packaging/registry/license/release train; серверный runner только отдельным проектированием.
- ADR-007 sandbox distribution, handshake, host integration, CSS/i18n и compatibility matrix.
- ADR-008 editor: Monaco, модели файлов, snapshot, cleanup, требования к CSP host.
- ADR-009 формат решения и тестов профиля js-function@1.

Критерии и последовательность: ENGINE_ROADMAP.md. Источники для spike: [TypeScript Compiler API](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API), [Monaco](https://microsoft.github.io/monaco-editor/), [Sandpack](https://sandpack.codesandbox.io/), [Testing Library](https://testing-library.com/docs/react-testing-library/intro/). Конкретные версии и совместимость не подтверждены реализацией.
