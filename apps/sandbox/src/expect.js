// Assertions of the `js-function@1` profile: `expect(value).toBe(...)` and a few more. Not a Vitest clone.
// One ES module with no imports. Vitest imports this file as is. bootstrap.ts sends it to the worker as
// raw text (`?raw`), and the harness imports it from a blob: URL before any test or user code runs.
//
// Values come from user code. Nothing here reads a property through `value.key`: only own data
// descriptors are read, so user getters, toJSON, toString and Symbol.toPrimitive never run.
// A Proxy can still run code on reflection; `format` shows it as <unprintable> if that throws.
// Builtins are taken now, before user code can patch them. Best effort: the result is client_reported.

const { is, keys: ownKeys, getOwnPropertyDescriptor: describeOwn, getPrototypeOf, freeze } = Object;
const { isArray } = Array;
const { abs } = Math;
const toText = String;
const quote = JSON.stringify;
const call = Function.prototype.call.bind(Function.prototype.call);
const isPrototypeOf = Object.prototype.isPrototypeOf;
const getTime = Date.prototype.getTime;
const toISOString = Date.prototype.toISOString;
const getter = (proto, key) => describeOwn(proto, key)?.get;
const mapSize = getter(Map.prototype, 'size');
const setSize = getter(Set.prototype, 'size');
const mapHas = Map.prototype.has;
const mapGet = Map.prototype.get;
const setHas = Set.prototype.has;
const mapEntries = Map.prototype.entries;
const setValues = Set.prototype.values;
const mapNext = getPrototypeOf(new Map().entries()).next;
const setNext = getPrototypeOf(new Set().values()).next;
const regexSource = getter(RegExp.prototype, 'source');
const regexTest = RegExp.prototype.test;
const FLAGS = [
  ['d', 'hasIndices'],
  ['g', 'global'],
  ['i', 'ignoreCase'],
  ['m', 'multiline'],
  ['s', 'dotAll'],
  ['u', 'unicode'],
  ['v', 'unicodeSets'],
  ['y', 'sticky'],
]
  .map(([flag, key]) => [flag, getter(RegExp.prototype, key)])
  .filter(([, get]) => get);
const PromiseType = Promise;
const then = Promise.prototype.then;
const ignore = () => {};
const ErrorProto = Error.prototype;
const ObjectProto = Object.prototype;

const MAX_DEPTH = 4;
const MAX_ITEMS = 20;
const MAX_OUTPUT = 1000;
/** Budget of toEqual: nested levels and compared pairs. Over it the assertion fails, it never hangs. */
export const EQUAL_LIMITS = freeze({ depth: 100, steps: 10_000 });

/** An assertion failed. `expected` and `actual` are already formatted text. */
export class AssertionError extends Error {
  constructor(message, expected, actual) {
    super(message);
    this.name = 'AssertionError';
    this.expected = expected;
    this.actual = actual;
  }
}

const isObject = (value) => value !== null && (typeof value === 'object' || typeof value === 'function');
/** True when `fn.call(value)` works: the brand checks of Date, Map, Set and RegExp. */
function brand(fn, value) {
  try {
    call(fn, value);
    return true;
  } catch {
    return false;
  }
}
const isDate = (value) => brand(getTime, value);
const isMap = (value) => brand(mapSize, value);
const isSet = (value) => brand(setSize, value);
const isRegExp = (value) => value !== RegExp.prototype && brand(regexSource, value);
const isError = (value) => call(isPrototypeOf, ErrorProto, value);
const regexText = (value) => `/${call(regexSource, value)}/${FLAGS.filter(([, get]) => call(get, value)).map(([flag]) => flag).join('')}`;

/** A data property of `value` or its prototypes, without running getters. Undefined for accessors. */
function dataProperty(value, key) {
  for (let object = value, depth = 0; isObject(object) && depth < 100; object = getPrototypeOf(object), depth++) {
    const descriptor = describeOwn(object, key);
    if (descriptor) return 'value' in descriptor ? descriptor.value : undefined;
  }
  return undefined;
}

/** Entries of a Map or values of a Set through the original iterators. */
function* iterate(value, entries, next) {
  const iterator = call(entries, value);
  for (let step = call(next, iterator); !step.done; step = call(next, iterator)) yield step.value;
}

