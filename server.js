const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const publicDir = path.join(__dirname, 'public');
const dataFile = path.join(__dirname, 'data', 'tasks.json');

if (!fs.existsSync(path.dirname(dataFile))) {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
}
if (!fs.existsSync(dataFile)) {
  fs.writeFileSync(dataFile, '[]');
}

function readTasks() {
  try {
    return JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  } catch (e) {
    return [];
  }
}

function saveTasks(tasks) {
  fs.writeFileSync(dataFile, JSON.stringify(tasks, null, 2));
}

app.use(express.json());
app.use(express.static(publicDir));

app.get('/api/tasks', function (req, res) {
  res.json(readTasks());
});

app.post('/api/tasks', function (req, res) {
  const body = req.body || {};
  if (!body.id) {
    return res.status(400).json({ error: 'id is required' });
  }

  const tasks = readTasks();
  const existing = tasks.find(function (t) {
    return t.id === body.id;
  });

  if (existing) {
    return res.status(200).json(existing);
  }

  const task = {
    id: body.id,
    title: body.title || '',
    priority: body.priority || 'medium',
    done: !!body.done,
    updatedAt: body.updatedAt || new Date().toISOString()
  };

  tasks.push(task);
  saveTasks(tasks);
  res.status(201).json(task);
});

app.patch('/api/tasks/:id', function (req, res) {
  const tasks = readTasks();
  const task = tasks.find(function (t) {
    return t.id === req.params.id;
  });

  if (!task) {
    return res.status(404).json({ error: 'not found' });
  }

  const body = req.body || {};
  if (typeof body.title === 'string') task.title = body.title;
  if (typeof body.done === 'boolean') task.done = body.done;
  if (typeof body.priority === 'string') task.priority = body.priority;
  task.updatedAt = body.updatedAt || new Date().toISOString();

  saveTasks(tasks);
  res.json(task);
});

app.delete('/api/tasks/:id', function (req, res) {
  const tasks = readTasks();
  const index = tasks.findIndex(function (t) {
    return t.id === req.params.id;
  });

  if (index === -1) {
    return res.status(204).end();
  }

  tasks.splice(index, 1);
  saveTasks(tasks);
  res.status(204).end();
});

app.listen(3000, function () {
  console.log('http://localhost:3000');
});