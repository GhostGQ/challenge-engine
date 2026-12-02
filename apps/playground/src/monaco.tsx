import { editor, Uri } from 'monaco-editor/editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
// All features at once: the TypeScript mode loads them anyway, but later, and then a second
// editor fails because Monaco does not add services after its start.
import 'monaco-editor/features/register.all';
import 'monaco-editor/languages/definitions/javascript/register';
import 'monaco-editor/languages/definitions/typescript/register';
import {
  JsxEmit,
  ModuleKind,
  ModuleResolutionKind,
  ScriptTarget,
  typescriptDefaults,
} from 'monaco-editor/languages/features/typescript/register';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import { useEffect, useRef, useState } from 'react';
import type { EditorLib, EditorProps } from './editor';

// Language services only: they parse the code and never run it.
globalThis.MonacoEnvironment = {
  getWorker: (_, label) =>
    label === 'javascript' || label === 'typescript' ? new TypeScriptWorker() : new EditorWorker(),
};

// NodeJs resolution: the editor sees only .d.ts files, without package.json and its exports.
typescriptDefaults.setCompilerOptions({
  strict: true,
  target: ScriptTarget.ESNext,
  module: ModuleKind.ESNext,
  moduleResolution: ModuleResolutionKind.NodeJs,
  jsx: JsxEmit.ReactJSX,
  allowNonTsExtensions: true,
});

// Monaco needs hex. Values match --accent, --ink and --panel from style.css.
const transparent = { 'editor.background': '#00000000', 'editorGutter.background': '#00000000' };
editor.defineTheme('ce-light', {
  base: 'vs',
  inherit: true,
  rules: [],
  colors: {
    ...transparent,
    focusBorder: '#811968',
    'editorWidget.background': '#f7f4f6',
    'editorCursor.foreground': '#21171e',
    'editorLineNumber.foreground': '#60545c',
    'editor.selectionBackground': '#81196833',
  },
});
editor.defineTheme('ce-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [],
  colors: {
    ...transparent,
    focusBorder: '#ee95d1',
    'editorWidget.background': '#211c20',
    'editorCursor.foreground': '#eeeaec',
    'editorLineNumber.foreground': '#b0a8ad',
    'editor.selectionBackground': '#ee95d133',
  },
});

const noLibs: readonly EditorLib[] = [];

export interface MonacoEditorProps extends EditorProps {
  readonly libs?: readonly EditorLib[];
}

export default function MonacoEditor({ path, value, onChange, theme, libs = noLibs }: MonacoEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const instance = useRef<editor.IStandaloneCodeEditor | null>(null);
  const change = useRef(onChange);
  const [initialValue] = useState(value);

  useEffect(() => {
    change.current = onChange;
  });

  useEffect(() => {
    const types = libs.map((lib) => typescriptDefaults.addExtraLib(lib.content, lib.path));
    const uri = Uri.parse(`file:///${path}`);
    // Two models with one URI throw.
    editor.getModel(uri)?.dispose();
    const model = editor.createModel(initialValue, path.endsWith('.js') ? 'javascript' : 'typescript', uri);
    const created = editor.create(host.current!, {
      model,
      automaticLayout: true,
      ariaLabel: 'Код решения. Ctrl+M переключает действие клавиши Tab, на Mac Ctrl+Shift+M',
      fixedOverflowWidgets: true,
      fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
      fontSize: 14,
      minimap: { enabled: false },
      padding: { top: 12, bottom: 12 },
      scrollBeyondLastLine: false,
      stickyScroll: { enabled: false },
      tabSize: 2,
    });
    const listener = created.onDidChangeModelContent(() => change.current(created.getValue()));
    instance.current = created;
    return () => {
      instance.current = null;
      listener.dispose();
      created.dispose();
      model.dispose();
      for (const type of types) type.dispose();
    };
  }, [initialValue, path, libs]);

  useEffect(() => {
    const model = instance.current?.getModel();
    // The same text coming back must not move the cursor.
    if (!model || model.getValue() === value) return;
    model.pushStackElement();
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: value }], () => null);
    model.pushStackElement();
  }, [value]);

  useEffect(() => {
    editor.setTheme(`ce-${theme}`);
  }, [theme]);

  return (
    <div className="monaco">
      <div ref={host} className="monaco-host" />
      <p className="editor-hint">
        Tab ставит отступ. Чтобы выйти из редактора по Tab, нажмите Ctrl+M (на Mac Ctrl+Shift+M).
      </p>
    </div>
  );
}
