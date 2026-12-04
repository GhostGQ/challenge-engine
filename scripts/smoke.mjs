// Packs the packages and checks them the way an outside project would use them.
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';

const root = join(import.meta.dirname, '..');
const names = ['core', 'editor-monaco', 'protocol', 'react', 'runner-js', 'sandbox', 'test-utils'];
const packages = names.map((name) => `@challenge-engine/${name}`);
const allowed = /^package\/(package\.json|README\.md|LICENSE|styles\.css|dist\/[\w-]+\.(js|d\.ts))$/;
// The sandbox package: a CLI, the header builder and a prebuilt template, no source.
const sandboxFiles = /^package\/(bin\/challenge-engine-sandbox\.mjs|cli\.mjs|headers\.(mjs|d\.mts)|dist\/(index\.html|bootstrap\.js|template\.json))$/;

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const step = (text) => console.log(`smoke: ${text}`);
const output = (command, args, options = {}) => execFileSync(command, args, { encoding: 'utf8', ...options });

function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: 'inherit', timeout: 300_000 });
}

/** Every file path in an `exports` value. */
function targets(value) {
  return typeof value === 'string' ? [value] : Object.values(value).flatMap(targets);
}

/** The exact version this repo has installed from its lockfile. */
const installed = (from, name) => readJson(join(root, from, 'node_modules', name, 'package.json')).version;

function checkTarball(path) {
  const files = output('tar', ['-tzf', path]).trim().split('\n');
  const manifest = JSON.parse(output('tar', ['-xzOf', path, 'package/package.json']));
  const { name, version } = manifest;
  const pattern = name === '@challenge-engine/sandbox' ? new RegExp(`${allowed.source}|${sandboxFiles.source}`) : allowed;
  for (const file of files) assert(pattern.test(file), `${name}: unexpected file ${file}`);
  for (const file of ['package.json', 'README.md', 'LICENSE']) {
    assert(files.includes(`package/${file}`), `${name}: no ${file}`);
  }
  for (const target of targets(manifest.exports)) {
    assert(files.includes(`package/${target.slice(2)}`), `${name}: exports a missing file ${target}`);
  }
  assert(!('private' in manifest), `${name}: private`);
  assert(!JSON.stringify(manifest).includes('workspace:'), `${name}: workspace: in package.json`);
  for (const [dependency, range] of Object.entries(manifest.dependencies ?? {})) {
    if (packages.includes(dependency)) assert.equal(range, version, `${name}: ${dependency}`);
  }
  console.log(`${name}@${version}\n  ${files.join('\n  ')}`);
  return manifest;
}

