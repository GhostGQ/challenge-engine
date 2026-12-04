import type { ChallengeDefinition } from '@challenge-engine/core';

/**
 * Plain data, as a backend would send it. Test files follow ADR-009 (`js-function@1`).
 * Reference solutions live only in e2e.
 */
export const challenges: readonly (ChallengeDefinition & { readonly title: string })[] = [
  {
    id: 'example_js_clamp_001',
    revision: 1,
    title: 'clamp(value, min, max)',
    profile: { id: 'js-function', version: 1 },
    starterFiles: [
      {
        path: 'solution.js',
        content: `// Return value, but not below min and not above max.
export function clamp(value, min, max) {
  return value;
}
`,
      },
    ],
    editablePaths: ['solution.js'],
    tests: {
      id: 'example_js_clamp_001-tests',
      requiredTestIds: ['t1', 't2', 't3'],
      files: [
        {
          path: 'tests/solution.test.js',
          content: `export default ({ test, expect }) => {
  test('t1', 'Keeps a value inside the range', ({ solution }) => {
    expect(solution.clamp(5, 0, 10)).toBe(5);
  });
  test('t2', 'Raises a value below min', ({ solution }) => {
    expect(solution.clamp(-3, 0, 10)).toBe(0);
  });
  test('t3', 'Lowers a value above max', ({ solution }) => {
    expect(solution.clamp(42, 0, 10)).toBe(10);
  });
};
`,
        },
      ],
    },
  },
  {
    id: 'example_js_count_words_001',
    revision: 1,
    title: 'countWords(text)',
    profile: { id: 'js-function', version: 1 },
    starterFiles: [
      {
        path: 'solution.js',
        content: `// Count the words in text. Words are split by any whitespace.
export function countWords(text) {
  return 0;
}
`,
      },
    ],
    editablePaths: ['solution.js'],
    tests: {
      id: 'example_js_count_words_001-tests',
      requiredTestIds: ['t1', 't2'],
      files: [
        {
          path: 'tests/solution.test.js',
          content: `export default ({ test, expect }) => {
  test('t1', 'Counts simple words', ({ solution }) => {
    expect(solution.countWords('one two three')).toBe(3);
  });
  test('t2', 'Ignores extra spaces and empty text', ({ solution }) => {
    expect([solution.countWords('  a   b \\n c  '), solution.countWords('   ')]).toEqual([3, 0]);
  });
};
`,
        },
      ],
    },
  },
];
