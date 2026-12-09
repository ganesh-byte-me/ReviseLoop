import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  DndContext, DragOverlay, PointerSensor, pointerWithin, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { generateKeyBetween } from 'fractional-indexing';
import { Icon } from './Icon';
import { AuthScreen } from './AuthScreen';
import { LandingPage } from './LandingPage';
import { Celebration, celebrationDuration } from './Celebration';
import { ApiError, cloud, finishSignIn, request, signedIn, signOut, type Fields, type Task } from './client';
import { initialRank, localDate, stages } from '../backend/domain.mjs';
import './style.css';

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const todayKey = () => localDate(new Date(), timeZone());
const stageIcons = ['circle', 'bolt', 'calendar', 'calendar', 'calendar', 'trophy'] as const;
const dateLabel = (date: string) =>
  new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date));

function rank(task: Task) {
  return typeof task.order === 'number' ? initialRank(task.order, task.id) : task.order;
}

function compareTasks(a: Task, b: Task) {
  const left = rank(a);
  const right = rank(b);
  return left < right ? -1 : left > right ? 1 : a.id.localeCompare(b.id);
}

function Card({ task, today, busy, edit, advance, undo, sortable = false }: {
  task: Task; today: string; busy?: boolean; edit: () => void; advance: () => void; undo: () => void; sortable?: boolean;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: task.id + (sortable ? '' : '-static'), disabled: !sortable || busy,
  });
  const status = task.due && (task.due < today ? 'overdue' : task.due === today ? 'due' : 'upcoming');
  return <article ref={setNodeRef} className={'card' + (isDragging ? ' dragging' : '')}
    style={{ transform: transform ? `translate3d(${transform.x}px,${transform.y}px,0)` : undefined, transition }}>
    <div className="card-top">
      {task.category && <span className={'tag tag-' + (Array.from(task.category).reduce((sum, c) => sum + c.charCodeAt(0), 0) % 5)}>{task.category}</span>}
      <div className="card-tools">
        <button className="icon plain" onClick={edit} aria-label={'Edit ' + task.title}><Icon name="edit" size={15} /></button>
        {sortable && <button type="button" ref={setActivatorNodeRef} className="icon plain grip"
          {...attributes} {...listeners} tabIndex={-1} aria-label={'Drag ' + task.title}><Icon name="grip" size={16} /></button>}
      </div>
    </div>
    <h3>{task.title}</h3>
    {task.notes && <p className="notes">{task.notes}</p>}
    {task.resource && <a className="resource" href={task.resource} target="_blank" rel="noreferrer"><Icon name="link" size={13} /> Resource</a>}
    <div className="card-footer">
      {task.stage === 5 ? <span className="date mastered"><Icon name="check" size={14} /> Cycle complete</span> :
        <span className={'date ' + (status || '')}>{task.due && <><Icon name="clock" size={13} />
          {status === 'overdue' ? 'Overdue · ' : status === 'due' ? 'Today · ' : ''}<time dateTime={task.due}>Due by {dateLabel(task.due)}</time></>}</span>}
      <div className="card-actions">
        {task.stage < 5 && <button className="complete" disabled={busy} onClick={advance} aria-label={'Complete ' + task.title}><Icon name="check" size={14} /> Complete</button>}
        <button className="complete card-undo" disabled={busy || !task.canUndo} onClick={undo} aria-label={'Undo ' + task.title}>Undo</button>
      </div>
    </div>
  </article>;
}

function Column({ stage, tasks, children, add }: { stage: number; tasks: Task[]; children: React.ReactNode; add: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'stage-' + stage });
  return <section ref={setNodeRef} className={`column stage-${stage}${isOver ? ' over' : ''}`} aria-label={stages[stage]}>
    <header className="column-head"><span className="stage-icon"><Icon name={stageIcons[stage]} size={16} /></span><h2>{stages[stage]}</h2><span className="count">{tasks.length}</span></header>
    <div className="column-body">
      <SortableContext items={tasks.map(task => task.id)} strategy={verticalListSortingStrategy}>{children}</SortableContext>
      {!tasks.length && <div className="empty">{stage === 0 ? 'Add something to learn' : 'No cards yet'}</div>}
      {stage === 0 && <button className="column-add" onClick={add}><Icon name="plus" size={16} /> Add task</button>}
    </div>
  </section>;
}

const emptyFields = { title: '', notes: '', resource: '', category: '' };

