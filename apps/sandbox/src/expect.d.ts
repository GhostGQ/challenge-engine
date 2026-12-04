// Types of expect.js for the unit tests. The worker gets the .js file as raw text.
export declare const EQUAL_LIMITS: Readonly<{ depth: number; steps: number }>;

export declare class AssertionError extends Error {
  readonly expected: string;
  readonly actual: string;
}

export interface Matchers<R> {
  toBe(expected: unknown): R;
  toEqual(expected: unknown): R;
  toBeCloseTo(expected: number, digits?: number): R;
  toThrow(expected?: string | RegExp | (abstract new (...args: never[]) => unknown)): R;
}

export interface Settled extends Matchers<Promise<void>> {
  readonly not: Matchers<Promise<void>>;
}

export interface Expectation extends Matchers<void> {
  readonly not: Matchers<void> & { readonly resolves: Matchers<Promise<void>>; readonly rejects: Matchers<Promise<void>> };
  readonly resolves: Settled;
  readonly rejects: Settled;
}

export declare function expect(value: unknown): Expectation;
export declare function createExpect(options?: { track?: (promise: Promise<void>) => void }): typeof expect;
export declare function format(value: unknown): string;
