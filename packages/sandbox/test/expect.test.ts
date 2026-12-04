// The assertions of `js-function@1` (src/expect.js): the same file runs in the worker.
import { describe, expect, test } from 'vitest';
import { AssertionError, createExpect, EQUAL_LIMITS, expect as check, format } from '../src/expect.js';

/** The AssertionError thrown by `fn`. Fails if `fn` does not throw one. */
function failure(fn: () => void): AssertionError {
  try {
    fn();
  } catch (error) {
    if (error instanceof AssertionError) return error;
    throw error;
  }
  throw new Error('no assertion failed');
}

async function rejection(promise: Promise<void>): Promise<unknown> {
  return promise.then(() => 'resolved', (error: unknown) => error);
}

/** An object with a getter that counts its calls. */
function counted() {
  const calls = { count: 0 };
  const value = {
    plain: 1,
    get secret() {
      calls.count++;
      return 2;
    },
  };
  return { calls, value };
}

const throwingProxy = () =>
  new Proxy({}, {
    get() { throw new Error('trap'); },
    ownKeys() { throw new Error('trap'); },
    getOwnPropertyDescriptor() { throw new Error('trap'); },
    getPrototypeOf() { throw new Error('trap'); },
  });

function nested(depth: number): unknown {
  let value: unknown = 0;
  for (let i = 0; i < depth; i++) value = { next: value };
  return value;
}

describe('toBe', () => {
  test('Object.is: NaN equals NaN, -0 is not 0, objects by identity', () => {
    check(NaN).toBe(NaN);
    check(1).toBe(1);
    check(0).not.toBe(-0);
    check({}).not.toBe({});
    const error = failure(() => check(2).toBe(3));
    expect(error).toMatchObject({ expected: '3', actual: '2' });
    expect(error.message).toContain('toBe');
  });

  test('.not fails with "not" in expected', () => {
    expect(failure(() => check('a').not.toBe('a'))).toMatchObject({ expected: 'not "a"', actual: '"a"' });
  });
});

describe('toEqual', () => {
  test('primitives, arrays and nested plain objects', () => {
    check(NaN).toEqual(NaN);
    check([1, [2, { a: 'x' }]]).toEqual([1, [2, { a: 'x' }]]);
    check({ a: { b: { c: [1] } } }).toEqual({ a: { b: { c: [1] } } });
    check(Object.create(null)).toEqual({});
    // eslint-disable-next-line no-sparse-arrays
    check([1, , 3]).toEqual([1, undefined, 3]);
    check(0).not.toEqual(-0);
    check([1, 2]).not.toEqual([1, 2, 3]);
    check({ a: undefined }).not.toEqual({});
    check([1]).not.toEqual({ 0: 1 });
  });

  test('a difference deep inside fails with expected and actual', () => {
    const error = failure(() => check({ a: { b: { c: [1, 2] } } }).toEqual({ a: { b: { c: [1, 3] } } }));
    expect(error).toMatchObject({ expected: '{ a: { b: { c: [1, 3] } } }', actual: '{ a: { b: { c: [1, 2] } } }' });
    check({ a: { b: { c: { d: 1 } } } }).not.toEqual({ a: { b: { c: { d: 2 } } } });
  });

  test('class instances need the same prototype', () => {
    class Point {
      constructor(public x: number) {}
    }
    check(new Point(1)).toEqual(new Point(1));
    check(new Point(1)).not.toEqual(new Point(2));
    check(new Point(1)).not.toEqual({ x: 1 });
  });

  test('Map, Set, Date, RegExp, Error', () => {
    check(new Map<number, unknown>([[1, { a: 1 }], [2, 'b']])).toEqual(new Map<number, unknown>([[2, 'b'], [1, { a: 1 }]]));
    check(new Map([[{ k: 1 }, 'v']])).toEqual(new Map([[{ k: 1 }, 'v']]));
    check(new Map([[1, 'a']])).not.toEqual(new Map([[1, 'b']]));
    check(new Set([1, { a: [2] }])).toEqual(new Set([{ a: [2] }, 1]));
    check(new Set([1, 2])).not.toEqual(new Set([1, 3]));
    check(new Set([{ a: 1 }, { a: 1 }])).not.toEqual(new Set([{ a: 1 }, { a: 2 }]));
    check(new Set([1])).not.toEqual(new Map([[1, 1]]));
    check(new Date(5)).toEqual(new Date(5));
    check(new Date(5)).not.toEqual(new Date(6));
    check(new Date(NaN)).toEqual(new Date(NaN));
    check(/a+/gi).toEqual(/a+/gi);
    check(/a+/g).not.toEqual(/a+/i);
    check(new Error('a')).toEqual(new Error('a'));
    check(new Error('a')).not.toEqual(new Error('b'));
  });

  test('cycles on both sides', () => {
    type Node = { name: string; self?: Node };
    const a: Node = { name: 'x' };
    a.self = a;
    const b: Node = { name: 'x' };
    b.self = b;
    check(a).toEqual(b);
    const c: Node = { name: 'y' };
    c.self = c;
    check(a).not.toEqual(c);
    const list: unknown[] = [1];
    list.push(list);
    const other: unknown[] = [1];
    other.push(other);
    check(list).toEqual(other);
  });

  test('getters are never called: accessors are equal only if they are the same functions', () => {
    const one = counted();
    const two = counted();
    check(one.value).not.toEqual(two.value);
    check(one.value).toEqual(one.value);
    const get = () => 1;
    check(Object.defineProperty({}, 'x', { get, enumerable: true })).toEqual(Object.defineProperty({}, 'x', { get, enumerable: true }));
    expect(one.calls.count + two.calls.count).toBe(0);
  });

  test('too deep or too large fails clearly and does not hang', () => {
    const deep = failure(() => check(nested(EQUAL_LIMITS.depth + 5)).toEqual(nested(EQUAL_LIMITS.depth + 5)));
    expect(deep.message).toContain('too large or too deep');
    const wide = () => Array.from({ length: EQUAL_LIMITS.steps + 1 }, () => ({}));
    expect(failure(() => check(wide()).toEqual(wide())).message).toContain('too large or too deep');
    // Large but within the budget.
    check(nested(50)).toEqual(nested(50));
    check(Array.from({ length: 100_000 }, (_, i) => i)).toEqual(Array.from({ length: 100_000 }, (_, i) => i));
  });

  test('a Set of objects that differ fails within the budget', () => {
    const items = (n: number) => new Set(Array.from({ length: 300 }, (_, i) => ({ i: i + n })));
    const error = failure(() => check(items(0)).toEqual(items(1)));
    expect(error.message).toMatch(/not equal|too large/);
  });
});

