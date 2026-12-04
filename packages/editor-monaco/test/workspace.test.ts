// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';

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

const { createMonacoWorkspace } = await import('@challenge-engine/editor-monaco/workspace');
const { editor, Uri } = await import('monaco-editor/editor');
const { typescriptDefaults } = await import('monaco-editor/languages/features/typescript/register');

type Options = Parameters<typeof createMonacoWorkspace>[0];

const open: { dispose(): void }[] = [];

function make(options: Partial<Options> & { workspaceId: string }) {
  const container = document.createElement('div');
  document.body.append(container);
  const changes: [string, string][] = [];
  const workspace = createMonacoWorkspace({
    container,
    files: [{ path: 'solution.js', content: 'draft' }],
    onChange: (path, content) => changes.push([path, content]),
    ...options,
  });
  open.push(workspace);
  return { workspace, container, changes };
}

const modelOf = (workspaceId: string, path: string) =>
  editor.getModel(Uri.from({ scheme: 'file', path: `/${workspaceId}/${path}` }));

afterEach(() => {
  for (const item of open.splice(0)) item.dispose();
  document.body.textContent = '';
});

test('every change reaches onChange synchronously and the snapshot', () => {
  const { workspace, changes } = make({ workspaceId: 'w1' });
  modelOf('w1', 'solution.js')!.applyEdits([{ range: { startLineNumber: 1, startColumn: 6, endLineNumber: 1, endColumn: 6 }, text: '!' }]);
  expect(changes).toEqual([['solution.js', 'draft!']]);
  expect(workspace.getSnapshot()).toEqual([{ path: 'solution.js', content: 'draft!' }]);
  expect(Object.isFrozen(workspace.getSnapshot()[0])).toBe(true);
});

test('two workspaces with the same path get their own models', () => {
  const a = make({ workspaceId: 'a', files: [{ path: 'solution.js', content: 'A' }] });
  make({ workspaceId: 'b', files: [{ path: 'solution.js', content: 'B' }] });
  expect(modelOf('a', 'solution.js')!.getValue()).toBe('A');
  expect(modelOf('b', 'solution.js')!.getValue()).toBe('B');
  a.workspace.dispose();
  expect(modelOf('a', 'solution.js')).toBeNull();
  expect(modelOf('b', 'solution.js')!.getValue()).toBe('B');
});

test('an existing model is never touched: the adapter throws before creating anything', () => {
  const foreign = editor.createModel('foreign', 'javascript', Uri.parse('file:///taken/solution.js'));
  const models = editor.getModels().length;
  const container = document.createElement('div');
  const create = () =>
    createMonacoWorkspace({
      container,
      workspaceId: 'taken',
      files: [{ path: 'solution.js', content: 'x' }],
      libs: [{ path: 'file:///lib/taken.d.ts', content: 'declare const taken: 1;' }],
      onChange: () => {},
    });
  expect(create).toThrow(/Model already exists/);
  expect(foreign.isDisposed()).toBe(false);
  expect(editor.getModels()).toHaveLength(models);
  expect(container.childElementCount).toBe(0);
  expect(typescriptDefaults.getExtraLibs()).not.toHaveProperty(['file:///lib/taken.d.ts']);
  foreign.dispose();
});

test('bad input is rejected', () => {
  expect(() => make({ workspaceId: '../x' })).toThrow(/Invalid workspaceId/);
  expect(() => make({ workspaceId: 'w', files: [] })).toThrow(/No files/);
  expect(() => make({ workspaceId: 'w', activePath: 'nope.js' })).toThrow(/Unknown path/);
  expect(editor.getModels()).toHaveLength(0);
});

test('sync is one undoable edit and leaves equal text alone', async () => {
  const { workspace, changes } = make({ workspaceId: 'w2' });
  const model = modelOf('w2', 'solution.js')!;
  const version = model.getVersionId();
  workspace.sync({ files: [{ path: 'solution.js', content: 'draft' }] });
  expect(model.getVersionId()).toBe(version);
  expect(changes).toEqual([]);

  workspace.sync({ files: [{ path: 'solution.js', content: 'starter' }] });
  expect(model.getValue()).toBe('starter');
  expect(changes).toEqual([['solution.js', 'starter']]);
  await model.undo();
  expect(model.getValue()).toBe('draft');
  expect(() => workspace.sync({ files: [{ path: 'other.js', content: '' }] })).toThrow(/Unknown path/);
});

test('switching files keeps the cursor of each file', () => {
  const { workspace } = make({
    workspaceId: 'w3',
    files: [
      { path: 'solution.ts', content: 'line 1\nline 2\nline 3' },
      { path: 'utils.ts', content: 'export {};' },
    ],
  });
  const view = editor.getEditors()[0]!;
  view.setPosition({ lineNumber: 3, column: 2 });
  workspace.sync({ files: [], activePath: 'utils.ts' });
  expect(view.getModel()).toBe(modelOf('w3', 'utils.ts'));
  workspace.sync({ files: [], activePath: 'solution.ts' });
  expect(view.getPosition()).toMatchObject({ lineNumber: 3, column: 2 });
});

test('dispose removes everything once, shared extra libs live until the last user', () => {
  const lib = { path: 'file:///lib/shared.d.ts', content: 'declare const shared: 1;' };
  const a = make({ workspaceId: 'a', libs: [lib] });
  const b = make({ workspaceId: 'b', libs: [lib] });
  expect(() => make({ workspaceId: 'c', libs: [{ ...lib, content: 'other' }] })).toThrow(/other content/);

  a.workspace.dispose();
  a.workspace.dispose();
  expect(a.container.childElementCount).toBe(0);
  expect(typescriptDefaults.getExtraLibs()).toHaveProperty([lib.path]);
  expect(editor.getEditors()).toHaveLength(1);

  b.workspace.dispose();
  expect(typescriptDefaults.getExtraLibs()).not.toHaveProperty([lib.path]);
  expect(editor.getModels()).toHaveLength(0);
  expect(editor.getEditors()).toHaveLength(0);
  expect(b.container.childElementCount).toBe(0);
  expect(() => b.workspace.sync({ files: [] , activePath: 'solution.js' })).toThrow(/disposed/);
});

test('createMonacoEditor mounts a lazy workspace with its own id each time', async () => {
  const { createMonacoEditor } = await import('@challenge-engine/editor-monaco');
  const adapter = createMonacoEditor({ ariaLabel: 'Code' });
  const changes: [string, string][] = [];
  const files = [{ path: 'solution.js', content: 'x' }];
  const mount = () =>
    adapter.mount(document.body.appendChild(document.createElement('div')), {
      files,
      activePath: 'solution.js',
      onChange: (path, content) => changes.push([path, content]),
    });
  const [a, b] = await Promise.all([mount(), mount()]);
  expect(editor.getModels()).toHaveLength(2);
  a.sync({ files: [{ path: 'solution.js', content: 'y' }], activePath: 'solution.js' });
  expect(changes).toEqual([['solution.js', 'y']]);
  a.dispose();
  b.dispose();
  expect(editor.getModels()).toHaveLength(0);
});
