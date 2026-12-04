import type { SourceFile } from '@challenge-engine/core';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useChallenge, useController } from './provider.js';

export interface EditorView {
  /** Outside changes, for example a reset. Called after every change of the files or the active file. */
  sync(state: { readonly files: readonly SourceFile[]; readonly activePath: string }): void;
  /** Removes everything the view made. */
  dispose(): void;
}

/** A code editor for `ChallengeEditor`. `@challenge-engine/editor-monaco` is one. */
export interface EditorAdapter {
  mount(
    container: HTMLElement,
    options: {
      readonly files: readonly SourceFile[];
      readonly activePath: string;
      /** Call on every change, synchronously: the run takes the files of the controller. */
      readonly onChange: (path: string, content: string) => void;
    },
  ): EditorView | Promise<EditorView>;
}

export interface ChallengeEditorProps {
  /** Make it once, outside render: a new object mounts a new view. Default: a plain `<textarea>`. */
  readonly editor?: EditorAdapter | undefined;
  readonly ariaLabel?: string | undefined;
  /** Errors of the editor. If `mount` fails, the plain `<textarea>` takes its place. Default: `console.error`. */
  readonly onError?: ((error: unknown) => void) | undefined;
}

const report = (onError: ChallengeEditorProps['onError'], error: unknown) => (onError ?? console.error)(error);

/** Shows the active file of the nearest `ChallengeProvider`. */
export function ChallengeEditor({ editor, ariaLabel, onError }: ChallengeEditorProps) {
  const [failed, setFailed] = useState<EditorAdapter | null>(null);
  return (
    <div className="ce-editor">
      {editor && failed !== editor ? (
        <AdapterEditor
          editor={editor}
          onError={onError}
          onFail={(error) => {
            report(onError, error);
            setFailed(editor);
          }}
        />
      ) : (
        <TextEditor ariaLabel={ariaLabel} onError={onError} />
      )}
    </div>
  );
}

interface AdapterEditorProps {
  readonly editor: EditorAdapter;
  readonly onError: ChallengeEditorProps['onError'];
  readonly onFail: (error: unknown) => void;
}

function AdapterEditor(props: AdapterEditorProps) {
  const { editor } = props;
  const controller = useController('ChallengeEditor');
  const { files, activePath } = useChallenge();
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  // A new controller (another challenge or revision) gets a new view: undo never crosses challenges.
  useEffect(() => {
    let live = true;
    let mounted: EditorView | null = null;
    const fail = (error: unknown) => {
      if (live) latest.current.onFail(error);
    };
    const { files: start, activePath: active } = controller.getState();
    const onChange = (path: string, content: string) => {
      if (!live) return;
      try {
        controller.updateFile(path, content);
      } catch (error) {
        report(latest.current.onError, error);
      }
    };
    try {
      void Promise.resolve(editor.mount(host.current!, { files: start, activePath: active, onChange })).then(
        (next) => {
          // Unmounted while it loaded (StrictMode, a fast switch): this view is nobody's.
          if (!live) return next.dispose();
          mounted = next;
          view.current = next;
          try {
            const { files: now, activePath: path } = controller.getState();
            next.sync({ files: now, activePath: path });
          } catch (error) {
            fail(error);
          }
        },
        fail,
      );
    } catch (error) {
      fail(error);
    }
    return () => {
      live = false;
      view.current = null;
      mounted?.dispose();
    };
  }, [editor, controller]);

  useEffect(() => {
    try {
      view.current?.sync({ files, activePath });
    } catch (error) {
      latest.current.onFail(error);
    }
  }, [files, activePath]);

  return <div ref={host} className="ce-editor-host" />;
}

function TextEditor({ ariaLabel, onError }: Pick<ChallengeEditorProps, 'ariaLabel' | 'onError'>) {
  const { files, activePath, updateFile } = useChallenge();
  return (
    <textarea
      className="ce-textarea"
      aria-label={ariaLabel}
      value={files.find((file) => file.path === activePath)?.content ?? ''}
      onChange={(event) => {
        try {
          updateFile(activePath, event.target.value);
        } catch (error) {
          report(onError, error);
        }
      }}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
    />
  );
}
