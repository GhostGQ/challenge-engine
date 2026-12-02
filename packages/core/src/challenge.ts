import type { PublicTestBundle, SourceFile } from '@challenge-engine/protocol';
import type { ExecutionProfileRef } from './registry.js';

export interface ChallengeDefinition {
  readonly id: string;
  readonly revision: number;
  readonly profile: ExecutionProfileRef;
  readonly starterFiles: readonly SourceFile[];
  /** Paths the learner may change. Each one must be in `starterFiles`. */
  readonly editablePaths: readonly string[];
  readonly tests: PublicTestBundle;
}
