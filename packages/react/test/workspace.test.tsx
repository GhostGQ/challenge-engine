// @vitest-environment jsdom
import type { ExecutionResult, SourceFile } from '@challenge-engine/core';
import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  ChallengeEditor,
  ChallengeProvider,
  ChallengeWorkspace,
  ruMessages,
  type EditorAdapter,
  type EditorView,
} from '@challenge-engine/react';
import { challenge, makeRegistry, makeResult } from './support.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

const render = (ui: ReactNode) =>
  act(async () => {
    root.render(ui);
    await Promise.resolve();
  });

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

interface FakeView extends EditorView {
  readonly synced: { files: readonly SourceFile[]; activePath: string }[];
  disposed: number;
  readonly onChange: (path: string, content: string) => void;
}

/** An adapter whose mounts resolve only when the test says so. */
function fakeAdapter() {
  const views: FakeView[] = [];
  const pending: (() => FakeView)[] = [];
  const mount = vi.fn((_container: HTMLElement, { onChange }: Parameters<EditorAdapter['mount']>[1]) =>
    new Promise<EditorView>((resolve) => {
      pending.push(() => {
        const view: FakeView = {
          synced: [],
          disposed: 0,
          onChange,
          sync: (state) => void view.synced.push(state),
          dispose: () => void view.disposed++,
        };
        views.push(view);
        resolve(view);
        return view;
      });
    }),
  );
  const adapter: EditorAdapter = { mount };
  /** Resolves every waiting mount. */
  const resolveAll = () =>
    act(async () => {
      for (const resolve of pending.splice(0)) resolve();
      await Promise.resolve();
    });
  return { adapter, mount, views, resolveAll };
}

const button = (name: string) =>
  [...host.querySelectorAll('button')].find((item) => item.textContent === name)!;

test('ChallengeEditor: StrictMode mounts twice, the late first view is disposed, one view lives', async () => {
  const t = makeRegistry();
  const { adapter, mount, views, resolveAll } = fakeAdapter();
  await render(
    <StrictMode>
      <ChallengeProvider challenge={challenge} registry={t.registry}>
        <ChallengeEditor editor={adapter} />
      </ChallengeProvider>
    </StrictMode>,
  );
  expect(mount).toHaveBeenCalledTimes(2);
  await resolveAll();
  expect(views.map((view) => view.disposed)).toEqual([1, 0]);
  const live = views[1]!;
  // It catches up with the state at once, then follows every change.
  expect(live.synced.at(-1)!.files[0]!.content).toBe('start');
  act(() => live.onChange('solution.js', 'typed'));
  expect(live.synced.at(-1)!.files[0]!.content).toBe('typed');
  // A dead view's change is ignored.
  act(() => views[0]!.onChange('solution.js', 'late'));
  expect(live.synced.at(-1)!.files[0]!.content).toBe('typed');
});

test('ChallengeEditor: a view that arrives after unmount is disposed', async () => {
  const t = makeRegistry();
  const { adapter, views, resolveAll } = fakeAdapter();
  await render(
    <ChallengeProvider challenge={challenge} registry={t.registry}>
      <ChallengeEditor editor={adapter} />
    </ChallengeProvider>,
  );
  await render(null);
  await resolveAll();
  expect(views).toHaveLength(1);
  expect(views[0]!.disposed).toBe(1);
});

test('ChallengeEditor: a failed mount falls back to the textarea', async () => {
  const t = makeRegistry();
  const onError = vi.fn();
  const adapter: EditorAdapter = { mount: () => Promise.reject(new Error('no monaco')) };
  await render(
    <ChallengeProvider challenge={challenge} registry={t.registry}>
      <ChallengeEditor editor={adapter} onError={onError} />
    </ChallengeProvider>,
  );
  expect(onError).toHaveBeenCalledWith(new Error('no monaco'));
  expect(host.querySelector('textarea')!.value).toBe('start');
});

test('Workspace: buttons follow the phase, onResult once per run, results and logs are text', async () => {
  const t = makeRegistry();
  const onResult = vi.fn<(result: ExecutionResult) => void>();
  await render(<ChallengeWorkspace challenge={challenge} registry={t.registry} onResult={onResult} />);
  const status = host.querySelector('[role=status]')!;
  expect(status.textContent).toBe('Ready to run');
  expect(button('Run').disabled).toBe(false);
  expect(button('Cancel').disabled).toBe(true);

  await act(async () => {
    button('Run').click();
    await Promise.resolve();
  });
  expect(button('Run').disabled).toBe(true);
  expect(button('Cancel').disabled).toBe(false);

  const html = '<img src=x onerror="window.pwned=1">';
  const call = t.runners[0]!.calls[0]!;
  await act(async () => {
    call.resolve(
      makeResult(call.request, {
        status: 'wrong_answer',
        tests: [{ testId: 't1', title: html, phase: 'answer', status: 'failed', message: html, expected: html, actual: '2' }],
        logs: [{ level: 'log', text: html }],
        diagnostics: [{ severity: 'error', message: html, code: 'x' }],
        truncated: true,
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(onResult).toHaveBeenCalledTimes(1);
  expect(status.textContent).toBe('Wrong answer');
  expect(button('Run').disabled).toBe(false);
  expect(host.querySelector('img')).toBeNull();
  expect(host.textContent.split(html).length - 1).toBe(5);
  expect(host.textContent).toContain('Some output is not shown');

  // Ctrl+Enter runs; Reset restores the starter.
  const textarea = host.querySelector('textarea')!;
  await act(async () => {
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }));
    await Promise.resolve();
  });
  expect(t.runners[0]!.calls).toHaveLength(2);
  await act(async () => {
    button('Cancel').click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(onResult).toHaveBeenCalledTimes(2);
  expect(onResult.mock.calls[1]![0].status).toBe('cancelled');
});

test('Workspace: messages override English, theme and class go on the root', async () => {
  const t = makeRegistry();
  await render(
    <ChallengeWorkspace
      challenge={challenge}
      registry={t.registry}
      messages={{ ...ruMessages, run: 'Проверить' }}
      theme="dark"
      className="mine"
    />,
  );
  expect(button('Проверить')).toBeDefined();
  expect(button('Отменить')).toBeDefined();
  expect(host.querySelector('[role=status]')!.textContent).toBe('Готово к запуску');
  const workspace = host.querySelector('.ce-workspace')!;
  expect(workspace.getAttribute('data-theme')).toBe('dark');
  expect(workspace.classList.contains('mine')).toBe(true);
  // One editable file: no file buttons.
  expect(host.querySelector('.ce-files')).toBeNull();
});

test('Workspace: Reset gives the starter back to the editor view', async () => {
  const t = makeRegistry();
  const { adapter, views, resolveAll } = fakeAdapter();
  await render(<ChallengeWorkspace challenge={challenge} registry={t.registry} editor={adapter} />);
  await resolveAll();
  const view = views[0]!;
  act(() => view.onChange('solution.js', 'draft'));
  act(() => button('Reset').click());
  expect(view.synced.at(-1)!.files[0]!.content).toBe('start');
});
