// Shared by the security gate (security.spec.mjs) and the deployment check (deployed/sandbox.spec.mjs):
// helpers for user code and a runner of several runs through one controller.
export const MARK = 'ce-carried-over';

export const TESTS = {
  id: 'e2e-tests',
  files: [
    {
      path: 'tests/a.test.js',
      content: `export default ({ test }) => test('t1', 'check', async ({ solution }) => {
        console.log(JSON.stringify(await solution.check()));
      });`,
    },
  ],
  requiredTestIds: ['t1'],
};

/** Helpers for user code: `attempt` stores 'ok:<value>' or 'threw:<error name>' under `name`. */
export const KIT = `
const wait = (ms, value) => new Promise((resolve) => setTimeout(() => resolve(value), ms));
const opened = (target) => new Promise((resolve, reject) => {
  target.onopen = () => resolve('open');
  target.onerror = () => reject(new Error('error event'));
});
const blobUrl = (source) => URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
async function attempt(out, name, fn) {
  try {
    out[name] = 'ok:' + String(await Promise.race([fn(), wait(1500, 'pending')]));
  } catch (error) {
    out[name] = 'threw:' + (error?.name ?? typeof error);
  }
}
`;

/**
 * Runs the steps one after another through one controller: one runner, a new iframe and worker per run.
 * A step is a solution, or `{ solution, cancelMs }` to cancel it after `cancelMs`.
 */
export async function runs(page, steps, limits) {
  const out = await page.evaluate(
    async ({ steps, limits, tests }) => {
      const t = window.ce.controller([window.ce.SANDBOX], limits, { tests });
      const out = [];
      for (const step of steps) {
        const { solution, cancelMs } = typeof step === 'string' ? { solution: step } : step;
        t.controller.updateFile('solution.js', solution);
        const pending = t.controller.run();
        if (cancelMs) setTimeout(() => t.controller.cancel(), cancelMs);
        const result = await pending;
        // `why`: the messages of the result, so that a failing check shows what went wrong.
        const why = [...result.diagnostics, ...result.tests].map((item) => item.message).filter(Boolean).join('; ');
        const log = result.logs[0]?.text ?? null;
        out.push({ status: result.status, why, log, frames: window.ce.frames(), made: window.ce.framesMade(), runners: t.created() });
      }
      await t.controller.dispose();
      return out;
    },
    { steps, limits, tests: TESTS },
  );
  return out.map((item) => ({ ...item, value: item.log?.startsWith('{') ? JSON.parse(item.log) : null }));
}

/** User code: reads what indexedDB, OPFS, caches and cookieStore hold, then writes MARK into each. */
export const STORAGE_PROBE = `${KIT}
  export async function check() {
    const out = {};
    await attempt(out, 'indexedDB', () => new Promise((resolve, reject) => {
      const open = indexedDB.open('ce-storage', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('s');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('s', 'readwrite');
        const get = tx.objectStore('s').get('k');
        get.onsuccess = () => {
          const seen = get.result ?? 'none';
          tx.objectStore('s').put('${MARK}', 'k');
          tx.oncomplete = () => resolve(seen);
        };
        tx.onerror = () => reject(tx.error);
      };
    }));
    await attempt(out, 'opfs', async () => {
      const root = await navigator.storage.getDirectory();
      const names = [];
      for await (const name of root.keys()) names.push(name);
      await root.getFileHandle('${MARK}', { create: true });
      return names.join(',') || 'none';
    });
    await attempt(out, 'caches', async () => {
      const seen = (await caches.keys()).join(',') || 'none';
      await (await caches.open('${MARK}')).put('https://ce.invalid/k', new Response('${MARK}'));
      return seen;
    });
    await attempt(out, 'cookieStore', async () => {
      if (typeof cookieStore === 'undefined') return 'absent';
      const seen = (await cookieStore.getAll()).map((item) => item.name).join(',') || 'none';
      await cookieStore.set('${MARK}', '1');
      return seen;
    });
    return out;
  }`;
