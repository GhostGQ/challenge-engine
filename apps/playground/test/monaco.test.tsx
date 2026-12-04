// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';

// Monaco needs these. jsdom has none of them.
vi.hoisted(() => {
  window.matchMedia = () =>
    ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }) as never;
  // A canvas that draws nothing.
  HTMLCanvasElement.prototype.getContext = (() => new Proxy({}, { get: () => () => {} })) as never;
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
vi.mock('monaco-editor/editor/editor.worker?worker', () => ({ default: class {} }));
vi.mock('monaco-editor/language/typescript/ts.worker?worker', () => ({ default: class {} }));

const { default: MonacoEditor } = await import('../src/monaco');
const { editor } = await import('monaco-editor/editor');

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

test('StrictMode: one model, one editor, nothing left after unmount', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const onChange = vi.fn();
  const render = (value: string) =>
    act(async () => {
      root.render(
        <StrictMode>
          <MonacoEditor path="solution.js" value={value} onChange={onChange} theme="light" />
        </StrictMode>,
      );
      await Promise.resolve();
    });

  await render('draft');
  expect(editor.getModels().map((model) => model.getValue())).toEqual(['draft']);
  expect(editor.getEditors()).toHaveLength(1);

  // A reset from outside is one undoable edit.
  await render('starter');
  const [model] = editor.getModels();
  expect(model!.getValue()).toBe('starter');
  expect(onChange).toHaveBeenLastCalledWith('starter');
  await model!.undo();
  expect(model!.getValue()).toBe('draft');
  expect(onChange).toHaveBeenLastCalledWith('draft');

  await act(async () => {
    root.unmount();
    await Promise.resolve();
  });
  expect(editor.getModels()).toHaveLength(0);
  expect(editor.getEditors()).toHaveLength(0);
  host.remove();
});