describe('toBeCloseTo', () => {
  test('two digits by default', () => {
    check(0.1 + 0.2).toBeCloseTo(0.3);
    check(1.005).toBeCloseTo(1, 1);
    check(1.01).not.toBeCloseTo(1);
    check(Infinity).toBeCloseTo(Infinity);
    check('0.3').not.toBeCloseTo(0.3);
    expect(failure(() => check(1.5).toBeCloseTo(1))).toMatchObject({ expected: '1', actual: '1.5' });
  });
});

describe('toThrow', () => {
  const boom = () => {
    throw new TypeError('boom here');
  };
  test('any error, message part, RegExp, class', () => {
    check(boom).toThrow();
    check(boom).toThrow('boom');
    check(boom).toThrow(/^boom/);
    check(boom).toThrow(TypeError);
    check(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- user code can throw anything
      throw 'plain text';
    }).toThrow('plain');
    check(() => 1).not.toThrow();
    check(boom).not.toThrow('other');
    check(boom).not.toThrow(RangeError);
  });

  test('failures say what was expected and what happened', () => {
    expect(failure(() => check(() => 1).toThrow('x'))).toMatchObject({
      message: 'toThrow: the function did not throw',
      expected: 'an error with a message containing "x"',
      actual: 'no error',
    });
    expect(failure(() => check(boom).toThrow(RangeError))).toMatchObject({
      expected: 'an instance of [Function RangeError]',
      actual: 'TypeError: boom here',
    });
    expect(failure(() => check(boom).not.toThrow())).toMatchObject({ message: 'not.toThrow: the function threw', actual: 'TypeError: boom here' });
  });

  test('the value must be a function', () => {
    expect(() => check(1).toThrow()).toThrow(TypeError);
  });

  test('the message of the error is read without getters', () => {
    const calls = { count: 0 };
    const error = Object.defineProperty({}, 'message', {
      get() {
        calls.count++;
        return 'x';
      },
    });
    check(() => {
      // eslint-disable-next-line @typescript-eslint/only-throw-error -- an error-like object from user code
      throw error;
    }).not.toThrow('x');
    expect(calls.count).toBe(0);
  });
});

