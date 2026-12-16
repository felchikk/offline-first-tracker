import {
  getOutbox,
  removeOp,
  updateOp,
  putTask,
  getAllTasks
} from './db.js';

let isSyncing = false;

async function markTaskSynced(taskId, remainingQueue) {
  const hasNewerOps = remainingQueue.some(function (op) {
    return op.taskId === taskId;
  });
  if (hasNewerOps) return;

  const tasks = await getAllTasks();
  const task = tasks.find(function (t) {
    return t.id === taskId;
  });
  if (!task) return;
  if (task.syncStatus === 'synced') return;

  task.syncStatus = 'synced';
  await putTask(task);
}

async function sendOperation(op, remainingQueue) {
  try {
    let response;
    if (op.type === 'CREATE') {
      response = await fetch('/api/tasks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.payload)
      });
    } else if (op.type === 'UPDATE') {
      response = await fetch('/api/tasks/' + op.taskId, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.payload)
      });
    } else if (op.type === 'DELETE') {
      response = await fetch('/api/tasks/' + op.taskId, {
        method: 'DELETE'
      });
    } else {
      return { ok: true };
    }

    if (response && response.status >= 500) {
      return { ok: false, network: true };
    }
    if (response && response.status === 404 && op.type === 'PATCH') {
      return { ok: true };
    }
    if (response && !response.ok && response.status !== 404) {
      return { ok: false, network: true };
    }

    await markTaskSynced(op.taskId, remainingQueue);
    return { ok: true };
  } catch (e) {
    return { ok: false, network: true };
  }
}

export async function syncOutbox(logFn) {
  if (isSyncing) return { skipped: true };
  if (!navigator.onLine) return { skipped: true, offline: true };

  isSyncing = true;
  let sent = 0;
  let errors = 0;

  try {
    while (true) {
      const queue = await getOutbox();
      if (queue.length === 0) break;

      const op = queue[0];
      const remaining = queue.slice(1);
      const result = await sendOperation(op, remaining);

      if (!result.ok) {
        errors++;
        op.retries = (op.retries || 0) + 1;
        op.lastAttempt = Date.now();
        await updateOp(op);
        if (logFn) logFn('Ошибка сети при отправке ' + op.type + ' (' + op.taskId + ')');
        break;
      }

      await removeOp(op.opId);
      sent++;
      if (logFn) logFn('Отправлено: ' + op.type + ' (' + op.taskId + ')');
    }
  } finally {
    isSyncing = false;
  }

  if (logFn && (sent > 0 || errors > 0)) {
    logFn('Синхронизация завершена: отправлено ' + sent + ', ошибок ' + errors);
  }

  return { sent: sent, errors: errors };
}