function Editor({ task, busy, error, close, save, remove, restart }: {
  task?: Task; busy: boolean; error: string; close: () => void; save: (fields: Fields) => void; remove: () => void; restart: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirmation, setConfirmation] = useState<'delete' | 'restart' | null>(null);
  const deleting = confirmation === 'delete';
  useEffect(() => { dialog.current?.showModal(); }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    save({ title: String(data.get('title')), notes: String(data.get('notes')), resource: String(data.get('resource')), category: String(data.get('category')) });
  }
  return <dialog ref={dialog} onCancel={event => { event.preventDefault(); close(); }} aria-labelledby="editor-title">
    <header><h2 id="editor-title">{deleting ? 'Delete task?' : confirmation === 'restart' ? 'Restart schedule?' : task ? 'Edit task' : 'New task'}</h2>
      <button className="icon plain" type="button" aria-label="Close" onClick={close}><Icon name="close" /></button>
    </header>
    {error && <p className="editor-error" role="alert">{error}</p>}
    {confirmation ? <div>
      <p>{deleting ? <>“{task?.title}” and its revision history will be deleted.</> :
        'This clears the current schedule and its completion records. Your next completion starts a fresh schedule.'}</p>
      <footer><button className="secondary" disabled={busy} onClick={() => setConfirmation(null)}>Cancel</button>
        <button className="danger" disabled={busy} onClick={deleting ? remove : restart}>{deleting ? 'Delete task' : 'Restart schedule'}</button></footer>
    </div> : <form onSubmit={submit}>
      <label>Title<input autoFocus name="title" required maxLength={120} defaultValue={task?.title} placeholder="What are you learning?" /></label>
      <label>Notes<textarea name="notes" maxLength={3000} defaultValue={task?.notes} rows={3} /></label>
      <label>Resource URL<input type="url" name="resource" maxLength={2048} defaultValue={task?.resource} placeholder="https://" /></label>
      <label>Category<input name="category" maxLength={40} defaultValue={task?.category} /></label>
      {task && <p className="muted details">Created {dateLabel(task.createdAt)}{task.solved && ' · First solved ' + dateLabel(task.solved)}{task.due && ' · Due ' + dateLabel(task.due)}</p>}
      {task?.stage === 0 && (task.solved || task.history.length > 0) && <button className="restart-link" type="button" onClick={() => setConfirmation('restart')}>Restart schedule</button>}
      <footer>{task && <button className="delete-link" type="button" onClick={() => setConfirmation('delete')}>Delete</button>}
        <button className="secondary" type="button" onClick={close}>Cancel</button>
        <button className="primary" disabled={busy}>{task ? 'Save changes' : 'Create task'}</button>
      </footer>
    </form>}
  </dialog>;
}

type StageMove = { task: Task; stage: number };

function needsDueDate({ task, stage }: StageMove) {
  if (stage === 0 || stage === stages.length - 1 || stage === task.stage + 1) return false;
  return stage > task.stage || !task.priorStageDates[stage];
}

