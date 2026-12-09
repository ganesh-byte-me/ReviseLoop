import { useState } from 'react';
import { Icon } from './Icon';
import './landing.css';

type DemoCard = { tag: string; title: string; detail: string; due?: string; done?: boolean };
const previewDate = (offset = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return date;
};
const previewDueDate = (offset: number) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(previewDate(offset));
const demoColumns: { title: string; color: string; cards: DemoCard[] }[] = [
  { title: 'To Do', color: 'todo', cards: [{ tag: 'Algorithms', title: 'Binary search', detail: 'Find the midpoint in a sorted array.' }] },
  { title: 'Day 1', color: 'day-one', cards: [{ tag: 'JavaScript', title: 'Promise patterns', detail: 'Review chaining and error handling.', due: 'Due today' }] },
  { title: 'Day 4', color: 'day-four', cards: [{ tag: 'System design', title: 'Consistent hashing', detail: 'Revisit the ring and virtual nodes.', due: 'Due ' + previewDueDate(4) }] },
  { title: 'Day 7', color: 'day-seven', cards: [{ tag: 'Algorithms', title: 'Graph traversal', detail: 'Compare BFS and DFS.', due: 'Due ' + previewDueDate(7) }] },
  { title: 'Day 11', color: 'day-eleven', cards: [{ tag: 'Databases', title: 'SQL joins', detail: 'Practice choosing the right join.', due: 'Due ' + previewDueDate(11) }] },
  { title: 'Mastered', color: 'mastered', cards: [{ tag: 'Foundations', title: 'Big O notation', detail: 'A concept you have made stick.', done: true }] },
];

const features = [
  { icon: 'clock', title: 'Spaced repetition', text: 'Revisit ideas on a thoughtful 1, 4, 7, and 11-day rhythm that follows each completed review.' },
  { icon: 'board', title: 'A board that moves with you', text: 'See every learning stage at a glance, then drag cards or mark a revision complete.' },
  { icon: 'layers', title: 'Topics and coding problems', text: 'Keep concepts, practice questions, notes, categories, and useful resource links together.' },
  { icon: 'check', title: 'Revision tracking', text: 'Keep track of solved dates and stages, with a quick undo when you need to correct a recent move.' },
  { icon: 'trophy', title: 'Progress you can see', text: 'Get a clear snapshot of what is waiting, due today, coming up, or already mastered.' },
  { icon: 'loop', title: 'Your own secure account', text: 'Sign in with your personal account and keep your learning organized in one place.' },
] as const;

function DashboardPreview() {
  const [view, setView] = useState<'board' | 'today'>('board');
  return <section className="preview-shell" aria-label="Interactive sample dashboard preview">
    <div className="preview-window">
      <div className="preview-topbar">
        <a href="/" className="brand" aria-label="ReviseLoop home"><span className="brand-icon"><Icon name="loop" size={18} /></span>Revise<span>Loop</span></a>
        <div className="preview-tabs" role="group" aria-label="Dashboard preview view">
          <button aria-pressed={view === 'board'} onClick={() => setView('board')}><Icon name="board" size={15} /> Board</button>
          <button aria-pressed={view === 'today'} onClick={() => setView('today')}><Icon name="calendar" size={15} /> Today</button>
        </div>
        <span className="preview-avatar" aria-hidden="true">RL</span>
      </div>
      <div className="preview-content">
        <div className="preview-heading">
          <div><p className="preview-date"><Icon name="calendar" size={13} />{new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(previewDate())}</p><h2>{view === 'board' ? 'Revision board' : 'Today'}</h2></div>
          <span className="preview-new"><Icon name="plus" size={15} /> New task</span>
        </div>
        <div className="preview-stats" aria-label="Sample progress">
          <div><span className="preview-stat-icon purple"><Icon name="layers" size={15} /></span><span><small>Total tasks</small><strong>24</strong></span></div>
          <div><span className="preview-stat-icon blue"><Icon name="calendar" size={15} /></span><span><small>Due today</small><strong>3</strong></span></div>
          <div><span className="preview-stat-icon green"><Icon name="trophy" size={15} /></span><span><small>Mastered</small><strong>8</strong></span></div>
        </div>
        {view === 'board' ? <div className="preview-board" aria-label="Sample revision stages">
          {demoColumns.map(column => <section className={'preview-column ' + column.color} key={column.title}>
            <header><span className="preview-stage-dot" />{column.title}<span className="preview-count">1</span></header>
            {column.cards.map(card => <article className="preview-card" key={card.title}>
              <span className="preview-tag">{card.tag}</span><strong>{card.title}</strong><p>{card.detail}</p>
              <footer>{card.due ? <span><Icon name="clock" size={12} />{card.due}</span> : card.done ? <span className="preview-done"><Icon name="check" size={12} /> Cycle complete</span> : <span>Ready when you are</span>}</footer>
            </article>)}
          </section>)}
        </div> :         <div className="preview-agenda">
          <section><h3>Due today <span>3</span></h3><article><span className="preview-tag">JavaScript</span><strong>Promise patterns</strong><small>Day 1 revision</small></article><article><span className="preview-tag">Design</span><strong>Cache invalidation</strong><small>Day 4 revision</small></article></section>
          <section><h3>Coming up <span>5</span></h3><article><span className="preview-tag">System design</span><strong>Consistent hashing</strong><small>Due {previewDueDate(4)}</small></article></section>
          <section><h3>To Do <span>4</span></h3><article><span className="preview-tag">Algorithms</span><strong>Binary search</strong><small>Ready to learn</small></article></section>
        </div>}
        <p className="preview-disclaimer">A sample workspace — no account or personal data connected.</p>
      </div>
    </div>
    <div className="preview-float" aria-hidden="true"><span><Icon name="check" size={15} /></span><div><strong>Revision complete</strong><small>See you again in 4 days</small></div></div>
  </section>;
}

