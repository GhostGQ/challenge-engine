# Engine Roadmap — самостоятельная библиотека

Дата: 2026-12-02. Статус: проект плана разработки для согласования; ни один этап реализации не завершён целиком.
Связанные документы: [CHALLENGE_ENGINE.md](CHALLENGE_ENGINE.md), [EXECUTION_SECURITY.md](EXECUTION_SECURITY.md).

## 1. Стратегия

Challenge Engine — отдельная npm-библиотека в собственном monorepo и с независимыми релизами. DevGym находится в другом репозитории и подключает выпущенные пакеты как внешний consumer. Начать с JS вертикального среза и минимального готового React Workspace; затем TS, React runner и полноценная композиция/headless. Не ждать идеальной архитектуры для начала первой реальной задачи. Версии ниже — milestones, не даты и не обещание сроков.

Scope 1.0: готовый Workspace, compound components, headless React hook и framework-agnostic core; JS, TS, React; отдельный self-hosted sandbox artifact, независимая установка, документация API, security gates и release train. Вне плана: аккаунты, оплата, каталог, профессиональные сборники, AI, серверное хранение прогресса, полный учебный контент и скрытые серверные тесты. Quiz/code_output остаётся функцией host. Публичность npm и лицензия не утверждены; для начала достаточно private registry либо versioned tarballs. Проверку спроса и подготовку оригинального контента DevGym можно вести независимо. Серверное исполнение рассматривается после пилота либо при блокере безопасного браузерного React.

## 2. Подготовка репозитория и технические spikes

| ID | Эксперимент | Артефакт и решение |
|---|---|---|
| SP-01 | Изолированный JS worker с async, cancellation, infinite loop и запретом произвольной сети | Минимальный стенд, browser traces, ADR topology + CSP. Host responsive; после timeout новая задача работает |
| SP-02 | TS compiler в worker: virtual FS, strict diagnostics, positive/negative type assertions, JS emit | Прототип, fixtures, ADR compiler и type tests; не пропускает типовые обходы с any |
| SP-03 | React DOM preview и тесты, несколько файлов, клики, async fixtures | Сравнение bundler candidates, proof of DOM testing, ADR; никаких произвольных сетевых загрузок |
| SP-04 | Killability React и network isolation: зависший render, frame navigation, cleanup | Протокол испытаний на целевых браузерах; если host зависает, профиль блокируется, исследуется отдельная sandbox архитектура |
| SP-05 | Monaco и модели файлов: editor snapshot, TS diagnostics и cleanup | Проверка integration, измерения cold/warm start, ADR editor |
| SP-06 | Собрать минимальные core/react tarballs, установить в отдельный Vite consumer, worker assets и CSS | Без alias на исходники; подтверждён exports/types/asset resolution, ADR packaging |

Проводить минимальные эксперименты, не строить платформу. Spike считается завершённым с воспроизводимым тестом и решением accept/reject/defer, в том числе если результат отрицательный. Не внедрять экспериментальный код как production автоматически. SP-06 выполнить вместе с foundation; начальные gate SP-01 и SP-05 перед рабочим JS-срезом; SP-02 перед TS; SP-03 и SP-04 перед React. Допустимо выполнять последовательно, чтобы не блокировать JS разработкой всех адаптеров сразу.

## 3. Milestones и backlog

Текущие статусы: [BACKLOG.md](BACKLOG.md). Приоритет P0 — обязательный для соответствующего milestone, P1 — улучшение. Task IDs стабильны. Декомпозицию уточнять после spike; версии не обещают фиксированный срок.

### 0.1.0 — Foundation / Challenge Core

Цель: workspace и контракт, минимальная демонстрация orchestration без произвольного исполнения в host.

