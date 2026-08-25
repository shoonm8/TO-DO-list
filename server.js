const express = require('express');
const fs = require('fs/promises');
const path = require('path');

const app = express();
const DATA_DIR = path.join(__dirname, 'data');
const TASKS_FILE = path.join(DATA_DIR, 'tasks.json');
const VALID_CATEGORIES = ['Personal', 'Work', 'Study', 'Health', 'Shopping', 'Other'];
const VALID_PRIORITIES = ['high', 'medium', 'low'];

app.use(express.json());
app.use(express.static(__dirname));

async function readTasks() {
  try {
    const json = await fs.readFile(TASKS_FILE, 'utf8');
    return JSON.parse(json);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

async function writeTasks(tasks) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(TASKS_FILE, JSON.stringify(tasks, null, 2), 'utf8');
}

function makeId() {
  return `t_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function cleanTaskPayload(payload) {
  return {
    title: typeof payload.title === 'string' ? payload.title.trim() : '',
    description: typeof payload.description === 'string' ? payload.description.trim() : '',
    category: VALID_CATEGORIES.includes(payload.category) ? payload.category : 'Other',
    dueDate: payload.dueDate || null,
    priority: VALID_PRIORITIES.includes(payload.priority) ? payload.priority : 'medium',
    completed: Boolean(payload.completed)
  };
}

app.get('/api/tasks', async (req, res) => {
  const tasks = await readTasks();
  res.json(tasks);
});

app.post('/api/tasks', async (req, res) => {
  const payload = cleanTaskPayload(req.body);
  if (!payload.title) {
    return res.status(400).json({ error: 'Task title is required.' });
  }
  const tasks = await readTasks();
  const task = {
    id: req.body.id || makeId(),
    title: payload.title,
    description: payload.description,
    category: payload.category,
    dueDate: payload.dueDate,
    priority: payload.priority,
    completed: payload.completed,
    createdAt: req.body.createdAt || new Date().toISOString(),
    order: typeof req.body.order === 'number' ? req.body.order : Date.now(),
    completedAt: payload.completed ? new Date().toISOString() : null
  };
  tasks.unshift(task);
  await writeTasks(tasks);
  res.status(201).json(task);
});

app.post('/api/tasks/import', async (req, res) => {
  if (!Array.isArray(req.body)) {
    return res.status(400).json({ error: 'Imported data must be an array.' });
  }
  const imported = req.body.map((item) => {
    const payload = cleanTaskPayload(item);
    return {
      id: item.id || makeId(),
      title: payload.title || 'Untitled task',
      description: payload.description,
      category: payload.category,
      dueDate: payload.dueDate,
      priority: payload.priority,
      completed: payload.completed,
      createdAt: item.createdAt || new Date().toISOString(),
      order: typeof item.order === 'number' ? item.order : Date.now(),
      completedAt: payload.completed ? new Date().toISOString() : null
    };
  });
  const tasks = await readTasks();
  await writeTasks([...imported, ...tasks]);
  res.status(201).json(imported);
});

app.put('/api/tasks/:id', async (req, res) => {
  const tasks = await readTasks();
  const index = tasks.findIndex((task) => task.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Task not found.' });
  }
  const payload = cleanTaskPayload(req.body);
  if (!payload.title) {
    return res.status(400).json({ error: 'Task title is required.' });
  }
  tasks[index] = {
    ...tasks[index],
    title: payload.title,
    description: payload.description,
    category: payload.category,
    dueDate: payload.dueDate,
    priority: payload.priority,
    completed: payload.completed,
    completedAt: payload.completed ? tasks[index].completedAt || new Date().toISOString() : null,
    order: typeof req.body.order === 'number' ? req.body.order : tasks[index].order
  };
  await writeTasks(tasks);
  res.json(tasks[index]);
});

app.patch('/api/tasks/:id', async (req, res) => {
  const tasks = await readTasks();
  const index = tasks.findIndex((task) => task.id === req.params.id);
  if (index === -1) {
    return res.status(404).json({ error: 'Task not found.' });
  }
  const task = tasks[index];
  const payload = cleanTaskPayload({
    title: req.body.title ?? task.title,
    description: req.body.description ?? task.description,
    category: req.body.category ?? task.category,
    dueDate: req.body.dueDate ?? task.dueDate,
    priority: req.body.priority ?? task.priority,
    completed: req.body.completed ?? task.completed
  });
  tasks[index] = {
    ...task,
    title: payload.title,
    description: payload.description,
    category: payload.category,
    dueDate: payload.dueDate,
    priority: payload.priority,
    completed: payload.completed,
    completedAt: payload.completed ? task.completedAt || new Date().toISOString() : null,
    order: typeof req.body.order === 'number' ? req.body.order : task.order
  };
  await writeTasks(tasks);
  res.json(tasks[index]);
});

app.delete('/api/tasks/:id', async (req, res) => {
  const tasks = await readTasks();
  const filtered = tasks.filter((task) => task.id !== req.params.id);
  if (filtered.length === tasks.length) {
    return res.status(404).json({ error: 'Task not found.' });
  }
  await writeTasks(filtered);
  res.status(204).end();
});

app.delete('/api/tasks', async (req, res) => {
  const tasks = await readTasks();
  const completedOnly = req.query.completed === 'true';
  const filtered = completedOnly ? tasks.filter((task) => !task.completed) : [];
  await writeTasks(filtered);
  res.status(204).end();
});

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Drift backend running on http://localhost:${PORT}`);
});
