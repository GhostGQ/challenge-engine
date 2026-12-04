// Test harness of the `js-function@1` profile. Runs inside the disposable worker, one worker per run.
// bootstrap.ts imports this file as raw text (`?raw`) and starts it as a classic worker from a blob:
// URL. So the file must work on its own exactly as written: no imports, no names from outside.
//
// User code runs in this same worker and can patch any global. What the harness needs to talk to
// the bootstrap is taken before user code runs. The rest is best effort: user code can always fake
// its own result, that is why every result is `client_reported`. The bootstrap checks what we send.
'use strict';
(() => {
  const MAX_TEXT = 500;
  const now = performance.now.bind(performance);
  const createUrl = URL.createObjectURL;
  const revokeUrl = URL.revokeObjectURL;
  const BlobType = Blob;
  const random = Math.random;
  const toText = String;
  const quote = JSON.stringify;

  function cap(text) {
    return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT - 1)}…` : text;
  }

  /** Error name and message as capped text. The thrown value is user data: everything may throw. */
  function describe(error) {
    try {
      if (error !== null && (typeof error === 'object' || typeof error === 'function')) {
        const { name, message } = error;
        if (typeof message === 'string') return cap(typeof name === 'string' && name ? `${name}: ${message}` : message);
      }
      return cap(`Thrown: ${toText(error)}`);
    } catch {
      return 'Thrown: <unprintable value>';
    }
  }

  function moduleUrl(source) {
    return createUrl(new BlobType([source], { type: 'text/javascript' }));
  }

  /** Content error: thrown from `test()`, reported as is. */
  class ContentError extends Error {}

  self.onmessage = (event) => {
    self.onmessage = null;
    const { port, assertions, solution, tests, requiredTestIds, optionalTestIds } = event.data;
    // Bound now: patching MessagePort.prototype later does not reach it, and no one else has the port.
    const send = port.postMessage.bind(port);
    let finished = false;
    const finish = (message) => {
      if (finished) return;
      finished = true;
      send(message);
    };

    // An exception that escapes user code (a timer callback, for example) ends the run.
    self.addEventListener('error', (error) => {
      error.preventDefault();
      finish({ type: 'solution_error', compile: false, message: `Uncaught ${describe(error.error ?? error.message)}` });
    });

    /** A fresh instance of solution.js. `compile` is true when it failed before any of its code ran. */
    async function loadSolution() {
      const key = `__ce_started_${toText(random()).slice(2)}`;
      let started = false;
      // The marker module runs only if the whole graph parsed and linked, and before solution.js runs.
      self[key] = () => {
        started = true;
        delete self[key];
      };
      const user = moduleUrl(solution);
      const marker = moduleUrl(`self[${quote(key)}]();`);
      const entry = moduleUrl(`import ${quote(marker)};\nimport ${quote(user)};`);
      try {
        await import(entry);
        return { ok: true, solution: await import(user) };
      } catch (error) {
        const failure = { ok: false, compile: !started, message: describe(error) };
        // Best effort position of a syntax error. Firefox and WebKit give it, Chromium does not.
        try {
          if (!started && (error.fileName === user || error.sourceURL === user)) {
            failure.line = error.lineNumber ?? error.line;
            failure.column = error.columnNumber ?? error.column;
          }
        } catch {
          // No position then.
        }
        return failure;
      } finally {
        delete self[key];
        for (const url of [entry, marker, user]) revokeUrl(url);
      }
    }

    async function main() {
      // The assertions (src/expect.js) load first: they take the builtins before tests and user code run.
      const assertionsUrl = moduleUrl(assertions);
      let expect, AssertionError;
      try {
        ({ expect, AssertionError } = await import(assertionsUrl));
      } finally {
        revokeUrl(assertionsUrl);
      }
      const isAssertion = (error) => {
        try {
          return error instanceof AssertionError;
        } catch {
          return false;
        }
      };
      const known = new Set([...requiredTestIds, ...optionalTestIds]);
      const registered = [];
      const ids = new Set();
      const test = (id, title, fn) => {
        if (typeof id !== 'string' || !known.has(id)) throw new ContentError(`Unknown test id: ${cap(toText(id))}`);
        if (ids.has(id)) throw new ContentError(`Duplicate test id: ${id}`);
        if (typeof title !== 'string') throw new ContentError(`Test ${id}: the title must be a string`);
        if (typeof fn !== 'function') throw new ContentError(`Test ${id}: the test must be a function`);
        ids.add(id);
        registered.push({ id, title: cap(title), fn });
      };
      const api = Object.freeze({ test, expect });

      for (const file of tests) {
        const url = moduleUrl(file.content);
        try {
          const loaded = await import(url).then(
            (namespace) => namespace,
            (error) => {
              throw new ContentError(`${file.path}: could not be loaded: ${describe(error)}`);
            },
          );
          if (typeof loaded.default !== 'function') {
            throw new ContentError(`${file.path}: the default export must be a function that registers tests`);
          }
          loaded.default(api);
        } catch (error) {
          return finish({ type: 'tests_error', message: error instanceof ContentError ? error.message : `${file.path}: ${describe(error)}` });
        } finally {
          revokeUrl(url);
        }
      }
      const missing = requiredTestIds.find((id) => !ids.has(id));
      if (missing !== undefined) return finish({ type: 'tests_error', message: `Required test is not registered: ${missing}` });

      const results = [];
      for (const { id, title, fn } of registered) {
        // Every test gets its own module instance: module-level state does not leak between tests.
        const loaded = await loadSolution();
        if (!loaded.ok) {
          const { compile, message, line, column } = loaded;
          return finish({ type: 'solution_error', compile, message, line, column });
        }
        const startedAt = now();
        try {
          await fn({ solution: loaded.solution });
          results.push({ id, title, passed: true, phase: 'answer', ms: now() - startedAt });
        } catch (error) {
          const ms = now() - startedAt;
          if (isAssertion(error)) {
            const { message, expected, actual } = error;
            results.push({ id, title, passed: false, phase: 'answer', ms, message: cap(message), expected, actual });
          } else {
            // Not an assertion: the code (the solution or the test itself) threw.
            results.push({ id, title, passed: false, phase: 'runtime', ms, message: `Uncaught ${describe(error)}` });
          }
        }
      }
      finish({ type: 'done', tests: results });
    }

    main().catch((error) => finish({ type: 'harness_error', message: describe(error) }));
  };
})();
