import { randomUUID } from 'node:crypto';
import { addDays, changeTask, createTask, localDate } from './domain.mjs';

const examples = [
  ['Binary search patterns', 'Practice finding the first or last valid index.', 'Algorithms', 0],
  ['CSS grid layouts', 'Build a responsive card grid.', 'Frontend', 0],
  ['React useEffect', 'Review dependencies and cleanup.', 'Frontend', 1],
  ['SQL window functions', 'Practice ranking and running totals.', 'Databases', 2],
  ['HTTP caching', 'Compare Cache-Control and ETags.', 'Web', 2],
  ['Graph traversal', 'Trace BFS and DFS on paper.', 'Algorithms', 3],
  ['Closures in JavaScript', 'Explain lexical scope with an example.', 'JavaScript', 4],
  ['Git rebase', 'Practice resolving a rebase conflict.', 'Tools', 5],
];

export function demoTasks(now = new Date()) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const today = localDate(now, timeZone);
  return Object.fromEntries(examples.map(([title, notes, category, stage], index) => {
    const id = randomUUID();
    const solvedDay = addDays(today, -[0, 1, 5, 5, 8, 12][stage]);
    const solvedAt = new Date(solvedDay + 'T12:00:00');
    const created = new Date(solvedAt.getTime() - 86400000 + index * 1000);
    let task = createTask({ id, title, notes, category }, created);
    for (let next = 1; next <= stage; next++) {
      task = changeTask(task, 'advance', { version: task.version, stage: next, timeZone }, solvedAt);
    }
    return ['local/' + id, task];
  }));
}
