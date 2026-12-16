import {
  getAllTasks,
  putTask,
  deleteTaskLocal,
  replaceAllSyncedTasks,
  enqueueOp,
  getOutbox
} from './db.js';
import { syncOutbox } from './sync.js';

const netStatus = document.getElementById('netStatus');
const queueCount = document.getElementById('queueCount');
const syncBtn = document.getElementById('syncBtn');
const taskForm = document.getElementById('taskForm');
const taskTitle = document.getElementById('taskTitle');
const taskPriority = document.getElementById('taskPriority');
const taskList = document.getElementById('taskList');
const syncLog = document.getElementById('syncLog');

function addLog(text) {
  const time = new Date().toLocaleTimeString('ru-RU');
  const line = document.createElement('div');
  line.textContent = time + ' — ' + text;
  syncLog.prepend(line);
  while (syncLog.children.length > 50) {
    syncLog.removeChild(syncLog.lastChild);
  }
}

function updateNetworkBadge() {
  if (navigator.onLine) {
    netStatus.textContent = 'Онлайн';
    netStatus.className = 'badge online';
  } else {
    netStatus.textContent = 'Офлайн';
    netStatus.className = 'badge offline';
  }
}

async function updateQueueCount() {
  const queue = await getOutbox();
  queueCount.textContent = 'В очереди: ' + queue.length;
}

function renderTasks(tasks) {
  taskList.innerHTML = '';
  const sorted = tasks.slice().sort(function (a, b) {
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  for (let i = 0; i < sorted.length; i++) {
    const t = sorted[i];

    const li = document.createElement('li');
    li.className = 'task-item';

    const label = document.createElement('label');

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = !!t.done;
    checkbox.addEventListener('change', function () {
      toggleTask(t.id);
    });
    label.appendChild(checkbox);

    const titleSpan = document.createElement('span');
    titleSpan.className = 'task-title' + (t.done ? ' done' : '');
    titleSpan.textContent = t.title;
    label.appendChild(titleSpan);

    li.appendChild(label);

    const meta = document.createElement('div');
    meta.className = 'task-meta';

    const prio = document.createElement('span');
    prio.className = 'prio ' + (t.priority || 'medium');
    prio.textContent = t.priority || 'medium';
    meta.appendChild(prio);

    const sync = document.createElement('span');
    sync.className = 'sync ' + (t.syncStatus === 'pending' ? 'pending' : 'synced');
    sync.textContent = t.syncStatus === 'pending' ? 'Ожидает отправки' : 'Синхронизировано';
    meta.appendChild(sync);

    const del = document.createElement('button');
    del.className = 'delete';
    del.textContent = 'Удалить';
    del.addEventListener('click', function () {
      removeTask(t.id);
    });
    meta.appendChild(del);

    li.appendChild(meta);
    taskList.appendChild(li);
  }
}

async function refreshUI() {
  const tasks = await getAllTasks();
  renderTasks(tasks);
  await updateQueueCount();
}

function trySync() {
  return syncOutbox(addLog).then(function () {
    updateQueueCount();
  });
}

async function createTask(title, priority) {
  const task = {
    id: crypto.randomUUID(),
    title: title,
    priority: priority,
    done: false,
    updatedAt: new Date().toISOString(),
    syncStatus: 'pending'
  };

  await putTask(task);
  await enqueueOp({
    type: 'CREATE',
    taskId: task.id,
    payload: task,
    createdAt: Date.now(),
    retries: 0
  });

  addLog('Офлайн: операция CREATE добавлена в очередь (' + task.title + ')');
  await refreshUI();
  await trySync();
}

async function toggleTask(id) {
  const tasks = await getAllTasks();
  const task = tasks.find(function (t) {
    return t.id === id;
  });
  if (!task) return;

  task.done = !task.done;
  task.updatedAt = new Date().toISOString();
  task.syncStatus = 'pending';

  await putTask(task);
  await enqueueOp({
    type: 'UPDATE',
    taskId: task.id,
    payload: { done: task.done, updatedAt: task.updatedAt },
    createdAt: Date.now(),
    retries: 0
  });

  addLog('Операция UPDATE добавлена в очередь (' + task.title + ')');
  await refreshUI();
  await trySync();
}

async function removeTask(id) {
  const tasks = await getAllTasks();
  const task = tasks.find(function (t) {
    return t.id === id;
  });

  await deleteTaskLocal(id);
  await enqueueOp({
    type: 'DELETE',
    taskId: id,
    payload: null,
    createdAt: Date.now(),
    retries: 0
  });

  addLog('Операция DELETE добавлена в очередь (' + (task ? task.title : id) + ')');
  await refreshUI();
  await trySync();
}

taskForm.addEventListener('submit', async function (e) {
  e.preventDefault();
  const title = taskTitle.value.trim();
  if (!title) return;
  await createTask(title, taskPriority.value);
  taskTitle.value = '';
});

syncBtn.addEventListener('click', async function () {
  addLog('Ручной запуск синхронизации');
  await trySync();
  await refreshUI();
});

window.addEventListener('online', async function () {
  updateNetworkBadge();
  addLog('Сеть восстановлена');
  await trySync();
  await refreshUI();
});

window.addEventListener('offline', function () {
  updateNetworkBadge();
  addLog('Сеть потеряна');
});

async function initialLoad() {
  await refreshUI();

  if (navigator.onLine) {
    await trySync();
    try {
      const res = await fetch('/api/tasks');
      if (res.ok) {
        const serverTasks = await res.json();
        await replaceAllSyncedTasks(serverTasks);
        await refreshUI();
      }
    } catch (e) {
      addLog('Сервер недоступен при старте');
    }
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js').catch(function (err) {
      addLog('SW error: ' + err.message);
    });
  });
}

updateNetworkBadge();
initialLoad();