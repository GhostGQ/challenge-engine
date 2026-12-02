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

  // The key comes from the files, so a late change can never land in another problem.
  function save(files: readonly SourceFile[]) {
    const owner = problems.find((item) => files.some((file) => file.path === item.solutionPath));
    if (owner) setDrafts((all) => ({ ...all, [owner.id]: files }));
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
