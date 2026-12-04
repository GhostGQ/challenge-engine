/**
 * Build-time host config: `bootstrap.html` of the sandbox site. Never taken from problem data.
 * Not set (GitHub Pages, `pnpm build`): only the demo runner, and the page says so.
 */
export const sandboxUrl = (import.meta.env.VITE_SANDBOX_URL as string | undefined) || null;