export function LandingPage() {
  const steps = [
    { icon: 'plus', title: 'Learn', detail: 'Add something new', tone: 'violet' },
    { icon: 'bolt', title: 'Day 1', detail: 'First review', tone: 'violet' },
    { icon: 'calendar', title: 'Day 4', detail: 'Build the link', tone: 'blue' },
    { icon: 'calendar', title: 'Day 7', detail: 'Make it stick', tone: 'teal' },
    { icon: 'calendar', title: 'Day 11', detail: 'Recall with ease', tone: 'amber' },
    { icon: 'trophy', title: 'Mastered', detail: 'Long-term recall', tone: 'green' },
  ] as const;
  return <div className="landing-page">
    <header className="landing-nav">
      <a href="/" className="brand"><span className="brand-icon"><Icon name="loop" size={20} /></span>Revise<span>Loop</span></a>
      <nav aria-label="Main navigation">
        <a href="#features">Features</a>
        <a href="#how-it-works">How it works</a>
      </nav>
      <div className="landing-actions"><a className="landing-signin" href="/#signin">Sign in</a><a className="landing-button small" href="/#signup">Get Started <Icon name="arrow" size={15} /></a></div>
    </header>

    <main>
      <section className="landing-hero">
        <div className="hero-copy">
          <span className="eyebrow"><span /> A better rhythm for what you learn</span>
          <h1>Learn once.<br />Revise <span>smarter.</span><br />Remember longer.</h1>
          <p>ReviseLoop helps you retain what you learn through structured spaced repetition. Organize your learning, schedule revisions, and build long-term knowledge without losing track of your progress.</p>
          <div className="hero-actions"><a className="landing-button" href="/#signup">Get Started <Icon name="arrow" size={17} /></a><a className="landing-secondary" href="#how-it-works"><span className="play-icon">↓</span> See How It Works</a></div>
          <div className="hero-note"><span className="hero-check"><Icon name="check" size={13} /></span> Your learning, organized. Your progress, all yours.</div>
        </div>
        <DashboardPreview />
        <div className="hero-orb orb-one" aria-hidden="true" /><div className="hero-orb orb-two" aria-hidden="true" />
      </section>

      <section className="workflow-section" id="how-it-works">
        <div className="section-intro">
          <span className="eyebrow centered">A small habit. A lasting difference.</span>
          <h2>Make remembering part<br className="desktop-break" /> of the plan.</h2>
          <p>Add a topic or coding problem once. Revise it as it comes due, and let each completed session strengthen your recall.</p>
        </div>
        <div className="timeline" aria-label="Learn, Day 1, Day 4, Day 7, Day 11, Mastered">
          {steps.map((step, index) => <div className={'timeline-step ' + step.tone} key={step.title}>
            <div className="timeline-marker"><Icon name={step.icon} size={19} /></div>
            <strong>{step.title}</strong><span>{step.detail}</span>
          </div>)}
        </div>
        <p className="timeline-caption"><Icon name="clock" size={15} /> Each interval starts when you complete the previous revision.</p>
      </section>

      <section className="features-section" id="features">
        <div className="features-heading"><div><span className="eyebrow">Everything in one loop</span><h2>Built for learning<br />that lasts.</h2></div><p>Less time keeping track. More time getting better at the things you care about.</p></div>
        <div className="feature-grid">{features.map(feature => <article className="feature-card" key={feature.title}>
          <span className="feature-icon"><Icon name={feature.icon} size={20} /></span><h3>{feature.title}</h3><p>{feature.text}</p>
        </article>)}</div>
      </section>

      <section className="closing-cta">
        <span className="closing-icon"><Icon name="loop" size={24} /></span>
        <h2>Make your learning<br />harder to forget.</h2>
        <p>Start your next learning loop today.</p>
        <a className="landing-button light" href="/#signup">Get Started <Icon name="arrow" size={17} /></a>
      </section>
    </main>
    <footer className="landing-footer"><a href="/" className="brand"><span className="brand-icon"><Icon name="loop" size={18} /></span>Revise<span>Loop</span></a><span>Learn it. Revisit it. Make it yours.</span><a href="/#signin">Sign in <Icon name="arrow" size={14} /></a></footer>
  </div>;
}
