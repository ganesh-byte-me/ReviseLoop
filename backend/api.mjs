import { changeTask, createTask, RequestError, taskForClient } from './domain.mjs';

const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function createApi(store, clock = () => new Date()) {
  return async ({ owner, method, path, body }) => {
    try {
      if (typeof owner !== 'string' || !owner) throw new RequestError(401, 'Sign in to continue');
      if (method === 'GET' && path === '/tasks') {
        return { status: 200, data: (await store.list(owner)).map(taskForClient) };
      }
      let input;
      try {
        if (body?.length > 16000) throw new Error();
        input = body ? JSON.parse(body) : {};
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error();
      } catch {
        throw new RequestError(400, 'Invalid request body');
      }
      if (method === 'POST' && path === '/tasks') {
        if (typeof input.id !== 'string' || !idPattern.test(input.id)) throw new RequestError(400, 'Invalid task ID');
        const task = createTask(input, clock());
        if (!await store.put(owner, task, null)) throw new RequestError(409, 'This task already exists');
        return { status: 201, data: taskForClient(task) };
      }
      const [, id, route] = /^\/tasks\/([^/]+)(?:\/(advance|move|undo|reorder|restart))?$/.exec(path) ?? [];
      const action = method === 'POST' ? route : method === 'PATCH' && !route ? 'edit' : null;
      const deleting = method === 'DELETE' && !route;
      if (!idPattern.test(id) || (!action && !deleting)) throw new RequestError(404, 'Task not found');
      const task = await store.get(owner, id);
      if (!task) throw new RequestError(404, 'Task not found');
      if (input.version !== task.version) throw new RequestError(409, 'This card has changed. Refresh and try again.');
      const updated = deleting ? null : changeTask(task, action, input, clock());
      const sizeLimit = action === 'undo' || action === 'edit' ? 400000 : 390000;
      if (updated && Buffer.byteLength(JSON.stringify(updated)) > sizeLimit) {
        throw new RequestError(409, 'This card has reached its history limit. Create a new card to continue.');
      }
      const saved = deleting
        ? await store.remove(owner, id, task.version)
        : await store.put(owner, updated, task.version);
      if (!saved) throw new RequestError(409, 'This card has changed. Refresh and try again.');
      return { status: 200, data: updated && taskForClient(updated) };
    } catch (error) {
      if (error instanceof RequestError) return { status: error.status, data: { message: error.message } };
      console.error(error);
      return { status: 500, data: { message: 'Could not save your changes. Try again.' } };
    }
  };
}
