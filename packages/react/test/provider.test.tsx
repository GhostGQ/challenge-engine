// @vitest-environment jsdom
import type { ChallengeController, ExecutionResult } from '@challenge-engine/core';
import { Activity, StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { ChallengeProvider, useChallenge, type ChallengeProviderProps } from '@challenge-engine/react';
import { challenge, makeRegistry, makeResult, newerProfile, otherProfile } from './support.js';

const tracked = vi.hoisted(() => ({
  controllers: [] as unknown[],
  listeners: 0,
}));

// Wraps the real controller to count created controllers and live store listeners.
vi.mock('@challenge-engine/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@challenge-engine/core')>();
  return {
    ...core,
    createChallengeController: (options: Parameters<typeof core.createChallengeController>[0]) => {
      const controller: ChallengeController = core.createChallengeController(options);
      tracked.controllers.push(controller);
      return {
        ...controller,
        subscribe(listener: () => void) {
          tracked.listeners++;
          const off = controller.subscribe(listener);
          return () => {
            tracked.listeners--;
            off();
          };
        },
      };
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
let hook: ReturnType<typeof useChallenge>;

/** `act` that always has something to await. */
const tick = (fn: () => void) =>
  act(async () => {
    fn();
    await Promise.resolve();
  });

function Probe({ onMount }: { onMount?: () => void }) {
  const value = useChallenge();
  useEffect(() => {
    hook = value;
  });
  useEffect(() => onMount?.(), [onMount]);
  return <p>{value.files[0]?.content}</p>;
}

const render = (ui: ReactNode) =>
  tick(() => root.render(ui));

function provider(registry: ProviderRegistry, patch: Partial<ChallengeProviderProps> = {}, child?: ReactNode) {
  return (
    <ChallengeProvider challenge={challenge} registry={registry} {...patch}>
      {child ?? <Probe />}
    </ChallengeProvider>
  );
}
type ProviderRegistry = ChallengeProviderProps['registry'];

beforeEach(() => {
  tracked.controllers.length = 0;
  tracked.listeners = 0;
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(async () => {
  await tick(() => root.unmount());
});

test('StrictMode mount creates no runner, unmount leaves no listener and every runner is disposed', async () => {
  const t = makeRegistry();
  await render(<StrictMode>{provider(t.registry)}</StrictMode>);
  expect(t.runners).toHaveLength(0);
  expect(tracked.listeners).toBe(1);

  // Runs work after the double effects, one after another.
  for (let i = 0; i < 2; i++) {
    let done!: Promise<ExecutionResult | null>;
    await act(async () => {
      done = hook.run();
      await Promise.resolve();
    });
    const call = t.runners.at(-1)!.calls.at(-1)!;
    await act(async () => {
      call.resolve(makeResult(call.request));
      await done;
    });
    expect(hook.result?.status).toBe('accepted');
  }
  expect(t.runners).toHaveLength(1);

  await tick(() => root.unmount());
  expect(t.runners.length).toBeGreaterThan(0);
  expect(t.disposed()).toBe(t.runners.length);
  expect(tracked.listeners).toBe(0);
  root = createRoot(host);
});

test('unmount during a run cancels it and calls the latest onResult once', async () => {
  const t = makeRegistry();
  const first = vi.fn();
  const latest = vi.fn();
  await render(provider(t.registry, { onResult: first }));
  await render(provider(t.registry, { onResult: latest }));
  await act(async () => {
    void hook.run();
    await Promise.resolve();
  });
  await tick(() => root.unmount());
  expect(first).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
  expect(latest.mock.calls[0]![0]).toMatchObject({ status: 'cancelled' });
  expect(t.disposed()).toBe(1);
  root = createRoot(host);
});

test('an inline challenge with the same identity does not recreate the controller', async () => {
  const t = makeRegistry();
  await render(provider(t.registry, { challenge: { ...challenge } }));
  await render(provider(t.registry, { challenge: { ...challenge, starterFiles: [] } }));
  await render(provider(makeRegistry().registry, { challenge: { ...challenge } }));
  expect(tracked.controllers).toHaveLength(1);
});

test('a revision change cancels the run, gives new files and keeps children mounted', async () => {
  const t = makeRegistry();
  const results: ExecutionResult[] = [];
  const mounts = vi.fn();
  const onResult = (result: ExecutionResult) => void results.push(result);
  await render(provider(t.registry, { onResult }, <Probe onMount={mounts} />));
  await tick(() => hook.updateFile('solution.js', 'draft'));
  await act(async () => {
    void hook.run();
    await Promise.resolve();
  });
  const next = { ...challenge, revision: 2, starterFiles: [{ path: 'solution.js', content: 'v2' }] };
  await render(provider(t.registry, { onResult, challenge: next }, <Probe onMount={mounts} />));
  expect(hook.files[0]!.content).toBe('v2');
  expect(hook.phase).toBe('idle');
  expect(host.textContent).toBe('v2');
  expect(tracked.controllers).toHaveLength(2);
  // A later render with the same identity does not create a third one.
  await render(provider(t.registry, { onResult, challenge: { ...next } }, <Probe onMount={mounts} />));
  expect(tracked.controllers).toHaveLength(2);
  expect(mounts).toHaveBeenCalledTimes(1);
  expect(results.map((r) => r.status)).toEqual(['cancelled']);
  expect(t.disposed()).toBe(1);
});

test('uses the latest callbacks', async () => {
  const t = makeRegistry();
  const old = vi.fn();
  const latest = vi.fn();
  await render(provider(t.registry, { onFilesChange: old }));
  await render(provider(t.registry, { onFilesChange: latest }));
  await tick(() => hook.updateFile('solution.js', 'x'));
  expect(old).not.toHaveBeenCalled();
  expect(latest).toHaveBeenCalledTimes(1);
});

test('onError defaults to console.error', async () => {
  const t = makeRegistry();
  const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  await render(provider(t.registry, { onFilesChange: () => Promise.reject(new Error('x')) }));
  await act(async () => {
    hook.updateFile('solution.js', 'x');
    await Promise.resolve();
  });
  expect(spy).toHaveBeenCalledTimes(1);
  spy.mockRestore();
});

test('two providers on one page are independent', async () => {
  const t = makeRegistry();
  const seen: ReturnType<typeof useChallenge>[] = [];
  function Grab({ index }: { index: number }) {
    const value = useChallenge();
    useEffect(() => {
      seen[index] = value;
    });
    return null;
  }
  await render(
    <>
      <ChallengeProvider challenge={challenge} registry={t.registry}>
        <Grab index={0} />
      </ChallengeProvider>
      <ChallengeProvider challenge={challenge} registry={t.registry}>
        <Grab index={1} />
      </ChallengeProvider>
    </>,
  );
  await tick(() => seen[0]!.updateFile('solution.js', 'a'));
  expect(seen[0]!.files[0]!.content).toBe('a');
  expect(seen[1]!.files[0]!.content).toBe('start');
  await act(async () => {
    void seen[0]!.run();
    await Promise.resolve();
  });
  expect(seen[1]!.phase).toBe('idle');
  expect(t.runners).toHaveLength(1);
});

test.each([
  ['id', { id: 'c2' }],
  ['profile.id', { profile: otherProfile }],
  ['profile.version', { profile: newerProfile }],
])('a change of %s replaces the controller', async (_name, patch) => {
  const t = makeRegistry();
  await render(provider(t.registry));
  await render(provider(t.registry, { challenge: { ...challenge, ...patch } }));
  expect(tracked.controllers).toHaveLength(2);
});

test('applies initialFiles and returns diagnostics', async () => {
  const t = makeRegistry();
  await render(provider(t.registry, { initialFiles: [{ path: 'solution.js', content: 'draft' }] }));
  expect(hook.files[0]!.content).toBe('draft');
  expect(hook.diagnostics).toEqual([]);
  let done!: Promise<ExecutionResult | null>;
  await act(async () => {
    done = hook.run();
    await Promise.resolve();
  });
  const call = t.runners[0]!.calls[0]!;
  const diagnostics = [{ severity: 'warning' as const, message: 'careful' }];
  await act(async () => {
    call.resolve(makeResult(call.request, { diagnostics }));
    await done;
  });
  expect(hook.diagnostics).toEqual(diagnostics);
});

test('Activity: hiding cancels the run and frees the runner, showing keeps files and runs again', async () => {
  const t = makeRegistry();
  const onResult = vi.fn<(result: ExecutionResult) => void>();
  const ui = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>{provider(t.registry, { onResult })}</Activity>
  );
  await render(ui('visible'));
  await tick(() => hook.updateFile('solution.js', 'mine'));
  await act(async () => {
    void hook.run();
    await Promise.resolve();
  });
  await render(ui('hidden'));
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(onResult.mock.calls[0]![0].status).toBe('cancelled');
  expect(t.disposed()).toBe(1);

  await render(ui('visible'));
  expect(hook.files[0]!.content).toBe('mine');
  expect(hook.phase).toBe('idle');
  let done!: Promise<ExecutionResult | null>;
  await act(async () => {
    done = hook.run();
    await Promise.resolve();
  });
  const call = t.runners[1]!.calls[0]!;
  await act(async () => {
    call.resolve(makeResult(call.request));
    await done;
  });
  expect(hook.result?.status).toBe('accepted');
  expect(tracked.controllers).toHaveLength(1);
});