// ---------------------------------------------------------------- format

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** Safe text of any value for expected/actual. Never throws, at most 1000 characters. */
export function format(value) {
  const state = { left: MAX_OUTPUT, stack: [] };
  let text;
  try {
    text = show(value, 0, state);
  } catch {
    text = '<unprintable>';
  }
  return text.length > MAX_OUTPUT ? `${text.slice(0, MAX_OUTPUT - 1)}…` : text;
}

function show(value, depth, state) {
  try {
    const text = showUnsafe(value, depth, state);
    // Containers count only their brackets: their items are counted on their own.
    state.left -= isObject(value) ? 2 : text.length;
    return text;
  } catch {
    return '<unprintable>';
  }
}

function showUnsafe(value, depth, state) {
  switch (typeof value) {
    case 'string':
      return quote(value.length > MAX_OUTPUT ? value.slice(0, MAX_OUTPUT) : value);
    case 'number':
      return is(value, -0) ? '-0' : toText(value);
    case 'bigint':
      return `${toText(value)}n`;
    case 'symbol':
      return toText(value);
    case 'undefined':
    case 'boolean':
      return toText(value);
    case 'function': {
      const name = dataProperty(value, 'name');
      return typeof name === 'string' && name ? `[Function ${name}]` : '[Function]';
    }
  }
  if (value === null) return 'null';
  if (state.stack.includes(value)) return '[Circular]';
  if (isDate(value)) {
    try {
      return call(toISOString, value);
    } catch {
      return 'Invalid Date';
    }
  }
  if (isRegExp(value)) return regexText(value);
  if (isError(value)) {
    const name = dataProperty(value, 'name');
    const message = dataProperty(value, 'message');
    const head = typeof name === 'string' && name ? name : 'Error';
    return typeof message === 'string' && message ? `${head}: ${message}` : head;
  }
  const array = isArray(value);
  const map = !array && isMap(value);
  const set = !array && !map && isSet(value);
  const size = map ? call(mapSize, value) : set ? call(setSize, value) : 0;
  const label = array ? '' : map ? `Map(${size}) ` : set ? `Set(${size}) ` : prefix(value);
  if (depth >= MAX_DEPTH) return array ? '[Array]' : `[${label.trim() || 'Object'}]`;

  state.stack.push(value);
  const parts = [];
  const add = (render) => {
    if (parts.length >= MAX_ITEMS || state.left <= 0) return false;
    parts.push(render());
    return true;
  };
  let more = false;
  if (array) {
    const length = describeOwn(value, 'length').value;
    for (let i = 0; i < length && !more; i++) more = !add(() => showProperty(value, `${i}`, depth, state));
  } else if (map) {
    for (const [key, item] of iterate(value, mapEntries, mapNext)) {
      if ((more = !add(() => `${show(key, depth + 1, state)} => ${show(item, depth + 1, state)}`))) break;
    }
  } else if (set) {
    for (const item of iterate(value, setValues, setNext)) if ((more = !add(() => show(item, depth + 1, state)))) break;
  } else {
    for (const key of ownKeys(value)) {
      const name = IDENTIFIER.test(key) ? key : quote(key);
      if ((more = !add(() => `${name}: ${showProperty(value, key, depth, state)}`))) break;
    }
  }
  state.stack.pop();
  if (more) parts.push('…');
  if (array) return `[${parts.join(', ')}]`;
  return parts.length ? `${label}{ ${parts.join(', ')} }` : `${label}{}`;
}

function showProperty(object, key, depth, state) {
  const descriptor = describeOwn(object, key);
  if (!descriptor) return 'undefined';
  if ('value' in descriptor) return show(descriptor.value, depth + 1, state);
  return descriptor.get ? (descriptor.set ? '[Getter/Setter]' : '[Getter]') : '[Setter]';
}

/** `ClassName ` for class instances, '' for plain objects. The name only from data properties. */
function prefix(value) {
  const proto = getPrototypeOf(value);
  if (proto === null || proto === ObjectProto) return '';
  const constructor = describeOwn(proto, 'constructor');
  const name = constructor && 'value' in constructor ? dataProperty(constructor.value, 'name') : undefined;
  return `${typeof name === 'string' && name ? name : 'Object'} `;
}

// ---------------------------------------------------------------- toEqual

class TooLarge extends Error {}

