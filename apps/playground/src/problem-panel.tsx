import { useState, type SubmitEvent } from 'react';
import type { Comment, Problem } from './problems';
import { Tabs } from './tabs';

type ProblemTab = 'description' | 'hints' | 'comments';

interface ProblemPanelProps {
  readonly problem: Problem;
}

export function ProblemPanel({ problem }: ProblemPanelProps) {
  const [tab, setTab] = useState<ProblemTab>('description');
  return (
    <Tabs
      label="Задача"
      active={tab}
      onChange={setTab}
      tabs={[
        { id: 'description', title: 'Описание', content: <Description problem={problem} /> },
        { id: 'hints', title: 'Подсказки', content: <Hints problem={problem} /> },
        { id: 'comments', title: 'Комментарии', content: <Comments problem={problem} /> },
      ]}
    />
  );
}

function Description({ problem }: ProblemPanelProps) {
  return (
    <div className="prose">
      <h2>{problem.title}</h2>
      <dl className="facts">
        <div>
          <dt>Сложность</dt>
          <dd>{problem.difficulty}</dd>
        </div>
        <div>
          <dt>Темы</dt>
          <dd>{problem.tags.join(', ')}</dd>
        </div>
      </dl>
      {problem.description}
      {problem.examples.map((example, index) => (
        <section key={index} aria-labelledby={`example-${index}`}>
          <h3 id={`example-${index}`}>Пример {index + 1}</h3>
          <pre tabIndex={0} aria-labelledby={`example-${index}`}>
            {example.code}
          </pre>
          <p>{example.note}</p>
        </section>
      ))}
      <h3>Ограничения</h3>
      <ul>
        {problem.limits.map((limit, index) => (
          <li key={index}>{limit}</li>
        ))}
      </ul>
    </div>
  );
}

function Hints({ problem }: ProblemPanelProps) {
  return (
    <div className="prose">
      <p>Открывайте подсказки по одной: каждая следующая ближе к ответу.</p>
      {problem.hints.map((hint, index) => (
        <details key={index}>
          <summary>Подсказка {index + 1}</summary>
          <p>{hint}</p>
        </details>
      ))}
    </div>
  );
}

function Comments({ problem }: ProblemPanelProps) {
  const [added, setAdded] = useState<readonly Comment[]>([]);
  const [text, setText] = useState('');

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const clean = text.trim();
    if (!clean) return;
    setAdded([...added, { author: 'Вы', text: clean }]);
    setText('');
  }

  return (
    <div className="prose">
      <h2>Примеры комментариев</h2>
      <ul className="comments" aria-live="polite">
        {[...problem.comments, ...added].map((comment, index) => (
          <li key={index}>
            <strong>{comment.author}</strong>
            <p>{comment.text}</p>
          </li>
        ))}
      </ul>
      <form className="comment-form" onSubmit={submit}>
        <label htmlFor="comment">Ваш комментарий</label>
        <textarea
          id="comment"
          aria-describedby="comment-note"
          rows={3}
          maxLength={1000}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <p id="comment-note" className="note">
          Комментарий виден только вам и исчезнет, если сменить задачу или перезагрузить страницу.
        </p>
        <button type="submit" disabled={!text.trim()}>
          Добавить
        </button>
      </form>
    </div>
  );
}
