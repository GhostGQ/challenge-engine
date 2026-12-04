// Internal helpers shared by schema.ts and wire.ts. Not exported from the package.
import * as v from 'valibot';
import { LIMITS } from './types.js';

/** `path` and `rule` never contain the rejected value, so they are safe to log. */
export interface ProtocolError {
  readonly path: string;
  readonly rule: string;
}

export type ParseResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: ProtocolError };

export const id = v.pipe(v.string(), v.minLength(1), v.maxLength(LIMITS.idLength));
export const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Checks the length before looking at the items. */
export function list<T>(item: v.GenericSchema<unknown, T>, max: number) {
  return v.pipe(v.array(v.unknown()), v.maxLength(max), v.array(item));
}

export function fail(path: string, rule: string): { ok: false; error: ProtocolError } {
  return { ok: false, error: { path, rule } };
}

export function parse<T>(schema: v.GenericSchema<unknown, T>, value: unknown): ParseResult<T> {
  // Default valibot messages quote the received value. Ours must not: it may be user code.
  const parsed = v.safeParse(schema, value, { abortEarly: true, message: (issue) => issue.type });
  if (parsed.success) return { ok: true, value: parsed.output };
  const [issue] = parsed.issues;
  const unknownKey = issue.type === 'strict_object' && issue.expected === 'never';
  const keys = (issue.path ?? []).map((item) => String(item.key));
  if (unknownKey) keys.splice(-1, 1, '?');
  return fail(keys.join('.'), issue.message);
}
