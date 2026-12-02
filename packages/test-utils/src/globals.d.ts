// The package builds without DOM types. These APIs exist in browsers and Node.
interface AbortSignal {
  readonly aborted: boolean;
}
declare const AbortController: new () => { readonly signal: AbortSignal; abort(): void };
declare const performance: { now(): number };
declare function setTimeout(callback: () => void, ms: number): number;
declare function clearTimeout(id: number | undefined): void;
