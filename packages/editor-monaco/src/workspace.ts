// Monaco adapter (ADR-008). Edits text only: it never runs the code it shows.
import type { SourceFile } from '@challenge-engine/core';
import { editor, Uri, type IDisposable } from 'monaco-editor/editor';
// All features at once: Monaco does not add services after its first editor, so a feature that
// loads later breaks the second editor on the page.
import 'monaco-editor/features/register.all';
import 'monaco-editor/languages/definitions/javascript/register';
import 'monaco-editor/languages/definitions/typescript/register';
import { typescriptDefaults } from 'monaco-editor/languages/features/typescript/register';

// Page-global. Without it the TS worker sees only the checked model, and `import './utils'`
// shows a false "Cannot find module".
typescriptDefaults.setEagerModelSync(true);

/** A type file that only the editor sees, for example `file:///node_modules/@types/react/index.d.ts`. */
export interface EditorLib {
  readonly path: string;
  readonly content: string;
}

export interface MonacoWorkspaceOptions {
  readonly container: HTMLElement;
  /** Letters, digits, `_` and `-`. Must be unique among the live workspaces of the page. */
  readonly workspaceId: string;
  readonly files: readonly SourceFile[];
  /** Default: the first file. */
  readonly activePath?: string;
  readonly libs?: readonly EditorLib[];
  /** Called synchronously on every change, including the ones made by `sync`. */
  readonly onChange: (path: string, content: string) => void;
  readonly ariaLabel?: string;
  /** Look only: `model` is always set by the adapter. */
  readonly editorOptions?: editor.IStandaloneEditorConstructionOptions;
}

export interface MonacoWorkspace {
  /**
   * Applies outside changes (for example a reset) as one undoable edit per file, so Ctrl+Z brings
   * the draft back. Equal text is left alone, so the cursor does not jump. Every path must be a
   * file of this workspace.
   */
  sync(state: { readonly files: readonly SourceFile[]; readonly activePath?: string }): void;
  /** Frozen copy of every file, read straight from the models. */
  getSnapshot(): readonly SourceFile[];
  /** Removes the editor, its models, subscriptions and extra libs. Safe to call twice. */
  dispose(): void;
}

const ID = /^[A-Za-z0-9_-]+$/;

const languageOf = (path: string) =>
  /\.[cm]?tsx?$/.test(path) ? 'typescript' : /\.[cm]?jsx?$/.test(path) ? 'javascript' : 'plaintext';

// Monaco keeps one extra lib per path for the whole page, and its dispose removes it for everyone.
const sharedLibs = new Map<string, { content: string; count: number; handle: IDisposable }>();

function checkLib({ path, content }: EditorLib): void {
  const shared = sharedLibs.get(path);
  if (shared && shared.content !== content) throw new Error(`Extra lib already added with other content: ${path}`);
}

function acquireLib({ path, content }: EditorLib): IDisposable {
  const shared = sharedLibs.get(path) ?? { content, count: 0, handle: typescriptDefaults.addExtraLib(content, path) };
  sharedLibs.set(path, shared);
  shared.count += 1;
  let released = false;
  return {
    dispose() {
      if (released) return;
      released = true;
      shared.count -= 1;
      if (shared.count > 0) return;
      sharedLibs.delete(path);
      shared.handle.dispose();
    },
  };
}

/**
 * One editor with one model per file. Model URIs are `file:///<workspaceId>/<path>`.
 *
 * Throws before creating anything if the id is invalid, a path is repeated or unknown, or a model
 * with the same URI already exists. A model of someone else is never disposed.
 *
 * Page-global, by Monaco design (ADR-008):
 * - The TypeScript worker lives as long as the page.
 * - Compiler options, extra libs and `MonacoEnvironment` (workers) are shared by every editor:
 *   one TypeScript setup per page. The host sets compiler options and `MonacoEnvironment`.
 * - Monaco injects styles without a nonce: the host CSP needs `style-src 'self' 'unsafe-inline'`.
 * - Importing Monaco without a DOM fails: import this module lazily, on the client only. The package
 *   entry (`createMonacoEditor`) does that for you.
 */
export function createMonacoWorkspace(options: MonacoWorkspaceOptions): MonacoWorkspace {
  const { container, workspaceId, files, libs = [], onChange } = options;
  if (!ID.test(workspaceId)) throw new Error(`Invalid workspaceId: ${workspaceId}`);
  if (files.length === 0) throw new Error('No files');
  const uriOf = (path: string) => Uri.from({ scheme: 'file', path: `/${workspaceId}/${path}` });
  const paths = new Set(files.map((file) => file.path));
  if (paths.size !== files.length) throw new Error('Repeated file path');
  let active = options.activePath ?? files[0]!.path;
  if (!paths.has(active)) throw new Error(`Unknown path: ${active}`);
  for (const path of paths) {
    if (editor.getModel(uriOf(path))) throw new Error(`Model already exists: ${uriOf(path).toString()}`);
  }
  libs.forEach(checkLib);

  const models = new Map<string, editor.ITextModel>();
  const disposables: IDisposable[] = [];
  const viewStates = new Map<string, editor.ICodeEditorViewState | null>();
  let instance: editor.IStandaloneCodeEditor | null = null;
  let disposed = false;

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    for (const item of disposables) item.dispose();
    instance?.dispose();
    for (const model of models.values()) model.dispose();
    disposables.length = 0;
    models.clear();
    viewStates.clear();
  }

  const modelOf = (path: string) => {
    if (disposed) throw new Error('The workspace is disposed');
    const model = models.get(path);
    if (!model) throw new Error(`Unknown path: ${path}`);
    return model;
  };

  try {
    for (const { path, content } of files) {
      const model = editor.createModel(content, languageOf(path), uriOf(path));
      models.set(path, model);
      // Synchronous on purpose: the run snapshot must see every keystroke (ADR-008, rule 3).
      disposables.push(model.onDidChangeContent(() => onChange(path, model.getValue())));
    }
    disposables.push(...libs.map(acquireLib));
    instance = editor.create(container, {
      automaticLayout: true,
      fixedOverflowWidgets: true,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      tabSize: 2,
      ...options.editorOptions,
      ...(options.ariaLabel !== undefined && { ariaLabel: options.ariaLabel }),
      model: models.get(active)!,
    });
  } catch (error) {
    dispose();
    throw error;
  }
  const view = instance;

  return {
    sync({ files: next, activePath }) {
      // Check every path first, so a bad call changes nothing.
      const changes = next.map(({ path, content }) => ({ model: modelOf(path), content }));
      if (activePath !== undefined) modelOf(activePath);
      for (const { model, content } of changes) {
        if (model.getValue() === content) continue;
        model.pushStackElement();
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], () => null);
        model.pushStackElement();
      }
      if (activePath === undefined || activePath === active) return;
      viewStates.set(active, view.saveViewState());
      view.setModel(modelOf(activePath));
      const state = viewStates.get(activePath);
      if (state) view.restoreViewState(state);
      active = activePath;
    },

    getSnapshot: () =>
      Object.freeze([...models].map(([path, model]) => Object.freeze({ path, content: model.getValue() }))),

    dispose,
  };
}
