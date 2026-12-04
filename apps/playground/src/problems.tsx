import type { ChallengeDefinition } from '@challenge-engine/core';
import { jsFunctionProfile } from '@challenge-engine/runner-js';
import type { ReactNode } from 'react';
import { demoProfile, scenarios, type Scenario } from './demo-runner';
import { jsProblems } from './js-problems';
import { sandboxUrl } from './sandbox';

/** Hidden file with the demo answer. It goes first, so its marker always wins. */
export const scenarioPath = 'demo.txt';

export const scenarioText = (scenario: Scenario) => `demo: ${scenario}`;

export const scenarioIds = Object.keys(scenarios) as Scenario[];

export interface Comment {
  readonly author: string;
  readonly text: string;
}

export interface ProblemContent {
  readonly id: string;
  /** The JS runner always wants `solution.js`, so several problems share it. */
  readonly solutionPath: string;
  readonly starterCode: string;
  readonly language: string;
  readonly title: string;
  readonly difficulty: string;
  readonly tags: readonly string[];
  readonly description: ReactNode;
  readonly examples: readonly { readonly code: string; readonly note: string }[];
  readonly limits: readonly ReactNode[];
  readonly hints: readonly string[];
  readonly comments: readonly Comment[];
  readonly tests: readonly {
    readonly id: string;
    readonly title: string;
    readonly input: string;
    readonly expected: string;
  }[];
  /** Real tests (ADR-009) for the `js-function@1` runner. Used only when a sandbox is configured. */
  readonly testFile?: string;
}

export interface Problem extends ProblemContent {
  readonly challenge: ChallengeDefinition;
}