const consumerFiles = {
  'index.html': '<div id="root"></div><script type="module" src="/src/main.tsx"></script>\n',
  'src/main.tsx': `
import { createRunnerRegistry, type ChallengeDefinition, type ChallengeRunner } from '@challenge-engine/core';
import { createMonacoEditor } from '@challenge-engine/editor-monaco';
import {
  ChallengeProvider,
  ChallengeWorkspace,
  ruMessages,
  useChallenge,
  type EditorAdapter,
} from '@challenge-engine/react';
import '@challenge-engine/react/styles.css';
import { createJsRunner, jsFunctionProfile } from '@challenge-engine/runner-js';
import { createRoot } from 'react-dom/client';

// The Monaco editor must stay assignable to the editor contract of react.
const editor: EditorAdapter = createMonacoEditor({ ariaLabel: 'Code' });
const jsRegistry = createRunnerRegistry([
  {
    profile: jsFunctionProfile,
    limits: { initMs: 15000, totalMs: 20000 },
    createRunner: () => createJsRunner({ sandboxUrl: 'https://sandbox.example.net/bootstrap.html' }),
  },
]);
const jsChallenge: ChallengeDefinition = {
  id: 'js',
  revision: 1,
  profile: jsFunctionProfile,
  starterFiles: [{ path: 'solution.js', content: '' }],
  editablePaths: ['solution.js'],
  tests: { id: 'tests', files: [], requiredTestIds: ['t1'] },
};

const profile = { id: 'smoke', version: 1 };
const runner: ChallengeRunner = {
  initialize: () => Promise.resolve(),
  run: () => Promise.reject(new Error('not used')),
  dispose: () => Promise.resolve(),
};
const registry = createRunnerRegistry([
  { profile, limits: { initMs: 1000, totalMs: 1000 }, createRunner: () => runner },
]);
const challenge: ChallengeDefinition = {
  id: 'smoke',
  revision: 1,
  profile,
  starterFiles: [{ path: 'a.txt', content: '' }],
  editablePaths: ['a.txt'],
  tests: { id: 'tests', files: [], requiredTestIds: ['t1'] },
};
function Screen() {
  const { phase, run } = useChallenge();
  // @ts-expect-error The types must be real, not any.
  const wrong: number = phase;
  return <button onClick={() => void run()}>{phase}{wrong}</button>;
}
createRoot(document.getElementById('root')!).render(
  <>
    <ChallengeProvider challenge={challenge} registry={registry}><Screen /></ChallengeProvider>
    <ChallengeWorkspace
      challenge={jsChallenge}
      registry={jsRegistry}
      editor={createMonacoEditor()}
      messages={ruMessages}
      theme="dark"
      onResult={(result) => console.log(result.status)}
    />
  </>,
);
`,
  'src/smoke.test.ts': `
import { PROTOCOL_VERSION } from '@challenge-engine/protocol';
import { runnerContractCases } from '@challenge-engine/test-utils';
import { expect, test } from 'vitest';

test('test-utils and protocol load', () => {
  expect(PROTOCOL_VERSION).toBe(1);
  expect(runnerContractCases.length).toBeGreaterThan(0);
  // @ts-expect-error The types must be real, not any.
  const wrong: string = runnerContractCases.length;
  expect(wrong).toBeDefined();
});
`,
  'run.mjs': `
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
assert.equal(typeof globalThis.window, 'undefined');
assert.equal(typeof globalThis.document, 'undefined');
const { createChallengeController, createRunnerRegistry } = await import('@challenge-engine/core');
const react = await import('@challenge-engine/react');
assert.equal(typeof react.ChallengeProvider, 'function');
assert.equal(typeof react.useChallenge, 'function');
// Server-side imports: no window, no Monaco until mount.
const { createMonacoEditor } = await import('@challenge-engine/editor-monaco');
const { createJsRunner, jsFunctionProfile, isSupportedSandboxRuntime } = await import('@challenge-engine/runner-js');
assert.equal(typeof createJsRunner, 'function');
const { sandboxHeaders } = await import('@challenge-engine/sandbox/headers');
const headers = sandboxHeaders({ scriptUrl: 'https://sandbox.example.test/v/bootstrap.js', allowedOrigins: ['https://app.example.test'] });
assert(headers['Content-Security-Policy'].includes('frame-ancestors https://app.example.test;'));
const sandboxVersion = JSON.parse(readFileSync('node_modules/@challenge-engine/sandbox/package.json', 'utf8')).version;
assert(isSupportedSandboxRuntime(sandboxVersion), 'runner-js must accept the sandbox of the same release');
const { createElement } = await import('react');
const { renderToString } = await import('react-dom/server');
const html = renderToString(
  createElement(react.ChallengeWorkspace, {
    challenge: {
      id: 'js',
      revision: 1,
      profile: jsFunctionProfile,
      starterFiles: [{ path: 'solution.js', content: 'x' }],
      editablePaths: ['solution.js'],
      tests: { id: 'tests', files: [], requiredTestIds: ['t1'] },
    },
    registry: createRunnerRegistry([
      { profile: jsFunctionProfile, limits: { initMs: 1000, totalMs: 1000 }, createRunner: () => ({}) },
    ]),
    editor: createMonacoEditor(),
  }),
);
assert(html.includes('ce-editor-host'), html);
console.log('server render: ok');

const profile = { id: 'smoke', version: 1 };
const createRunner = () => ({
  initialize: async () => {},
  dispose: async () => {},
  run: async ({ files, tests, ...identity }) => ({
    ...identity,
    status: 'accepted',
    trust: 'client_reported',
    durationMs: 1,
    tests: tests.requiredTestIds.map((testId) => ({ testId, title: testId, phase: 'answer', status: 'passed' })),
    diagnostics: [],
    logs: [],
    truncated: false,
    incomplete: false,
  }),
});
const errors = [];
const controller = createChallengeController({
  registry: createRunnerRegistry([{ profile, limits: { initMs: 1000, totalMs: 1000 }, createRunner }]),
  challenge: {
    id: 'smoke',
    revision: 1,
    profile,
    starterFiles: [{ path: 'a.txt', content: 'x' }],
    editablePaths: ['a.txt'],
    tests: { id: 'tests', files: [], requiredTestIds: ['t1'] },
  },
  onError: (error) => errors.push(error),
});
const result = await controller.run();
await controller.dispose();
assert.deepEqual(errors, []);
assert.equal(result?.status, 'accepted');
console.log('run: accepted');
`,
  'vite.config.js': `
import react from '@vitejs/plugin-react';
export default { plugins: [react()] };
`,
};

