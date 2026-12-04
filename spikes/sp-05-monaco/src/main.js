// SP-05 test page. Exposes window.sp05 for Playwright (spike only).
// Monaco is loaded lazily: this module itself does not touch Monaco.
import { createChallengeController, createRunnerRegistry } from '@challenge-engine/core';
import './style.css';

const t0 = performance.now();
const timings = { moduleStart: t0 };
const stage = document.getElementById('stage');
const status = document.getElementById('status');

let monaco = null;
async function load() {
  if (!monaco) {
    const started = performance.now();
    const [ws, react, reactDom] = await Promise.all([
      import('./workspace.js'),
      import('./react.js'),
      import('react-dom/client'),
    ]);
    const { StrictMode, createElement } = await import('react');
    monaco = { ...ws, ...react, createRoot: reactDom.createRoot, StrictMode, createElement };
    timings.monacoLoadMs ??= performance.now() - started;
  }
  return monaco;
}

const workspaces = new Map();
const roots = new Map();

// Fake runner: records a deep copy of every request it gets. Optional gate keeps a run pending.
const profile = { id: 'sp05-record', version: 1 };
function recordingRunner(log) {
  return {
    initialize: async () => {},
    dispose: async () => {},
    run: async (request) => {
      log.requests.push({ files: structuredClone(request.files), ref: request.files });
      if (log.hold) await new Promise((resolve) => (log.release = resolve));
      const { protocolVersion, runId, challengeId, revision, executionProfileId, executionProfileVersion } = request;
      return {
        protocolVersion,
        runId,
        challengeId,
        revision,
        executionProfileId,
        executionProfileVersion,
        status: 'accepted',
        trust: 'client_reported',
        durationMs: 0,
        tests: [{ testId: 't1', title: 'recorded', phase: 'answer', status: 'passed' }],
        diagnostics: [],
        logs: [],
        truncated: false,
        incomplete: false,
      };
    },
  };
}

function makeContainer(id) {
  const div = document.createElement('div');
  div.className = 'ws';
  div.dataset.ws = id;
  stage.append(div);
  return div;
}

const api = {
  timings,
  load,

  /** Creates a workspace. With `controller: true` every edit goes to a core controller. */
  async mount(id, files, { controller = false, libs = [], activePath } = {}) {
    const { createMonacoWorkspace } = await load();
    const entry = { container: makeContainer(id), starter: files };
    if (controller) {
      entry.log = { requests: [], hold: false, release: null };
      const registry = createRunnerRegistry([
        { profile, limits: { initMs: 5000, totalMs: 60000 }, createRunner: () => recordingRunner(entry.log) },
      ]);
      entry.controller = createChallengeController({
        challenge: {
          id: `sp05-${id}`,
          revision: 1,
          profile,
          starterFiles: files,
          editablePaths: files.map((f) => f.path),
          tests: { id: 'tests', files: [], requiredTestIds: ['t1'] },
        },
        registry,
        onError: (error) => console.error('controller', error),
      });
    }
    const started = performance.now();
    entry.ws = createMonacoWorkspace({
      container: entry.container,
      workspaceId: id,
      files,
      libs,
      activePath,
      onChange: (path, content) => entry.controller?.updateFile(path, content),
    });
    entry.createMs = performance.now() - started;
    workspaces.set(id, entry);
    return entry.createMs;
  },

  ws: (id) => workspaces.get(id).ws,
  controller: (id) => workspaces.get(id).controller,
  requests: (id) => workspaces.get(id).log.requests.map((r) => r.files),
  /** True if every recorded request still equals the copy taken when the runner got it. */
  requestsUnchanged: (id) =>
    workspaces.get(id).log.requests.every((r) => JSON.stringify(r.ref) === JSON.stringify(r.files)),
  hold: (id, on) => (workspaces.get(id).log.hold = on),
  release: (id) => workspaces.get(id).log.release?.(),
  /** Starts a run and returns at once; the promise is kept for `settle`. */
  startRun(id) {
    const entry = workspaces.get(id);
    entry.pending = entry.controller.run();
    return entry.controller.getState().phase;
  },
  settle: async (id) => (await workspaces.get(id).pending)?.status ?? null,
  /** Reset as a host would do it: controller first, then the editor follows. */
  resetAll(id) {
    const entry = workspaces.get(id);
    entry.controller.reset();
    entry.ws.reset(entry.controller.getState().files);
  },

  /** Disposes; returns how many child nodes Monaco left in the container. */
  unmount(id) {
    const entry = workspaces.get(id);
    entry.ws.dispose();
    void entry.controller?.dispose();
    const left = entry.container.childNodes.length;
    entry.container.remove();
    workspaces.delete(id);
    return left;
  },

  async mountReact(id, files) {
    const { createRoot, createElement, StrictMode, MonacoWorkspace } = await load();
    const container = makeContainer(id);
    const root = createRoot(container);
    root.render(createElement(StrictMode, null, createElement(MonacoWorkspace, { workspaceId: id, files })));
    roots.set(id, { root, container });
    // Effects run after commit: wait until the editor is in the DOM.
    while (!container.querySelector('.monaco-editor')) await new Promise((r) => setTimeout(r, 10));
  },

  /** Returns how many child nodes are left inside the wrapper div after unmount. */
  unmountReact(id) {
    const { root, container } = roots.get(id);
    const inner = container.firstElementChild;
    root.unmount();
    roots.delete(id);
    const left = inner ? inner.childNodes.length : 0;
    container.remove();
    return left;
  },

  counts() {
    if (!monaco) return null;
    return {
      models: monaco.editor.getModels().length,
      editors: monaco.editor.getEditors().length,
      extraLibs: Object.keys(monaco.typescriptDefaults.getExtraLibs()).length,
      monacoDom: document.querySelectorAll('.monaco-editor').length,
      stageChildren: stage.childNodes.length,
      headStyles: document.head.querySelectorAll('style').length,
      bodyChildren: document.body.childNodes.length,
    };
  },
};
window.sp05 = api;

// ?boot=1: open one workspace at once and record cold start marks (ms since navigation start).
async function boot() {
  const files = [
    { path: 'solution.ts', content: "import { x } from './utils';\nexport const n: number = 'a';\nexport const y = x;\n" },
    { path: 'utils.ts', content: 'export const x = 1;\n' },
  ];
  await api.mount('boot', files);
  const { ws } = workspaces.get('boot');
  await new Promise((r) => requestAnimationFrame(() => r()));
  timings.editorReady = performance.now();
  status.textContent = 'editor ready';
  const marker = () => ws.getMarkers('solution.ts').length > 0;
  if (!marker()) {
    await new Promise((resolve) => {
      const sub = monaco.editor.onDidChangeMarkers(() => {
        if (marker()) {
          sub.dispose();
          resolve();
        }
      });
    });
  }
  timings.firstDiagnostics = performance.now();
  status.textContent = 'diagnostics ready';
}

if (new URLSearchParams(location.search).has('boot')) {
  boot().catch((error) => {
    timings.bootError = String(error);
    status.textContent = `boot failed: ${String(error)}`;
  });
}
