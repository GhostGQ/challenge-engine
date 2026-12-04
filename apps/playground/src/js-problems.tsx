import type { ProblemContent } from './problems';

/**
 * JavaScript problems for the `js-function@1` runner. Each `testFile` is real (ADR-009),
 * its test ids match `tests`. Reference solutions live only in e2e, never in the bundle.
 */
export const jsProblems: readonly ProblemContent[] = [
  {
    id: 'example_js_sum_001',
    solutionPath: 'solution.js',
    starterCode: `export function sum(a, b) {
  // Напишите решение здесь
  return 0;
}
`,
    language: 'JavaScript',
    title: 'Функция sum',
    difficulty: 'Лёгкая',
    tags: ['Числа', 'Функции'],
    description: (
      <>
        <p>
          Напишите функцию <code>sum(a, b)</code>. Она возвращает сумму двух чисел.
        </p>
        <p>Числа бывают отрицательными и дробными.</p>
      </>
    ),
    examples: [
      { code: 'sum(2, 3);  // 5\nsum(-2, 3); // 1', note: 'Знак числа учитывается.' },
      {
        code: 'sum(0.1, 0.2); // 0.30000000000000004',
        note: 'Дробные числа складываются с маленькой погрешностью. Тесты её допускают.',
      },
    ],
    limits: [
      <>
        <code>a</code> и <code>b</code> всегда числа, не <code>NaN</code> и не <code>Infinity</code>.
      </>,
      <>Ответ нужно вернуть, а не вывести в консоль.</>,
    ],
    hints: [
      'Числа складывает оператор +.',
      'Функция должна вернуть ответ через return. console.log только печатает его.',
      'Ответ 0.30000000000000004 для 0.1 + 0.2 — не ошибка решения. Так устроены дробные числа в JavaScript.',
    ],
    comments: [
      { author: 'первый_шаг', text: 'Написал console.log вместо return, и тест получил undefined.' },
      { author: 'mint_leaf', text: 'Удивился, что 0.1 + 0.2 не равно 0.3. Хорошо, что тест это учитывает.' },
      { author: 'старый_маяк', text: 'Самая короткая задача, удобно проверить, как работает запуск.' },
    ],
    tests: [
      { id: 't1', title: 'Складывает целые числа', input: 'sum(2, 3);', expected: '5' },
      { id: 't2', title: 'Складывает дробные числа', input: 'sum(0.1, 0.2);', expected: '0.3 (с точностью до 0.005)' },
      { id: 't3', title: 'Учитывает знак', input: 'sum(-2, 3);', expected: '1' },
    ],
    testFile: `export default ({ test, expect }) => {
  test('t1', 'Складывает целые числа', ({ solution }) => {
    expect(solution.sum(2, 3)).toBe(5);
  });
  test('t2', 'Складывает дробные числа', ({ solution }) => {
    expect(solution.sum(0.1, 0.2)).toBeCloseTo(0.3);
  });
  test('t3', 'Учитывает знак', ({ solution }) => {
    expect(solution.sum(-2, 3)).toBe(1);
  });
};
`,
  },
  {
    id: 'example_js_once_001',
    solutionPath: 'solution.js',
    starterCode: `export function once(fn) {
  // Напишите решение здесь
  return fn;
}
`,
    language: 'JavaScript',
    title: 'Функция once',
    difficulty: 'Лёгкая',
    tags: ['Замыкания', 'Функции'],
    description: (
      <>
        <p>
          Напишите функцию <code>once(fn)</code>. Она принимает функцию <code>fn</code> и возвращает новую
          функцию.
        </p>
        <p>
          Первый вызов новой функции запускает <code>fn</code>. Все следующие вызовы возвращают тот же ответ и{' '}
          <code>fn</code> больше не запускают.
        </p>
        <p>
          Аргументы и <code>this</code> первого вызова должны попасть в <code>fn</code>.
        </p>
      </>
    ),
    examples: [
      {
        code: 'const add = once((a, b) => a + b);\n\nadd(2, 3);   // 5\nadd(10, 20); // 5',
        note: 'Второй вызов не считает сумму заново, а возвращает первый ответ.',
      },
      {
        code: 'let count = 0;\nconst start = once(() => {\n  count += 1;\n  return count;\n});\n\nstart(); // 1\nstart(); // 1',
        note: 'Функция сработала один раз, поэтому счётчик не растёт.',
      },
    ],
    limits: [
      <>
        <code>fn</code> всегда функция и не выбрасывает ошибок.
      </>,
      <>
        <code>fn</code> может вернуть любое значение, в том числе <code>undefined</code>.
      </>,
      <>
        У каждой функции из <code>once</code> своя память: они не влияют друг на друга.
      </>,
    ],
    hints: [
      'Новая функция должна что-то помнить между вызовами. Переменные для этого можно создать внутри once.',
      'Храните два значения: был ли уже вызов и какой ответ получился. Одного ответа мало, ведь он может быть undefined.',
      'Верните обычную функцию, а не стрелочную: у неё есть свой this. Вызвать исходную функцию поможет fn.apply(this, args).',
    ],
    comments: [
      {
        author: 'тихий_код',
        text: 'Сначала я проверял, что ответ не равен undefined. Это не работает, если функция ничего не возвращает.',
      },
      { author: 'north_fox', text: 'Хорошая задача, чтобы понять замыкания. Хватило двух переменных.' },
      { author: 'лесная_тропа', text: 'Долго искал ошибку, а дело было в стрелочной функции: она теряла this.' },
    ],
    tests: [
      {
        id: 't1',
        title: 'Возвращает результат первого вызова',
        input: 'const double = once((x) => x * 2);\n\n[double(5), double(100)];',
        expected: '[10, 10]',
      },
      {
        id: 't2',
        title: 'Передаёт аргументы и this',
        input:
          "const user = {\n  name: 'Аня',\n  greet: once(function (word) {\n    return word + ', ' + this.name;\n  }),\n};\n\nuser.greet('Привет');",
        expected: "'Привет, Аня'",
      },
      {
        id: 't3',
        title: 'Вызывает fn один раз',
        input: 'let calls = 0;\nconst run = once(() => {\n  calls += 1;\n});\n\nrun();\nrun();\ncalls;',
        expected: '1',
      },
    ],
    testFile: `export default ({ test, expect }) => {
  test('t1', 'Возвращает результат первого вызова', ({ solution }) => {
    const double = solution.once((x) => x * 2);
    expect([double(5), double(100)]).toEqual([10, 10]);
  });
  test('t2', 'Передаёт аргументы и this', ({ solution }) => {
    const user = {
      name: 'Аня',
      greet: solution.once(function (word) {
        return word + ', ' + this.name;
      }),
    };
    expect(user.greet('Привет')).toBe('Привет, Аня');
  });
  test('t3', 'Вызывает fn один раз', ({ solution }) => {
    let calls = 0;
    const run = solution.once(() => {
      calls += 1;
    });
    run();
    run();
    expect(calls).toBe(1);
  });
};
`,
  },
  {
    id: 'example_js_debounce_001',
    solutionPath: 'solution.js',
    starterCode: `export function debounce(fn, ms) {
  // Напишите решение здесь
  return fn;
}
`,
    language: 'JavaScript',
    title: 'Функция debounce',
    difficulty: 'Средняя',
    tags: ['Таймеры', 'Замыкания'],
    description: (
      <>
        <p>
          Напишите функцию <code>debounce(fn, ms)</code>. Она возвращает новую функцию.
        </p>
        <p>
          Новая функция запускает <code>fn</code> только после паузы: когда её не вызывали <code>ms</code>{' '}
          миллисекунд. Каждый вызов начинает отсчёт паузы заново. <code>fn</code> получает аргументы последнего
          вызова.
        </p>
        <p>
          В тестах <code>wait(ms)</code> ждёт <code>ms</code> миллисекунд.
        </p>
      </>
    ),
    examples: [
      {
        code: "const show = debounce((text) => console.log(text), 100);\n\nshow('к');\nshow('ко');\nshow('кот');\n// через 100 мс: кот",
        note: 'Три быстрых вызова дают один запуск fn с последним аргументом.',
      },
      {
        code: "show('дом');\n// пауза 200 мс: дом\nshow('лес');\n// пауза 200 мс: лес",
        note: 'Между вызовами была пауза, поэтому fn сработала дважды.',
      },
    ],
    limits: [
      <>
        <code>ms</code> — целое число от 10 до 1000.
      </>,
      <>
        <code>fn</code> не выбрасывает ошибок. Новой функции не нужно ничего возвращать.
      </>,
      <>
        У каждой функции из <code>debounce</code> свой таймер.
      </>,
    ],
    hints: [
      'Номер таймера нужно помнить между вызовами. Заведите для него переменную внутри debounce.',
      'При каждом вызове отменяйте старый таймер через clearTimeout и ставьте новый через setTimeout.',
      'Аргументы последнего вызова передайте в таймер: setTimeout(() => fn(...args), ms).',
    ],
    comments: [
      { author: 'ночной_поезд', text: 'Сначала не сбрасывал таймер, и fn получала первые аргументы вместо последних.' },
      { author: 'amber_sky', text: 'Пригодилось для поиска: запрос уходит, когда человек перестал печатать.' },
      { author: 'кленовый_лист', text: 'Тест на паузу между сериями помог понять, что таймер нужно обнулять.' },
    ],
    tests: [
      {
        id: 't1',
        title: 'Передаёт аргументы последнего вызова',
        input:
          "const seen = [];\nconst save = debounce((text) => seen.push(text), 20);\n\nsave('к');\nsave('ко');\nsave('кот');\nawait wait(60);\nseen;",
        expected: "['кот']",
      },
      {
        id: 't2',
        title: 'Новая серия — новый вызов',
        input:
          'let calls = 0;\nconst save = debounce(() => {\n  calls += 1;\n}, 20);\n\nsave();\nawait wait(60);\nsave();\nawait wait(60);\ncalls;',
        expected: '2',
      },
      {
        id: 't3',
        title: 'Не вызывает fn до паузы',
        input:
          'let calls = 0;\nconst save = debounce(() => {\n  calls += 1;\n}, 20);\n\nsave();\nsave();\nsave();\n// здесь calls ещё 0\nawait wait(60);\ncalls;',
        expected: '1',
      },
    ],
    // Real timers, small delays: the whole file takes about 0.2 s of the 3 s limit.
    testFile: `const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default ({ test, expect }) => {
  test('t1', 'Передаёт аргументы последнего вызова', async ({ solution }) => {
    const seen = [];
    const save = solution.debounce((text) => seen.push(text), 20);
    save('к');
    save('ко');
    save('кот');
    await wait(60);
    expect(seen).toEqual(['кот']);
  });
  test('t2', 'Новая серия — новый вызов', async ({ solution }) => {
    let calls = 0;
    const save = solution.debounce(() => {
      calls += 1;
    }, 20);
    save();
    await wait(60);
    save();
    await wait(60);
    expect(calls).toBe(2);
  });
  test('t3', 'Не вызывает fn до паузы', async ({ solution }) => {
    let calls = 0;
    const save = solution.debounce(() => {
      calls += 1;
    }, 20);
    save();
    save();
    save();
    expect(calls).toBe(0);
    await wait(60);
    expect(calls).toBe(1);
  });
};
`,
  },
  {
    id: 'example_js_promise_all_001',
    solutionPath: 'solution.js',
    starterCode: `export function promiseAll(values) {
  // Напишите решение здесь
  return Promise.resolve(values);
}
`,
    language: 'JavaScript',
    title: 'Функция promiseAll',
    difficulty: 'Средняя',
    tags: ['Промисы', 'Асинхронность'],
    description: (
      <>
        <p>
          Напишите функцию <code>promiseAll(values)</code>, свою версию <code>Promise.all</code>. Она принимает
          массив из промисов и обычных значений и возвращает промис.
        </p>
        <p>
          Промис выполняется массивом результатов. Порядок результатов тот же, что в <code>values</code>, даже
          если промисы выполнились в другом порядке. Если какой-то промис отклонён, результат отклоняется с той же
          причиной: с первой по времени.
        </p>
        <p>
          В тестах <code>delay(ms, value)</code> выполняется значением <code>value</code> через <code>ms</code>{' '}
          миллисекунд, а <code>fail(ms, reason)</code> отклоняется с причиной <code>reason</code>.
        </p>
      </>
    ),
    examples: [
      {
        code: "await promiseAll([delay(30, 'a'), 'b', Promise.resolve('c')]);\n// ['a', 'b', 'c']",
        note: 'Обычное значение считается уже готовым результатом.',
      },
      { code: 'await promiseAll([]); // []', note: 'Пустой массив сразу даёт пустой результат.' },
    ],
    limits: [
      <>
        <code>values</code> — обычный массив, в нём не больше 100 элементов.
      </>,
      <>
        Не используйте <code>Promise.all</code>, <code>Promise.allSettled</code> и <code>Promise.any</code>.
      </>,
    ],
    hints: [
      'Верните new Promise((resolve, reject) => ...) и заведите массив для результатов.',
      'Promise.resolve(value) превращает обычное значение в промис. Записывайте результат по индексу, а не через push.',
      'Считайте готовые результаты. Когда их столько же, сколько элементов, вызовите resolve. Пустой массив — отдельный случай.',
    ],
    comments: [
      { author: 'речной_камень', text: 'Через push порядок ломался: результаты шли в порядке готовности.' },
      { author: 'paper_moon', text: 'Ждал промисы по очереди через await, и ошибка приходила не первая по времени.' },
      { author: 'тёмный_лес', text: 'Забыл про пустой массив, и промис не выполнялся никогда.' },
    ],
    tests: [
      {
        id: 't1',
        title: 'Сохраняет порядок',
        input: 'await promiseAll([\n  delay(30, 1),\n  delay(10, 2),\n  delay(20, 3),\n]);',
        expected: '[1, 2, 3]',
      },
      {
        id: 't2',
        title: 'Принимает обычные значения и пустой массив',
        input: "[\n  await promiseAll([1, Promise.resolve(2), 'три']),\n  await promiseAll([]),\n];",
        expected: "[[1, 2, 'три'], []]",
      },
      {
        id: 't3',
        title: 'Отклоняется первой по времени ошибкой',
        input:
          "await promiseAll([\n  delay(10, 'ok'),\n  fail(30, 2),\n  fail(20, 1),\n]).catch((reason) => reason);",
        expected: '1',
      },
    ],
    testFile: `const delay = (ms, value) => new Promise((resolve) => setTimeout(resolve, ms, value));

// Handled here, so a solution that ignores it ends in a failed test, not in an unhandled rejection.
const fail = (ms, reason) => {
  const promise = new Promise((resolve, reject) => setTimeout(reject, ms, reason));
  promise.catch(() => {});
  return promise;
};

export default ({ test, expect }) => {
  test('t1', 'Сохраняет порядок', async ({ solution }) => {
    await expect(solution.promiseAll([delay(30, 1), delay(10, 2), delay(20, 3)])).resolves.toEqual([1, 2, 3]);
  });
  test('t2', 'Принимает обычные значения и пустой массив', async ({ solution }) => {
    await expect(solution.promiseAll([1, Promise.resolve(2), 'три'])).resolves.toEqual([1, 2, 'три']);
    await expect(solution.promiseAll([])).resolves.toEqual([]);
  });
  test('t3', 'Отклоняется первой по времени ошибкой', async ({ solution }) => {
    await expect(solution.promiseAll([delay(10, 'ok'), fail(30, 2), fail(20, 1)])).rejects.toBe(1);
  });
};
`,
  },
];