| ID | Задача | Приёмка |
|---|---|---|
| ENG-001 | Инициализировать workspace, TypeScript configs, lint, CI | Clean checkout: install frozen lockfile, lint, typecheck, test, build проходят |
| ENG-002 | AGENTS.md, ADR, PROJECT_MAP.md, backlog | Команды проверены, package ownership и ограничения описаны |
| ENG-003 | Core DTO, runtime schema, registry | Контрактные тесты, неподдерживаемый profile отклоняется |
| ENG-004 | State machine, abort, deadline, terminal result | Cancel/timeout/race дают ровно один terminal; stale message не меняет UI |
| ENG-005 | Playground shell, fake deterministic runner | Видны результат, diagnostics, logs; редактор можно подключить отдельно |
| ENG-006 | Общая contract suite и fixtures | Тестовый adapter демонстрирует success/failure/cancel/timeout |
| ENG-007 | Public core controller и React Provider skeleton | Store subscribe/snapshot, useChallenge, fake runner; StrictMode не создаёт утечки |
| ENG-008 | Минимальные пакеты, exports и tarball smoke | Чистый consumer устанавливает core/react, импортирует типы, SSR import не падает |

Exit: core без UI/runner dependencies, CI green, ADR-001 принят, SP-06 пройден. Fake runner помечен как демонстрационный, никаких заявлений о рабочем execution.

### 0.2.0 — JavaScript Runner / первый вертикальный срез

Зависимости: 0.1.0, SP-01, SP-05. Scope: runtime задачи без DOM, с фиксированными профилями.

| ID | Задача | Приёмка |
|---|---|---|
| ENG-010 | Sandbox bootstrap, CSP, channel | Проверена граница origin, нет credentials; schema/source/runId checks |
| ENG-011 | Disposable worker и ограниченный harness | Экспорт функции, sync/async tests, rejected Promise, новые контексты |
| ENG-012 | Assertions, test DTO, expected/actual | Проверки равенства, ошибок, мутаций, async; failure диагностируется |
| ENG-013 | Console, exceptions и timeout | Лимиты вывода, terminate, cleanup; UI остаётся responsive |
| ENG-014 | Monaco editor, snapshot, Run/Cancel/Reset | Код меняется, запуск проверяет именно snapshot, повторный запуск работает |
| ENG-015 | JS fixtures и E2E | sum, once, debounce или Promise.all, синтаксическая ошибка и неверное решение |
| ENG-016 | JS security regression | Release gate EXECUTION_SECURITY.md; отдельный origin и сетевые ограничения подтверждены |
| ENG-017 | Минимальный готовый Workspace в npm package | Consumer импортирует Workspace/editor/JS runner, передаёт definition и sandboxUrl, получает onResult |
| ENG-018 | Sandbox artifact и compatibility handshake | Чистый deployment; неподдерживаемая версия блокируется, документированы заголовки |

Exit: в Playground и отдельном consumer открыть fixture, исправить стартовый код, одной кнопкой получить accepted, затем намеренно сломать код, увидеть wrong_answer/runtime_error и исправить. Бесконечный цикл прерывается, следующий запуск успешен. Пройден security gate; только после него разрешать доступ к JS profile вне локальной разработки.

### 0.3.0 — TypeScript Runner

Зависимости: 0.2.0, SP-02. Scope: type-only и runtime профили.

| ID | Задача | Приёмка |
|---|---|---|
| ENG-020 | Pinned compiler, virtual FS, profile options | Компиляция в worker, без внешней загрузки типов |
| ENG-021 | Semantic diagnostics и source locations | Ошибки типов видны, runtime не стартует при compile_error |
| ENG-022 | Type assertions, negative cases | Корректные и заведомо неверные реализации различаются; any не проходит типовые проверки |
| ENG-023 | JS emit + существующий runtime | TS runtime fixture проходит typecheck и runtime assertions |
| ENG-024 | Compiler cancellation и budgets | Worker завершается, новый запуск работает; вывод ограничен |
| ENG-025 | Integration/E2E/security regression | Generic, utility type, runtime функция и bad fixtures покрыты |

Exit: минимум два type challenges (например Pick/Readonly, один с negative cases) и одна runtime-задача; диагностика и типы редактора согласованы по версии или расхождение явно указано. Security gate пройден.

### 0.4.0 — React Runner

Зависимости: 0.3.0, SP-03, SP-04. Scope: только фиксированный React профиль, без произвольных зависимостей.

