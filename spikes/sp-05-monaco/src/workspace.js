// SP-05 adapter: one Monaco editor + one model per file, URIs namespaced per workspace.
// Spike code, not production. Everything at module level below is page-global in Monaco.
import { editor, Uri } from 'monaco-editor/editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
// All features at once, see apps/playground/src/monaco.tsx: Monaco does not add services after its start.
import 'monaco-editor/features/register.all';
import 'monaco-editor/languages/definitions/javascript/register';
import 'monaco-editor/languages/definitions/typescript/register';
import {
  ModuleKind,
  ModuleResolutionKind,
  ScriptTarget,
  typescriptDefaults,
} from 'monaco-editor/languages/features/typescript/register';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker';

// Page-global: one MonacoEnvironment for every editor on the page.
globalThis.MonacoEnvironment = {
  getWorker: (_, label) =>
    label === 'javascript' || label === 'typescript' ? new TypeScriptWorker() : new EditorWorker(),
};

// Page-global: compiler options apply to every model of every workspace.
typescriptDefaults.setCompilerOptions({
  strict: true,
  target: ScriptTarget.ESNext,
  module: ModuleKind.ESNext,
  moduleResolution: ModuleResolutionKind.NodeJs,
  allowNonTsExtensions: true,
});
// Page-global. Without it the TS worker only gets the model it checks, so `import './utils'`
// shows a false "Cannot find module" until utils.ts is checked too (test 2c).
typescriptDefaults.setEagerModelSync(true);

export { editor, typescriptDefaults };

const languageOf = (path) =>
  /\.[cm]?tsx?$/.test(path) ? 'typescript' : /\.[cm]?jsx?$/.test(path) ? 'javascript' : 'plaintext';

const ID = /^[A-Za-z0-9_-]+$/;

/**
 * @param {{ container: HTMLElement, workspaceId: string, files: {path: string, content: string}[],
 *   activePath?: string, libs?: {path: string, content: string}[],
 *   onChange?: (path: string, content: string) => void }} options
 */
export function createMonacoWorkspace({ container, workspaceId, files, activePath, libs = [], onChange }) {
  if (!ID.test(workspaceId)) throw new Error(`Invalid workspaceId: ${workspaceId}`);
  if (files.length === 0) throw new Error('No files');
  const uriOf = (path) => Uri.from({ scheme: 'file', path: `/${workspaceId}/${path}` });

  // Fail loudly instead of disposing a model that belongs to someone else.
  for (const { path } of files) {
    if (editor.getModel(uriOf(path))) throw new Error(`Model already exists: ${uriOf(path)}`);
  }

  const models = new Map();
  const subscriptions = [];
  for (const { path, content } of files) {
    const model = editor.createModel(content, languageOf(path), uriOf(path));
    models.set(path, model);
    subscriptions.push(model.onDidChangeContent(() => onChange?.(path, model.getValue())));
  }
  const extraLibs = libs.map((lib) => typescriptDefaults.addExtraLib(lib.content, lib.path));

  let active = activePath ?? files[0].path;
  if (!models.has(active)) throw new Error(`Unknown path: ${active}`);
  const viewStates = new Map();
  const instance = editor.create(container, {
    model: models.get(active),
    automaticLayout: true,
    ariaLabel: `Код: ${workspaceId}`,
    fixedOverflowWidgets: true,
    fontSize: 14,
    minimap: { enabled: false },
    scrollBeyondLastLine: false,
    tabSize: 2,
  });
  let disposed = false;

  const model = (path) => {
    const found = models.get(path);
    if (!found) throw new Error(`Unknown path: ${path}`);
    return found;
  };

  return {
    editor: instance,
    uriOf,

    setActiveFile(path) {
      const next = model(path);
      if (path === active) return;
      viewStates.set(active, instance.saveViewState());
      instance.setModel(next);
      const state = viewStates.get(path);
      if (state) instance.restoreViewState(state);
      active = path;
    },

    getActiveFile: () => active,

    /** Frozen copy of every file, read straight from the models. */
    getSnapshot: () =>
      Object.freeze([...models].map(([path, m]) => Object.freeze({ path, content: m.getValue() }))),

    /** Undoable: one edit per file, so Ctrl+Z after reset brings the draft back. */
    reset(starter) {
      for (const { path, content } of starter) {
        const m = model(path);
        if (m.getValue() === content) continue;
        m.pushStackElement();
        m.pushEditOperations([], [{ range: m.getFullModelRange(), text: content }], () => null);
        m.pushStackElement();
      }
    },

    getMarkers: (path) => editor.getModelMarkers({ resource: uriOf(path) }),

    /** Idempotent. Removes the editor, its DOM, every model and extra lib of this workspace. */
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const s of subscriptions) s.dispose();
      instance.dispose();
      for (const m of models.values()) m.dispose();
      for (const lib of extraLibs) lib.dispose();
      models.clear();
      viewStates.clear();
    },
  };
}
