export const stages = ['To Do', 'Day 1', 'Day 4', 'Day 7', 'Day 11', 'Mastered'];
const offsets = [null, 1, 4, 7, 11, null];

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function localDate(now, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}

export function addDays(date, days) {
  const result = new Date(date + 'T00:00:00Z');
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function fields(input) {
  const result = {};
  for (const [field, limit] of Object.entries({ title: 120, notes: 3000, resource: 2048, category: 40 })) {
    const value = input[field] ?? '';
    if (typeof value !== 'string' || value.trim().length > limit) {
      throw new RequestError(400, 'Invalid ' + field);
    }
    result[field] = value.trim();
  }
  if (!result.title) throw new RequestError(400, 'A title is required');
  if (result.resource && !/^https?:\/\//i.test(result.resource)) {
    throw new RequestError(400, 'Use an HTTP or HTTPS resource URL');
  }
  if (result.resource && !URL.canParse(result.resource)) {
    throw new RequestError(400, 'Enter a valid resource URL');
  }
  return result;
}

// Keep generated positions inside the same fractional-index interval.
export function initialRank(milliseconds, id) {
  return 'a0' + milliseconds.toString(36).padStart(10, '0') + id.replaceAll('-', '') + 'V';
}

export function createTask(input, now) {
  return {
    ...fields(input), id: input.id, stage: 0, version: 0, order: initialRank(now.getTime(), input.id),
    createdAt: now.toISOString(), updatedAt: now.toISOString(), timeZone: null,
    solved: null, solvedAt: null, due: null, masteredAt: null, history: [], movements: [],
  };
}

function completionDate(now, timeZone) {
  if (typeof timeZone !== 'string' || timeZone.length > 100) {
    throw new RequestError(400, 'Invalid timezone');
  }
  try {
    return localDate(now, timeZone);
  } catch {
    throw new RequestError(400, 'Invalid timezone');
  }
}

function workflow(task) {
  return {
    stage: task.stage, solved: task.solved, solvedAt: task.solvedAt ?? null, due: task.due,
    masteredAt: task.masteredAt ?? null, order: task.order, timeZone: task.timeZone ?? null,
    historyLength: task.history.length,
  };
}

function normalize(task) {
  if (task.movements) return task;
  const { lastMove, ...existing } = task;
  const lastCompletion = task.history.at(-1);
  const oldState = lastMove ?? (lastCompletion?.version === task.version && lastCompletion.previous
    ? { ...lastCompletion.previous, historyLength: task.history.length - 1 }
    : null);
  const previous = oldState && {
    solvedAt: null, masteredAt: null, timeZone: null, ...oldState,
  };
  const movements = previous ? [{
    id: task.id + '-legacy-' + task.version, type: 'legacy',
    fromStage: previous.stage, toStage: task.stage,
    scheduledDueDate: task.history.length > previous.historyLength ? previous.due : task.due,
    actualCompletedAt: task.history.length > previous.historyLength ? lastCompletion.at : null,
    previous, result: workflow(task), createdAt: null, skippedStages: [], undoneAt: null,
  }] : [];
  return {
    updatedAt: null, timeZone: null, solvedAt: null, masteredAt: null, ...existing, movements,
  };
}

function stageDates(task) {
  const dates = {};
  function remember(state) {
    if (state?.due && !dates[state.stage]) dates[state.stage] = state.due;
  }
  for (let i = task.movements.length - 1; i >= 0; i--) {
    const event = task.movements[i];
    if (event.undoneAt) continue;
    if (event.type === 'restart' || (event.toStage === 0 && event.fromStage !== 0)) return dates;
    remember(event.result);
    remember(event.previous);
  }
  for (let i = task.history.length - 1; i >= 0; i--) remember(task.history[i].previous);
  return dates;
}

export function taskForClient(stored) {
  const task = normalize(stored);
  return {
    ...task, canUndo: task.movements.some(event => !event.undoneAt),
    priorStageDates: stageDates(task),
  };
}

function manualDue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new RequestError(400, 'Choose a valid revision due date');
  }
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RequestError(400, 'Choose a valid revision due date');
  }
  return value;
}