| ID | Задача | Приёмка |
|---|---|---|
| ENG-030 | Выбор и фиксация bundler + harness | ADR с доказательствами, pin versions; сторонний сервис не получает пользовательский код без отдельного решения |
| ENG-031 | Многофайловый editor и allowed imports | Переход между файлами, snapshot, запрет неподдерживаемых зависимостей |
| ENG-032 | Изолированный preview | Mount/unmount, manual refresh, ошибка render не ломает host |
| ENG-033 | DOM tests и user events | Counter, form/tabs, async UI с mocks; тесты не зависят от открытого preview |
| ENG-034 | Timeout/cancel/recovery | Host responsive при тестовом зависании; следующий запуск успешно восстанавливается |
| ENG-035 | Cleanup и security regression | Проверки navigation/network/storage, lifecycle, pinned dependencies |

Exit: минимум 3 React fixtures, включая состояние, формы и async UI. Невозможность гарантировать безопасную остановку/изоляцию — NO-GO для публичного React runner. В таком случае отдельный ADR: серверное DOM исполнение либо согласованное ограничение пилота. Не маскировать блокер флагом completed.

### 0.5.0 — Public Integration API & Customization

Зависимости: работающие профили и core; части UI можно развивать параллельно после JS-среза. Scope: три уровня API, generic challenge definitions, независимость host.

| ID | Задача | Приёмка |
|---|---|---|
| ENG-040 | Generic ChallengeDefinition и schema | Публичный bundle, revision, paths, required test IDs, profile; invalid fixtures отклоняются; нет зависимости от модели DevGym |
| ENG-041 | Content fixtures validation | Reference fixtures проходят, намеренно плохие решения падают; новые задачи не требуют менять core/UI |
| ENG-042 | Compound components | Provider, Editor, FileTabs, Run/Cancel/Reset, TestResults, ConsoleOutput, Diagnostics, Preview; layout задаёт host |
| ENG-043 | Headless API | useChallenge и createChallengeController работают без готового Workspace; custom UI получает идентичные результаты |
| ENG-044 | Theme tokens, scoped CSS, slots и i18n | Светлая/тёмная тема, CSS variables/classes, en/ru messages, keyboard и aria; отсутствие global style leakage |
| ENG-045 | Draft integration и lifecycle | initialFiles/onFilesChange, revision policy, run snapshot, два независимых workspace, StrictMode и cleanup |
| ENG-046 | Custom runner / editor integration | Пример адаптера с contract tests, capabilities; security scope стороннего runner явно описан |
| ENG-047 | Внешние consumer fixtures | Ready-made, composition, headless установлены из tarballs и проходят E2E на всех заявленных профилях |
| ENG-048 | Artifact/pack checks | Публичный package не содержит закрытых материалов, DevGym, исходников Playground; CSS, workers, types поставляются корректно |

Exit: новый пример задания добавляется через generic definition и тесты, без модификации библиотечных пакетов. Три уровня API используют один controller и runtime. Host может заменить layout, editor и сохранение черновиков без форка. Готовые компоненты и headless не требуют установки всех раннеров. Пример интеграции не зависит от монорепозитория.

### 0.6.0 — Security & Reliability

Зависимости: все предыдущие, безопасность выполнялась на каждом этапе. Это этап проверки всей системы, а не начало защиты.

| ID | Задача | Приёмка |
|---|---|---|
| ENG-050 | Полная browser matrix | Проверены заявленные браузеры и documented limitations |
| ENG-051 | Threat matrix regression | Все обязательные проверки EXECUTION_SECURITY пройдены; блокеры закрыты |
| ENG-052 | Lifecycle и многократные запуски | 100 последовательных запусков fixtures в тестовом окружении без залипаний и заметного накопления contexts/listeners; memory измеряется, абсолютный cap не обещается |
| ENG-053 | Performance baseline | Cold/warm p50/p95, compiler time, устройство/браузер записаны; лимиты откалиброваны |
| ENG-054 | Dependency review и deployment | Воспроизводимый build, origin separation, CSP headers проверены на deployed environment |
| ENG-055 | Telemetry и kill switch design | Без raw code/logs/secrets; документирован способ отключить профиль на host |
| ENG-056 | Consumer deployment matrix | Проверены минимум один чистый внешний host, отдельный sandbox origin, compatibility mismatch, CSP, два workspace |
| ENG-057 | Supply chain и distribution | Lockfile, package allowlist, license/advisory review, sandbox manifest, проверенный rollback |

