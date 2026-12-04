import { useChallenge } from '@challenge-engine/react';
import { useEffect, useState, type ComponentType, type CSSProperties } from 'react';
import { scenarios, type Scenario } from './demo-runner';
import type { EditorProps } from './editor';
import { isDemo, problems, scenarioIds, scenarioPath, scenarioText, type Problem } from './problems';
import { ProblemPanel } from './problem-panel';
import { Divider } from './split';
import { phaseNames, statusNames, TestPanel, type TestTab } from './test-panel';
import { useTheme, type ThemeChoice } from './theme';

const views = { problem: 'Задача', code: 'Код', tests: 'Тесты' };
type View = keyof typeof views;

const themes: Record<ThemeChoice, { name: string; next: ThemeChoice; icon: string }> = {
  system: { name: 'как в системе', next: 'light', icon: 'M2 3h12v8H2zM6 14h4M8 11v3' },
  light: {
    name: 'светлая',
    next: 'dark',
    icon: 'M8 5a3 3 0 100 6 3 3 0 000-6zM8 1v1.5M8 13.5V15M1 8h1.5M13.5 8H15M3 3l1 1M12 12l1 1M13 3l-1 1M4 12l-1 1',
  },
  dark: { name: 'тёмная', next: 'system', icon: 'M13.5 9.5A6 6 0 016.5 2.5a6 6 0 107 7z' },
};

export interface AppProps {
  readonly Editor: ComponentType<EditorProps>;
  readonly problem: Problem;
  readonly onProblem: (problem: Problem) => void;
}

export function App({ Editor, problem, onProblem }: AppProps) {
  const challenge = useChallenge();
  const { choice, theme, choose } = useTheme();
  const [view, setView] = useState<View>('problem');
  const [testTab, setTestTab] = useState<TestTab>('cases');
  const [left, setLeft] = useState(42);
  const [top, setTop] = useState(60);

  const { solutionPath, starterCode, title } = problem;
  const { phase, startError } = challenge;
  const content = (path: string) => challenge.files.find((file) => file.path === path)?.content ?? '';
  const scenario = scenarioIds.find((id) => scenarioText(id) === content(scenarioPath));
  // After a rejected start the previous result would be misleading.
  const result = startError ? null : challenge.result;
  const logs = startError ? [] : challenge.logs;
  const busy = phase !== 'idle';
  const startMessage = startError && 'Запуск не начался: код больше 100 КБ';
  const passed = result?.tests.filter((test) => test.status === 'passed').length ?? 0;
  const summary = result?.tests.length ? `. Прошло тестов: ${passed} из ${result.tests.length}` : '';
  const final = result && statusNames[result.status] + summary + (result.incomplete ? '. Проверено не всё' : '');

  function start() {
    if (busy) return;
    setTestTab('result');
    setView('tests');
    void challenge.run();
  }

  function changeProblem(id: string) {
    const next = problems.find((item) => item.id === id);
    if (!next) return;
    setTestTab('cases');
    onProblem(next);
  }

  useEffect(() => {
    document.title = `${title} — Challenge Engine`;
  }, [title]);

  // Capture phase: Monaco has its own action for Ctrl+Enter.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.isComposing) return;
      if (event.target instanceof Element && event.target.closest('.comment-form')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) start();
    }
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  });

  return (
    <div className="app">
      <header className="header">
        <p className="brand">Challenge Engine</p>
        <h1>{title}</h1>
        <label className="switcher">
          Задача
          <select value={problem.id} onChange={(event) => changeProblem(event.target.value)}>
            {problems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.language}: {item.title[0]!.toLowerCase() + item.title.slice(1)}
              </option>
            ))}
          </select>
        </label>
        <div className="actions">
          <button type="button" className="primary" onClick={start} disabled={busy} title="Ctrl+Enter или ⌘+Enter">
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M5 3l8 5-8 5z" />
            </svg>
            Запустить
          </button>
          <button type="button" onClick={challenge.cancel} disabled={!busy || phase === 'terminal'}>
            Отменить
          </button>
          <button
            type="button"
            className="icon"
            aria-label={`Тема: ${themes[choice].name}. Сменить на: ${themes[themes[choice].next].name}`}
            title={`Тема: ${themes[choice].name}`}
            onClick={() => choose(themes[choice].next)}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d={themes[choice].icon} />
            </svg>
          </button>
        </div>
      </header>

      {isDemo(problem) && (
        <div className="demo-bar">
          <p>Демо: код не выполняется. Результат выбирается в списке.</p>
          <label>
            Результат запуска{' '}
            <select
              value={scenario ?? ''}
              onChange={(event) =>
                challenge.updateFile(scenarioPath, scenarioText(event.target.value as Scenario))
              }
            >
              {scenarioIds.map((id) => (
                <option key={id} value={id}>
                  {scenarios[id]}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}

      {/* Not the result panel, so a screen reader hears only this short line. */}
      <p role="status" className="sr-only">
        {startMessage || final || phaseNames[phase]}
      </p>

      <div role="group" aria-label="Что показать" className="view-switch">
        {(Object.keys(views) as View[]).map((id) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>
            {views[id]}
          </button>
        ))}
      </div>

      <main
        className="workspace"
        data-view={view}
        style={
          {
            '--left': `${left}fr`,
            '--right': `${100 - left}fr`,
            '--top': `${top}fr`,
            '--bottom': `${100 - top}fr`,
          } as CSSProperties
        }
      >
        <section className="problem" aria-label="Задача">
          <ProblemPanel key={problem.id} problem={problem} />
        </section>
        <Divider
          label="Ширина задачи и кода"
          orientation="vertical"
          value={left}
          min={30}
          max={65}
          onChange={setLeft}
        />
        <div className="right">
          <section className="code" aria-labelledby="file-name">
            <div className="code-bar">
              <h2 id="file-name" className="file-tab">
                {solutionPath}
              </h2>
              <button type="button" onClick={() => challenge.updateFile(solutionPath, starterCode)}>
                Сбросить код
              </button>
            </div>
            <Editor
              key={solutionPath}
              path={solutionPath}
              value={content(solutionPath)}
              onChange={(value) => challenge.updateFile(solutionPath, value)}
              theme={theme}
            />
          </section>
          <Divider
            label="Высота кода и тестов"
            orientation="horizontal"
            value={top}
            min={25}
            max={75}
            onChange={setTop}
          />
          <section className="tests" aria-label="Тесты">
            <TestPanel
              key={problem.id}
              problem={problem}
              tab={testTab}
              onTab={setTestTab}
              phase={phase}
              result={result}
              logs={logs}
              startMessage={startMessage}
            />
          </section>
        </div>
      </main>
    </div>
  );
}
