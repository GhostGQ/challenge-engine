/** Parses a comma-separated list of exact http(s) origins. Throws on anything else. */
export function parseOrigins(text: string): string[];

export const PERMISSIONS_POLICY: string;
export const CACHE_CONTROL: string;

/** The exact headers for every file of one sandbox deployment. */
export function sandboxHeaders(options: { scriptUrl: string; allowedOrigins: readonly string[] }): {
  'Content-Security-Policy': string;
  'Referrer-Policy': string;
  'X-Content-Type-Options': string;
  'Permissions-Policy': string;
  'Cache-Control': string;
};
