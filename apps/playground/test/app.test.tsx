// @vitest-environment jsdom
import { createRunnerRegistry } from '@challenge-engine/core';
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createDemoRunner, demoLimits, demoProfile } from '../src/demo-runner';
import { TextEditor } from '../src/editor';
import { Playground } from '../src/playground';
import { problems } from '../src/problems';
import { Divider } from '../src/split';
import { Tabs } from '../src/tabs';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;

const tick = (fn: () => void) =>
  act(async () => {
    fn();
    await Promise.resolve();
  });

const get = (selector: string) => host.querySelector<HTMLElement>(selector)!;
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((item) => item.textContent === name)!;
const press = (target: HTMLElement, key: string, init: KeyboardEventInit = {}) =>
  tick(() => target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...init })));

/** Sets a value the way React notices. */
const type = (target: HTMLElement, value: string) =>
  tick(() => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target) as object, 'value')!.set!.call(target, value);
    target.dispatchEvent(new Event(target.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });

const registry = createRunnerRegistry([
  { profile: demoProfile, limits: demoLimits, createRunner: createDemoRunner },
]);

const renderApp = () => tick(() => root.render(<Playground registry={registry} Editor={TextEditor} />));

const code = () => (get('.text-editor') as HTMLTextAreaElement).value;
const scenario = () => (get('.demo-bar select') as HTMLSelectElement).value;
const choose = (index: number) => type(get('.switcher select'), problems[index]!.id);
const status = () => get('[role=status]').textContent;
const finish = () => act(() => vi.advanceTimersByTimeAsync(demoLimits.totalMs));

const render = (ui: ReactNode) => tick(() => root.render(ui));

beforeEach(() => {
  // jsdom has no matchMedia.
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await tick(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('problem data is consistent', () => {
  for (const key of ['id', 'title'] as const) {
    expect(new Set(problems.map((item) => item[key])).size).toBe(problems.length);
  }
  for (const { challenge, tests, starterCode, examples, hints, comments } of problems) {
    expect(tests.map((item) => item.id)).toEqual(['t1', 't2', 't3']);
    expect(challenge.tests.requiredTestIds).toEqual(['t1', 't2', 't3']);
    // The demo runner always says "expected 1" for the last test.
    expect(tests[2]!.expected).toBe('1');
    expect(starterCode).not.toContain('demo:');
    expect([examples.length, hints.length, comments.length]).toEqual([2, 3, 3]);
  }
});

test('the scenario leaves the code alone, resetting the code keeps the scenario', async () => {
  await renderApp();
  await type(get('.text-editor'), 'my code');
  await type(get('.demo-bar select'), 'timeout');
  expect([code(), scenario()]).toEqual(['my code', 'timeout']);

  await tick(() => button('Сбросить код').click());
  expect([code(), scenario()]).toEqual([problems[0]!.starterCode, 'timeout']);
});

test('every problem keeps its own draft and scenario, an old result disappears', async () => {
  vi.useFakeTimers();
  await renderApp();
  await type(get('.text-editor'), 'js draft');
  await type(get('.demo-bar select'), 'wrong_answer');
  await tick(() => button('Запустить').click());
  await finish();
  expect(status()).toContain('Неверный ответ');

  // Both problems edit `solution.js`: the drafts still stay apart.
  await choose(1);
  expect([code(), scenario()]).toEqual([problems[1]!.starterCode, 'accepted']);
  expect(document.title).toBe('Функция once — Challenge Engine');
  expect(status()).toBe('Готово к запуску');
  expect(get('.test-results')).toBeNull();
  expect(get('.tests [aria-selected=true]').textContent).toBe('Тесты');
  await type(get('.text-editor'), 'ts draft');

  await choose(0);
  expect([code(), scenario()]).toEqual(['js draft', 'wrong_answer']);
  expect(status()).toBe('Готово к запуску');
  await choose(1);
  expect([code(), scenario()]).toEqual(['ts draft', 'accepted']);
});

test('switching during a run shows nothing from the old problem, the new one can run', async () => {
  vi.useFakeTimers();
  await renderApp();
  await type(get('.demo-bar select'), 'wrong_answer');
  await tick(() => button('Запустить').click());
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(button('Отменить').disabled).toBe(false);

  await choose(2);
  expect(status()).toBe('Готово к запуску');
  await finish();
  expect(status()).toBe('Готово к запуску');
  expect(get('.tests').textContent).toContain('Записей нет');

  await tick(() => button('Запустить').click());
  await finish();
  expect(status()).toBe('Решение принято. Прошло тестов: 3 из 3');
});

test.each(problems.map((item, index) => [item.solutionPath, index] as const))(
  'compile error names %s',
  async (path, index) => {
    vi.useFakeTimers();
    await renderApp();
    await choose(index);
    await type(get('.demo-bar select'), 'compile_error');
    await tick(() => button('Запустить').click());
    await finish();
    expect(get('.diagnostics').textContent).toContain(`${path}:2`);
  },
);

test('Ctrl+Enter runs, shows the result; a marker in the code does not change the answer', async () => {
  vi.useFakeTimers();
  await renderApp();
  await type(get('.text-editor'), '// demo: accepted');
  await type(get('.demo-bar select'), 'wrong_answer');
  await press(get('.text-editor'), 'Enter', { ctrlKey: true });
  expect(button('Результат').getAttribute('aria-selected')).toBe('true');
  expect(button('Отменить').disabled).toBe(false);
  await act(() => vi.advanceTimersByTimeAsync(demoLimits.totalMs));
  expect(get('[role=status]').textContent).toBe('Неверный ответ. Прошло тестов: 2 из 3');
  expect(get('.test-results').textContent).toContain('Ожидалось: 1Получено: 2');
  expect(button('Отменить').disabled).toBe(true);
});

test('comments are added as text', async () => {
  await renderApp();
  await press(get('#comment'), 'Enter', { ctrlKey: true });
  expect(get('[role=status]').textContent).toBe('Готово к запуску');
  await type(get('#comment'), ' <b>привет</b> ');
  await tick(() => button('Добавить').click());
  expect(get('.comments').lastElementChild!.textContent).toBe('Вы<b>привет</b>');
  expect(get('.comments b')).toBeNull();
});

function Example() {
  const [tab, setTab] = useState('a');
  const tabs = ['a', 'b', 'c'].map((id) => ({ id, title: id, content: id }));
  return <Tabs label="x" tabs={tabs} active={tab} onChange={setTab} />;
}

test('tabs move with arrow keys', async () => {
  await render(<Example />);
  const steps = [['ArrowLeft', 'c'], ['ArrowRight', 'a'], ['ArrowRight', 'b'], ['End', 'c'], ['Home', 'a']] as const;
  for (const [key, id] of steps) {
    await press(get('[role=tab][tabindex="0"]'), key);
    expect(document.activeElement!.textContent).toBe(id);
    expect(get('[aria-selected=true]').textContent).toBe(id);
    expect(get('[role=tabpanel]:not([hidden])').textContent).toBe(id);
  }
});

function Slider() {
  const [value, setValue] = useState(31);
  return <Divider label="x" orientation="vertical" value={value} min={30} max={65} onChange={setValue} />;
}

test('divider moves with arrow keys and stays in range', async () => {
  await render(<Slider />);
  const steps = [['ArrowLeft', '30'], ['ArrowLeft', '30'], ['ArrowUp', '30'], ['ArrowRight', '32'], ['End', '65'], ['ArrowRight', '65']] as const;
  for (const [key, value] of steps) {
    await press(get('[role=separator]'), key);
    expect(get('[role=separator]').getAttribute('aria-valuenow')).toBe(value);
  }
});
