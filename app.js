/* ================================================================
  DRIFT — Personal To-Do List frontend
  Uses localStorage for persistence (Vercel-friendly)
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
    try { const raw = localStorage.getItem(TASKS_KEY); return raw ? JSON.parse(raw) : []; } catch (e) { return []; }
  }
  function writeLocalTasks(list){
    try { localStorage.setItem(TASKS_KEY, JSON.stringify(list)); } catch (e) { console.error(e); }
  }
  async function fetchTasks(){ tasks = readLocalTasks() || []; }
  async function createTask(payload){
    const now = new Date().toISOString();
    const task = { id: payload.id || makeId(), title: payload.title || 'Untitled task', description: payload.description || '', category: payload.category || 'Other', dueDate: payload.dueDate || null, priority: payload.priority || 'medium', completed: Boolean(payload.completed), createdAt: payload.createdAt || now, order: typeof payload.order === 'number' ? payload.order : Date.now(), completedAt: payload.completed ? (payload.completedAt || now) : null };
    tasks.unshift(task); writeLocalTasks(tasks); return task;
  }
  async function updateTask(id, payload){ const idx = tasks.findIndex(t => t.id === id); if(idx === -1) throw new Error('Task not found'); tasks[idx] = { ...tasks[idx], ...payload }; writeLocalTasks(tasks); return tasks[idx]; }
  async function deleteTaskReq(id){ const before = tasks.length; tasks = tasks.filter(t => t.id !== id); if(tasks.length !== before) writeLocalTasks(tasks); }
  async function bulkDelete(completedOnly){ tasks = completedOnly ? tasks.filter(t => !t.completed) : []; writeLocalTasks(tasks); }
  async function importTasksPayload(items){ const created = []; for(const it of items){ created.push(await createTask({ id: it.id, title: it.title, description: it.description, category: it.category, dueDate: it.dueDate, priority: it.priority, completed: it.completed, createdAt: it.createdAt, order: it.order })); } return created; }

  function setPriority(p){
    $$('.priority-opt').forEach(el => el.classList.toggle('selected', el.dataset.p === p));
  }

  function openModal(mode, task){
    editingId = task ? task.id : null;
    $('#modalTitle').innerHTML = mode === 'edit'
      ? '<i class="fa-solid fa-pen-to-square"></i> Edit Task'
      : '<i class="fa-solid fa-pen-to-square"></i> Add Task';
    $('#submitTaskBtn').innerHTML = mode === 'edit'
      ? '<i class="fa-solid fa-check"></i> Save Changes'
      : '<i class="fa-solid fa-check"></i> Create Task';

    $('#taskTitle').value = task ? task.title : '';
    $('#taskDesc').value = task ? task.description : '';
    $('#taskCategory').value = task ? task.category : 'Personal';
    $('#taskDue').value = task ? (task.dueDate || '') : '';
    setPriority(task ? task.priority : 'medium');

    $('#taskModalOverlay').classList.add('open');
    setTimeout(() => $('#taskTitle').focus(), 250);
  }

  function closeModal(){
    $('#taskModalOverlay').classList.remove('open');
    $('#taskForm').reset();
    editingId = null;
  }

  const confirmOverlay = $('#confirmOverlay');
  function openConfirm(title, msg, onConfirm){
    $('#confirmTitle').textContent = title;
    $('#confirmMsg').textContent = msg;
    pendingDeleteAction = onConfirm;
    confirmOverlay.classList.add('open');
  }

  function closeConfirm(){
    confirmOverlay.classList.remove('open');
    pendingDeleteAction = null;
  }

  $('#confirmCancelBtn').addEventListener('click', closeConfirm);
  $('#confirmOkBtn').addEventListener('click', async () => {
    if(typeof pendingDeleteAction === 'function') await pendingDeleteAction();
    closeConfirm();
  });
  confirmOverlay.addEventListener('click', (e) => { if(e.target === confirmOverlay) closeConfirm(); });

  $('#addTaskBtn').addEventListener('click', () => openModal('add'));
  $('#mobileAddBtn').addEventListener('click', () => openModal('add'));
  $('#cancelModalBtn').addEventListener('click', closeModal);
  $('#taskModalOverlay').addEventListener('click', (e) => { if(e.target === $('#taskModalOverlay')) closeModal(); });

  $('#priorityPicker').addEventListener('click', (e) => {
    const opt = e.target.closest('.priority-opt');
    if(!opt) return;
    setPriority(opt.dataset.p);
  });

  $('#taskForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('#taskTitle').value.trim();
    if(!title){ showToast('Task title is required.', 'error'); return; }

    const priority = $('.priority-opt.selected').dataset.p;
    const payload = {
      title,
      description: $('#taskDesc').value.trim(),
      category: $('#taskCategory').value,
      dueDate: $('#taskDue').value || null,
      priority,
      completed: false
    };

    try {
      if(editingId){
        const updated = await updateTask(editingId, payload);
        tasks = tasks.map(t => t.id === editingId ? updated : t);
        showToast('Task updated.', 'success');
      } else {
        const created = await createTask({ ...payload, createdAt: new Date().toISOString(), order: Date.now() });
        tasks.unshift(created);
        showToast('Task added.', 'success');
      }
      render();
      closeModal();
    } catch (error) {
      // error already shown by apiRequest
    }
  });

  async function toggleComplete(id){
    const t = tasks.find(x => x.id === id);
    if(!t) return;
    try {
      const updated = await updateTask(id, { completed: !t.completed, title: t.title, description: t.description, category: t.category, dueDate: t.dueDate, priority: t.priority, order: t.order });
      tasks = tasks.map(x => x.id === id ? updated : x);
      if(!t.completed && updated.completed) recordProductivity();
      render();
      showToast(updated.completed ? 'Marked as complete!' : 'Marked as pending.');
      if(updated.completed && tasks.length > 0 && tasks.every(x => x.completed)) launchConfetti();
    } catch (error) {
      // handled
    }
  }

  async function deleteTask(id){
    const t = tasks.find(x => x.id === id);
    if(!t) return;
    openConfirm('Delete this task?', `"${t.title}" will be permanently removed.`, async () => {
      try {
        await deleteTaskReq(id);
        tasks = tasks.filter(x => x.id !== id);
        render();
        showToast('Task deleted.', 'success');
      } catch (error) {
        // handled
      }
    });
  }

  $('#clearCompletedBtn').addEventListener('click', () => {
    const completedCount = tasks.filter(t => t.completed).length;
    if(completedCount === 0){ showToast('No completed tasks to clear.'); return; }
    openConfirm('Clear completed tasks?', `${completedCount} completed task(s) will be removed.`, async () => {
      try {
        await bulkDelete(true);
        tasks = tasks.filter(t => !t.completed);
        render();
        showToast('Completed tasks cleared.', 'success');
      } catch (error) {
        // handled
      }
    });
  });

  $('#clearAllBtn').addEventListener('click', () => {
    if(tasks.length === 0){ showToast('Your list is already empty.'); return; }
    openConfirm('Clear all tasks?', 'This will permanently delete every task. This cannot be undone.', async () => {
      try {
        await bulkDelete(false);
        tasks = [];
        render();
        showToast('All tasks cleared.', 'success');
      } catch (error) {
        // handled
      }
    });
  });

  function getFilteredTasks(){
    let list = [...tasks];
    const q = searchInput.value.trim().toLowerCase();
    const cat = filterCategory.value;
    const pri = filterPriority.value;
    const status = filterStatus.value;

    if(q) list = list.filter(t => t.title.toLowerCase().includes(q));
    if(cat !== 'all') list = list.filter(t => t.category === cat);
    if(pri !== 'all') list = list.filter(t => t.priority === pri);
    if(status !== 'all') list = list.filter(t => status === 'completed' ? t.completed : !t.completed);

    if(currentView === 'pending') list = list.filter(t => !t.completed);
    if(currentView === 'completed') list = list.filter(t => t.completed);
    if(currentCategory !== 'all') list = list.filter(t => t.category === currentCategory);

    const sortVal = sortBySelect.value;
    list.sort((a,b) => {
      if(sortVal === 'due'){
        if(!a.dueDate && !b.dueDate) return 0;
        if(!a.dueDate) return 1;
        if(!b.dueDate) return -1;
        return new Date(a.dueDate) - new Date(b.dueDate);
      }
      if(sortVal === 'priority') return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if(sortVal === 'alpha') return a.title.localeCompare(b.title);
      return b.order - a.order;
    });
    return list;
  }

  function taskCardHTML(t){
    const catColor = CATEGORY_COLORS[t.category] || CATEGORY_COLORS.Other;
    const priColor = PRIORITY_COLORS[t.priority];
    const overdue = isOverdue(t);
    return `
    <div class="task-card glass ${t.completed ? 'completed' : ''}" draggable="true" data-id="${t.id}">
      <button class="check-btn" aria-label="${t.completed ? 'Mark as pending' : 'Mark as complete'}" data-action="toggle">
        ${t.completed ? '<i class="fa-solid fa-check"></i>' : ''}
      </button>
      <div class="task-body">
        <div class="task-top">
          <p class="task-title">${escapeHtml(t.title)}</p>
        </div>
        ${t.description ? `<p class="task-desc">${escapeHtml(t.description)}</p>` : ''}
        <div class="badge-row">
          <span class="badge" style="background:${catColor}">${t.category}</span>
          <span class="badge" style="background:${priColor}">${t.priority.charAt(0).toUpperCase()+t.priority.slice(1)}</span>
          ${t.dueDate ? `<span class="meta-text" style="${overdue ? 'color:var(--danger); font-weight:600;' : ''}"><i class="fa-regular fa-calendar"></i> ${formatDate(t.dueDate)} ${overdue ? '(overdue)' : ''}</span>` : ''}
          <span class="meta-text"><i class="fa-regular fa-clock"></i> Added ${formatCreated(t.createdAt)}</span>
        </div>
      </div>
      <div class="task-actions">
        ${t.completed
          ? `<button class="icon-action undo" data-action="toggle" aria-label="Undo completion"><i class="fa-solid fa-rotate-left"></i></button>`
          : `<button class="icon-action edit" data-action="edit" aria-label="Edit task"><i class="fa-solid fa-pen"></i></button>`
        }
        <button class="icon-action delete" data-action="delete" aria-label="Delete task"><i class="fa-solid fa-trash"></i></button>
      </div>
    </div>`;
  }

  function render(){
    const filtered = getFilteredTasks();
    if(filtered.length === 0){
      taskListEl.innerHTML = '';
      emptyStateEl.classList.remove('hidden');
      if(tasks.length === 0){
        $('#emptyTitle').textContent = 'Nothing here yet';
        $('#emptySub').textContent = "Add a task above and it'll show up here, ready for you to focus on.";
      } else {
        $('#emptyTitle').textContent = 'No matching tasks';
        $('#emptySub').textContent = 'Try adjusting your search or filters.';
      }
    } else {
      emptyStateEl.classList.add('hidden');
      taskListEl.innerHTML = filtered.map(taskCardHTML).join('');
    }

    const headingMap = { all:'All Tasks', pending:'Pending', completed:'Completed' };
    $('#listHeading').innerHTML = (currentCategory !== 'all' ? currentCategory : headingMap[currentView]) +
      ` <span class="count-pill" id="listCount">${filtered.length}</span>`;

    const total = tasks.length;
    const completed = tasks.filter(t => t.completed).length;
    const pending = total - completed;
    $('#statTotal').textContent = total;
    $('#statCompleted').textContent = completed;
    $('#statPending').textContent = pending;

    const pct = total === 0 ? 0 : Math.round((completed/total)*100);
    const circumference = 226.19;
    const offset = circumference - (pct/100)*circumference;
    $('#ringFg').style.strokeDashoffset = offset;
    $('#ringPct').textContent = pct + '%';
    $('#ringDesc').textContent = total === 0
      ? 'No tasks yet — add your first one to start tracking progress.'
      : `${completed} of ${total} tasks complete. Keep going!`;
    $('#progressFill').style.width = pct + '%';
    $('#progressPill').textContent = pct + '%';
    $('#progressSummary').textContent = pct + '% complete';
    $('#progressCounts').textContent = `${completed} completed · ${pending} pending`;
  }

  taskListEl.addEventListener('click', (e) => {
    const actionBtn = e.target.closest('[data-action]');
    if(!actionBtn) return;
    const card = e.target.closest('.task-card');
    const id = card.dataset.id;
    const action = actionBtn.dataset.action;
    if(action === 'toggle') toggleComplete(id);
    if(action === 'delete') deleteTask(id);
    if(action === 'edit'){
      const t = tasks.find(x => x.id === id);
      if(t) openModal('edit', t);
    }
  });

  taskListEl.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.task-card');
    if(!card) return;
    draggedId = card.dataset.id;
    card.classList.add('dragging');
  });

  taskListEl.addEventListener('dragend', (e) => {
    const card = e.target.closest('.task-card');
    if(card) card.classList.remove('dragging');
    $$('.task-card').forEach(c => c.classList.remove('drag-over'));
  });

  taskListEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    const card = e.target.closest('.task-card');
    if(!card || card.dataset.id === draggedId) return;
    $$('.task-card').forEach(c => c.classList.remove('drag-over'));
    card.classList.add('drag-over');
  });

  taskListEl.addEventListener('drop', async (e) => {
    e.preventDefault();
    const targetCard = e.target.closest('.task-card');
    if(!targetCard || !draggedId) return;
    const targetId = targetCard.dataset.id;
    if(targetId === draggedId) return;

    const draggedTask = tasks.find(t => t.id === draggedId);
    const targetTask = tasks.find(t => t.id === targetId);
    if(!draggedTask || !targetTask) return;

    const aOrder = draggedTask.order;
    const bOrder = targetTask.order;
    draggedTask.order = bOrder;
    targetTask.order = aOrder;

    try {
      await Promise.all([
        updateTask(draggedTask.id, { ...draggedTask, completed: draggedTask.completed }),
        updateTask(targetTask.id, { ...targetTask, completed: targetTask.completed })
      ]);
      render();
      showToast('Task order updated.');
    } catch (error) {
      await fetchTasks();
      render();
    }
  });

  searchInput.addEventListener('input', render);
  filterCategory.addEventListener('change', render);
  filterPriority.addEventListener('change', render);
  filterStatus.addEventListener('change', render);
  sortBySelect.addEventListener('change', render);

  document.addEventListener('keydown', (e) => {
    if(e.key === '/' && document.activeElement !== searchInput && !$('#taskModalOverlay').classList.contains('open')){
      e.preventDefault();
      searchInput.focus();
    }
  });

  $$('.side-nav .side-link').forEach(link => {
    link.addEventListener('click', () => {
      currentView = link.dataset.view;
      currentCategory = 'all';
      $$('.side-nav .side-link').forEach(l => l.classList.remove('active'));
      $$('.side-cats .side-link').forEach(l => l.classList.remove('active'));
      link.classList.add('active');
      closeSidebarMobile();
      render();
    });
  });

  $$('.side-cats .side-link').forEach(link => {
    link.addEventListener('click', () => {
      currentCategory = link.dataset.cat;
      currentView = 'all';
      $$('.side-nav .side-link').forEach(l => l.classList.remove('active'));
      $$('.side-cats .side-link').forEach(l => l.classList.remove('active'));
      link.classList.add('active');
      closeSidebarMobile();
      render();
    });
  });

  const sidebarEl = $('#sidebar');
  const sidebarOverlay = $('#sidebarOverlay');
  function openSidebarMobile(){ sidebarEl.classList.add('open'); sidebarOverlay.classList.add('show'); }
  function closeSidebarMobile(){ sidebarEl.classList.remove('open'); sidebarOverlay.classList.remove('show'); }
  $('#hamburgerBtn').addEventListener('click', openSidebarMobile);
  sidebarOverlay.addEventListener('click', closeSidebarMobile);

  const themeToggle = $('#themeToggle');
  const themeIcon = $('#themeIcon');
  function applyTheme(theme){
    document.documentElement.setAttribute('data-theme', theme);
    themeToggle.setAttribute('aria-pressed', theme === 'dark');
    themeIcon.className = theme === 'dark' ? 'fa-solid fa-sun' : 'fa-solid fa-moon';
    localStorage.setItem(THEME_KEY, theme);
  }
  themeToggle.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark');
  });

  $('#pomodoroStartBtn').addEventListener('click', startPomodoro);
  $('#pomodoroPauseBtn').addEventListener('click', pausePomodoro);
  $('#pomodoroResetBtn').addEventListener('click', resetPomodoro);

  $('#exportBtn').addEventListener('click', () => {
    if(tasks.length === 0){ showToast('No tasks to export.'); return; }
    const blob = new Blob([JSON.stringify(tasks, null, 2)], { type:'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `drift-tasks-${new Date().toISOString().slice(0,10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Tasks exported.', 'success');
  });

  $('#importInput').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if(!file) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const imported = JSON.parse(ev.target.result);
        if(!Array.isArray(imported)) throw new Error('Invalid format');
        const importedTasks = await importTasksPayload(imported.map(t => ({
          id: t.id,
          title: t.title,
          description: t.description,
          category: t.category,
          dueDate: t.dueDate,
          priority: t.priority,
          completed: t.completed,
          createdAt: t.createdAt,
          order: t.order
        })));
        tasks = [...importedTasks, ...tasks];
        render();
        showToast(`Imported ${importedTasks.length} task(s).`, 'success');
      } catch (err) {
        showToast('Import failed — invalid JSON file.', 'error');
      }
      e.target.value = '';
    };
    reader.readAsText(file);
  });

  function launchConfetti(){
    const canvas = $('#confetti-canvas');
    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const colors = ['#6C63FF','#33C9C0','#F5A96B','#EF4444','#10B981','#3B82F6'];
    const pieces = Array.from({length:120}, () => ({
      x: Math.random()*canvas.width,
      y: -20 - Math.random()*canvas.height*0.4,
      w: 6+Math.random()*6,
      h: 8+Math.random()*8,
      color: colors[Math.floor(Math.random()*colors.length)],
      speed: 2+Math.random()*3,
      drift: -1+Math.random()*2,
      rot: Math.random()*360,
      rotSpeed: -6+Math.random()*12
    }));
    let frame = 0;
    const maxFrames = 160;
    function tick(){
      frame++;
      ctx.clearRect(0,0,canvas.width,canvas.height);
      pieces.forEach(p => {
        p.y += p.speed;
        p.x += p.drift;
        p.rot += p.rotSpeed;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot * Math.PI/180);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w/2, -p.h/2, p.w, p.h);
        ctx.restore();
      });
      if(frame < maxFrames){
        requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0,0,canvas.width,canvas.height);
      }
    }
    requestAnimationFrame(tick);
    showToast('All tasks complete! 🎉', 'success');
  }

  window.addEventListener('resize', () => {
    const canvas = $('#confetti-canvas');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  });

  function setGreeting(){
    const hour = new Date().getHours();
    let greet = 'Good evening';
    if(hour < 12) greet = 'Good morning';
    else if(hour < 18) greet = 'Good afternoon';
    $('#greetingText').textContent = `${greet} 👋`;

    const now = new Date();
    $('#dateText').textContent = now.toLocaleDateString(undefined, {
      weekday:'long', month:'long', day:'numeric', year:'numeric'
    });

    const lines = [
      "Let's make today count.",
      "One task at a time — you've got this.",
      "Small steps, steady progress.",
      "Focus on what matters most today.",
      "Clear mind, clear list."
    ];
    $('#motivationText').textContent = lines[now.getDate() % lines.length];
  }

  async function init(){
    const savedTheme = localStorage.getItem(THEME_KEY) ||
      (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    applyTheme(savedTheme);
    setGreeting();
    loadStreakState();
    loadPomodoroState();
    syncStreak();
    renderStreak();
    renderPomodoro();
    try {
      await fetchTasks();
    } catch (err) {
      tasks = [];
    }
    render();
    setTimeout(() => $('#loader').classList.add('hidden'), 700);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