export function changeTask(stored, action, input, now) {
  if (input.version !== stored.version) throw new RequestError(409, 'This card has changed. Refresh and try again.');
  const task = normalize(stored);
  const timestamp = now.toISOString();
  const updated = { ...task, version: task.version + 1, updatedAt: timestamp };
  if (action === 'edit') return { ...updated, ...fields(input) };

  if (action === 'undo') {
    const index = task.movements.findLastIndex(event => !event.undoneAt);
    if (index === -1) throw new RequestError(409, 'This change can no longer be undone.');
    const event = task.movements[index];
    const { historyLength, ...previous } = event.previous;
    const movements = task.movements.with(index, { ...event, undoneAt: timestamp });
    return {
      ...updated, ...previous, movements,
      history: event.previousHistory ?? task.history.slice(0, historyLength),
    };
  }

  function moved(result, { completed = false, skippedStages = [], previousHistory } = {}) {
    const next = { ...updated, ...result };
    next.movements = [...task.movements, {
      id: crypto.randomUUID(), type: action,
      fromStage: task.stage, toStage: next.stage, scheduledDueDate: completed ? task.due : next.due,
      actualCompletedAt: completed ? timestamp : null,
      previous: workflow(task), result: workflow(next), createdAt: timestamp,
      skippedStages, undoneAt: null,
      ...(previousHistory && { previousHistory }),
    }];
    return next;
  }

  if (action === 'restart') {
    if (task.stage !== 0 || (!task.solved && !task.history.length)) {
      throw new RequestError(400, 'Return the card to To Do before restarting its schedule');
    }
    return moved({ solved: null, solvedAt: null, due: null, timeZone: null, history: [] }, { previousHistory: task.history });
  }

  if (action === 'reorder') {
    if (typeof input.order !== 'string' || input.order.length > 256 || !/^a0[0-9A-Za-z]*[1-9A-Za-z]$/.test(input.order)) {
      throw new RequestError(400, 'Invalid card position');
    }
    return moved({ order: input.order });
  }

  const { stage } = input;
  const distance = stage - task.stage;
  if (action === 'advance') {
    if (task.stage >= stages.length - 1 || stage !== task.stage + 1) {
      throw new RequestError(400, 'Move the card to the next stage');
    }
  } else if (action === 'move') {
    if (!Number.isInteger(stage) || stage < 0 || stage >= stages.length || distance === 0) {
      throw new RequestError(400, 'Choose a different revision stage');
    }
    if (Math.abs(distance) > 1 && input.confirmed !== true) {
      throw new RequestError(400, 'Confirm the move before skipping stages');
    }
  } else {
    throw new RequestError(400, 'Invalid task change');
  }

  const completed = distance === 1;
  const today = completed ? completionDate(now, input.timeZone) : null;
  const offset = offsets[stage];
  const due = offset === null ? null : completed ? addDays(today, offset) :
    (distance < 0 ? stageDates(task)[stage] : undefined) ?? manualDue(input.due);
  const firstSolve = completed && stage === 1;
  const skippedStages = stages.map((_, index) => index)
    .filter(index => index > Math.min(task.stage, stage) && index < Math.max(task.stage, stage));
  if (distance < 0) skippedStages.reverse();

  return moved({
    stage, due, order: initialRank(now.getTime(), task.id),
    solved: stage === 0 ? null : firstSolve ? today : task.solved,
    solvedAt: stage === 0 ? null : firstSolve ? timestamp : task.solvedAt,
    masteredAt: stage === stages.length - 1 ? timestamp : null,
    timeZone: stage === 0 ? null : completed ? input.timeZone : task.timeZone,
    history: completed ? [...task.history, { at: timestamp, version: updated.version, stage: task.stage }] : task.history,
  }, { completed, skippedStages });
}