const temp = realpathSync(mkdtempSync(join(tmpdir(), 'challenge-engine-smoke-')));
try {
  step('clean and build');
  assert.deepEqual(
    readdirSync(join(root, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      // Private packages are never published.
      .filter((name) => !readJson(join(root, 'packages', name, 'package.json')).private)
      .sort(),
    names,
    'public packages in packages/ must match the list in this script',
  );
  for (const name of names) rmSync(join(root, 'packages', name, 'dist'), { recursive: true, force: true });
  run('pnpm', ['exec', 'tsc', '-b'], root);
  run('pnpm', ['--filter', '@challenge-engine/sandbox', 'build'], root);

  step('pack');
  const consumer = join(temp, 'consumer');
  const vendor = join(consumer, 'vendor');
  mkdirSync(vendor, { recursive: true });
  for (const name of names) {
    run('pnpm', ['pack', '--pack-destination', vendor], join(root, 'packages', name));
  }
  const tarballs = new Map();
  const versions = new Set();
  for (const file of readdirSync(vendor)) {
    const manifest = checkTarball(join(vendor, file));
    tarballs.set(manifest.name, `file:./vendor/${file}`);
    versions.add(manifest.version);
  }
  assert.deepEqual([...tarballs.keys()].sort(), packages);
  assert.equal(versions.size, 1, 'all packages must have one version');

  step('install into a fresh project');
  const dependencies = {
    ...Object.fromEntries(tarballs),
    react: installed('packages/react', 'react'),
    'react-dom': installed('packages/react', 'react-dom'),
    'monaco-editor': installed('packages/editor-monaco', 'monaco-editor'),
    '@types/react': installed('packages/react', '@types/react'),
    '@types/react-dom': installed('packages/react', '@types/react-dom'),
    '@vitejs/plugin-react': installed('apps/playground', '@vitejs/plugin-react'),
    typescript: installed('.', 'typescript'),
    vite: installed('.', 'vite'),
    vitest: installed('.', 'vitest'),
  };
  const { packageManager } = readJson(join(root, 'package.json'));
  const tsconfig = (skipLibCheck) => ({
    compilerOptions: {
      strict: true,
      target: 'ES2022',
      lib: ['ES2022', 'DOM', 'DOM.Iterable'],
      module: 'ESNext',
      moduleResolution: 'Bundler',
      jsx: 'react-jsx',
      noEmit: true,
      // Like any Vite app: declares `import './x.css'`.
      types: ['vite/client'],
      skipLibCheck,
    },
    include: skipLibCheck ? ['src'] : ['src/main.tsx'],
  });
  const files = {
    ...consumerFiles,
    'package.json': JSON.stringify({ name: 'consumer', private: true, type: 'module', packageManager, dependencies }),
    // JSON is valid YAML.
    'pnpm-workspace.yaml': JSON.stringify({ overrides: Object.fromEntries(tarballs) }),
    'tsconfig.json': JSON.stringify(tsconfig(true)),
    'tsconfig.libs.json': JSON.stringify(tsconfig(false)),
  };
  mkdirSync(join(consumer, 'src'));
  for (const [path, content] of Object.entries(files)) writeFileSync(join(consumer, path), content);
  run('pnpm', ['install', '--no-frozen-lockfile'], consumer);

  step('nothing is linked from the workspace');
  for (const name of packages) {
    const own = realpathSync(join(consumer, 'node_modules', name));
    const require = createRequire(join(own, 'package.json'));
    const used = Object.keys(readJson(join(own, 'package.json')).dependencies ?? {});
    const paths = [own, ...used.map((dependency) => realpathSync(require.resolve(dependency)))];
    for (const path of paths) assert(path.startsWith(consumer + sep), `${name}: outside path ${path}`);
  }

  step('types');
  run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.json'], consumer);
  // Without test-utils: vitest types need Node types.
  run('pnpm', ['exec', 'tsc', '-p', 'tsconfig.libs.json'], consumer);

  step('vite build');
  run('pnpm', ['exec', 'vite', 'build'], consumer);
  assert(existsSync(join(consumer, 'dist', 'index.html')));
  // `sideEffects` must keep the CSS import.
  const assets = join(consumer, 'dist', 'assets');
  assert(
    readdirSync(assets).some((file) => file.endsWith('.css') && readFileSync(join(assets, file), 'utf8').includes('.ce-workspace')),
    'styles.css is not in the build',
  );

  step('node without DOM');
  run(process.execPath, ['run.mjs'], consumer);

  step('vitest');
  run('pnpm', ['exec', 'vitest', 'run'], consumer);

  step('sandbox CLI');
  const site = join(temp, 'sandbox-site');
  const url = output('npx', ['--no', '--', 'challenge-engine-sandbox', 'build', '--url', 'https://sandbox.example.test', '--hosts', 'https://app.example.test', '--out', site], { cwd: consumer }).trim();
  assert.match(url, /^https:\/\/sandbox\.example\.test\/\d+\.\d+\.\d+-[0-9a-f]{8}\/$/);
  const folder = new URL(url).pathname.slice(1, -1);
  assert.deepEqual(readdirSync(site).sort(), ['_headers', folder, 'nginx.conf'].sort());
  assert.deepEqual(readdirSync(join(site, folder)).sort(), ['bootstrap.js', 'index.html', 'manifest.json']);
  const manifest = readJson(join(site, folder, 'manifest.json'));
  assert.equal(manifest.htmlUrl, url);
  assert.deepEqual(manifest.hosts, ['https://app.example.test']);
  assert.equal(folder, `${manifest.version}-${manifest.files['bootstrap.js'].slice(0, 8)}`);
  const rules = readFileSync(join(site, '_headers'), 'utf8');
  assert(rules.includes(`/${folder}/*\n`), rules);
  assert(rules.includes(`script-src ${manifest.scriptUrl} blob:;`), rules);
  assert(rules.includes('frame-ancestors https://app.example.test;'), rules);
  assert(rules.includes('Cache-Control: public, max-age=31536000, immutable'), rules);
  step('ok');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
