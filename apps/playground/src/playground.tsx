import type { RunnerRegistry, SourceFile } from '@challenge-engine/core';
import { ChallengeProvider } from '@challenge-engine/react';
import { useState, type ComponentType } from 'react';
import { App } from './app';
import type { EditorProps } from './editor';
import { problems } from './problems';

export interface PlaygroundProps {
  readonly registry: RunnerRegistry;
  readonly Editor: ComponentType<EditorProps>;
}

/** Holds the chosen problem and the drafts. The provider replaces the controller on a switch. */
export function Playground({ registry, Editor }: PlaygroundProps) {
  const [problem, setProblem] = useState(problems[0]!);
  const [drafts, setDrafts] = useState<Readonly<Record<string, readonly SourceFile[]>>>({});

  // JS problems share `solution.js`, so the key is the problem on screen. The editor is keyed by
  // the problem too: the old one leaves the page in the same commit and sends nothing late.
  function save(files: readonly SourceFile[]) {
    if (files.some((file) => file.path === problem.solutionPath)) {
      setDrafts((all) => ({ ...all, [problem.id]: files }));
    }
  }

  return (
    <ChallengeProvider
      challenge={problem.challenge}
      registry={registry}
      initialFiles={drafts[problem.id] ?? []}
      onFilesChange={save}
      onError={(error) => console.error(error)}
    >
      <App Editor={Editor} problem={problem} onProblem={setProblem} />
    </ChallengeProvider>
  );
}
