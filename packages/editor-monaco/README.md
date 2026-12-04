# @challenge-engine/editor-monaco

Редактор Monaco для `ChallengeWorkspace` и `ChallengeEditor` из `@challenge-engine/react`. Сам пакет React не использует.

- Работает только в браузере. Импорт пакета на сервере безопасен: Monaco загружается лениво, при первом показе редактора.
- Одна модель на файл, каждая правка сразу уходит в controller. «Сбросить» — обычная правка, Ctrl+Z возвращает черновик.
- Подсказки TypeScript — только помощь. Верен ли код, решает runner.

```sh
npm install @challenge-engine/editor-monaco monaco-editor@0.58.0
```

## Пример (Vite)

```tsx
import { createMonacoEditor } from '@challenge-engine/editor-monaco';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker';

// Workers Monaco задаёт host, один раз на страницу.
globalThis.MonacoEnvironment = {
  getWorker: (_, label) =>
    label === 'javascript' || label === 'typescript' ? new TypeScriptWorker() : new EditorWorker(),
};

// Один раз, вне render.
const editor = createMonacoEditor({ editorOptions: { theme: 'vs-dark' } });

<ChallengeWorkspace challenge={challenge} registry={registry} editor={editor} />;
```

В `vite.config.js` нужен `worker: { format: 'es' }`.

Общие на всю страницу (так устроен Monaco): workers, настройки TypeScript, тема, extraLibs. CSP страницы должна разрешать `style-src 'self' 'unsafe-inline'`: Monaco вставляет стили без nonce.

`createMonacoWorkspace` из `@challenge-engine/editor-monaco/workspace` — тот же редактор без React-контракта. Этот путь сразу загружает Monaco.

Подробно: [ADR-008](https://github.com/GhostGQ/challenge-engine/blob/main/docs/adr/008-editor-monaco.md), [как встроить](https://github.com/GhostGQ/challenge-engine/blob/main/docs/INTEGRATION.md).

Лицензия: MIT.
