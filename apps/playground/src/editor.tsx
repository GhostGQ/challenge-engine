import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { Theme } from './theme';

/** A type file that only the editor sees. */
export interface EditorLib {
  readonly path: string;
  readonly content: string;
}

export interface EditorProps {
  /** A file name like `solution.tsx`. The language depends on it. */
  readonly path: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly theme: Theme;
}

/** The simplest editor. Any component with the same props can replace it. */
export function TextEditor({ value, onChange }: EditorProps) {
  return (
    <textarea
      className="text-editor"
      aria-label="Код решения"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      spellCheck={false}
      autoCapitalize="off"
    />
  );
}

const MonacoEditor = lazy(() => import('./monaco'));

// Waits for the types, so correct JSX never shows false errors.
const MonacoReactEditor = lazy(async () => {
  const [{ default: Monaco }, { reactTypes }] = await Promise.all([import('./monaco'), import('./react-types')]);
  return { default: (props: EditorProps) => <Monaco {...props} libs={reactTypes} /> };
});

/** Catches both a failed download and a failed start of Monaco. */
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function CodeEditor(props: EditorProps) {
  const Monaco = props.path.endsWith('.tsx') ? MonacoReactEditor : MonacoEditor;
  return (
    <Fallback fallback={<TextEditor {...props} />}>
      <Suspense fallback={<p className="skeleton">Загружаем редактор…</p>}>
        <Monaco {...props} />
      </Suspense>
    </Fallback>
  );
}