/** Deep structural equality. Throws TooLarge over the budget. */
function equals(a, b) {
  return equal(a, b, 0, { steps: 0, pairs: [] });
}

function equal(a, b, depth, state) {
  if (is(a, b)) return true;
  if (!isObject(a) || !isObject(b) || typeof a === 'function' || typeof b === 'function') return false;
  if (depth > EQUAL_LIMITS.depth || ++state.steps > EQUAL_LIMITS.steps) throw new TooLarge();
  // A pair already being compared higher up is assumed equal: this is how cycles end.
  if (state.pairs.some(([x, y]) => x === a && y === b)) return true;
  const protoA = getPrototypeOf(a);
  const protoB = getPrototypeOf(b);
  const plain = (proto) => proto === null || proto === ObjectProto;
  if (protoA !== protoB && !(plain(protoA) && plain(protoB))) return false;
  state.pairs.push([a, b]);
  try {
    return equalObjects(a, b, depth + 1, state);
  } finally {
    state.pairs.pop();
  }
}

function equalObjects(a, b, depth, state) {
  if (isDate(a) || isDate(b)) return isDate(a) && isDate(b) && is(call(getTime, a), call(getTime, b));
  if (isRegExp(a) || isRegExp(b)) return isRegExp(a) && isRegExp(b) && regexText(a) === regexText(b);
  if (isMap(a) || isMap(b)) return isMap(a) && isMap(b) && equalCollections(a, b, depth, state, true);
  if (isSet(a) || isSet(b)) return isSet(a) && isSet(b) && equalCollections(a, b, depth, state, false);
  if (isArray(a) || isArray(b)) {
    if (!isArray(a) || !isArray(b)) return false;
    const length = describeOwn(a, 'length').value;
    if (length !== describeOwn(b, 'length').value) return false;
    for (let i = 0; i < length; i++) if (!equalProperty(a, b, `${i}`, depth, state)) return false;
    return true;
  }
  if (isError(a) && !equalProperty(a, b, 'message', depth, state)) return false;
  const keysA = ownKeys(a);
  const keysB = ownKeys(b);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    const descriptor = describeOwn(b, key);
    if (!descriptor?.enumerable || !equalProperty(a, b, key, depth, state)) return false;
  }
  return true;
}

/** A missing property and a hole count as undefined. Accessors are equal only if they are the same functions. */
function equalProperty(a, b, key, depth, state) {
  const x = describeOwn(a, key) ?? { value: undefined };
  const y = describeOwn(b, key) ?? { value: undefined };
  if ('value' in x && 'value' in y) return equal(x.value, y.value, depth, state);
  return !('value' in x) && !('value' in y) && x.get === y.get && x.set === y.set;
}

/** Map entries or Set items in any order. Items equal by identity match first, then by deep equality. */
function equalCollections(a, b, depth, state, map) {
  const size = map ? mapSize : setSize;
  if (call(size, a) !== call(size, b)) return false;
  const list = (value) => (map ? [...iterate(value, mapEntries, mapNext)] : [...iterate(value, setValues, setNext)].map((item) => [item]));
  const rest = [];
  for (const [key, item] of list(a)) {
    if (map ? call(mapHas, b, key) : call(setHas, b, key)) {
      if (map && !equal(item, call(mapGet, b, key), depth, state)) return false;
    } else rest.push([key, item]);
  }
  const unused = list(b).filter(([key]) => !(map ? call(mapHas, a, key) : call(setHas, a, key)));
  for (const [key, item] of rest) {
    // A primitive not found by identity has no deep match.
    if (!isObject(key)) return false;
    const index = unused.findIndex(([otherKey, other]) => equal(key, otherKey, depth, state) && (!map || equal(item, other, depth, state)));
    if (index < 0) return false;
    unused.splice(index, 1);
  }
  return true;
}

// ---------------------------------------------------------------- expect

/** Fails unless `pass` (or not `pass` after `.not`). `messages` is [failed, failed after .not]. */
function check(pass, negate, messages, expected, actual) {
  if (pass !== negate) return;
  throw new AssertionError(negate ? `not.${messages[1]}` : messages[0], negate ? `not ${expected}` : expected, actual);
}

