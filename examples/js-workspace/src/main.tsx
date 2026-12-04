// A consumer of the published packages: only public names and exports, nothing from apps/.
import { createRunnerRegistry, type ExecutionResult } from '@challenge-engine/core';
import { createMonacoEditor } from '@challenge-engine/editor-monaco';
import { ChallengeWorkspace } from '@challenge-engine/react';
import '@challenge-engine/react/styles.css';
import { createJsRunner, jsFunctionProfile } from '@challenge-engine/runner-js';
import EditorWorker from 'monaco-editor/editor/editor.worker?worker';
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker';
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { challenges } from './challenges';

// Page-global, set by the host (ADR-008). Language services only: they never run the code.
globalThis.MonacoEnvironment = {
  getWorker: (_, label) =>
    label === 'javascript' || label === 'typescript' ? new TypeScriptWorker() : new EditorWorker(),
};

// Host config at build time, never from challenge data.
const sandboxUrl = import.meta.env.VITE_SANDBOX_URL as string | undefined;

// The sandbox stops a run after 3 s; the host limit is only the safety net.
const limits = { initMs: 15_000, totalMs: 20_000 };

// Made once, outside render.
const registry = sandboxUrl
  ? createRunnerRegistry([
      {
        profile: jsFunctionProfile,
        limits,
        createRunner: () => createJsRunner({ sandboxUrl, initTimeoutMs: limits.initMs }),
      },
    ])
  : null;
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const editor = createMonacoEditor({ editorOptions: { theme: dark ? 'vs-dark' : 'vs', fontSize: 14 } });

function App() {
  const [index, setIndex] = useState(0);
  const [calls, setCalls] = useState<readonly ExecutionResult[]>([]);
  if (!registry) return <p>Set VITE_SANDBOX_URL to the sandbox bootstrap.html.</p>;
  const challenge = challenges[index]!;
  return (
    <main style={{ maxWidth: 960, margin: '0 auto', padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <label>
        Challenge{' '}
        <select value={index} onChange={(event) => setIndex(Number(event.target.value))}>
          {challenges.map((item, i) => (
            <option key={item.id} value={i}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      <ChallengeWorkspace
        challenge={challenge}
        registry={registry}
        editor={editor}
        onResult={(result) => setCalls((all) => [...all, result])}
      />
      <h2>onResult calls</h2>
      <ol className="calls">
        {calls.map((result) => (
          <li key={result.runId}>
            {result.challengeId}: {result.status}
          </li>
        ))}
      </ol>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
