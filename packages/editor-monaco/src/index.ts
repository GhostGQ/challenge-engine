// Entry without Monaco: safe to import on a server. Monaco loads in `mount`, in the browser only.
import type { SourceFile } from '@challenge-engine/core';
import type { EditorLib, MonacoWorkspace, MonacoWorkspaceOptions } from './workspace.js';

export type { EditorLib, MonacoWorkspace, MonacoWorkspaceOptions } from './workspace.js';

export interface MonacoEditorOptions {
  readonly libs?: readonly EditorLib[];
  readonly ariaLabel?: string;
  /** Look only. The theme is page-global in Monaco: `editorOptions.theme` changes it for every editor. */
  readonly editorOptions?: NonNullable<MonacoWorkspaceOptions['editorOptions']>;
}

/** Matches `EditorAdapter` of `@challenge-engine/react` without importing React. */
export interface MonacoEditor {
  mount(
    container: HTMLElement,
    options: {
      readonly files: readonly SourceFile[];
      readonly activePath: string;
      readonly onChange: (path: string, content: string) => void;
    },
  ): Promise<MonacoWorkspace>;
}

// Unique per mount: a StrictMode remount or a second editor never meets an old model.
let mounts = 0;

/**
 * An editor for `<ChallengeWorkspace editor={...}>`. Make it once, outside render.
 * The host still sets `MonacoEnvironment` (workers) and TypeScript compiler options (ADR-008).
 */
export function createMonacoEditor(options: MonacoEditorOptions = {}): MonacoEditor {
  return {
    async mount(container, { files, activePath, onChange }) {
      const { createMonacoWorkspace } = await import('./workspace.js');
      return createMonacoWorkspace({
        ...options,
        container,
        workspaceId: `ce-editor-${++mounts}`,
        files,
        activePath,
        onChange,
      });
    },
  };
}
