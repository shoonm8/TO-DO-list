/* ================================================================
   DRIFT — Personal To-Do List frontend
   Uses backend API endpoints for persistence.
   ================================================================ */
(function(){
  'use strict';

  const TASKS_KEY = 'drift_tasks_v1';
  const THEME_KEY = 'drift_theme_v1';
  const STREAK_KEY = 'drift_streak_v1';
  const POMODORO_KEY = 'drift_pomodoro_v1';

  const CATEGORY_COLORS = {
    Personal:'var(--cat-personal)', Work:'var(--cat-work)', Study:'var(--cat-study)',
    Health:'var(--cat-health)', Shopping:'var(--cat-shopping)', Other:'var(--cat-other)'
  };
  const PRIORITY_COLORS = { high:'var(--pri-high)', medium:'var(--pri-medium)', low:'var(--pri-low)' };
  const PRIORITY_RANK = { high:0, medium:1, low:2 };

  let tasks = [];
  let currentView = 'all';
  let currentCategory = 'all';
  let editingId = null;
  let pendingDeleteAction = null;
  let draggedId = null;
  let streakState = { currentStreak:0, longestStreak:0, lastCompletedDate:null, lastActiveDate:null, badges:[] };
  let pomodoroState = { mode:'focus', running:false, timeLeft:25*60, completedSessions:0 };
  let pomodoroTimer = null;

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const taskListEl = $('#taskList');
  const emptyStateEl = $('#emptyState');
  const searchInput = $('#searchInput');
  const filterCategory = $('#filterCategory');
  const filterPriority = $('#filterPriority');
  const filterStatus = $('#filterStatus');
  const sortBySelect = $('#sortBy');

  function escapeHtml(str){
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function formatDate(dateStr){
    if(!dateStr) return null;
    const d = new Date(dateStr + 'T00:00:00');
    if(isNaN(d)) return null;
    return d.toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' });
  }

  function formatCreated(iso){
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, { month:'short', day:'numeric' });
  }

  function getTodayKey(date = new Date()){
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function getBadgeList(state){
    const badges = [];
    if(state.currentStreak >= 1) badges.push('First win');
    if(state.currentStreak >= 7) badges.push('7-day spark');
    if(state.currentStreak >= 30) badges.push('30-day flow');
    if(state.currentStreak >= 100) badges.push('Legend');
    if(badges.length === 0) badges.push('New starter');
    return badges;
  }

  function loadStreakState(){
    try {
      const saved = JSON.parse(localStorage.getItem(STREAK_KEY));
      if(saved) streakState = { ...streakState, ...saved };
    } catch (error) {
      streakState = { currentStreak:0, longestStreak:0, lastCompletedDate:null, lastActiveDate:null, badges:[] };
    }
  }

  function saveStreakState(){
    localStorage.setItem(STREAK_KEY, JSON.stringify(streakState));
  }

  function syncStreak(){
    const today = getTodayKey();
    if(!streakState.lastActiveDate){
      streakState.lastActiveDate = today;
      streakState.currentStreak = Math.max(streakState.currentStreak, 1);
    } else if(streakState.lastActiveDate !== today){
      const lastDate = new Date(`${streakState.lastActiveDate}T00:00:00`);
      const todayDate = new Date(`${today}T00:00:00`);
      const yesterday = new Date(todayDate);
      yesterday.setDate(todayDate.getDate() - 1);
      streakState.currentStreak = lastDate.toDateString() === yesterday.toDateString() ? streakState.currentStreak + 1 : 1;
      streakState.longestStreak = Math.max(streakState.longestStreak, streakState.currentStreak);
      streakState.lastActiveDate = today;
    }
    streakState.badges = getBadgeList(streakState);
    saveStreakState();
    renderStreak();
  }

  function recordProductivity(){
    const today = getTodayKey();
    if(streakState.lastCompletedDate === today) return;
    if(!streakState.lastCompletedDate){
      streakState.currentStreak = Math.max(1, streakState.currentStreak);
    } else {
      const lastDate = new Date(`${streakState.lastCompletedDate}T00:00:00`);
      const todayDate = new Date(`${today}T00:00:00`);
      const yesterday = new Date(todayDate);
      yesterday.setDate(todayDate.getDate() - 1);
      streakState.currentStreak = lastDate.toDateString() === yesterday.toDateString() ? streakState.currentStreak + 1 : 1;
    }
    streakState.longestStreak = Math.max(streakState.longestStreak, streakState.currentStreak);
    streakState.lastCompletedDate = today;
    streakState.lastActiveDate = today;
    streakState.badges = getBadgeList(streakState);
    saveStreakState();
    renderStreak();
  }

  function renderStreak(){
    $('#streakCurrent').textContent = streakState.currentStreak;
    $('#streakLongest').textContent = streakState.longestStreak;
    $('#streakPill').textContent = `${streakState.currentStreak} day${streakState.currentStreak === 1 ? '' : 's'}`;
    $('#streakBadges').innerHTML = streakState.badges.map((badge) => `<span class="badge-chip"><i class="fa-solid fa-medal"></i> ${badge}</span>`).join('');
  }

  function loadPomodoroState(){
    try {
      const saved = JSON.parse(localStorage.getItem(POMODORO_KEY));
      if(saved){ pomodoroState = { ...pomodoroState, ...saved }; }
    } catch (error) {
      pomodoroState = { mode:'focus', running:false, timeLeft:25*60, completedSessions:0 };
    }
    if(pomodoroState.timeLeft <= 0){ pomodoroState.timeLeft = pomodoroState.mode === 'focus' ? 25*60 : 5*60; }
  }

  function savePomodoroState(){
    localStorage.setItem(POMODORO_KEY, JSON.stringify({
      mode: pomodoroState.mode,
      running: pomodoroState.running,
      timeLeft: pomodoroState.timeLeft,
      completedSessions: pomodoroState.completedSessions
    }));
  }

  function formatPomodoroTime(totalSeconds){
    const mins = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
    const secs = String(totalSeconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  }

  function renderPomodoro(){
    $('#pomodoroDisplay').textContent = formatPomodoroTime(pomodoroState.timeLeft);
    $('#pomodoroModeLabel').textContent = pomodoroState.mode === 'focus' ? 'Focus mode' : 'Break mode';
    $('#pomodoroSessions').textContent = `${pomodoroState.completedSessions} session${pomodoroState.completedSessions === 1 ? '' : 's'} completed`;
    $('#pomodoroPill').textContent = pomodoroState.mode === 'focus' ? 'Focus' : 'Break';
    $('#pomodoroStartBtn').textContent = pomodoroState.running ? 'Running…' : (pomodoroState.mode === 'focus' ? 'Start focus' : 'Start break');
  }

  function startPomodoro(){
    if(pomodoroState.running) return;
    pomodoroState.running = true;
    renderPomodoro();
    clearInterval(pomodoroTimer);
    pomodoroTimer = window.setInterval(() => {
      pomodoroState.timeLeft -= 1;
      savePomodoroState();
      renderPomodoro();
      if(pomodoroState.timeLeft <= 0){
        clearInterval(pomodoroTimer);
        pomodoroState.running = false;
        if(pomodoroState.mode === 'focus'){
          pomodoroState.completedSessions += 1;
          showToast('Focus session complete. Time for a break.', 'success');
          pomodoroState.mode = 'break';
          pomodoroState.timeLeft = 5 * 60;
        } else {
          showToast('Break complete. Ready to focus again.', 'success');
          pomodoroState.mode = 'focus';
          pomodoroState.timeLeft = 25 * 60;
        }
        savePomodoroState();
        renderPomodoro();
      }
    }, 1000);
  }

  function pausePomodoro(){
    if(!pomodoroState.running) return;
    pomodoroState.running = false;
    clearInterval(pomodoroTimer);
    renderPomodoro();
    savePomodoroState();
  }

  function resetPomodoro(){
    pomodoroState.running = false;
    clearInterval(pomodoroTimer);
    pomodoroState.timeLeft = pomodoroState.mode === 'focus' ? 25 * 60 : 5 * 60;
    renderPomodoro();
    savePomodoroState();
  }

  function isOverdue(task){
    if(!task.dueDate || task.completed) return false;
    const due = new Date(task.dueDate + 'T23:59:59');
    return due < new Date();
  }

  function showToast(message, type = 'default', icon = null){
    const container = $('#toastContainer');
    const toast = document.createElement('div');
    toast.className = 'toast ' + type;
    const iconClass = icon || (type === 'success' ? 'fa-solid fa-circle-check'
                      : type === 'error' ? 'fa-solid fa-circle-exclamation'
                      : 'fa-solid fa-circle-info');
    toast.innerHTML = `<i class="${iconClass}"></i><span>${escapeHtml(message)}</span>`;
    container.appendChild(toast);
    setTimeout(() => {
      toast.classList.add('leaving');
      setTimeout(() => toast.remove(), 320);
    }, 2800);
  }

  function readLocalTasks(){
    try {
      const raw = localStorage.getItem(TASKS_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (err) {
      return [];
    }
  }

  function writeLocalTasks(list){
    try {
      localStorage.setItem(TASKS_KEY, JSON.stringify(list));
    } catch (err) {
      console.error('Failed to write tasks to localStorage', err);
    }
  }

  async function fetchTasks(){
    tasks = readLocalTasks() || [];
  }

  async function createTask(payload){
    const now = new Date().toISOString();
    const task = {
      id: payload.id || makeId(),
      title: payload.title || 'Untitled task',
      description: payload.description || '',
      category: payload.category || 'Other',
      dueDate: payload.dueDate || null,
      priority: payload.priority || 'medium',
      completed: Boolean(payload.completed),
      createdAt: payload.createdAt || now,
      order: typeof payload.order === 'number' ? payload.order : Date.now(),
      completedAt: payload.completed ? (payload.completedAt || now) : null
    };
    tasks.unshift(task);
    writeLocalTasks(tasks);
    return task;
  }

  async function updateTask(id, payload){
    const idx = tasks.findIndex(t => t.id === id);
    if (idx === -1) throw new Error('Task not found');
    tasks[idx] = { ...tasks[idx], ...payload };
    writeLocalTasks(tasks);
    return tasks[idx];
  }

  async function patchTask(id, payload){
    return await updateTask(id, payload);
  }

  async function deleteTask(id){
    const before = tasks.length;
    tasks = tasks.filter(t => t.id !== id);
    if (tasks.length !== before) writeLocalTasks(tasks);
  }

  async function clearCompletedTasks(){
    tasks = tasks.filter(t => !t.completed);
    writeLocalTasks(tasks);
  }

  async function deleteAllTasks(){
    tasks = [];
    writeLocalTasks(tasks);
  }

  function sortTasks(list){
    const sortBy = sortBySelect.value;
    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'due') {
        if (!a.dueDate && !b.dueDate) return (b.order || 0) - (a.order || 0);
        if (!a.dueDate) return 1;
        if (!b.dueDate) return -1;
        return new Date(a.dueDate) - new Date(b.dueDate);
      }
      if (sortBy === 'priority') {
        const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        return diff === 0 ? (b.order || 0) - (a.order || 0) : diff;
      }
      if (sortBy === 'alpha') {
        return a.title.localeCompare(b.title) || (b.order || 0) - (a.order || 0);
      }
      return (b.order || 0) - (a.order || 0);
    });
    return sorted;
  }

  function filteredTasks(){
    const searchText = searchInput.value.trim().toLowerCase();
    const resolvedCategory = currentCategory;
    const currentStatus = filterStatus.value;
    const currentPriority = filterPriority.value;

    return sortTasks(tasks.filter((task) => {
      const matchesView = currentView === 'all' || (currentView === 'pending' ? !task.completed : task.completed);
      const matchesCategory = resolvedCategory === 'all' || task.category === resolvedCategory;
      const matchesPriority = currentPriority === 'all' || task.priority === currentPriority;
      const matchesStatus = currentStatus === 'all' || (currentStatus === 'completed' ? task.completed : !task.completed);
      const haystack = `${task.title} ${task.description} ${task.category}`.toLowerCase();
      const matchesSearch = !searchText || haystack.includes(searchText);
      return matchesView && matchesCategory && matchesPriority && matchesStatus && matchesSearch;
    }));
  }

  function getCompletionStats(){
    const total = tasks.length;
    const completed = tasks.filter(t => t.completed).length;
    const pending = total - completed;
    const ratio = total === 0 ? 0 : Math.round((completed / total) * 100);
    return { total, completed, pending, ratio };
  }

  function updateSummary(){
    const stats = getCompletionStats();
    $('#statTotal').textContent = stats.total;
    $('#statCompleted').textContent = stats.completed;
    $('#statPending').textContent = stats.pending;

    $('#progressPill').textContent = `${stats.ratio}%`;
    $('#progressSummary').textContent = `${stats.ratio}% complete`;
    $('#progressCounts').textContent = `${stats.completed} completed · ${stats.pending} pending`;
    $('#progressFill').style.width = `${stats.ratio}%`;

    const ring = $('#ringFg');
    const radius = 36;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (stats.ratio / 100) * circumference;
    ring.style.strokeDasharray = `${circumference}`;
    ring.style.strokeDashoffset = `${offset}`;
    $('#ringPct').textContent = `${stats.ratio}%`;
    $('#ringDesc').textContent = stats.total === 0
      ? 'No tasks yet — add your first one to start tracking progress.'
      : `${stats.completed} of ${stats.total} tasks done.`;

    $('#listHeading').innerHTML = `${currentView === 'all' ? 'All Tasks' : currentView === 'pending' ? 'Pending Tasks' : 'Completed Tasks'} <span class="count-pill" id="listCount">${filteredTasks().length}</span>`;
    $('#listCount').textContent = filteredTasks().length;
    $('#emptyTitle').textContent = currentView === 'completed' ? 'No completed tasks' : currentView === 'pending' ? 'No pending tasks' : 'Nothing here yet';
    $('#emptySub').textContent = currentView === 'completed'
      ? 'Complete a task and it will appear here.'
      : currentView === 'pending'
      ? 'Everything is clear — take a breather or add a new goal.'
      : 'Add a task above and it\'ll show up here, ready for you to focus on.';
  }

  function renderTasks(){
    const list = filteredTasks();
    taskListEl.innerHTML = list.map((task) => {
      const isDue = isOverdue(task);
      return `
        <article class="glass task-card ${task.completed ? 'completed' : ''}" data-id="${task.id}" draggable="true" aria-label="${escapeHtml(task.title)}">
          <button class="check-btn" data-action="toggle" data-id="${task.id}" aria-label="Mark ${escapeHtml(task.title)} as ${task.completed ? 'pending' : 'complete'}">
            ${task.completed ? '<i class="fa-solid fa-check"></i>' : ''}
          </button>
          <div class="task-body">
            <div class="task-top">
              <div>
                <h3 class="task-title">${escapeHtml(task.title)}</h3>
              </div>
              <div class="task-actions">
                <button class="icon-action edit" data-action="edit" data-id="${task.id}" aria-label="Edit ${escapeHtml(task.title)}"><i class="fa-solid fa-pen"></i></button>
                <button class="icon-action delete" data-action="delete" data-id="${task.id}" aria-label="Delete ${escapeHtml(task.title)}"><i class="fa-solid fa-trash"></i></button>
              </div>
            </div>
            ${task.description ? `<p class="task-desc">${escapeHtml(task.description)}</p>` : ''}
            <div class="badge-row">
              <span class="badge" style="background:${CATEGORY_COLORS[task.category] || 'var(--cat-other)'};">${escapeHtml(task.category)}</span>
              <span class="badge outline" style="border-color:${PRIORITY_COLORS[task.priority] || 'var(--pri-medium)'}; color:${PRIORITY_COLORS[task.priority] || 'var(--pri-medium)'};">${task.priority.charAt(0).toUpperCase() + task.priority.slice(1)} priority</span>
              ${task.dueDate ? `<span class="meta-text"><i class="fa-regular fa-calendar"></i> ${formatDate(task.dueDate)}</span>` : ''}
              ${task.completed ? `<span class="meta-text"><i class="fa-solid fa-check-circle"></i> Completed ${formatCreated(task.completedAt || task.createdAt)}</span>` : ''}
              ${!task.completed && isDue ? `<span class="meta-text" style="color:var(--danger);"><i class="fa-solid fa-clock"></i> Overdue</span>` : ''}
            </div>
          </div>
        </article>
      `;
    }).join('');

    emptyStateEl.classList.toggle('hidden', list.length > 0);
    taskListEl.classList.toggle('hidden', list.length === 0);
    updateSummary();
  }

  function renderGreeting(){
    const now = new Date();
    const hour = now.getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const dateText = now.toLocaleDateString(undefined, { weekday:'long', month:'long', day:'numeric' });
    $('#greetingText').textContent = `${greeting} 👋`;
    $('#dateText').textContent = dateText;
    $('#motivationText').textContent = hour < 12 ? 'Start strong and keep momentum going.' : hour < 18 ? 'You’ve got this — keep the focus flowing.' : 'Wrap up the day with small wins.';
  }

  function openModal(task = null){
    const overlay = $('#taskModalOverlay');
    const titleEl = $('#modalTitle');
    const submitBtn = $('#submitTaskBtn');
    const form = $('#taskForm');
    form.reset();

    if(task){
      editingId = task.id;
      $('#taskId').value = task.id;
      $('#taskTitle').value = task.title;
      $('#taskDesc').value = task.description || '';
      $('#taskCategory').value = task.category || 'Other';
      $('#taskDue').value = task.dueDate || '';
      setPriority(task.priority || 'medium');
      titleEl.innerHTML = '<i class="fa-solid fa-pen-to-square"></i> Edit Task';
      submitBtn.innerHTML = '<i class="fa-solid fa-check"></i> Save Changes';
    } else {
      editingId = null;
      $('#taskId').value = '';
      setPriority('medium');
      titleEl.innerHTML = '<i class="fa-solid fa-pen-to-square"></i> Add Task';
      submitBtn.innerHTML = '<i class="fa-solid fa-check"></i> Create Task';
    }

    overlay.classList.add('open');
  }

  function closeModal(){
    $('#taskModalOverlay').classList.remove('open');
    $('#taskForm').reset();
    editingId = null;
  }

  function setPriority(level){
    $$('.priority-opt').forEach((opt) => {
      const active = opt.dataset.p === level;
      opt.classList.toggle('selected', active);
    });
  }

  async function handleTaskSubmit(event){
    event.preventDefault();
    const title = $('#taskTitle').value.trim();
    if(!title){
      showToast('Task title is required.', 'error');
      $('#taskTitle').focus();
      return;
    }

    const payload = {
      title,
      description: $('#taskDesc').value.trim(),
      category: $('#taskCategory').value,
      dueDate: $('#taskDue').value || null,
      priority: $('.priority-opt.selected')?.dataset.p || 'medium',
      completed: false
    };

    try {
      if (editingId) {
        const updated = await updateTask(editingId, { ...payload, completed: tasks.find(t => t.id === editingId)?.completed || false });
        tasks = tasks.map(t => t.id === updated.id ? updated : t);
        showToast('Task updated successfully.', 'success');
      } else {
        const created = await createTask(payload);
        tasks.unshift(created);
        showToast('Task added successfully.', 'success');
      }
      closeModal();
      renderTasks();
    } catch (error) {
      console.error(error);
    }
  }

  function promptDelete(taskId, message = 'This action cannot be undone.'){
    pendingDeleteAction = taskId;
    $('#confirmMsg').textContent = message;
    $('#confirmOverlay').classList.add('open');
  }

  function closeConfirm(){
    $('#confirmOverlay').classList.remove('open');
    pendingDeleteAction = null;
  }

  async function deleteSelectedTask(){
    if (!pendingDeleteAction) return;
    try {
      await deleteTask(pendingDeleteAction);
      tasks = tasks.filter(task => task.id !== pendingDeleteAction);
      closeConfirm();
      renderTasks();
      showToast('Task deleted.', 'success');
    } catch (error) {
      console.error(error);
    }
  }

  async function toggleTask(taskId){
    const task = tasks.find(item => item.id === taskId);
    if (!task) return;
    const nextCompleted = !task.completed;
    const updated = await patchTask(taskId, { completed: nextCompleted });
    tasks = tasks.map(item => item.id === taskId ? updated : item);
    if (nextCompleted) recordProductivity();
    renderTasks();
  }

  async function clearCompleted(){
    try {
      await clearCompletedTasks();
      tasks = tasks.filter(task => !task.completed);
      renderTasks();
      showToast('Completed tasks cleared.', 'success');
    } catch (error) {
      console.error(error);
    }
  }

  async function clearAll(){
    try {
      await deleteAllTasks();
      tasks = [];
      renderTasks();
      showToast('All tasks cleared.', 'success');
    } catch (error) {
      console.error(error);
    }
  }

  function attachDragAndDrop(){
    const cards = $$('.task-card');
    cards.forEach((card) => {
      card.addEventListener('dragstart', () => {
        draggedId = card.dataset.id;
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => {
        draggedId = null;
        card.classList.remove('dragging');
        $$('.task-card').forEach(item => item.classList.remove('drag-over'));
      });
      card.addEventListener('dragover', (event) => {
        event.preventDefault();
        card.classList.add('drag-over');
      });
      card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
      card.addEventListener('drop', async (event) => {
        event.preventDefault();
        card.classList.remove('drag-over');
        if (!draggedId || draggedId === card.dataset.id) return;

        const fromIndex = tasks.findIndex(task => task.id === draggedId);
        const toIndex = tasks.findIndex(task => task.id === card.dataset.id);
        if (fromIndex === -1 || toIndex === -1) return;

        const [moved] = tasks.splice(fromIndex, 1);
        tasks.splice(toIndex, 0, moved);
        tasks = tasks.map((task, index) => ({ ...task, order: tasks.length - index }));

        try {
          await Promise.all(tasks.map((task) => updateTask(task.id, { ...task, order: task.order })));
          renderTasks();
        } catch (error) {
          console.error(error);
        }
      });
    });
  }

  function bindEvents(){
    $('#addTaskBtn').addEventListener('click', () => openModal());
    $('#mobileAddBtn').addEventListener('click', () => openModal());
    $('#cancelModalBtn').addEventListener('click', closeModal);
    $('#taskForm').addEventListener('submit', handleTaskSubmit);
    $('#taskModalOverlay').addEventListener('click', (event) => {
      if (event.target === $('#taskModalOverlay')) closeModal();
    });

    $$('.priority-opt').forEach((opt) => {
      opt.addEventListener('click', () => setPriority(opt.dataset.p));
    });

    document.addEventListener('click', (event) => {
      const actionTarget = event.target.closest('[data-action]');
      if (!actionTarget) return;
      const { action, id } = actionTarget.dataset;
      const task = tasks.find(item => item.id === id);
      if (!task) return;

      if (action === 'toggle') toggleTask(id);
      if (action === 'edit') openModal(task);
      if (action === 'delete') promptDelete(id, `Delete “${task.title}”? This cannot be undone.`);
    });

    $('#clearCompletedBtn').addEventListener('click', clearCompleted);
    $('#clearAllBtn').addEventListener('click', () => promptDelete(null, 'Delete all tasks? This action cannot be undone.', 'all'));
    $('#confirmCancelBtn').addEventListener('click', closeConfirm);
    $('#confirmOkBtn').addEventListener('click', async () => {
      if (pendingDeleteAction === null) {
        await clearAll();
        closeConfirm();
      } else {
        await deleteSelectedTask();
      }
    });

    $('#themeToggle').addEventListener('click', () => {
      const isDark = document.body.dataset.theme === 'dark';
      document.body.dataset.theme = isDark ? 'light' : 'dark';
      localStorage.setItem(THEME_KEY, document.body.dataset.theme);
      document.getElementById('themeIcon').className = document.body.dataset.theme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
      document.getElementById('themeToggle').setAttribute('aria-pressed', String(document.body.dataset.theme === 'dark'));
    });

    $('#exportBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(tasks, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'drift-tasks.json';
      a.click();
      URL.revokeObjectURL(url);
      showToast('Tasks exported as JSON.', 'success');
    });

    $('#importInput').addEventListener('change', async (event) => {
      const [file] = event.target.files;
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (!Array.isArray(parsed)) throw new Error('Import file must contain an array of tasks.');
        const created = [];
        for (const item of parsed) {
          const payload = {
            id: item.id,
            title: item.title || 'Untitled task',
            description: item.description || '',
            category: item.category || 'Other',
            dueDate: item.dueDate || null,
            priority: item.priority || 'medium',
            completed: Boolean(item.completed),
            createdAt: item.createdAt,
            order: typeof item.order === 'number' ? item.order : Date.now(),
            completedAt: item.completed ? item.completedAt : null
          };
          const t = await createTask(payload);
          created.push(t);
        }
        renderTasks();
        showToast(`${created.length} tasks imported.`, 'success');
      } catch (error) {
        showToast(error.message || 'Import failed.', 'error');
      } finally {
        event.target.value = '';
      }
    });

    $('#hamburgerBtn').addEventListener('click', () => {
      $('#sidebar').classList.toggle('open');
      $('#sidebarOverlay').classList.toggle('show');
    });
    $('#sidebarOverlay').addEventListener('click', () => {
      $('#sidebar').classList.remove('open');
      $('#sidebarOverlay').classList.remove('show');
    });

    searchInput.addEventListener('input', renderTasks);
    filterCategory.addEventListener('change', () => {
      currentCategory = filterCategory.value;
      renderTasks();
    });
    filterPriority.addEventListener('change', renderTasks);
    filterStatus.addEventListener('change', renderTasks);
    sortBySelect.addEventListener('change', renderTasks);

    document.querySelectorAll('.side-link[data-view]').forEach((link) => {
      link.addEventListener('click', () => {
        document.querySelectorAll('.side-link[data-view]').forEach(item => item.classList.toggle('active', item === link));
        currentView = link.dataset.view;
        renderTasks();
      });
    });

    document.querySelectorAll('.side-link[data-cat]').forEach((link) => {
      link.addEventListener('click', () => {
        document.querySelectorAll('.side-link[data-cat]').forEach(item => item.classList.toggle('active', item === link));
        currentCategory = link.dataset.cat;
        filterCategory.value = currentCategory;
        renderTasks();
      });
    });

    $('#pomodoroStartBtn').addEventListener('click', startPomodoro);
    $('#pomodoroPauseBtn').addEventListener('click', pausePomodoro);
    $('#pomodoroResetBtn').addEventListener('click', resetPomodoro);

    document.addEventListener('keydown', (event) => {
      if (event.key === '/' && document.activeElement !== searchInput) {
        event.preventDefault();
        searchInput.focus();
      }
      if (event.key === 'Escape') {
        closeModal();
        closeConfirm();
      }
    });
  }

  async function init(){
    const savedTheme = localStorage.getItem(THEME_KEY) || 'light';
    document.body.dataset.theme = savedTheme;
    document.getElementById('themeIcon').className = savedTheme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    document.getElementById('themeToggle').setAttribute('aria-pressed', String(savedTheme === 'dark'));

    loadStreakState();
    loadPomodoroState();
    renderStreak();
    renderPomodoro();
    renderGreeting();
    syncStreak();

    try {
      await fetchTasks();
      renderTasks();
      attachDragAndDrop();
    } catch (error) {
      console.error(error);
    }

    window.addEventListener('load', () => {
      setTimeout(() => {
        $('#loader').classList.add('hidden');
      }, 400);
    });
  }

  bindEvents();
  init();
})();
