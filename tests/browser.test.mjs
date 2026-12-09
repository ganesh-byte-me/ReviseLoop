import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { addDays, localDate } from '../backend/domain.mjs';

const base = 'http://127.0.0.1:15173';
const timeZone = 'America/Los_Angeles';

test('browser acceptance across the local API, disk, drag and revision views', { timeout: 45000 }, async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'reviseloop-browser-'));
  let server;
  let browser;
  async function stop() {
    if (server?.exitCode === null && server.signalCode === null) {
      server.kill();
      await once(server, 'exit');
    }
  }
  t.after(async () => {
    await browser?.close();
    await stop();
    await rm(folder, { recursive: true, force: true });
  });
  async function start() {
    server = spawn(process.execPath, ['backend/dev.mjs'], {
      env: { ...process.env, REVISE_DATA_DIR: folder, REVISE_PORT: '15173', REVISE_API_PORT: '18787' },
    });
    let output = '';
    server.stderr.on('data', value => { output += value; });
    await new Promise((resolve, reject) => {
      const exited = () => reject(new Error(output || 'Local server exited before it was ready.'));
      server.once('exit', exited);
      server.stdout.on('data', value => {
        if (value.toString().includes('15173')) {
          server.off('exit', exited);
          resolve();
        }
      });
    });
  }
  const today = localDate(new Date(), timeZone);
  await start();
  browser = await chromium.launch({
    executablePath: process.env.REVISE_BROWSER_PATH,
    headless: true,
  });
  const page = await browser.newPage({ locale: 'en-US', timezoneId: timeZone, reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const api = async () => (await page.request.get(base + '/api/tasks')).json();
  const column = (name) => page.getByRole('region', { name, exact: true });
  const task = async (title) => (await api()).find(task => task.title === title);
  const card = (title) => page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  async function expectDueLabel(title, date) {
    const label = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date));
    const deadline = card(title).locator('time');
    assert.equal(await deadline.textContent(), 'Due by ' + label);
    assert.equal(await deadline.getAttribute('datetime'), date);
  }
  const inColumn = (stage, title) => column(stage).getByRole('heading', { name: title, exact: true }).waitFor();
  const board = () => page.getByRole('button', { name: 'Board', exact: true }).click();
  const showToday = () => page.getByRole('button', { name: 'Today', exact: true }).click();
  const undo = () => page.getByRole('button', { name: 'Undo', exact: true }).click();
  const stat = (label) => page.locator('.stat').filter({ has: page.getByText(label, { exact: true }) }).locator('strong').textContent();
  async function counters(expected) {
    const names = ['Total tasks', 'Pending', 'To Do', 'Due today', 'Overdue', 'Upcoming', 'Mastered'];
    const actual = {};
    for (const name of names) actual[name] = Number(await stat(name));
    for (const [name, value] of Object.entries(expected)) assert.equal(actual[name], value, name);
    assert.equal(actual['Total tasks'], actual.Pending + actual.Mastered);
    assert.equal(actual.Pending, actual['To Do'] + actual['Due today'] + actual.Overdue + actual.Upcoming);
  }
  const fireworks = page.locator('canvas.fireworks');
  const waitForPaint = (zones) => page.waitForFunction(zones => {
    const canvas = document.querySelector('canvas.fireworks');
    if (!canvas) return false;
    const { width, height } = canvas;
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    return zones.every(([left, top, right, bottom]) => {
      for (let y = Math.floor(top * height); y < bottom * height; y += 4) {
        for (let x = Math.floor(left * width); x < right * width; x += 4) {
          if (data[(y * width + x) * 4 + 3] > 75) return true;
        }
      }
      return false;
    });
  }, zones, { timeout: 3500, polling: 50 });
  const progress = ({ stage, solved, due, order, history }) => ({ stage, solved, due, order, history });
  async function create(title, resource = '') {
    await page.getByRole('button', { name: 'New task' }).click();
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Category').fill('Algorithms');
    if (resource) await page.getByLabel('Resource URL').fill(resource);
    await page.getByRole('button', { name: 'Create task' }).click();
    await column('To Do').getByRole('heading', { name: title }).waitFor();
  }
  async function drag(title, to) {
    const handle = page.getByRole('button', { name: 'Drag ' + title });
    await handle.click({ trial: true });
    const source = await handle.boundingBox();
    const target = await to.boundingBox();
    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(target.x + target.width / 2, target.y + Math.min(75, target.height / 2), { steps: 12 });
    await page.mouse.up();
    // dnd-kit suppresses document clicks for 50 ms after a pointer drop.
    await page.waitForTimeout(60);
  }

  await page.goto(base + '/dashboard');
  await create('Graph traversal', 'https://example.org/graph');
  await create('Binary search');
  await create('Sorting');
  await create('SQL joins');
  await create('Promises');
  await counters({ 'Total tasks': 5, Pending: 5, 'To Do': 5, 'Due today': 0, Overdue: 0, Upcoming: 0, Mastered: 0 });
  assert.equal(await page.getByRole('button', { name: 'Undo Promises' }).isDisabled(), true);
  const originalOrder = await column('To Do').getByRole('heading', { level: 3 }).allTextContents();
  const originalSorting = await task('Sorting');
  await drag('Sorting', column('To Do').getByRole('article').filter({ hasText: 'Graph traversal' }));
  await page.waitForFunction(async () => {
    const response = await fetch('/api/tasks');
    const tasks = await response.json();
    return tasks.find(task => task.title === 'Sorting').version === 1;
  });
  assert.equal(await column('To Do').getByRole('heading', { level: 3 }).first().textContent(), 'Sorting');
  await undo();
  await page.getByText('Change undone', { exact: true }).waitFor({ timeout: 5000 });
  assert.equal((await task('Sorting')).order, originalSorting.order);
  assert.deepEqual(await column('To Do').getByRole('heading', { level: 3 }).allTextContents(), originalOrder);

  await drag('Binary search', column('Day 7'));
  await page.getByRole('heading', { name: 'Skip stages?' }).waitFor();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal((await task('Binary search')).stage, 0);
  await drag('Binary search', column('Day 7'));
  await page.getByLabel('Revision due date').fill(addDays(today, 7));
  await page.getByRole('button', { name: 'Move to Day 7' }).click();
  await inColumn('Day 7', 'Binary search');
  const skipped = await task('Binary search');
  assert.deepEqual(skipped.history, []);
  assert.deepEqual(skipped.movements.at(-1).skippedStages, [1, 2]);
  assert.equal(skipped.due, addDays(today, 7));
  await undo();
  await inColumn('To Do', 'Binary search');

  const beforeComplete = await task('Graph traversal');
  const complete = page.getByRole('button', { name: 'Complete Graph traversal' });
  await complete.focus();
  await page.keyboard.press('Enter');
  await inColumn('Day 1', 'Graph traversal');
  await counters({ 'To Do': 4, Upcoming: 1, Pending: 5 });
  await page.reload();
  await inColumn('Day 1', 'Graph traversal');
  await expectDueLabel('Graph traversal', addDays(today, 1));
  assert.equal(await page.getByRole('button', { name: 'Undo Graph traversal' }).isEnabled(), true);
  await page.getByRole('button', { name: 'Undo Graph traversal' }).focus();
  await page.keyboard.press('Enter');
  await inColumn('To Do', 'Graph traversal');
  assert.deepEqual(progress(await task('Graph traversal')), progress(beforeComplete));
  await complete.click();
  await inColumn('Day 1', 'Graph traversal');
  await drag('Binary search', column('Day 1'));
  await column('Day 1').getByRole('heading', { name: 'Binary search' }).waitFor();
  const saved = await api();
  for (const title of ['Graph traversal', 'Binary search']) {
    const task = saved.find(task => task.title === title);
    assert.equal(task.stage, 1);
    assert.equal(task.solved, today);
    assert.equal(task.due, addDays(today, 1));
  }
  assert.equal(await fireworks.count(), 0);
  await undo();
  await inColumn('To Do', 'Binary search');

  const day1 = await task('Graph traversal');
  await drag('Graph traversal', column('To Do'));
  await inColumn('To Do', 'Graph traversal');
  const moved = await task('Graph traversal');
  assert.equal(moved.due, null);
  assert.equal(moved.solved, null);
  assert.deepEqual(moved.history, day1.history);
  await showToday();
  await card('Graph traversal').waitFor();
  assert.equal(await card('Graph traversal').locator('time').count(), 0);
  await counters({ Upcoming: 0, 'To Do': 5 });
  await undo();
  await card('Graph traversal').waitFor();
  assert.deepEqual(progress(await task('Graph traversal')), progress(day1));
  await expectDueLabel('Graph traversal', day1.due);
  await board();
  await drag('Graph traversal', column('To Do'));
  await inColumn('To Do', 'Graph traversal');

  await stop();
  await start();
  await page.reload();
  await inColumn('To Do', 'Graph traversal');
  assert.equal((await task('Graph traversal')).due, null);
  assert.equal((await task('Graph traversal')).solved, null);
  const otherBrowser = await browser.newPage({ timezoneId: timeZone });
  await otherBrowser.goto(base + '/dashboard');
  await otherBrowser.getByRole('heading', { name: 'Graph traversal' }).waitFor();
  assert.equal(await otherBrowser.getByRole('button', { name: 'Undo Graph traversal' }).isEnabled(), true);
  await otherBrowser.close();
  assert.equal(await page.getByRole('link', { name: 'Resource' }).getAttribute('href'), 'https://example.org/graph');

  await drag('SQL joins', column('Day 4'));
  await page.getByLabel('Revision due date').fill(today);
  await page.getByRole('button', { name: 'Move to Day 4' }).click();
  await inColumn('Day 4', 'SQL joins');
  await counters({ 'Due today': 1, Overdue: 0 });
  const sqlBeforeBack = await task('SQL joins');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await drag('SQL joins', column('Day 1'));
  const overdueDate = addDays(today, -2);
  await page.getByLabel('Revision due date').fill(overdueDate);
  await page.getByRole('button', { name: 'Move to Day 1' }).click();
  await inColumn('Day 1', 'SQL joins');
  await page.reload();
  await inColumn('Day 1', 'SQL joins');
  await showToday();
  await counters({ 'Due today': 0, Overdue: 1 });
  assert.equal(await card('SQL joins').locator('time').getAttribute('datetime'), overdueDate);
  assert.equal(await fireworks.count(), 0);
  await page.getByRole('button', { name: 'Undo SQL joins' }).click();
  await card('SQL joins').locator('.date.due').waitFor();
  await counters({ 'Due today': 1, Overdue: 0 });
  assert.deepEqual(progress(await task('SQL joins')), progress(sqlBeforeBack));
  await board();

  await page.getByRole('button', { name: 'Edit Graph traversal' }).click();
  await page.getByRole('button', { name: 'Restart schedule' }).click();
  await page.getByRole('heading', { name: 'Restart schedule?' }).waitFor();
  await page.getByRole('button', { name: 'Restart schedule' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.equal((await task('Graph traversal')).solved, null);
  assert.deepEqual((await task('Graph traversal')).history, []);

  await page.getByRole('button', { name: 'Edit Binary search' }).click();
  await page.getByLabel('Title').fill('Binary search bounds');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.getByRole('heading', { name: 'Binary search bounds' }).waitFor();
  await page.getByRole('button', { name: 'Edit Binary search bounds' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('heading', { name: 'Delete task?' }).waitFor();
  await page.getByRole('button', { name: 'Delete task' }).click();
  await page.getByRole('heading', { name: 'Binary search bounds' }).waitFor({ state: 'detached' });
  await counters({ 'Total tasks': 4, Pending: 4, 'Due today': 1 });

  const failedAdvance = '**/api/tasks/*/advance';
  await page.route(failedAdvance, route => route.fulfill({
    status: 500, json: { message: 'Could not save your changes. Try again.' },
  }));
  await complete.click();
  await page.getByRole('alert').getByText('Could not save your changes. Try again.').waitFor();
  assert.equal((await task('Graph traversal')).stage, 0);
  assert.equal(await fireworks.count(), 0);
  await page.unroute(failedAdvance);

  const promises = await task('Promises');
  const droppedResponse = '**/api/tasks/' + promises.id + '/advance';
  await page.route(droppedResponse, async route => {
    assert.equal((await route.fetch()).status(), 200);
    await route.fulfill({ status: 502, json: { message: 'Connection interrupted.' } });
  });
  await page.getByRole('button', { name: 'Complete Promises' }).click();
  await page.getByRole('alert').getByText('Connection interrupted.').waitFor();
  await inColumn('Day 1', 'Promises');
  await counters({ Upcoming: 1 });
  assert.equal(await fireworks.count(), 0);
  await page.unroute(droppedResponse);
  await page.getByRole('button', { name: 'Undo Promises' }).click();
  await inColumn('To Do', 'Promises');
  await counters({ Upcoming: 0 });

  await complete.click();
  await inColumn('Day 1', 'Graph traversal');
  await fireworks.waitFor();
  await waitForPaint([[.30, .73, .44, .99]]);
  await waitForPaint([
    [.11, .38, .19, .57], [.28, .23, .47, .49],
    [.55, .33, .75, .56], [.81, .23, .90, .39],
  ]);
  assert.equal(await fireworks.evaluate(element => getComputedStyle(element).pointerEvents), 'none');
  await fireworks.waitFor({ state: 'detached' });

  await drag('Graph traversal', column('Day 4'));
  await inColumn('Day 4', 'Graph traversal');
  assert.equal((await task('Graph traversal')).due, addDays(today, 4));
  await expectDueLabel('Graph traversal', addDays(today, 4));
  await fireworks.waitFor();
  for (const stage of ['Day 7', 'Day 11', 'Mastered']) {
    await complete.click();
    await inColumn(stage, 'Graph traversal');
  }
  assert.equal((await task('Graph traversal')).due, null);
  assert.equal(await complete.count(), 0);
  await counters({ Mastered: 1, Pending: 3 });
  await waitForPaint([[.10, .20, .29, .55], [.36, .15, .61, .39], [.72, .20, .89, .57]]);
  await fireworks.waitFor({ state: 'detached' });
  await drag('Graph traversal', column('Day 11'));
  await inColumn('Day 11', 'Graph traversal');
  await counters({ Mastered: 0, Upcoming: 1 });
  assert.equal((await task('Graph traversal')).due, addDays(today, 11));
  assert.equal(await fireworks.count(), 0);
  await page.getByRole('button', { name: 'Undo Graph traversal' }).click();
  await inColumn('Mastered', 'Graph traversal');
  await counters({ Mastered: 1, Pending: 3 });
  assert.equal(await fireworks.count(), 0);

  await page.clock.install();
  const mastered = await task('Graph traversal');
  await drag('Graph traversal', column('To Do'));
  await page.getByRole('button', { name: 'Move to To Do' }).click();
  await inColumn('To Do', 'Graph traversal');
  assert.deepEqual((await task('Graph traversal')).history, mastered.history);
  assert.equal(await fireworks.count(), 0);
  await page.getByRole('button', { name: 'Undo', exact: true }).waitFor();
  await page.clock.fastForward(8100);
  await page.getByRole('button', { name: 'Undo', exact: true }).waitFor({ state: 'detached' });
  assert.equal((await task('Graph traversal')).stage, 0);
  await page.getByRole('button', { name: 'Undo Graph traversal' }).click();
  await inColumn('Mastered', 'Graph traversal');
  assert.deepEqual(progress(await task('Graph traversal')), progress(mastered));

  const midnight = await page.evaluate(date => new Date(date + 'T23:59:58').getTime(), today);
  await page.clock.setSystemTime(midnight);
  await page.reload();
  await inColumn('Day 4', 'SQL joins');
  await counters({ 'Due today': 1, Overdue: 0 });
  await page.clock.fastForward(4000);
  await card('SQL joins').locator('.date.overdue').waitFor();
  await counters({ 'Due today': 0, Overdue: 1 });

  await page.setViewportSize({ width: 375, height: 800 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  await page.getByRole('button', { name: 'Use dark theme' }).click();
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
  assert.deepEqual(errors, []);
});
