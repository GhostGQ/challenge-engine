// The CLI: `build` makes a deployment folder, `check` verifies a deployed one.
// `check` runs against a local http server that applies the generated _headers file, as Cloudflare Pages does.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { build, check, main, siteRelation } from '../cli.mjs';
import { CACHE_CONTROL, sandboxHeaders } from '../headers.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'ce-sandbox-cli-'));
const template = join(temp, 'template');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const read = (...path) => readFileSync(join(...path), 'utf8');
let next = 0;
const fresh = () => join(temp, `out-${next++}`);

/** Runs the CLI and collects its output. */
async function cli(...argv) {
  const out = { stdout: '', stderr: '' };
  const stream = (key) => ({ write: (text) => (out[key] += text) });
  // The template built in beforeAll: the tests do not depend on a prior package build.
  const code = await main(argv, { stdout: stream('stdout'), stderr: stream('stderr'), template });
  return { code, ...out };
}

/** A copy of the real template with another bootstrap.js. */
function fakeTemplate(js) {
  const dir = join(temp, `template-${next++}`);
  mkdirSync(dir);
  for (const name of ['index.html', 'template.json']) writeFileSync(join(dir, name), read(template, name));
  writeFileSync(join(dir, 'bootstrap.js'), js);
  return dir;
}

beforeAll(async () => {
  // The real package build, into a temp folder: the placeholder must survive minification exactly once.
  await viteBuild({ root, configFile: join(root, 'vite.config.js'), logLevel: 'silent', build: { outDir: template, emptyOutDir: true } });
}, 60_000);
afterAll(() => rmSync(temp, { recursive: true, force: true }));

const BASE = { url: 'https://sandbox.example.test', hosts: 'https://app.example.org', template };

