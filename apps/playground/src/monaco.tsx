import { createMonacoWorkspace, type MonacoWorkspace } from '@challenge-engine/editor-monaco/workspace';
import { editor } from 'monaco-editor/editor';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import {
  JsxEmit,
  ModuleKind,
  ModuleResolutionKind,
  ScriptTarget,
  typescriptDefaults,
} from 'monaco-editor/languages/features/typescript/register';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import { useEffect, useRef } from 'react';
import type { EditorLib, EditorProps } from './editor';

// Page-global settings are the host's job (ADR-008): workers, compiler options, themes.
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

// Unique per mount: a StrictMode remount or a second editor never meets an old model.
let mounts = 0;

export interface MonacoEditorProps extends EditorProps {
  readonly libs?: readonly EditorLib[];
}

export default function MonacoEditor({ path, value, onChange, theme, libs = noLibs }: MonacoEditorProps) {
  const host = useRef<HTMLDivElement>(null);
  const workspace = useRef<MonacoWorkspace | null>(null);
  const latest = useRef({ value, onChange });

  // Declared first, so the effect below always sees the latest props.
  useEffect(() => {
    latest.current = { value, onChange };
  });

  useEffect(() => {
    const created = createMonacoWorkspace({
      container: host.current!,
      workspaceId: `playground-${++mounts}`,
      files: [{ path, content: latest.current.value }],
      libs,
      onChange: (_, content) => latest.current.onChange(content),
      ariaLabel: 'Код решения. Ctrl+M переключает действие клавиши Tab, на Mac Ctrl+Shift+M',
      editorOptions: {
        fontFamily: 'ui-monospace, Menlo, Consolas, monospace',
        fontSize: 14,
        padding: { top: 12, bottom: 12 },
        stickyScroll: { enabled: false },
      },
    });
    workspace.current = created;
    return () => {
      workspace.current = null;
      created.dispose();
    };
  }, [path, libs]);

  // A reset is an undoable edit; the same text coming back is ignored.
  useEffect(() => {
    workspace.current?.sync({ files: [{ path, content: value }] });
  }, [path, value]);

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
