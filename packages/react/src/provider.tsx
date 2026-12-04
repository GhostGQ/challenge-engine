import {
  createChallengeController,
  type ChallengeController,
  type ChallengeDefinition,
  type ChallengeState,
  type ExecutionResult,
  type RunnerRegistry,
  type SourceFile,
} from '@challenge-engine/core';
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

export interface ChallengeProviderProps {
  readonly challenge: ChallengeDefinition;
  /** Make it once, outside render. Each controller gets its own runner from it. */
  readonly registry: RunnerRegistry;
  /** Read only when a controller is created. */
  readonly initialFiles?: readonly SourceFile[];
  readonly onFilesChange?: (files: readonly SourceFile[]) => void | Promise<void>;
  readonly onResult?: (result: ExecutionResult) => void | Promise<void>;
  /** Defaults to `console.error`. */
  readonly onError?: (error: unknown) => void;
  readonly children?: ReactNode;
}

const ChallengeContext = createContext<ChallengeController | null>(null);

export function ChallengeProvider(props: ChallengeProviderProps) {
  const { challenge, children } = props;
  // Callbacks always use the latest props, also in the cleanup of an unmount.
  const latest = useRef(props);
  useLayoutEffect(() => {
    latest.current = props;
  });
  const [callbacks] = useState(() => ({
    onFilesChange: (files: readonly SourceFile[]) => latest.current.onFilesChange?.(files),
    onResult: (result: ExecutionResult) => latest.current.onResult?.(result),
    onError: (error: unknown) => (latest.current.onError ?? console.error)(error),
  }));

  const identity = JSON.stringify([
    challenge.id,
    challenge.revision,
    challenge.profile.id,
    challenge.profile.version,
  ]);
  const create = () =>
    createChallengeController({
      challenge,
      // Changing `registry` alone does not replace the controller: only the identity does.
      registry: props.registry,
      initialFiles: props.initialFiles ?? [],
      ...callbacks,
    });
  // A new identity replaces the controller during render, so children keep their state.
  const [entry, setEntry] = useState(() => ({ identity, controller: create() }));
  let current = entry;
  if (entry.identity !== identity) {
    current = { identity, controller: create() };
    setEntry(current);
  }
  const { controller } = current;

  // StrictMode and Activity run effects again on the same state, so suspend, not dispose.
  useEffect(() => {
    controller.resume();
    return () => {
      void controller.suspend();
    };
  }, [controller]);

  return <ChallengeContext value={controller}>{children}</ChallengeContext>;
}

export interface UseChallenge extends ChallengeState {
  readonly diagnostics: ExecutionResult['diagnostics'];
  readonly updateFile: ChallengeController['updateFile'];
  readonly setActivePath: ChallengeController['setActivePath'];
  readonly run: ChallengeController['run'];
  readonly cancel: ChallengeController['cancel'];
  readonly reset: ChallengeController['reset'];
}

/** Internal, not exported from the package: the controller of the nearest Provider. */
export function useController(name: string): ChallengeController {
  const controller = useContext(ChallengeContext);
  if (!controller) throw new Error(`${name} must be used inside <ChallengeProvider>`);
  return controller;
}

export function useChallenge(): UseChallenge {
  const controller = useController('useChallenge');
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  const { updateFile, setActivePath, run, cancel, reset } = controller;
  return {
    ...state,
    diagnostics: state.result?.diagnostics ?? [],
    updateFile,
    setActivePath,
    run,
    cancel,
    reset,
  };
}
