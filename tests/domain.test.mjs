import test from 'node:test';
import assert from 'node:assert/strict';
import { addDays, changeTask, createTask, fields, localDate, taskForClient } from '../backend/domain.mjs';

const date = (value) => new Date(value);
const first = date('2026-12-08T20:00:00Z');
const make = () => createTask({ id: 'fixture', title: 'Graph traversal' }, first);
const next = (task, time, timeZone = 'America/Los_Angeles') =>
  changeTask(task, 'advance', { version: task.version, stage: task.stage + 1, timeZone }, time);

test('expanding intervals match on-time and late December completions', () => {
  const day1 = next(make(), first);
  assert.equal(day1.solved, '2026-12-08');
  assert.equal(day1.solvedAt, first.toISOString());
  assert.equal(day1.due, '2026-12-09');
  const day4 = next(day1, date('2026-12-09T20:00:00Z'));
  const day7 = next(day4, date('2026-12-13T20:00:00Z'));
  const day11 = next(day7, date('2026-12-20T20:00:00Z'));
  assert.deepEqual([day4.due, day7.due, day11.due], ['2026-12-13', '2026-12-20', '2026-12-31']);
  const late = next(day1, date('2026-12-10T20:00:00Z'));
  assert.equal(late.due, '2026-12-14');
  assert.equal(late.movements.at(-1).scheduledDueDate, '2026-12-09');
  assert.equal(late.movements.at(-1).actualCompletedAt, '2026-12-10T20:00:00.000Z');
  assert.equal(next(day7, date('2026-12-16T20:00:00Z')).due, '2026-12-27');
  const finishTime = date('2026-12-31T20:00:00Z');
  const finished = next(day11, finishTime);
  assert.equal(finished.stage, 5);
  assert.equal(finished.due, null);
  assert.equal(finished.masteredAt, finishTime.toISOString());
  assert.equal(finished.history.length, 5);
  assert.throws(() => next(finished, first), /next stage/);
});

test('calendar math handles midnight differences, DST, leap day and year boundaries', () => {
  const instant = date('2026-03-08T07:45:00Z');
  assert.equal(localDate(instant, 'America/Los_Angeles'), '2026-03-07');
  assert.equal(localDate(instant, 'Asia/Kolkata'), '2026-03-08');
  assert.equal(next(make(), instant, 'America/Los_Angeles').due, '2026-03-08');
  assert.equal(next(make(), instant, 'Asia/Kolkata').due, '2026-03-09');
  assert.equal(addDays('2026-03-08', 1), '2026-03-09');
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(addDays('2026-12-31', 4), '2027-01-04');
});

test('undo restores date, stage and position while invalidating old write versions', () => {
  const task = make();
  const moved = next(task, first);
  const restored = changeTask(moved, 'undo', { version: moved.version }, first);
  assert.deepEqual(workflow(restored), workflow(task));
  assert.equal(restored.version, 2);
  assert.equal(restored.movements.at(-1).undoneAt, first.toISOString());
  assert.throws(() => changeTask(restored, 'undo', { version: 2 }, first), /no longer/);
  assert.throws(() => changeTask(restored, 'advance', { version: 0, stage: 1, timeZone: 'UTC' }, first), /changed/);
  assert.throws(() => changeTask(restored, 'advance', { version: 2, stage: 3, timeZone: 'UTC' }, first), /next stage/);
  assert.throws(() => next(task, first, 'Invalid/Zone'), /timezone/);
});

test('task input is trimmed and resource links accept only HTTP or HTTPS', () => {
  assert.equal(fields({ title: '  A card ', resource: 'http://example.org' }).title, 'A card');
  assert.equal(fields({ title: 'A card', resource: 'https://example.org' }).resource, 'https://example.org');
  assert.throws(() => fields({ title: ' ' }), /required/);
  assert.throws(() => fields({ title: 'A card', resource: 'javascript:alert(1)' }), /HTTP/);
  assert.throws(() => fields({ title: 'A card', resource: 'https://[' }), /valid resource/);
});