Exit: нет известных критических дефектов безопасности, все заявленные возможности подтверждены испытаниями, ограничения честно документированы. Невозможность пройти gate требует изменения архитектуры, а не снижения требований молча.

### 1.0.0 — Stable Library Release

| ID | Задача | Приёмка |
|---|---|---|
| ENG-060 | API reference, quickstart и adapter guide | Установка, готовый компонент, композиция, headless, custom runner/editor, локализация, lifecycle, ошибки |
| ENG-061 | Public API compatibility | Стабильные exports/types, SemVer policy, profile/wire version, compatibility matrix, migration notes |
| ENG-062 | Release candidate и consumer smoke | Full CI, npm pack, независимый install, browser E2E на deployed sandbox, проверка артефактов |
| ENG-063 | Release train и тег | Согласованные версии пакетов и sandbox artifact, v1.0.0, changelog, pin/rollback инструкция |
| ENG-064 | Self-hosted sandbox guide и SECURITY.md | Headers, allowed origins, configuration, ограничения и disclosure; инструкции проверены внешним consumer |
| ENG-065 | Registry / license decision | Выбран scope, license, private/public режим; защищённый publish workflow; до решения не делать public publish |

Exit: произвольное внешнее React-приложение устанавливает библиотеку без workspace aliases, DevGym или Playground; импортирует компоненты либо headless, подключает отдельный sandbox, получает результаты для всех заявленных профилей. Security gates пройдены. Если безопасный React невозможен, выпуск 1.0 с изменённым scope требует согласования, не молчаливого исключения. Публичный npm не обязателен: private registry или поставка tarballs достаточны для первой интеграции.

## 4. Первый вертикальный срез — конкретный сценарий

Generic fixture `example_js_once_001`, revision 1, профиль `js-function-v1`. Это самостоятельный пример библиотеки; host может использовать собственные ID. Условие: реализовать once согласно исходному контракту автора; проверки включают повторный вызов, аргументы, контекст, возврат значения и остальные заявленные случаи. Не менять контракт ради удобства harness.

1. Playground и чистый consumer загружают generic definition и стартовый solution.js.
2. Editor создаёт файловую модель. Пользователь пишет решение.
3. Run создаёт immutable snapshot и runId, registry выбирает JS adapter.
4. Adapter поднимает sandbox/worker и запускает public test harness.
5. Core получает validated messages и отображает accepted или конкретный failure.
6. Пользователь меняет код, запускает повторно; прежние события не влияют на текущий результат.
7. Сценарии timeout и cancel восстанавливают возможность новой проверки без перезагрузки.
8. Consumer получает terminal DTO через onResult, не импортируя internal modules. Проверить установку из npm tarballs и separate sandbox deployment.

Не включать аккаунт, оплату, backend платформы или весь контент. Этот сценарий — цель 0.2.0, не обещание выполнить за один вечер.

## 5. Инженерный процесс

Trunk-based: main защищён, короткоживущие `feat/ENG-xxx-short-name`, `fix/ENG-xxx-short-name`, `docs/...`; PR/MR с проверками; релизы по версионированным тегам. Не создавать ветки или коммиты на этапе этой спецификации. Conventional Commits — предложенный формат, согласовать hook/CI. ADR для долгосрочных решений, не для каждой мелочи. AGENTS.md определяет правила агентов, границы пакетов и verification; PROJECT_MAP.md обновляется при существенном изменении структуры. Не начинать соседние задачи без причины. После задачи: описать изменения, тесты, реальные результаты, ограничения; обновить backlog только при выполнении критериев.

Команды: `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e`, `pnpm test:security`. Первые пять проверены, список в [AGENTS.md](../AGENTS.md); `test:e2e` и `test:security` ещё не созданы. CI на PR: lint/typecheck/unit/integration/build, package exports/pack smoke; E2E/security для затронутых профилей и полного release candidate. Не мержить при красных обязательных проверках. Release CI строит tarballs и sandbox artifact из защищённого тега, проверяет clean consumer и совместимость; publish private/public только по утверждённой политике. Не включать токены registry в sandbox assets.

