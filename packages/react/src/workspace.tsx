import type { KeyboardEvent } from 'react';
import { ChallengeEditor, type EditorAdapter } from './editor.js';
import { enMessages, type WorkspaceMessages } from './messages.js';
import { ChallengeProvider, useChallenge, type ChallengeProviderProps } from './provider.js';

export interface ChallengeWorkspaceProps extends Omit<ChallengeProviderProps, 'children'> {
  /** Make it once, outside render. Default: a plain `<textarea>`. */
  readonly editor?: EditorAdapter;
  /** Merged over English. Use `ruMessages` for Russian. */
  readonly messages?: Partial<WorkspaceMessages>;
  readonly className?: string;
  /** Default: the system theme. */
  readonly theme?: 'light' | 'dark';
}

/** Editor, Run / Cancel / Reset, status, test results and console. Everything is shown as text. */
export function ChallengeWorkspace(props: ChallengeWorkspaceProps) {
  const { editor, messages, className, theme, ...provider } = props;
  const text = { ...enMessages, ...messages };
  return (
    <ChallengeProvider {...provider}>
      <div
        className={className ? `ce-workspace ${className}` : 'ce-workspace'}
        data-theme={theme}
      >
        <Body editable={props.challenge.editablePaths} editor={editor} text={text} onError={props.onError} />
      </div>
    </ChallengeProvider>
  );
}

interface BodyProps {
  readonly editable: readonly string[];
  readonly editor: EditorAdapter | undefined;
  readonly text: WorkspaceMessages;
  readonly onError: ((error: unknown) => void) | undefined;
}

function Body({ editable, editor, text, onError }: BodyProps) {
  const { phase, result, logs, startError, activePath, setActivePath, run, cancel, reset } = useChallenge();
  const busy = phase !== 'idle';
  const start = () => {
    if (!busy) void run();
  };

  // Capture phase: the editor may have its own Ctrl+Enter.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) start();
  };

  const status =
    phase !== 'idle' ? text.phases[phase] : result ? text.statuses[result.status] : text.ready;

  return (
    <div className="ce-body" onKeyDownCapture={onKeyDown}>
      {editable.length > 1 && (
        <div className="ce-files" role="group" aria-label={text.files}>
          {editable.map((path) => (
            <button
              key={path}
              type="button"
              className="ce-file"
              aria-pressed={path === activePath}
              onClick={() => setActivePath(path)}
            >
              {path}
            </button>
          ))}
        </div>
      )}
      <ChallengeEditor editor={editor} ariaLabel={text.editor} onError={onError} />
      <div className="ce-toolbar">
        <button type="button" className="ce-button ce-run" onClick={start} disabled={busy} title={text.runShortcut}>
          {text.run}
        </button>
        <button type="button" className="ce-button" onClick={cancel} disabled={!busy || phase === 'terminal'}>
          {text.cancel}
        </button>
        <button type="button" className="ce-button" onClick={reset}>
          {text.reset}
        </button>
        <p className="ce-status" role="status" data-status={phase === 'idle' ? result?.status : phase}>
          {status}
        </p>
      </div>
      {startError && (
        <p className="ce-error" role="alert">
          {startError.message}
        </p>
      )}
      {result && <Result result={result} text={text} />}
      {logs.length > 0 && (
        <section className="ce-section">
          <h3 className="ce-heading">{text.logs}</h3>
          {result?.truncated && <p className="ce-note">{text.truncated}</p>}
          <pre className="ce-logs">{logs.map((log) => `[${log.level}] ${log.text}`).join('\n')}</pre>
        </section>
      )}
    </div>
  );
}

function Result({ result, text }: { result: NonNullable<ReturnType<typeof useChallenge>['result']>; text: WorkspaceMessages }) {
  return (
    <>
      {result.incomplete && <p className="ce-note">{text.incomplete}</p>}
      {result.diagnostics.length > 0 && (
        <section className="ce-section">
          <h3 className="ce-heading">{text.diagnostics}</h3>
          <ul className="ce-diagnostics">
            {result.diagnostics.map((item, index) => (
              <li key={index} data-severity={item.severity}>
                {item.file !== undefined && `${item.file}:${item.line ?? 1}: `}
                {item.message}
                {item.code !== undefined && ` (${item.code})`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {result.tests.length > 0 && (
        <section className="ce-section">
          <h3 className="ce-heading">{text.tests}</h3>
          <ul className="ce-tests">
            {result.tests.map((test) => (
              <li key={test.testId} className="ce-test" data-status={test.status} data-test-id={test.testId}>
                <p className="ce-test-title">
                  <strong className="ce-test-status">{text.testStatuses[test.status]}</strong> {test.title}{' '}
                  <span className="ce-test-meta">
                    ({test.testId}, {text.testPhases[test.phase]})
                  </span>
                </p>
                {test.message !== undefined && <pre className="ce-text">{test.message}</pre>}
                {test.expected !== undefined && (
                  <p className="ce-compare">
                    {text.expected}: <code>{test.expected}</code>
                  </p>
                )}
                {test.actual !== undefined && (
                  <p className="ce-compare">
                    {text.actual}: <code>{test.actual}</code>
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