function workflow({ stage, due, solved, solvedAt, masteredAt, order, history }) {
  return { stage, due, solved, solvedAt, masteredAt, order, history };
}

test('backward moves restore stage schedules and undo restores the previous workflow', () => {
  const late = date('2026-12-20T20:00:00Z');
  const initial = next(make(), first);
  const day4 = next(initial, late);
  const day1 = changeTask(day4, 'move', { version: day4.version, stage: 1 }, late);
  assert.equal(day1.due, '2026-12-09');
  assert.equal(day1.solved, '2026-12-08');
  assert.deepEqual(day1.history, day4.history);
  assert.equal(day1.movements.at(-1).actualCompletedAt, null);
  const restored = changeTask(day1, 'undo', { version: day1.version }, late);
  assert.deepEqual(workflow(restored), workflow(day4));

  const todo = changeTask(day1, 'move', { version: day1.version, stage: 0 }, late);
  assert.equal(todo.due, null);
  assert.equal(todo.solved, null);
  assert.equal(next(todo, late).due, '2026-12-21');
  const restarted = changeTask(todo, 'restart', { version: todo.version }, late);
  assert.deepEqual(restarted.history, []);
  assert.deepEqual(workflow(changeTask(restarted, 'undo', { version: restarted.version }, late)), workflow(todo));
  assert.throws(() => changeTask(day1, 'restart', { version: day1.version }, late), /To Do/);
});

test('manual moves validate missing dates and record skipped stages without completion', () => {
  const task = make();
  const move = (current, stage, confirmed = false, due) =>
    changeTask(current, 'move', { version: current.version, stage, confirmed, due, timeZone: 'America/Los_Angeles' }, first);
  assert.throws(() => move(task, 3), /Confirm/);
  for (const invalid of [0, -1, 6, 1.5, '1', null]) {
    assert.throws(() => move(task, invalid, true), /different revision stage/);
  }
  for (const invalid of [undefined, '12/15/2026', '2026-02-30']) {
    assert.throws(() => move(task, 3, true, invalid), /valid revision due date/);
  }
  const day7 = move(task, 3, true, '2026-12-15');
  assert.equal(day7.due, '2026-12-15');
  assert.equal(day7.solved, null);
  assert.deepEqual(day7.history, []);
  assert.deepEqual(day7.movements.at(-1).skippedStages, [1, 2]);
  assert.equal(day7.movements.at(-1).actualCompletedAt, null);
  const manualMastered = move(day7, 5, true);
  assert.equal(manualMastered.due, null);
  assert.deepEqual(manualMastered.history, []);
  assert.throws(() => move(manualMastered, 1), /Confirm/);
  assert.throws(() => move(manualMastered, 1, true), /valid revision due date/);
  const day1 = move(manualMastered, 1, true, '2026-12-09');
  assert.equal(day1.due, '2026-12-09');
  assert.deepEqual(day1.movements.at(-1).skippedStages, [4, 3, 2]);
  assert.deepEqual(day1.history, []);
  assert.equal(move(task, 1).history.length, 1);
  assert.equal(move(day1, 3, true, '2026-12-22').due, '2026-12-22');
});

test('legacy cards retain the stored deadline and old undo snapshot', () => {
  const task = make();
  const legacy = {
    id: task.id, title: task.title, createdAt: task.createdAt, version: 1, order: task.order,
    stage: 1, solved: '2026-12-08', due: '2026-12-09',
    history: [{ version: 1, at: first.toISOString(), previous: { stage: 0, solved: null, due: null, order: task.order } }],
  };
  assert.equal(taskForClient(legacy).due, legacy.due);
  assert.equal(taskForClient(legacy).canUndo, true);
  assert.equal(legacy.movements, undefined);
  assert.equal(next(legacy, date('2026-12-10T20:00:00Z')).due, '2026-12-14');
  assert.deepEqual(workflow(changeTask(legacy, 'undo', { version: 1 }, first)), workflow(task));
});