## 6. Definition of Done

- [ ] Core: версионированный контракт, registry, единый результат, cancel/deadline, stale events.
- [ ] JS: синхронные/асинхронные решения, тесты, console, исключения, timeout.
- [ ] TS: полноценная диагностика типов и runtime при необходимости.
- [ ] React: несколько файлов, DOM тесты, preview, изоляция и восстановление.
- [ ] Editor: снимок исходников, переключение файлов, reset, Run/Cancel, освобождение ресурсов.
- [ ] Generic challenge definitions: revision, профили, validation и reusable fixtures; никаких DevGym entities.
- [ ] Public API: готовый Workspace, composition, headless, custom adapter, scope CSS, i18n, accessibility, callbacks.
- [ ] Packaging: exports/types/assets, peer deps, clean install, optional runners, SSR import smoke.
- [ ] Security: gates всех профилей, separate origin, CSP, network tests, no secrets.
- [ ] Tests: unit, contract, integration, E2E, security и повторные запуски.
- [ ] Docs: ADR, API guide, integration example, known limitations, PROJECT_MAP.
- [ ] Release: CI green, smoke на deployed environment, tag, changelog, sandbox distribution и compatibility matrix.

Чеклист отражает будущее состояние, не выполненную работу.

## 7. Риски и решения

| Риск | Когда решать | Стратегия |
|---|---|---|
| Browser React бесконечный цикл блокирует host | SP-04 | Проверка на реальных браузерах; смена runtime/сервер либо согласованный scope reduction |
| CSP мешает загрузке compiler/bundler | SP-01/SP-03 | Self-hosted/pinned assets, отдельные политики; не ослаблять host CSP |
| TS type tests принимают any или ошибочное решение | SP-02 | Negative tests, mutation fixtures, review |
| Публичный тест раскрывает критерии | Сразу | Образовательная проверка, не verified; hidden tests позже |
| Проект разрастается в универсальную IDE | Каждый milestone | Только три профиля и необходимый UX, никаких marketplace/custom languages |
| Слишком много времени уходит на абстракции | 0.1–0.2 | Вертикальный JS-срез первым, refactor после реальных adapters |
| API слишком тесно связан с Playground | 0.1–0.5 | Реальный внешний consumer из tarballs, публичные exports, headless tests |
| Пакет не находит workers/assets у интегратора | SP-06/0.2 | Asset manifest и documented base, чистая установка, separate deployment |
| Стоимость server execution | После пилота/при блокере | Отдельное моделирование нагрузки, threat model и бюджет |

## 8. Передача библиотеки внешнему потребителю

DevGym подключается после стабильного engine gate через независимые versioned dependencies. Можно начать интеграционный spike раньше на 0.x, не переносить платформенную логику в библиотеку. Передача включает npm tarballs/registry, sandbox artifact, documented compatibility matrix, quickstart, пример custom workspace и known limitations. DevGym адаптирует свои публичные задачи к ChallengeDefinition, реализует собственные backend, подписки, образовательный контент и прогресс. Закрытая бета с 30 темами и 45 задачами — критерий платформы, не библиотеки. Серверный runner — отдельное проектирование после пилота или если нужен для выполнения обязательного security gate React.

## 9. Первые действия после утверждения

1. Создать отдельный приватный репозиторий challenge-engine, не DevGym workspace.
2. Зафиксировать эти три документа в docs/, подготовить AGENTS.md и начальные ADR; scaffold только core/protocol/react/playground, без всех будущих пустых пакетов.
3. Выполнить ENG-001–008 и SP-06, затем SP-01 и SP-05; не смешивать spike с production без review.
4. Реализовать первый JS vertical slice и показать его в чистом внешнем приложении.

Текущие статусы задач: [BACKLOG.md](BACKLOG.md). Реальные тесты, package names, browser matrix, registry, лицензия и точные версии зависимостей пока не утверждены.