describe('resolves and rejects', () => {
  test('pass', async () => {
    await check(Promise.resolve({ a: 1 })).resolves.toEqual({ a: 1 });
    await check(Promise.resolve(1)).resolves.not.toBe(2);
    await check(Promise.reject(new RangeError('bad input'))).rejects.toThrow('bad');
    await check(Promise.reject(new RangeError('bad input'))).rejects.toThrow(RangeError);
    await check(Promise.reject(new RangeError('x'))).rejects.not.toThrow(TypeError);
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- user code can reject with anything
    await check(Promise.reject(5)).rejects.toBe(5);
  });

  test('fail with an AssertionError', async () => {
    const resolved = await rejection(check(Promise.resolve(1)).rejects.toThrow());
    expect(resolved).toBeInstanceOf(AssertionError);
    expect(resolved).toMatchObject({ expected: 'a rejected promise', actual: '1' });
    const rejected = await rejection(check(Promise.reject(new Error('no'))).resolves.toBe(1));
    expect(rejected).toMatchObject({ expected: 'a resolved promise', actual: 'Error: no' });
    const wrong = await rejection(check(Promise.resolve(2)).resolves.toBe(1));
    expect(wrong).toMatchObject({ expected: '1', actual: '2' });
  });

  test('createExpect passes every async assertion to track; a forgotten failure is not an unhandled rejection', async () => {
    const tracked: Promise<void>[] = [];
    const tracking = createExpect({ track: (promise) => tracked.push(promise) });
    // Not awaited on purpose: this is what the harness has to catch.
    void tracking(Promise.resolve(2)).resolves.toBe(1);
    void tracking(Promise.resolve(1)).resolves.not.toBe(1);
    void tracking(Promise.resolve(1)).not.rejects.toThrow();
    void tracking(Promise.reject(new Error('x'))).rejects.toThrow('x');
    tracking(1).toBe(1);
    expect(tracked).toHaveLength(4);
    // A macrotask later: Vitest fails the run on an unhandled rejection.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const outcomes = await Promise.all(tracked.map(rejection));
    expect(outcomes[0]).toMatchObject({ expected: '1', actual: '2' });
    expect(outcomes[1]).toMatchObject({ expected: 'not 1', actual: '1' });
    expect(outcomes[2]).toMatchObject({ expected: 'a rejected promise', actual: '1' });
    expect(outcomes[3]).toBe('resolved');
    expect(outcomes.slice(0, 3).every((outcome) => outcome instanceof AssertionError)).toBe(true);
  });
});

describe('format', () => {
  test('primitives', () => {
    expect(format('a"\n')).toBe('"a\\"\\n"');
    expect(format(-0)).toBe('-0');
    expect(format(NaN)).toBe('NaN');
    expect(format(10n)).toBe('10n');
    expect(format(Symbol('s'))).toBe('Symbol(s)');
    expect(format(undefined)).toBe('undefined');
    expect(format(null)).toBe('null');
    expect(format(true)).toBe('true');
    expect(format(function named() {})).toBe('[Function named]');
  });

  test('objects and collections', () => {
    class Point {
      constructor(public x: number) {}
    }
    expect(format({ a: 1, 'b-c': [1, 'x'] })).toBe('{ a: 1, "b-c": [1, "x"] }');
    expect(format({})).toBe('{}');
    expect(format(new Point(1))).toBe('Point { x: 1 }');
    expect(format(new Map([['k', 1]]))).toBe('Map(1) { "k" => 1 }');
    expect(format(new Set([1]))).toBe('Set(1) { 1 }');
    expect(format(new Date(0))).toBe('1970-01-01T00:00:00.000Z');
    expect(format(new Date(NaN))).toBe('Invalid Date');
    expect(format(/a\/b/gi)).toBe('/a\\/b/gi');
    expect(format(new RangeError('r'))).toBe('RangeError: r');
  });

  test('a class name comes only from data properties', () => {
    const proto = Object.defineProperty({}, 'constructor', {
      get() {
        throw new Error('getter called');
      },
    });
    expect(format(Object.create(proto))).toBe('Object {}');
  });

  test('getters, toJSON, toString and Symbol.toPrimitive are not called', () => {
    const { calls, value } = counted();
    const tricky = {
      ...{ toJSON: () => 'json', toString: () => 'text', [Symbol.toPrimitive]: () => 'prim' },
      inner: value,
    };
    expect(format(value)).toBe('{ plain: 1, secret: [Getter] }');
    expect(format(tricky)).toBe('{ toJSON: [Function toJSON], toString: [Function toString], inner: { plain: 1, secret: [Getter] } }');
    expect(calls.count).toBe(0);
  });

  test('a throwing Proxy is <unprintable>', () => {
    expect(format(throwingProxy())).toBe('<unprintable>');
    expect(format({ a: throwingProxy() })).toBe('{ a: <unprintable> }');
  });

  test('cycles, depth and size', () => {
    const cycle: Record<string, unknown> = { a: 1 };
    cycle.self = cycle;
    expect(format(cycle)).toBe('{ a: 1, self: [Circular] }');
    expect(format(nested(6))).toBe('{ next: { next: { next: { next: [Object] } } } }');
    expect(format(Array.from({ length: 30 }, (_, i) => i))).toBe(`[${Array.from({ length: 20 }, (_, i) => i).join(', ')}, …]`);
    const huge = format(Array.from({ length: 20 }, () => 'x'.repeat(5000)));
    expect(huge).toHaveLength(1000);
    expect(huge.endsWith('…')).toBe(true);
    const wide = format(Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => 'abc'))));
    expect(wide.length).toBeLessThanOrEqual(1000);
  });

  test('a shared value that is not a cycle is shown twice', () => {
    const shared = { x: 1 };
    expect(format([shared, shared])).toBe('[{ x: 1 }, { x: 1 }]');
  });
});