function ConfirmMove({ task, stage, close, confirm }: StageMove & { close: () => void; confirm: (due?: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const needsDate = needsDueDate({ task, stage });
  const skips = Math.abs(stage - task.stage) > 1;
  return <dialog ref={dialog} aria-labelledby="move-title" onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id="move-title">{skips ? 'Skip stages?' : 'Set a revision date'}</h2></header>
    <form onSubmit={event => {
      event.preventDefault();
      const date = new FormData(event.currentTarget).get('due');
      confirm(typeof date === 'string' ? date : undefined);
    }}>
      <p>Move “{task.title}” from {stages[task.stage]} to {stages[stage]}?{skips && ' Skipped stages will be recorded.'}</p>
      {needsDate && <label>Revision due date<input type="date" name="due" required autoFocus /></label>}
      <footer><button className="secondary" type="button" autoFocus={!needsDate} onClick={close}>Cancel</button>
        <button className="primary">Move to {stages[stage]}</button></footer>
    </form>
  </dialog>;
}

function App() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [view, setView] = useState<'board' | 'today'>('board');
  const [today, setToday] = useState(todayKey);
  const [dark, setDark] = useState(() => localStorage.getItem('reviseloop.theme') === 'dark');
  const [editor, setEditor] = useState<Task | 'new' | null>(null);
  const [confirmation, setConfirmation] = useState<StageMove | null>(null);
  const [active, setActive] = useState<Task | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const lock = useRef(false);
  const refreshGeneration = useRef(0);
  const [loading, setLoading] = useState(true);
  const [loggedIn, setLoggedIn] = useState(!cloud || signedIn());
  const [notice, setNotice] = useState<{ text: string; undo?: Pick<Task, 'id' | 'version'>; error?: boolean } | null>(null);
  const [celebration, setCelebration] = useState<{ key: number; big: boolean } | null>(null);
  const [editorError, setEditorError] = useState('');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  async function refresh() {
    const generation = ++refreshGeneration.current;
    const latest = await request<Task[]>();
    if (generation === refreshGeneration.current) setTasks(latest);
  }
  useEffect(() => {
    finishSignIn().then(async () => {
      setLoggedIn(!cloud || signedIn());
      if (cloud && signedIn()) history.replaceState(null, '', '/dashboard');
      if (!cloud || signedIn()) await refresh();
    }).catch(error => setNotice({ text: error.message, error: true })).finally(() => {
      setLoggedIn(!cloud || signedIn());
      setLoading(false);
    });
    let timer: ReturnType<typeof setTimeout>;
    function updateDay() {
      clearTimeout(timer);
      setToday(todayKey());
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(updateDay, Math.max(1, midnight.getTime() - now.getTime()));
    }
    function onReturn() {
      if (document.visibilityState !== 'visible') return;
      updateDay();
      if (!lock.current && (!cloud || signedIn())) {
        void refresh().catch(error => {
          if (error instanceof ApiError && error.status === 401 && !signedIn()) {
            setLoggedIn(false);
            setTasks([]);
          }
        });
      }
    }
    updateDay();
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('reviseloop.theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => {
    if (!celebration) return;
    const timer = setTimeout(() => setCelebration(null), celebrationDuration(celebration.big));
    return () => clearTimeout(timer);
  }, [celebration]);

  useEffect(() => {
    if (!notice?.undo) return;
    const timer = setTimeout(() => setNotice(current => current === notice ? null : current), 8000);
    return () => clearTimeout(timer);
  }, [notice]);

  function open(task: Task | 'new') { setEditorError(''); setEditor(task); }
  function upsert(task: Task) {
    setTasks(existing => [...existing.filter(item => item.id !== task.id), task]);
  }
  async function mutate(id: string, action: () => Promise<void>, inEditor = false) {
    if (lock.current) return;
    lock.current = true;
    refreshGeneration.current++;
    setCelebration(null);
    setPending(id);
    try {
      await action();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Try again in a moment.';
      if (inEditor) setEditorError(message);
      else setNotice({ text: message, error: true });
      if (error instanceof ApiError && error.status === 401 && cloud) {
        setLoggedIn(false);
        setTasks([]);
        setEditor(null);
      }
      if (!(error instanceof ApiError) || error.status === 409 || error.status >= 500) {
        await refresh().catch(() => {});
      }
    } finally {
      lock.current = false;
      setPending(null);
    }
  }
  function move({ task, stage }: StageMove, action: 'advance' | 'move', confirmed = false, due?: string) {
    void mutate(task.id, async () => {
      const updated = await request<Task>('/' + task.id + '/' + action, 'POST', {
        version: task.version, stage, timeZone: timeZone(), confirmed, due,
      });
      upsert(updated);
      setNotice({ text: 'Moved to ' + stages[updated.stage], undo: updated });
      if (updated.stage === task.stage + 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        setCelebration({ key: Date.now(), big: updated.stage === stages.length - 1 });
      }
    });
  }

  function undo(task: Pick<Task, 'id' | 'version'>) {
    void mutate(task.id, async () => {
      upsert(await request<Task>('/' + task.id + '/undo', 'POST', { version: task.version }));
      setNotice({ text: 'Change undone' });
    });
  }

  const columns = stages.map((_, stage) => tasks.filter(task => task.stage === stage)
    .sort(compareTasks));
  function drop({ active, over }: DragEndEvent) {
    setActive(null);
    const task = tasks.find(task => task.id === active.id);
    if (!task || !over || active.id === over.id) return;
    const targetTask = tasks.find(task => task.id === over.id);
    const targetStage = targetTask?.stage ?? Number(String(over.id).replace('stage-', ''));
    if (!Number.isInteger(targetStage) || targetStage < 0 || targetStage >= stages.length) return;
    if (targetStage !== task.stage) {
      const destination = { task, stage: targetStage };
      if (Math.abs(targetStage - task.stage) > 1 || needsDueDate(destination)) setConfirmation(destination);
      else move(destination, 'move');
      return;
    }
    if (!targetTask) return;
    const cards = columns[task.stage];
    const targetIndex = cards.indexOf(targetTask);
    const moved = arrayMove(cards, cards.indexOf(task), targetIndex);
    const before = moved[targetIndex - 1];
    const after = moved[targetIndex + 1];
    void mutate(task.id, async () => {
      const upper = after ? rank(after) : 'a1';
      const midpoint = generateKeyBetween(before ? rank(before) : 'a0', upper);
      // Break ties between simultaneous inserts while staying below the upper neighbor.
      const padding = upper.startsWith(midpoint) ? upper.slice(midpoint.length).replace(/[^0].*$/, '') + '0' : '';
      const order = midpoint + padding + task.id.replaceAll('-', '') + 'V';
      const updated = await request<Task>('/' + task.id + '/reorder', 'POST', { version: task.version, order });
      upsert(updated);
      setNotice({ text: 'Card reordered', undo: updated });
    });
  }
  const scheduled = tasks.filter(task => task.stage > 0 && task.stage < 5 && task.due).sort((a, b) => a.due!.localeCompare(b.due!));
  const late = scheduled.filter(task => task.due! < today);
  const due = scheduled.filter(task => task.due === today);
  const upcoming = scheduled.filter(task => task.due! > today);
  function renderCard(task: Task, sortable = false) {
    return <Card key={task.id} task={task} today={today} busy={pending !== null} sortable={sortable}
      edit={() => open(task)} advance={() => move({ task, stage: task.stage + 1 }, 'advance')} undo={() => undo(task)} />;
  }

  if (cloud && !loading && !loggedIn) return <AuthScreen oauthError={notice?.error ? notice.text : undefined} onSignedIn={async () => {
    history.replaceState(null, '', '/dashboard');
    await refresh();
    setNotice(null);
    setLoggedIn(true);
  }} />;

  return <>
    <header className="topbar">
      <a href="/" className="brand"><span className="brand-icon"><Icon name="loop" size={20} /></span>Revise<span>Loop</span></a>
      <nav aria-label="Views">
        <button aria-current={view === 'board' ? 'page' : undefined} onClick={() => setView('board')}><Icon name="board" size={17} /> Board</button>
        <button aria-current={view === 'today' ? 'page' : undefined} onClick={() => setView('today')}><Icon name="calendar" size={17} /> Today</button>
      </nav>
      <div className="top-actions">
        <button className="icon theme" aria-label={dark ? 'Use light theme' : 'Use dark theme'} onClick={() => setDark(!dark)}><Icon name={dark ? 'sun' : 'moon'} /></button>
        {cloud && loggedIn && <button className="secondary" onClick={signOut}>Sign out</button>}
      </div>
    </header>

    <main>
      <div className="heading">
        <div><p className="heading-date"><Icon name="calendar" size={15} />{new Intl.DateTimeFormat(undefined, {
          weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC',
        }).format(new Date(today))}</p>
          <h1>{view === 'board' ? 'Revision board' : 'Today'}</h1>
          {view === 'board' && <p className="subtitle">Complete a task to advance it, or drag it to move it.</p>}
        </div>
        {loggedIn && <button className="primary new-task" onClick={() => open('new')}><Icon name="plus" size={19} /> New task</button>}
      </div>
      {loading ? <p role="status">Loading your board…</p> :
        <>
          <div className="stats">
            {([
              ['layers', 'Total tasks', tasks.length, 'total'],
              ['circle', 'Pending', tasks.length - columns[5].length, 'total'],
              ['board', 'To Do', columns[0].length, 'total'],
              ['calendar', 'Due today', due.length, 'today'],
              ['clock', 'Overdue', late.length, 'late'],
              ['calendar', 'Upcoming', upcoming.length, 'today'],
              ['trophy', 'Mastered', columns[5].length, 'done'],
            ] as const).map(([icon, label, count, color]) =>
              <div className="stat" key={label}><span className={'stat-icon ' + color}><Icon name={icon} size={20} /></span>
                <div><p>{label}</p><strong>{count}</strong></div></div>)}
          </div>
          {view === 'board' ?
            <DndContext sensors={sensors} collisionDetection={args => {
              const hits = pointerWithin(args);
              return hits.sort((a, b) => Number(String(a.id).startsWith('stage-')) - Number(String(b.id).startsWith('stage-')));
            }} onDragStart={event => setActive(tasks.find(task => task.id === event.active.id) ?? null)}
              onDragEnd={drop} onDragCancel={() => setActive(null)}>
              <div className="board">{columns.map((cards, stage) => <Column key={stage} stage={stage} tasks={cards} add={() => open('new')}>
                {cards.map(task => renderCard(task, true))}
              </Column>)}</div>
              <DragOverlay style={{ pointerEvents: 'none' }}>{active && <div className="drag-preview"><strong>{active.title}</strong></div>}</DragOverlay>
            </DndContext> :
            <div className="agenda">{([{ label: 'Overdue', cards: late }, { label: 'Due today', cards: due }, { label: 'Upcoming', cards: upcoming }, { label: 'To Do', cards: columns[0] }]).map(({ label, cards }) =>
              <section key={label}><h2>{label} <span className="count">{cards.length}</span></h2>
                {cards.length ? cards.map(task => renderCard(task)) : <p className="empty">No tasks</p>}</section>)}</div>}
        </>}
    </main>

    {confirmation && <ConfirmMove {...confirmation} close={() => setConfirmation(null)} confirm={due => {
      setConfirmation(null);
      move(confirmation, 'move', true, due);
    }} />}
    {editor && <Editor error={editorError} task={editor === 'new' ? undefined : editor} busy={!!pending} close={() => !pending && setEditor(null)}
      save={values => void mutate(editor === 'new' ? 'new' : editor.id, async () => {
        const updated = editor === 'new' ? await request<Task>('', 'POST', { ...emptyFields, ...values, id: crypto.randomUUID() }) :
          await request<Task>('/' + editor.id, 'PATCH', { ...values, version: editor.version });
        upsert(updated);
        setEditor(null);
        setNotice({ text: editor === 'new' ? 'Task created' : 'Changes saved' });
      }, true)}
      remove={() => editor !== 'new' && void mutate(editor.id, async () => {
        await request('/' + editor.id, 'DELETE', { version: editor.version });
        setTasks(current => current.filter(task => task.id !== editor.id));
        setEditor(null);
        setNotice({ text: 'Task deleted' });
      }, true)}
      restart={() => editor !== 'new' && void mutate(editor.id, async () => {
        const updated = await request<Task>('/' + editor.id + '/restart', 'POST', { version: editor.version });
        upsert(updated);
        setEditor(null);
        setNotice({ text: 'Schedule reset' });
      }, true)} />}
    {notice && <div className="toast" role={notice.error ? 'alert' : 'status'}>
      <span>{notice.text}</span>
      {notice.undo && <button onClick={() => undo(notice.undo!)} disabled={!!pending}>Undo</button>}
      <button className="icon plain" onClick={() => setNotice(null)} aria-label="Dismiss message"><Icon name="close" size={16} /></button>
    </div>}
    {celebration && <Celebration key={celebration.key} big={celebration.big} />}
  </>;
}

type Page = 'boot' | 'landing' | 'auth' | 'dashboard';
const authHashes = new Set(['signin', 'signup', 'verify', 'forgot']);

function routeFromLocation(): Page {
  if (location.pathname === '/dashboard') return 'dashboard';
  if (authHashes.has(location.hash.slice(1))) return 'auth';
  if (location.pathname === '/signin' || location.pathname === '/signup') return 'auth';
  return 'landing';
}

function PublicApp() {
  const [page, setPage] = useState<Page>('boot');
  const [oauthError, setOauthError] = useState('');

  useEffect(() => {
    let active = true;
    async function resolvePage() {
      try {
        await finishSignIn();
      } catch (error) {
        if (!active) return;
        const message = error instanceof Error ? error.message : 'Sign-in could not be completed.';
        history.replaceState(null, '', '/#signin');
        setOauthError(message);
        setPage('auth');
        return;
      }
      if (!active) return;
      if (cloud && signedIn()) {
        if (location.pathname !== '/dashboard') history.replaceState(null, '', '/dashboard');
        setPage('dashboard');
        return;
      }
      if (cloud && location.pathname === '/dashboard') {
        history.replaceState(null, '', '/#signin');
        setPage('auth');
        return;
      }
      if (location.pathname === '/signin' || location.pathname === '/signup') {
        history.replaceState(null, '', '/#' + location.pathname.slice(1));
      }
      setPage(routeFromLocation());
    }

    void resolvePage();
    function onNavigate() {
      if (cloud && signedIn() && location.pathname !== '/dashboard') {
        history.replaceState(null, '', '/dashboard');
        setPage('dashboard');
      } else setPage(routeFromLocation());
    }
    window.addEventListener('hashchange', onNavigate);
    window.addEventListener('popstate', onNavigate);
    return () => {
      active = false;
      window.removeEventListener('hashchange', onNavigate);
      window.removeEventListener('popstate', onNavigate);
    };
  }, []);

  if (page === 'boot') return <main className="landing-loading" aria-label="Loading ReviseLoop" />;
  if (page === 'dashboard') return <App />;
  if (page === 'auth') return <AuthScreen oauthError={oauthError || undefined} onSignedIn={async () => {
    history.replaceState(null, '', '/dashboard');
    setPage('dashboard');
  }} />;
  return <LandingPage />;
}

createRoot(document.getElementById('root')!).render(<PublicApp />);
