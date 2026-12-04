// The deployment under test: `pnpm test:deployed` with CE_SANDBOX_URL and CE_HOST_ORIGIN (docs/DEPLOY_SANDBOX.md).
// CE_ALLOW_HTTP=1 is for the local proof run only (`test:deployed:local`): both addresses must be on loopback.
import process from 'node:process';

const { CE_SANDBOX_URL = '', CE_HOST_ORIGIN = '', CE_ALLOW_HTTP } = process.env;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const loopback = (url) => LOOPBACK.has(new URL(url).hostname);

/** Why the suite is skipped, or null. */
export const MISSING =
  CE_SANDBOX_URL && CE_HOST_ORIGIN
    ? null
    : 'Skipped: set CE_SANDBOX_URL (the deployed sandbox page from `challenge-engine-sandbox build`) and CE_HOST_ORIGIN (an allowed host origin, e.g. https://ghostgq.github.io)';

export const ALLOW_HTTP = !MISSING && CE_ALLOW_HTTP === '1' && loopback(CE_SANDBOX_URL) && loopback(CE_HOST_ORIGIN);
export const SANDBOX_URL = CE_SANDBOX_URL;
export const HOST = MISSING ? '' : new URL(CE_HOST_ORIGIN).origin;
export const SANDBOX_ORIGIN = MISSING ? '' : new URL(CE_SANDBOX_URL).origin;
/** A host that is not allowed. `.invalid` never resolves: Playwright serves it, nothing leaves the machine. */
export const FOREIGN_HOST = MISSING ? '' : `${new URL(HOST).protocol}//ce-foreign.invalid`;
