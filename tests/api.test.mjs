import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createApi } from '../backend/api.mjs';

function fixture() {
  const rows = new Map();
  const api = createApi({
    list: async (owner) => [...rows].filter(([key]) => key.startsWith(owner + '/')).map(([, item]) => item),
    get: async (owner, id) => rows.get(owner + '/' + id),
    put: async (owner, task, version) => {
      const key = owner + '/' + task.id;
      if ((rows.get(key)?.version ?? null) !== version) return false;
      rows.set(key, task);
      return true;
    },
    remove: async (owner, id, version) => {
      const key = owner + '/' + id;
      return rows.get(key)?.version === version && rows.delete(key);
    },
  }, () => new Date('2026-12-08T21:00:00Z'));
  return (method, path, input, owner = 'alice') =>
    api({ method, path: '/tasks' + path, body: JSON.stringify(input), owner });
}

test('owner isolation applies to every task operation', async () => {
  const call = fixture();
  const id = randomUUID();
  assert.equal((await call('POST', '', { id, title: 'Private task', owner: 'bob' })).status, 201);
  assert.deepEqual((await call('GET', '', undefined, 'bob')).data, []);
  assert.equal((await call('GET', '', undefined, null)).status, 401);
  for (const [method, route] of [['POST', '/advance'], ['POST', '/move'], ['POST', '/restart'], ['POST', '/undo'], ['POST', '/reorder'], ['PATCH', ''], ['DELETE', '']]) {
    assert.equal((await call(method, '/' + id + route, { owner: 'alice', version: 0 }, 'bob')).status, 404);
  }
  assert.equal((await call('GET', '')).data[0].title, 'Private task');
});

test('simultaneous advancement and request retries persist one transition', async () => {
  const call = fixture();
  const id = randomUUID();
  await call('POST', '', { id, title: 'Algorithms' });
  assert.equal((await call('POST', '', { id, title: 'Duplicate' })).status, 409);
  const advance = () => call('POST', '/' + id + '/advance', { version: 0, stage: 1, timeZone: 'UTC' });
  assert.deepEqual((await Promise.all([advance(), advance()])).map(result => result.status).sort(), [200, 409]);
  assert.equal((await advance()).status, 409);
  const [task] = (await call('GET', '')).data;
  assert.equal(task.stage, 1);
  assert.equal(task.due, '2026-12-09');
  assert.equal(task.history.length, 1);
});

test('manual move, undo and edit use the same conditional write protections', async () => {
  const call = fixture();
  const id = randomUUID();
  const path = '/' + id;
  const { data: original } = await call('POST', '', { id, title: 'Algorithms' });
  const advance = { stage: 1, timeZone: 'UTC', version: original.version };
  assert.deepEqual((await Promise.all([
    call('POST', path + '/move', advance), call('POST', path + '/advance', advance),
  ])).map(result => result.status).sort(), [200, 409]);
  const [before] = (await call('GET', '')).data;
  const { data: moved } = await call('POST', path + '/move', { stage: 0, version: before.version });
  assert.equal(moved.solved, null);
  assert.equal(moved.due, null);
  assert.deepEqual(moved.history, before.history);

  const undo = () => call('POST', path + '/undo', { version: moved.version });
  const results = await Promise.all([undo(), undo()]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const { data: restored } = results.find(result => result.status === 200);
  assert.equal(restored.stage, before.stage);
  assert.equal(restored.order, before.order);
  assert.equal(restored.due, before.due);
  assert.deepEqual(restored.history, before.history);

  const { data: movedAgain } = await call('POST', path + '/move', { stage: 0, version: restored.version });
  const { data: edited } = await call('PATCH', path, { title: 'New title', version: movedAgain.version });
  assert.equal((await call('POST', path + '/undo', { version: movedAgain.version })).status, 409);
  const { data: afterEditUndo } = await call('POST', path + '/undo', { version: edited.version });
  assert.equal(afterEditUndo.title, 'New title');
  assert.equal(afterEditUndo.due, restored.due);
  assert.equal(afterEditUndo.solved, restored.solved);
  assert.deepEqual(afterEditUndo.history, restored.history);
  assert.equal((await call('GET', '')).data[0].title, 'New title');
});