describe('build', () => {
  test('writes one versioned folder named by the hash of the final bootstrap.js', () => {
    const out = fresh();
    const manifest = build({ ...BASE, out });
    const meta = JSON.parse(read(template, 'template.json'));
    const [name] = readdirSync(out, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
    const js = readFileSync(join(out, name, 'bootstrap.js'));
    expect(name).toBe(`${meta.runtime}-${sha256(js).slice(0, 8)}`);
    expect(readdirSync(out).sort()).toEqual(['_headers', name, 'nginx.conf'].sort());
    expect(readdirSync(join(out, name)).sort()).toEqual(['bootstrap.js', 'index.html', 'manifest.json']);
    expect(manifest).toEqual({
      package: '@challenge-engine/sandbox',
      version: meta.runtime,
      wire: meta.wire,
      profiles: [{ id: 'js-function', version: 1 }],
      hosts: ['https://app.example.org'],
      htmlUrl: `https://sandbox.example.test/${name}/`,
      scriptUrl: `https://sandbox.example.test/${name}/bootstrap.js`,
      files: { 'index.html': sha256(read(out, name, 'index.html')), 'bootstrap.js': sha256(js) },
    });
    expect(JSON.parse(read(out, name, 'manifest.json'))).toEqual(manifest);
    // The hosts replace the placeholder, once; the rest of the template is untouched.
    const source = read(template, 'bootstrap.js');
    expect(js.toString()).toBe(source.replace(meta.placeholder, '["https://app.example.org"]'));
    expect(js.toString()).not.toContain(meta.placeholder.slice(1, -1));
    expect(read(out, name, 'index.html')).toBe(read(template, 'index.html'));
  });

  test('the template has the placeholder exactly once, and a template without it or with two is refused', () => {
    const meta = JSON.parse(read(template, 'template.json'));
    const source = read(template, 'bootstrap.js');
    expect(source.split(meta.placeholder.slice(1, -1))).toHaveLength(2);
    for (const js of [source.replace(meta.placeholder, '[]'), `${source}\n${meta.placeholder};`, `${source}//${meta.placeholder.slice(1, -1)}`]) {
      const out = fresh();
      expect(() => build({ ...BASE, out, template: fakeTemplate(js) })).toThrow(/placeholder exactly once/);
    }
  });

  test('another host list is another folder; old folders stay and keep their headers', () => {
    const out = fresh();
    const a = build({ ...BASE, out });
    const again = build({ ...BASE, out });
    const b = build({ ...BASE, out, hosts: 'https://app.example.org, https://admin.example.net' });
    expect(again.htmlUrl).toBe(a.htmlUrl);
    expect(b.htmlUrl).not.toBe(a.htmlUrl);
    expect(b.hosts).toEqual(['https://app.example.org', 'https://admin.example.net']);
    const headers = read(out, '_headers');
    for (const manifest of [a, b]) expect(headers).toContain(`${new URL(manifest.htmlUrl).pathname}*\n`);
    expect(() => build({ ...BASE, out, url: 'https://other-sandbox.example.test' })).toThrow(/another site/);
  });

  test('_headers and nginx.conf carry exactly the headers of headers.mjs for each folder', () => {
    const out = fresh();
    const manifest = build({ ...BASE, out });
    const path = new URL(manifest.htmlUrl).pathname;
    const expected = sandboxHeaders({ scriptUrl: manifest.scriptUrl, allowedOrigins: manifest.hosts });
    // Literal values, not only "the same as the builder": a drift in headers.mjs must show here.
    expect(expected['Cache-Control']).toBe('public, max-age=31536000, immutable');
    expect(expected['Content-Security-Policy']).toContain(`; script-src https://sandbox.example.test${path}bootstrap.js blob:;`);
    expect(expected['Content-Security-Policy']).toContain('; frame-ancestors https://app.example.org;');
    expect(read(out, '_headers')).toBe(
      [
        '# Generated by @challenge-engine/sandbox. Do not edit: run `challenge-engine-sandbox build` again.',
        `${path}*`,
        '  ! Access-Control-Allow-Origin',
        ...Object.entries(expected).map(([name, value]) => `  ${name}: ${value}`),
        '',
      ].join('\n'),
    );
    const nginx = read(out, 'nginx.conf');
    expect(nginx).toContain(`location ^~ ${path} {`);
    for (const [name, value] of Object.entries(expected)) expect(nginx).toContain(`    add_header ${name} "${value}" always;\n`);
    expect(nginx).toContain('location / { return 404; }');
  });

  test('inputs: exact origins, https, the sandbox on its own site', async () => {
    const refused = {
      'http://sandbox.example.test': /https is required/,
      'https://sandbox.example.test/path': /not an exact origin/,
      'https://sandbox.example.test?x=1': /not an exact origin/,
      'sandbox.example.test': /not an exact origin/,
    };
    for (const [url, error] of Object.entries(refused)) expect(() => build({ ...BASE, out: fresh(), url }), url).toThrow(error);
    const hosts = {
      '': /at least one host/,
      'http://app.example.org': /https is required/,
      'https://app.example.org/': /^$/,
      'https://app.example.org/app': /not an exact origin/,
      'https://sandbox.example.test': /one site/,
      'https://app.sandbox.example.test': /one site/,
      'https://sandbox.example.test:8443': /one site/,
      'https://app.example.org,*': /not an exact origin/,
    };
    for (const [value, error] of Object.entries(hosts)) {
      const run = () => build({ ...BASE, out: fresh(), hosts: value });
      if (error.source === '^$') expect(run).not.toThrow();
      else expect(run, value).toThrow(error);
    }
    expect(build({ ...BASE, out: fresh(), url: 'http://127.0.0.1:5000', hosts: 'http://localhost:5001', allowHttp: true }).htmlUrl).toMatch(
      /^http:\/\/127\.0\.0\.1:5000\/[\w.-]+\/$/,
    );
    const warnings = [];
    build({ ...BASE, out: fresh(), url: 'https://sandbox.pages.dev', hosts: 'https://app.pages.dev', warn: (text) => warnings.push(text) });
    expect(warnings).toEqual([expect.stringMatching(/may be one site/)]);
    expect(siteRelation('https://a.example.com', 'https://b.example.com')).toBe('sibling');
    expect(siteRelation('https://ghostgq.github.io', 'https://x.pages.dev')).toBeNull();
  });

  test('the CLI prints only the sandbox page URL on stdout; usage errors exit with 2', async () => {
    const out = fresh();
    const ok = await cli('build', '--url', 'https://sandbox.example.test', '--hosts', 'https://app.example.org', '--out', out);
    expect(ok.code).toBe(0);
    expect(ok.stdout).toMatch(/^https:\/\/sandbox\.example\.test\/[\w.-]+\/\n$/);
    const failed = await cli('build', '--url', 'http://sandbox.example.test', '--hosts', 'https://app.example.org', '--out', fresh());
    expect(failed).toMatchObject({ code: 1, stdout: '', stderr: expect.stringMatching(/^error: --url: https is required/) });
    expect((await cli('build', '--url', 'https://sandbox.example.test')).code).toBe(2);
    expect((await cli('deploy')).code).toBe(2);
    expect((await cli('check', 'https://sandbox.example.test/')).code).toBe(2);
    expect((await cli('build', '--unknown')).code).toBe(2);
  });
});

describe('check', () => {
  const HOST = 'http://localhost:5001';
  /** Changes to the next responses: `headers` (null removes), `status`, `bodies` by file name; `only` one file. */
  let tweak = {};
  let server = null;
  let manifest = null;
  let out = null;

  /** Rules of a Cloudflare Pages `_headers` file: `/path/*` then indented `Name: value` lines. */
  function parseHeaders(text) {
    const rules = [];
    for (const line of text.split('\n')) {
      if (line.startsWith('/')) rules.push({ prefix: line.replace(/\*$/, ''), headers: {} });
      else if (/^ {2}[\w-]+: /.test(line)) {
        const [name, ...value] = line.trim().split(': ');
        rules.at(-1).headers[name] = value.join(': ');
      }
    }
    return rules;
  }

  beforeAll(async () => {
    server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      const file = path.endsWith('/') ? `${path}index.html` : path;
      const name = file.split('/').at(-1);
      let body;
      try {
        body = tweak.bodies?.[name] ?? readFileSync(join(out, file));
      } catch {
        return res.writeHead(404).end();
      }
      const rule = parseHeaders(read(out, '_headers')).find((item) => path.startsWith(item.prefix));
      const type = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json' }[name.split('.').at(-1)];
      const change = !tweak.only || tweak.only === name ? tweak : {};
      const headers = { 'Content-Type': type, ...rule?.headers, ...change.headers };
      for (const key of Object.keys(headers)) if (headers[key] === null) delete headers[key];
      res.writeHead(change.status ?? 200, headers).end(body);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    out = fresh();
    manifest = build({ url: `http://127.0.0.1:${server.address().port}`, hosts: HOST, out, allowHttp: true, template });
  });
  afterAll(() => server.close());
  beforeEach(() => {
    tweak = {};
  });

  const run = (options = {}) => check({ htmlUrl: manifest.htmlUrl, host: HOST, allowHttp: true, template, ...options });
  /** One error matching `pattern` for each of the two files, or just one. */
  async function fails(pattern) {
    const { errors } = await run();
    expect(errors.length, JSON.stringify(errors)).toBeGreaterThan(0);
    for (const error of errors) expect(error).toMatch(pattern);
  }

  test('a correct deployment passes without warnings', async () => {
    expect(await run()).toEqual({ errors: [], warnings: [] });
    const ok = await cli('check', manifest.htmlUrl, '--host', HOST, '--allow-http');
    expect(ok).toMatchObject({ code: 0, stdout: `ok: ${manifest.htmlUrl}\n`, stderr: '' });
  });

  test('http, a wrong page URL and a foreign host fail', async () => {
    expect((await run({ allowHttp: false })).errors).toEqual([`https is required: ${manifest.htmlUrl}`, `--host: https is required: ${HOST}`]);
    expect((await run({ htmlUrl: new URL('/0.0.0-00000000/', manifest.htmlUrl).href })).errors).toEqual([
      expect.stringMatching(/manifest\.json: status 404/),
    ]);
    expect((await run({ host: 'http://127.0.0.2:5001' })).errors).toEqual([expect.stringMatching(/not an allowed host/)]);
    const failed = await cli('check', manifest.htmlUrl, '--host', 'http://127.0.0.2:5001', '--allow-http');
    expect(failed).toMatchObject({ code: 1, stdout: 'failed: 1 error(s)\n', stderr: expect.stringMatching(/^error: .*not an allowed host/) });
  });

  test('every CSP directive counts: missing, changed or extra fails', async () => {
    const csp = sandboxHeaders({ scriptUrl: manifest.scriptUrl, allowedOrigins: manifest.hosts })['Content-Security-Policy'];
    const directives = csp.split('; ');
    expect(directives.length).toBe(16);
    for (const [index, directive] of directives.entries()) {
      const name = directive.split(' ')[0];
      tweak = { headers: { 'Content-Security-Policy': directives.filter((_, other) => other !== index).join('; ') } };
      await fails(new RegExp(`CSP: no ${name}$`));
      tweak = { headers: { 'Content-Security-Policy': csp.replace(directive, `${name} *`) } };
      await fails(new RegExp(`CSP: ${name} is "\\*"`));
    }
    tweak = { headers: { 'Content-Security-Policy': `${csp}; require-trusted-types-for 'script'` } };
    await fails(/CSP: extra require-trusted-types-for/);
    tweak = { headers: { 'Content-Security-Policy': `${csp}; connect-src *` } };
    await fails(/CSP: connect-src twice/);
    tweak = { headers: { 'Content-Security-Policy': `${csp}, default-src *` } };
    await fails(/CSP: more than one policy/);
    tweak = { headers: { 'Content-Security-Policy': null } };
    await fails(/CSP: missing/);
    // The order of directives and sources does not matter.
    const reordered = directives.map((item) => (item.startsWith('script-src') ? `script-src blob: ${manifest.scriptUrl}` : item));
    tweak = { headers: { 'Content-Security-Policy': reordered.reverse().join(';  ') } };
    expect((await run()).errors).toEqual([]);
  });

  test('the other headers, the status, the type and cookies fail', async () => {
    const cases = [
      [{ headers: { 'Referrer-Policy': 'origin' } }, /Referrer-Policy is "origin"/],
      [{ headers: { 'Referrer-Policy': null } }, /Referrer-Policy is null/],
      [{ headers: { 'X-Content-Type-Options': null } }, /X-Content-Type-Options is null/],
      [{ headers: { 'Permissions-Policy': 'camera=()' } }, /Permissions-Policy is "camera=\(\)"/],
      [{ headers: { 'Content-Type': 'text/plain' } }, /Content-Type is "text\/plain"/],
      [{ headers: { 'Set-Cookie': 'session=1; Path=/' } }, /sets a cookie/],
      [{ only: 'index.html', status: 308, headers: { Location: '/elsewhere' } }, /status 308, redirects to \/elsewhere$/],
    ];
    for (const [change, pattern] of cases) {
      tweak = change;
      await fails(pattern);
    }
  });

  test('changed files fail: hash, script reference, host list', async () => {
    const name = 'bootstrap.js';
    const js = read(out, new URL(manifest.scriptUrl).pathname);
    tweak = { bodies: { [name]: `${js};` } };
    expect((await run()).errors).toEqual([`${manifest.scriptUrl}: sha256 differs from the manifest`]);
    tweak = { bodies: { 'index.html': '<script src="other.js"></script>' } };
    expect((await run()).errors).toEqual([
      `${manifest.htmlUrl}: sha256 differs from the manifest`,
      `${manifest.htmlUrl}: must load exactly one script, ${manifest.scriptUrl}`,
    ]);
    const other = { ...manifest, hosts: [HOST, 'http://localhost:5002'] };
    tweak = { bodies: { 'manifest.json': JSON.stringify(other) } };
    expect((await run()).errors).toEqual(expect.arrayContaining([expect.stringMatching(/does not carry the host list/), expect.stringMatching(/CSP: frame-ancestors/)]));
  });

  test('a release or wire this package does not support fails', async () => {
    for (const change of [{ version: '0.99.0' }, { version: '99.0.0' }, { version: 'fake' }, { wire: 2 }, { package: 'other' }, { profiles: [] }]) {
      tweak = { bodies: { 'manifest.json': JSON.stringify({ ...manifest, ...change }) } };
      expect((await run()).errors, JSON.stringify(change)).toEqual([expect.stringMatching(/is not supported by @challenge-engine\/sandbox/)]);
    }
    tweak = { bodies: { 'manifest.json': '{}' } };
    expect((await run()).errors).toEqual([expect.stringMatching(/not a sandbox manifest/)]);
  });

  test('extra CORS headers, other caching and a page for missing files only warn', async () => {
    tweak = { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } };
    const { errors, warnings } = await run();
    expect(errors).toEqual([]);
    expect(warnings).toEqual([
      `${manifest.htmlUrl}: Cache-Control is "no-store", expected "${CACHE_CONTROL}"`,
      `${manifest.htmlUrl}: extra headers access-control-allow-origin: the sandbox needs no CORS`,
      `${manifest.scriptUrl}: Cache-Control is "no-store", expected "${CACHE_CONTROL}"`,
      `${manifest.scriptUrl}: extra headers access-control-allow-origin: the sandbox needs no CORS`,
    ]);
  });
});
