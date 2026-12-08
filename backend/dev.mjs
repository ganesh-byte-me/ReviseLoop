import { createServer } from 'node:http';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createServer as createViteServer } from 'vite';
import { createApi } from './api.mjs';
import { demoTasks } from './demo.mjs';

const demo = process.argv.includes('--demo');
const folder = process.env.REVISE_DATA_DIR ?? (demo ? '.reviseloop/demo' : '.reviseloop');
const file = folder + '/tasks.json';
mkdirSync(folder, { recursive: true });
let tasks;
try {
  tasks = JSON.parse(readFileSync(file, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  tasks = {};
  if (demo) save(demoTasks());
}

const key = (owner, id) => owner + '/' + id;
function save(next) {
  writeFileSync(file + '.tmp', JSON.stringify(next), { flush: true, mode: 0o600 });
  renameSync(file + '.tmp', file);
  tasks = next;
}

const apiPort = Number(process.env.REVISE_API_PORT ?? 8787);
const api = createApi({
  list: (owner) => Object.entries(tasks).filter(([key]) => key.startsWith(owner + '/')).map(([, task]) => task),
  get: (owner, id) => tasks[key(owner, id)],
  put(owner, task, version) {
    const id = key(owner, task.id);
    if ((tasks[id]?.version ?? null) !== version) return false;
    save({ ...tasks, [id]: task });
    return true;
  },
  remove(owner, id, version) {
    const taskKey = key(owner, id);
    if (tasks[taskKey]?.version !== version) return false;
    const next = { ...tasks };
    delete next[taskKey];
    save(next);
    return true;
  },
});

createServer(async (req, res) => {
  if (req.method !== 'GET' && !req.headers['content-type']?.startsWith('application/json')) {
    res.writeHead(415, { 'Content-Type': 'application/json' }).end(JSON.stringify({ message: 'Use application/json' }));
    return;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16000) {
      res.writeHead(413).end();
      return;
    }
    chunks.push(chunk);
  }
  const result = await api({
    owner: 'local', method: req.method, path: req.url.replace(/^\/api/, ''),
    body: Buffer.concat(chunks).toString(),
  });
  res.writeHead(result.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(result.data));
}).listen(apiPort, '127.0.0.1');

const vite = await createViteServer({
  server: {
    host: '127.0.0.1',
    port: Number(process.env.REVISE_PORT ?? 5173),
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:' + apiPort },
  },
});
await vite.listen();
vite.printUrls();