const contents: readonly ProblemContent[] = [
  ...jsProblems,
  {
    id: 'example_ts_group_by_001',
    solutionPath: 'solution.ts',
    starterCode: `export function groupBy(
  items: readonly unknown[],
  getKey: (item: unknown) => string,
): Record<string, unknown[]> {
  // Исправьте типы и напишите решение
  return {};
}
`,
    language: 'TypeScript',
    title: 'Функция groupBy',
    difficulty: 'Средняя',
    tags: ['Дженерики', 'Массивы'],
    description: (
      <>
        <p>
          Напишите функцию <code>groupBy(items, getKey)</code>. Она раскладывает элементы массива{' '}
          <code>items</code> по группам и возвращает объект.
        </p>
        <p>
          Имя группы для каждого элемента даёт <code>getKey</code>. Элементы внутри группы идут в том же порядке,
          что и в массиве.
        </p>
        <p>
          Главное здесь типы. Сейчас в коде стоит <code>unknown</code>. Сделайте так, чтобы TypeScript знал тип
          элементов и имена групп. Группы может не быть, поэтому чтение группы должно давать массив или{' '}
          <code>undefined</code>.
        </p>
      </>
    ),
    examples: [
      {
        code: "const groups = groupBy([1, 2, 3], (n) =>\n  n % 2 === 0 ? 'even' : 'odd',\n);\n\n// { odd: [1, 3], even: [2] }",
        note: 'Тип groups.even здесь number[] | undefined.',
      },
      {
        code: "const words = groupBy(['кот', 'дом', 'киви'], (word) =>\n  word.length > 3 ? 'long' : 'short',\n);\n\nwords.short;  // ['кот', 'дом']\nwords.medium; // ошибка типов",
        note: 'Группы medium не бывает, и TypeScript сообщает об этом.',
      },
    ],
    limits: [
      <>
        <code>getKey</code> всегда возвращает строку.
      </>,
      <>
        Имена групп не совпадают с встроенными свойствами объекта, например <code>constructor</code>.
      </>,
      <>
        Массив <code>items</code> менять нельзя. Не используйте <code>any</code>.
      </>,
    ],
    hints: [
      'Нужны два параметра типа: T для элемента и K для имени группы. Условие K extends string сохранит точные имена групп.',
      'Тип Record<K, T[]> обещает, что есть все группы. Partial<Record<K, T[]>> честно говорит, что какой-то группы может не быть.',
      'Если группы ещё нет, создайте пустой массив. В переменной const group: T[] = groups[key] ?? [] лежит нужный массив: добавьте в него элемент и запишите обратно в groups[key].',
    ],
    comments: [
      { author: 'синий_кит', text: 'Без Partial код работает, но типы врут: пустая группа считается массивом.' },
      { author: 'quiet_river', text: 'Сначала взял string вместо K. Опечатки в именах групп сразу перестали находиться.' },
      { author: 'утренний_чай', text: 'Помогло навести курсор на результат и посмотреть, какой тип вывелся.' },
    ],
    tests: [
      {
        id: 't1',
        title: 'Раскладывает элементы по группам',
        input: "groupBy([1, 2, 3], (n) => (n % 2 === 0 ? 'even' : 'odd'));",
        expected: '{ odd: [1, 3], even: [2] }',
      },
      {
        id: 't2',
        title: 'Сохраняет порядок и тип элементов',
        input:
          "const users = [\n  { name: 'Аня', role: 'admin' },\n  { name: 'Лев', role: 'guest' },\n  { name: 'Олег', role: 'admin' },\n];\n\ngroupBy(users, (user) => user.role).admin?.map((user) => user.name);",
        expected: "['Аня', 'Олег']",
      },
      {
        id: 't3',
        title: 'Создаёт одну группу для одинаковых имён',
        input: "const groups = groupBy([1, 2, 3], () => 'all');\n\nObject.keys(groups).length;",
        expected: '1',
      },
    ],
  },
  {
    id: 'example_react_counter_001',
    solutionPath: 'solution.tsx',
    starterCode: `interface CounterProps {
  initial: number;
}

export function Counter({ initial }: CounterProps) {
  // Добавьте состояние и две кнопки
  return <p>{initial}</p>;
}
`,
    language: 'React',
    title: 'Компонент Counter',
    difficulty: 'Лёгкая',
    tags: ['Состояние', 'События'],
    description: (
      <>
        <p>
          Напишите компонент <code>Counter</code>. Он показывает число и две кнопки: «Прибавить» и «Сбросить».
        </p>
        <p>
          Сначала видно число из <code>initial</code>. Кнопка «Прибавить» увеличивает его на 1. Кнопка «Сбросить»
          возвращает <code>initial</code>.
        </p>
        <figure className="picture">
          <div role="img" aria-label="Число 5, под ним кнопки «Прибавить» и «Сбросить»">
            <span className="picture-value">5</span>
            <span className="picture-button">Прибавить</span>
            <span className="picture-button">Сбросить</span>
          </div>
          <figcaption>Картинка для примера: вид при initial=5. Кнопки на ней не нажимаются.</figcaption>
        </figure>
      </>
    ),
    examples: [
      {
        code: '<Counter initial={0} />\n\n// на экране 0\n// «Прибавить» → 1\n// «Прибавить» → 2',
        note: 'Каждое нажатие прибавляет единицу.',
      },
      {
        code: '<Counter initial={5} />\n\n// на экране 5\n// «Прибавить» → 6\n// «Сбросить»  → 5',
        note: 'Сброс возвращает начальное число, а не ноль.',
      },
    ],
    limits: [
      <>
        <code>initial</code> всегда целое число и не меняется, пока компонент на экране.
      </>,
      <>Число и надписи на кнопках видны как обычный текст.</>,
      <>У каждого счётчика на странице своё число.</>,
    ],
    hints: [
      "Число меняется, и экран должен обновиться. Для этого есть useState: import { useState } from 'react'.",
      'Передайте initial как начальное состояние: useState(initial). React возьмёт это значение только при первом показе компонента.',
      'Нажатие обрабатывает onClick. Прибавляйте через функцию: setValue((current) => current + 1). Для сброса вызовите setValue(initial).',
    ],
    comments: [
      { author: 'бумажный_змей', text: 'Сначала сбрасывал на 0 и не заметил, что начальное число может быть другим.' },
      { author: 'grey_owl', text: 'Написал onClick={add()} вместо onClick={add}: функция сразу вызывалась при показе.' },
      { author: 'тёплый_снег', text: 'Обычная переменная вместо состояния менялась, но число на экране оставалось прежним.' },
    ],
    tests: [
      {
        id: 't1',
        title: 'Показывает начальное число',
        input: '<Counter initial={5} />',
        expected: '5',
      },
      {
        id: 't2',
        title: 'Прибавляет по единице',
        input: '<Counter initial={0} />\n\nНажать «Прибавить» 2 раза',
        expected: '2',
      },
      {
        id: 't3',
        title: 'Сброс возвращает начальное число',
        input: '<Counter initial={1} />\n\nНажать «Прибавить» 3 раза\nНажать «Сбросить»',
        expected: '1',
      },
    ],
  },
];

const requiredTestIds = (content: ProblemContent) => content.tests.map((test) => test.id);

/** Real run in the sandbox: only the solution, the tests come from the problem. */
const realChallenge = (content: ProblemContent, testFile: string): ChallengeDefinition => ({
  id: content.id,
  revision: 1,
  profile: jsFunctionProfile,
  starterFiles: [{ path: content.solutionPath, content: content.starterCode }],
  editablePaths: [content.solutionPath],
  tests: {
    id: `${content.id}-tests`,
    files: [{ path: 'tests/solution.test.js', content: testFile }],
    requiredTestIds: requiredTestIds(content),
  },
});

const demoChallenge = (content: ProblemContent): ChallengeDefinition => ({
  id: content.id,
  revision: 1,
  profile: demoProfile,
  starterFiles: [
    { path: scenarioPath, content: scenarioText('accepted') },
    { path: content.solutionPath, content: content.starterCode },
  ],
  editablePaths: [content.solutionPath, scenarioPath],
  tests: { id: 'demo-tests', files: [], requiredTestIds: requiredTestIds(content) },
});

export const problems: readonly Problem[] = contents.map((content) => ({
  ...content,
  challenge: sandboxUrl && content.testFile ? realChallenge(content, content.testFile) : demoChallenge(content),
}));

export const isDemo = (problem: Problem) => problem.challenge.profile.id === demoProfile.id;
