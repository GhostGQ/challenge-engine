// The package builds without DOM types. These APIs exist in browsers, workers and Node.
// Consumers get the full types from their own environment.
interface AbortSignal {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
  removeEventListener(type: 'abort', listener: () => void): void;
}
declare const AbortController: new () => { readonly signal: AbortSignal; abort(): void };
declare const performance: { now(): number };
declare function setTimeout(callback: () => void, ms: number): number;
declare function clearTimeout(id: number | undefined): void;
declare const crypto: { getRandomValues<T extends Uint8Array>(array: T): T };
