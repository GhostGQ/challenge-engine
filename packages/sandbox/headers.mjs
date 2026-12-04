// The deployment contract of the sandbox: the exact HTTP headers for its files.
// The CLI writes them into _headers and nginx.conf, `check` compares a deployment with them,
// and the dev server (apps/sandbox/serve.mjs) sends them. See README.md and docs/DEPLOY_SANDBOX.md.

/** Parses a comma-separated list of exact http(s) origins. Throws on anything else. */
export function parseOrigins(text) {
  const origins = text.split(',').map((item) => item.trim()).filter(Boolean);
  for (const origin of origins) {
    let url = null;
    try {
      url = new URL(origin);
    } catch {
      // Reported below.
    }
    if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== origin) {
      throw new Error(`Not an exact http(s) origin: ${JSON.stringify(origin)}`);
    }
  }
  return [...new Set(origins)];
}

/** Absolute http(s) URL without query, hash or characters that would break a CSP source. */
function checkScriptUrl(text) {
  const url = new URL(text);
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.href !== text || /[;,\s'?#]/.test(text)) {
    throw new Error(`Invalid bootstrap script URL: ${JSON.stringify(text)}`);
  }
  return text;
}

export const PERMISSIONS_POLICY = [
  'accelerometer=()', 'bluetooth=()', 'camera=()', 'clipboard-read=()', 'clipboard-write=()',
  'display-capture=()', 'fullscreen=()', 'geolocation=()', 'gyroscope=()', 'hid=()', 'magnetometer=()',
  'microphone=()', 'midi=()', 'payment=()', 'publickey-credentials-get=()', 'screen-wake-lock=()',
  'serial=()', 'usb=()',
].join(', ');

/** Every deployment has its own versioned path, so its files never change and may be cached for good. */
export const CACHE_CONTROL = 'public, max-age=31536000, immutable';

/**
 * Headers for every file of one deployment.
 * `scriptUrl`: the exact public URL of bootstrap.js. `allowedOrigins`: hosts that may embed the sandbox.
 */
export function sandboxHeaders({ scriptUrl, allowedOrigins }) {
  const ancestors = allowedOrigins.length > 0 ? parseOrigins(allowedOrigins.join(',')).join(' ') : "'none'";
  const csp = [
    "default-src 'none'",
    // The exact file, not 'self': with 'self' user code could import() any file of the sandbox origin.
    // blob: is for the disposable worker and the modules of the run (harness, solution, tests).
    `script-src ${checkScriptUrl(scriptUrl)} blob:`,
    'worker-src blob:',
    "connect-src 'none'",
    "img-src 'none'",
    "style-src 'none'",
    "font-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "frame-src 'none'",
    "child-src 'none'",
    "manifest-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    `frame-ancestors ${ancestors}`,
    'sandbox allow-scripts',
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'Permissions-Policy': PERMISSIONS_POLICY,
    'Cache-Control': CACHE_CONTROL,
  };
}