/** Message of a thrown value: the string itself or the data property `message`. */
function thrownMessage(thrown) {
  if (typeof thrown === 'string') return thrown;
  const message = isObject(thrown) ? dataProperty(thrown, 'message') : undefined;
  return typeof message === 'string' ? message : undefined;
}

function matches(thrown, expected) {
  if (expected === undefined) return true;
  if (typeof expected === 'function') return thrown instanceof expected;
  const message = thrownMessage(thrown);
  if (typeof message !== 'string') return false;
  if (isRegExp(expected)) return call(regexTest, expected, message);
  return message.includes(toText(expected));
}

function describeExpected(expected) {
  if (expected === undefined) return 'an error';
  if (typeof expected === 'function') return `an instance of ${format(expected)}`;
  if (isRegExp(expected)) return `an error with a message matching ${format(expected)}`;
  return `an error with a message containing ${format(toText(expected))}`;
}

/** The matchers for `actual`. `thrown` holds the reason of `.rejects`: toThrow checks it instead of calling. */
function matchers(actual, negate, thrown) {
  return freeze({
    toBe(expected) {
      const messages = ['toBe: the values are not the same (Object.is)', 'toBe: the values are the same (Object.is)'];
      check(is(actual, expected), negate, messages, format(expected), format(actual));
    },
    toEqual(expected) {
      let pass;
      try {
        pass = equals(actual, expected);
      } catch (error) {
        if (!(error instanceof TooLarge)) throw error;
        throw new AssertionError('toEqual: the values are too large or too deep to compare', format(expected), format(actual));
      }
      check(pass, negate, ['toEqual: the values are not equal', 'toEqual: the values are equal'], format(expected), format(actual));
    },
    toBeCloseTo(expected, digits = 2) {
      const pass =
        typeof actual === 'number' &&
        typeof expected === 'number' &&
        (actual === expected || abs(expected - actual) < 10 ** -digits / 2);
      const messages = [`toBeCloseTo: the numbers differ in ${digits} digits after the point`, 'toBeCloseTo: the numbers are close'];
      check(pass, negate, messages, format(expected), format(actual));
    },
    toThrow(expected) {
      let threw = false;
      let error;
      if (thrown) [threw, error] = [true, thrown.reason];
      else {
        if (typeof actual !== 'function') throw new TypeError('toThrow: the value must be a function');
        try {
          actual();
        } catch (caught) {
          [threw, error] = [true, caught];
        }
      }
      const wanted = describeExpected(expected);
      if (!threw) return check(false, negate, ['toThrow: the function did not throw', ''], wanted, 'no error');
      check(matches(error, expected), negate, ['toThrow: the thrown error does not match', 'toThrow: the function threw'], wanted, format(error));
    },
  });
}

/**
 * `.resolves` and `.rejects`: the same matchers, after the promise settles. Each returns a Promise.
 * With `track`, that Promise gets a handler at once (a forgotten one is never an unhandled rejection)
 * and goes to `track`, so the harness can wait for it after the test.
 */
function settled(value, rejects, negate, track) {
  const wrap = (name) => (...args) => {
    const promise = call(
      then,
      PromiseType.resolve(value),
      (result) => {
        if (rejects) throw new AssertionError('rejects: the promise resolved', 'a rejected promise', format(result));
        return matchers(result, negate)[name](...args);
      },
      (reason) => {
        if (!rejects) throw new AssertionError('resolves: the promise rejected', 'a resolved promise', format(reason));
        return matchers(reason, negate, { reason })[name](...args);
      },
    );
    if (track) {
      call(then, promise, undefined, ignore);
      track(promise);
    }
    return promise;
  };
  const out = { toBe: wrap('toBe'), toEqual: wrap('toEqual'), toBeCloseTo: wrap('toBeCloseTo'), toThrow: wrap('toThrow') };
  if (!negate) out.not = settled(value, rejects, true, track);
  return freeze(out);
}

/** `expect` whose async assertions are passed to `track(promise)`. The harness uses this one. */
export function createExpect({ track } = {}) {
  const chain = (value, negate) => ({
    ...matchers(value, negate),
    resolves: settled(value, false, negate, track),
    rejects: settled(value, true, negate, track),
  });
  return (value) => freeze({ ...chain(value, false), not: freeze(chain(value, true)) });
}

/** `expect` without tracking, for the unit tests. */
export const expect = createExpect();
