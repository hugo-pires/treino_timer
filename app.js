'use strict';

const PRESETS_KEY = 'treino-timer-presets-v2';
const HISTORY_KEY = 'treino-timer-history-v1';
const HISTORY_MAX_ENTRIES = 5000;
const CATALOG_KEY = 'treino-timer-exercise-catalog-v1';
const RING_CIRCUMFERENCE = 2 * Math.PI * 108; // r=108, matches SVG in index.html

const el = (id) => document.getElementById(id);

// ---------- Storage ----------

function loadList(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// Returns false (and says so) when the browser refuses to store the data.
function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    toast('Sem espaço para guardar os dados');
    return false;
  }
}

const screens = {
  setup: el('screen-setup'),
  run: el('screen-run'),
  done: el('screen-done'),
};

function showScreen(name) {
  for (const s of Object.values(screens)) s.classList.remove('active');
  screens[name].classList.add('active');
}

// ---------- Tabs ----------

const TAB_KEY = 'treino-timer-tab-v1';
const LAST_PLAN_KEY = 'treino-timer-last-plan-v1';
const TABS = ['treino', 'plano', 'catalogo', 'historico'];

function showTab(name) {
  if (!TABS.includes(name)) name = 'treino';
  if (name !== 'catalogo') stopCatalogEdit();
  for (const t of TABS) {
    el(`tab-${t}`).classList.toggle('active', t === name);
  }
  for (const b of el('tabbar').querySelectorAll('.tab-btn')) {
    b.classList.toggle('active', b.dataset.tab === name);
  }
  el('tab-' + name).scrollTop = 0;
  el('tab-' + name).parentElement.scrollTop = 0;
  try { localStorage.setItem(TAB_KEY, name); } catch { /* storage unavailable */ }
}

el('tabbar').addEventListener('click', (ev) => {
  const btn = ev.target.closest('.tab-btn');
  if (btn) showTab(btn.dataset.tab);
});

let toastTimer = null;

function toast(msg) {
  const t = el('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 1600);
}

// ---------- Exercise list (current draft) ----------

let exercises = []; // [{name, mode: 'time'|'reps', seconds?, reps?}]
let addMode = 'time';
let editingCatalog = null; // name of the catalog entry being edited, if any

const modeToggle = el('mode-toggle');
modeToggle.addEventListener('click', (ev) => {
  const btn = ev.target.closest('.mode-btn');
  if (btn) setAddMode(btn.dataset.mode);
});

function setAddMode(mode) {
  addMode = mode;
  for (const b of modeToggle.querySelectorAll('.mode-btn')) {
    b.classList.toggle('active', b.dataset.mode === mode);
  }
  const valueInput = el('ex-value');
  const valueLabel = el('ex-value-label');
  if (addMode === 'reps') {
    valueLabel.textContent = 'Repetições';
    valueInput.value = '12';
    valueInput.max = '999';
  } else {
    valueLabel.textContent = 'Segundos';
    valueInput.value = '30';
    valueInput.max = '3600';
  }
}

function exerciseValueText(ex) {
  return ex.mode === 'reps' ? `× ${ex.reps}` : `${ex.seconds}s`;
}

function renderExerciseList() {
  draftChanged();
  const container = el('exercise-list');
  container.innerHTML = '';
  if (exercises.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'exercise-empty';
    empty.textContent = 'Ainda sem exercícios — escolhe do catálogo abaixo.';
    container.appendChild(empty);
    return;
  }
  exercises.forEach((ex, i) => {
    const row = document.createElement('div');
    row.className = ex.mode === 'reps' ? 'exercise-row reps-row' : 'exercise-row';

    const order = document.createElement('span');
    order.className = 'order';
    order.textContent = `${i + 1}.`;

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = ex.name;

    const value = document.createElement('span');
    value.className = 'value';
    value.textContent = exerciseValueText(ex);

    const up = document.createElement('span');
    up.className = 'move';
    up.textContent = '↑';
    up.addEventListener('click', () => {
      if (i === 0) return;
      [exercises[i - 1], exercises[i]] = [exercises[i], exercises[i - 1]];
      renderExerciseList();
    });

    const down = document.createElement('span');
    down.className = 'move';
    down.textContent = '↓';
    down.addEventListener('click', () => {
      if (i === exercises.length - 1) return;
      [exercises[i + 1], exercises[i]] = [exercises[i], exercises[i + 1]];
      renderExerciseList();
    });

    const del = document.createElement('span');
    del.className = 'del';
    del.textContent = '✕';
    del.addEventListener('click', () => {
      exercises.splice(i, 1);
      renderExerciseList();
    });

    row.append(order, name, value, up, down, del);
    container.appendChild(row);
  });
}

el('add-exercise-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const nameInput = el('ex-name');
  const valueInput = el('ex-value');
  const name = nameInput.value.trim();
  const value = Number(valueInput.value);
  if (!name || !value || value <= 0) {
    nameInput.focus();
    return;
  }
  const newEx = addMode === 'reps' ? { name, mode: 'reps', reps: value } : { name, mode: 'time', seconds: value };
  const catalog = loadCatalog();
  if (name !== editingCatalog && catalog.some((e) => e.name === name)) {
    toast(`Já existe "${name}" no catálogo`);
    nameInput.focus();
    return;
  }
  const i = catalog.findIndex((e) => e.name === editingCatalog);
  if (i >= 0) catalog[i] = newEx; else catalog.push(newEx);
  if (!saveCatalog(catalog)) return;
  toast(i >= 0 ? 'Catálogo actualizado' : `${name} guardado no catálogo`);
  stopCatalogEdit();
  renderCatalog();
  nameInput.value = '';
  valueInput.value = addMode === 'reps' ? '12' : '30';
  nameInput.focus();
});

el('pick-exercise-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const entry = loadCatalog().find((e) => e.name === el('plan-pick').value);
  if (!entry) {
    showTab('catalogo');
    el('ex-name').focus();
    return;
  }
  exercises.push({ ...entry });
  renderExerciseList();
});

// ---------- Exercise catalog (reusable exercise definitions) ----------

const loadCatalog = () => loadList(CATALOG_KEY);

const saveCatalog = (catalog) => store(CATALOG_KEY, catalog);

function renderPlanPicker(catalog) {
  const pick = el('plan-pick');
  const previous = pick.value;
  pick.innerHTML = '';
  if (catalog.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Catálogo vazio — cria exercícios no Catálogo';
    pick.appendChild(opt);
    return;
  }
  for (const entry of catalog) {
    const opt = document.createElement('option');
    opt.value = entry.name;
    opt.textContent = `${entry.name} (${exerciseValueText(entry)})`;
    pick.appendChild(opt);
  }
  if (catalog.some((e) => e.name === previous)) pick.value = previous;
}

function renderCatalog() {
  const container = el('catalog');
  container.innerHTML = '';
  const catalog = loadCatalog().slice().sort((a, b) => a.name.localeCompare(b.name, 'pt'));
  renderPlanPicker(catalog);

  if (catalog.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'exercise-empty';
    empty.textContent = 'Ainda sem exercícios guardados — cria um abaixo.';
    container.appendChild(empty);
    return;
  }

  for (const entry of catalog) {
    const row = document.createElement('div');
    row.className = entry.mode === 'reps' ? 'exercise-row reps-row' : 'exercise-row';

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = entry.name;

    const value = document.createElement('span');
    value.className = 'value';
    value.textContent = exerciseValueText(entry);

    const add = document.createElement('span');
    add.className = 'act';
    add.textContent = '+ plano';
    add.addEventListener('click', () => {
      exercises.push({ ...entry });
      renderExerciseList();
      toast(`${entry.name} adicionado ao plano`);
    });

    const edit = document.createElement('span');
    edit.className = 'act';
    edit.textContent = 'editar';
    edit.addEventListener('click', () => editCatalogEntry(entry));

    const del = document.createElement('span');
    del.className = 'del';
    del.textContent = '✕';
    del.addEventListener('click', () => {
      if (editingCatalog === entry.name) stopCatalogEdit();
      saveCatalog(loadCatalog().filter((e) => e.name !== entry.name));
      renderCatalog();
    });

    row.append(name, value, add, edit, del);
    container.appendChild(row);
  }
}

// Loads a catalog entry into the add-exercise form; submitting it replaces that entry.
// Leaving the tab or cancelling drops the edit, so it never leaks into the next exercise.
function editCatalogEntry(entry) {
  editingCatalog = entry.name;
  setAddMode(entry.mode);
  el('ex-name-label').textContent = `A editar: ${entry.name}`;
  el('ex-name').value = entry.name;
  el('ex-value').value = entry.mode === 'reps' ? entry.reps : entry.seconds;
  el('btn-cancel-edit').hidden = false;
  el('btn-add-exercise').textContent = '✓';
  el('ex-name').focus();
}

function stopCatalogEdit() {
  if (editingCatalog === null) return;
  editingCatalog = null;
  setAddMode(addMode);
  el('ex-name-label').textContent = 'Novo exercício';
  el('ex-name').value = '';
  el('btn-cancel-edit').hidden = true;
  el('btn-add-exercise').textContent = '+';
}

el('btn-cancel-edit').addEventListener('click', stopCatalogEdit);

// ---------- Presets (saved plans) ----------

const loadPresets = () => loadList(PRESETS_KEY);
const savePresets = (presets) => store(PRESETS_KEY, presets);

function lastPlanName() {
  try { return localStorage.getItem(LAST_PLAN_KEY); } catch { return null; }
}

function planMetaText(p) {
  const rounds = p.rounds > 1 ? ` · ${p.rounds} séries` : '';
  return `${p.exercises.length} ex.${rounds}`;
}

function buildPlanCard({ title, meta, highlight, onStart, onEdit, onDelete }) {
  const card = document.createElement('div');
  card.className = highlight ? 'plan-card last' : 'plan-card';

  const info = document.createElement('div');
  info.className = 'info';
  const t = document.createElement('div');
  t.className = 'title';
  t.textContent = title;
  const m = document.createElement('div');
  m.className = 'meta';
  m.textContent = meta;
  info.append(t, m);

  const start = document.createElement('button');
  start.type = 'button';
  start.className = 'primary';
  start.textContent = 'Começar';
  start.addEventListener('click', onStart);

  card.append(info, start);

  if (onEdit) {
    const edit = document.createElement('span');
    edit.className = 'act';
    edit.textContent = 'editar';
    edit.addEventListener('click', onEdit);
    card.appendChild(edit);
  }
  if (onDelete) {
    const del = document.createElement('span');
    del.className = 'del';
    del.textContent = '✕';
    del.addEventListener('click', onDelete);
    card.appendChild(del);
  }
  return card;
}

function renderPresets() {
  const container = el('presets');
  container.innerHTML = '';
  const presets = loadPresets();
  if (presets.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'exercise-empty';
    empty.textContent = 'Ainda sem planos guardados — cria um no separador Plano.';
    container.appendChild(empty);
    return;
  }
  const last = lastPlanName();
  // Most recently used plan first.
  presets.sort((a, b) => (b.name === last) - (a.name === last));
  for (const p of presets) {
    container.appendChild(buildPlanCard({
      title: p.name,
      meta: planMetaText(p) + (p.name === last ? ' · último usado' : ''),
      highlight: p.name === last,
      onStart: () => {
        startWorkout(p); // runs the saved plan without touching the one being edited
      },
      onEdit: () => {
        if (draftUnsaved() && !confirm('O plano em edição não está guardado. Substituir?')) return;
        applyPreset(p);
        showTab('plano');
      },
      onDelete: () => {
        if (!confirm(`Apagar o plano "${p.name}"?`)) return;
        savePresets(loadPresets().filter((x) => x.name !== p.name));
        renderPresets();
        renderDraftCard();
      },
    }));
  }
}

// ---------- Draft (the plan being built in the Plano tab) ----------

const DRAFT_KEY = 'treino-timer-draft-v1';
const DRAFT_FIELDS = ['prepare', 'rest', 'rounds', 'preset-name'];

function numberField(id) {
  const input = el(id);
  const n = input.value.trim() === '' ? NaN : Math.round(Number(input.value));
  const fallback = Number(input.defaultValue);
  return Number.isFinite(n) ? Math.min(Number(input.max), Math.max(Number(input.min), n)) : fallback;
}

function currentDraft() {
  return {
    name: el('preset-name').value.trim(),
    prepare: numberField('prepare'),
    rest: numberField('rest'),
    rounds: numberField('rounds'),
    exercises: exercises.map((e) => ({ ...e })),
  };
}

// Compares what a plan does, whatever the property order.
function planKey(p) {
  return JSON.stringify([p.name, p.prepare, p.rest, p.rounds,
    p.exercises.map((e) => [e.name, e.mode, e.mode === 'reps' ? e.reps : e.seconds])]);
}

function draftUnsaved() {
  const draft = currentDraft();
  return draft.exercises.length > 0 && !loadPresets().some((p) => planKey(p) === planKey(draft));
}

function draftChanged() {
  try { localStorage.setItem(DRAFT_KEY, JSON.stringify(currentDraft())); } catch { /* storage unavailable */ }
  renderDraftCard();
}

for (const id of DRAFT_FIELDS) {
  el(id).addEventListener('input', draftChanged);
}

function restoreDraft() {
  try {
    const draft = cleanPlan(JSON.parse(localStorage.getItem(DRAFT_KEY)), { allowUnnamed: true, allowEmpty: true });
    if (draft) applyPreset(draft);
  } catch { /* no usable draft */ }
}

function renderDraftCard() {
  const container = el('draft-card');
  container.innerHTML = '';
  const unsaved = draftUnsaved();
  el('draft-label').hidden = !unsaved;
  if (!unsaved) return;
  container.appendChild(buildPlanCard({
    title: el('preset-name').value.trim() || 'Plano actual',
    meta: `${planMetaText(currentDraft())} · não guardado`,
    onStart: () => startWorkout(),
    onEdit: () => showTab('plano'),
  }));
}

function applyPreset(p) {
  el('prepare').value = p.prepare;
  el('rest').value = p.rest;
  el('rounds').value = p.rounds;
  el('preset-name').value = p.name;
  exercises = p.exercises.map((e) => ({ ...e }));
  renderExerciseList();
}

el('btn-save-preset').addEventListener('click', () => {
  const name = el('preset-name').value.trim();
  if (!name) {
    el('preset-name').focus();
    return;
  }
  if (exercises.length === 0) {
    el('plan-pick').focus();
    return;
  }
  const preset = currentDraft();
  const presets = loadPresets().filter((p) => p.name !== name);
  presets.push(preset);
  if (!savePresets(presets)) return;
  applyPreset(preset); // shows the values as saved, after rounding and limits
  renderPresets();
  toast('Plano guardado');
});

// ---------- History (completed workouts) ----------

const loadHistory = () => loadList(HISTORY_KEY);
const saveHistory = (history) => store(HISTORY_KEY, history);

function formatHistoryDate(iso) {
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const year = d.getFullYear() === new Date().getFullYear() ? '' : `/${d.getFullYear()}`;
  return `${dd}/${mm}${year} ${hh}:${min}`;
}

function exerciseDetailText(ex) {
  return ex.mode === 'reps' ? `${ex.name} — × ${ex.reps}` : `${ex.name} — ${ex.seconds}s`;
}

function startOfWeek(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // Monday
  return d;
}

function renderHistoryStats(history) {
  const weekStart = startOfWeek(new Date());
  const thisWeek = history.filter((h) => new Date(h.date) >= weekStart).length;
  const totalMinutes = Math.round(history.reduce((sum, h) => sum + h.durationSeconds, 0) / 60);
  const stats = [
    [thisWeek, 'esta semana'],
    [history.length, 'treinos'],
    [`${totalMinutes}'`, 'tempo total'],
  ];
  const container = el('history-stats');
  container.innerHTML = '';
  for (const [num, lbl] of stats) {
    const box = document.createElement('div');
    box.className = 'stat';
    const n = document.createElement('div');
    n.className = 'num';
    n.textContent = num;
    const l = document.createElement('div');
    l.className = 'lbl';
    l.textContent = lbl;
    box.append(n, l);
    container.appendChild(box);
  }
}

function renderHistory() {
  const container = el('history-list');
  container.innerHTML = '';
  const history = loadHistory();
  renderHistoryStats(history);

  if (history.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = 'Ainda sem treinos registados.';
    container.appendChild(empty);
    return;
  }

  history.forEach((entry, i) => {
    const item = document.createElement('div');
    item.className = 'history-entry';

    const summary = document.createElement('div');
    summary.className = 'history-summary';

    const date = document.createElement('span');
    date.className = 'history-date';
    date.textContent = formatHistoryDate(entry.date);

    const name = document.createElement('span');
    name.className = 'history-name';
    name.textContent = entry.planName || 'Treino livre';

    const meta = document.createElement('span');
    meta.className = 'history-meta';
    meta.textContent = `${entry.exercises.length} ex. · ${formatTime(entry.durationSeconds)}`;

    const del = document.createElement('span');
    del.className = 'del';
    del.textContent = '✕';
    del.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const h = loadHistory();
      h.splice(i, 1);
      saveHistory(h);
      renderHistory();
    });

    summary.append(date, name, meta, del);

    const details = document.createElement('div');
    details.className = 'history-details';
    details.hidden = true;
    entry.exercises.forEach((ex) => {
      const line = document.createElement('div');
      line.textContent = exerciseDetailText(ex);
      details.appendChild(line);
    });

    summary.addEventListener('click', () => {
      details.hidden = !details.hidden;
    });

    item.append(summary, details);
    container.appendChild(item);
  });

  const actions = document.createElement('div');
  actions.className = 'history-actions';
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'secondary';
  clearBtn.textContent = 'Limpar histórico';
  clearBtn.addEventListener('click', () => {
    if (!confirm('Apagar todo o histórico de treinos?')) return;
    saveHistory([]);
    renderHistory();
  });
  actions.appendChild(clearBtn);
  container.appendChild(actions);
}

function recordHistory(endTime) {
  if (!currentCfg) return;
  const entry = {
    date: new Date().toISOString(),
    planName: currentCfg.name || null,
    durationSeconds: Math.max(0, Math.round((endTime - workoutStartTime) / 1000)),
    rounds: currentCfg.rounds,
    exercises: currentCfg.exercises.map((e) => ({ ...e })),
  };
  const history = loadHistory();
  history.unshift(entry);
  if (history.length > HISTORY_MAX_ENTRIES) history.length = HISTORY_MAX_ENTRIES;
  saveHistory(history);
  renderHistory();
}

// ---------- Backup: export / import ----------

const cleanName = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function cleanInt(v, min, max) {
  const n = typeof v === 'number' ? Math.round(v) : NaN;
  return n >= min && n <= max ? n : null;
}

function cleanExercise(e) {
  const name = cleanName(e?.name, 30);
  if (!name) return null;
  if (e.mode === 'reps') {
    const reps = cleanInt(e.reps, 1, 999);
    return reps && { name, mode: 'reps', reps };
  }
  const seconds = cleanInt(e.seconds, 1, 3600);
  return seconds && { name, mode: 'time', seconds };
}

// Null if any exercise is unusable: a plan is never imported with pieces missing.
function cleanExercises(list) {
  if (!Array.isArray(list)) return null;
  const out = list.map(cleanExercise);
  return out.every(Boolean) ? out : null;
}

function cleanPlan(p, { allowUnnamed = false, allowEmpty = false } = {}) {
  const name = cleanName(p?.name, 100);
  const list = cleanExercises(p?.exercises);
  const prepare = cleanInt(p?.prepare, 0, 60);
  const rest = cleanInt(p?.rest, 0, 600);
  const rounds = cleanInt(p?.rounds, 1, 99);
  if ((!name && !allowUnnamed) || !list || (!list.length && !allowEmpty)) return null;
  if (prepare === null || rest === null || rounds === null) return null;
  return { name, prepare, rest, rounds, exercises: list };
}

function cleanHistoryEntry(h) {
  const time = typeof h?.date === 'string' ? Date.parse(h.date) : NaN;
  const list = cleanExercises(h?.exercises);
  const durationSeconds = cleanInt(h?.durationSeconds, 0, 7 * 86400);
  if (Number.isNaN(time) || !list || durationSeconds === null) return null;
  return {
    date: new Date(time).toISOString(),
    planName: cleanName(h.planName, 100) || null,
    durationSeconds,
    rounds: cleanInt(h.rounds, 1, 99) ?? 1,
    exercises: list,
  };
}

function backupData() {
  return {
    app: 'treino-timer',
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: loadPresets(),
    catalog: loadCatalog(),
    history: loadHistory(),
  };
}

// Adds `incoming` to `current` without replacing anything: same name and same
// content is skipped, same name and other content comes in as "Nome (importado)".
function mergeByName(current, incoming, keyOf) {
  const out = current.slice();
  let added = 0;
  for (const item of incoming) {
    let candidate = item;
    for (let n = 1; ; n++) {
      const clash = out.find((x) => x.name === candidate.name);
      if (!clash) {
        out.push(candidate);
        added += 1;
        break;
      }
      if (keyOf(clash) === keyOf(candidate)) break;
      candidate = { ...item, name: `${item.name} (importado${n > 1 ? ` ${n}` : ''})` };
    }
  }
  return { list: out, added };
}

function importBackup(data) {
  if (data?.app !== 'treino-timer' || data.version !== 1) {
    throw new Error('Este ficheiro não é uma cópia do Treino Timer');
  }
  let skipped = 0;
  const clean = (list, fn) => (Array.isArray(list) ? list : []).map((x) => fn(x)).filter((x) => {
    if (!x) skipped += 1;
    return x;
  });
  const presets = mergeByName(loadPresets(), clean(data.presets, cleanPlan), planKey);
  const catalog = mergeByName(loadCatalog(), clean(data.catalog, cleanExercise),
    (e) => JSON.stringify([e.name, e.mode, e.mode === 'reps' ? e.reps : e.seconds]));

  const history = loadHistory();
  const seen = new Set(history.map((h) => `${h.date}|${h.durationSeconds}`));
  let addedHistory = 0;
  for (const h of clean(data.history, cleanHistoryEntry)) {
    const key = `${h.date}|${h.durationSeconds}`;
    if (seen.has(key)) continue;
    seen.add(key);
    history.push(h);
    addedHistory += 1;
  }
  history.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  if (history.length > HISTORY_MAX_ENTRIES) history.length = HISTORY_MAX_ENTRIES;

  // All or nothing: put everything back if the storage fills up half way.
  const updates = [[PRESETS_KEY, presets.list], [CATALOG_KEY, catalog.list], [HISTORY_KEY, history]];
  const before = updates.map(([key]) => [key, localStorage.getItem(key)]);
  try {
    for (const [key, value] of updates) localStorage.setItem(key, JSON.stringify(value));
  } catch {
    for (const [key] of before) localStorage.removeItem(key);
    for (const [key, value] of before) if (value !== null) localStorage.setItem(key, value);
    throw new Error('Sem espaço para importar; nada foi alterado');
  }
  return { presets: presets.added, catalog: catalog.added, history: addedHistory, skipped };
}

el('btn-export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(backupData(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `treino-timer-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
});

el('btn-import').addEventListener('click', () => el('import-file').click());

el('import-file').addEventListener('change', async (ev) => {
  const file = ev.target.files[0];
  ev.target.value = ''; // so that choosing the same file again fires the event
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    alert('Não foi possível ler o ficheiro.');
    return;
  }
  try {
    const r = importBackup(data);
    renderPresets();
    renderCatalog();
    renderHistory();
    renderDraftCard();
    alert(`Importados: ${r.presets} planos, ${r.catalog} exercícios, ${r.history} treinos.`
      + (r.skipped ? `\nIgnorados por estarem incompletos: ${r.skipped}.` : ''));
  } catch (err) {
    alert(err.message);
  }
});

// ---------- Audio / vibration ----------

let audioCtx = null;

function beep(freq, durationMs) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state !== 'running') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.value = 0.25;
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + durationMs / 1000);
    osc.stop(audioCtx.currentTime + durationMs / 1000);
  } catch {
    /* audio unavailable, ignore */
  }
}

function vibrate(pattern) {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

function cueTick() {
  beep(880, 100);
}

function cuePhaseChange(isWork) {
  beep(isWork ? 1200 : 600, 250);
  vibrate(isWork ? [80] : [40, 60, 40]);
}

function cueDone() {
  beep(1500, 200);
  setTimeout(() => beep(1500, 200), 250);
  setTimeout(() => beep(1500, 350), 500);
  vibrate([100, 80, 100, 80, 200]);
}

// ---------- Wake lock ----------

let wakeLock = null;

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) {
      releaseWakeLock();
      wakeLock = await navigator.wakeLock.request('screen');
      if (!screens.run.classList.contains('active')) releaseWakeLock(); // stopped meanwhile
    }
  } catch {
    /* not available / denied, ignore */
  }
}

function releaseWakeLock() {
  if (wakeLock) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && screens.run.classList.contains('active')) {
    requestWakeLock();
    tick(); // catch up with the time spent in the background
  }
});

// ---------- Timer state machine ----------

let plan = [];       // list of {phase: 'prepare'|'work'|'rest', duration, label, round, totalRounds}
let planIndex = 0;
let remaining = 0;   // seconds left in current step, as shown on screen
let stepEnd = 0;     // Date.now() at which the current timed step ends
let pausedMs = 0;    // milliseconds left in the step when it was paused
let ticking = null;  // interval handle
let paused = false;
let currentCfg = null;    // cfg used to build the running plan, kept for history logging
let workoutStartTime = 0; // Date.now() when the workout started, for actual elapsed duration

function buildPlan(cfg) {
  const steps = [];
  if (cfg.prepare > 0) {
    steps.push({ phase: 'prepare', mode: 'time', duration: cfg.prepare, label: 'Preparar', round: 0, totalRounds: cfg.rounds });
  }
  for (let r = 1; r <= cfg.rounds; r++) {
    cfg.exercises.forEach((ex, i) => {
      if (ex.mode === 'reps') {
        steps.push({ phase: 'work', mode: 'reps', reps: ex.reps, label: ex.name, round: r, totalRounds: cfg.rounds });
      } else {
        steps.push({ phase: 'work', mode: 'time', duration: ex.seconds, label: ex.name, round: r, totalRounds: cfg.rounds });
      }
      const isLastExerciseOfLastRound = r === cfg.rounds && i === cfg.exercises.length - 1;
      if (cfg.rest > 0 && !isLastExerciseOfLastRound) {
        steps.push({ phase: 'rest', mode: 'time', duration: cfg.rest, label: 'Descanso', round: r, totalRounds: cfg.rounds });
      }
    });
  }
  return steps;
}

function formatTime(totalSeconds) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function phaseText(step) {
  if (step.phase === 'prepare') return 'PREPARAR';
  if (step.phase === 'rest') return 'DESCANSO';
  return step.label.toUpperCase();
}

function applyPhaseClass(phase) {
  screens.run.classList.remove('phase-prepare', 'phase-work', 'phase-rest');
  screens.run.classList.add(`phase-${phase}`);
}

function setRingProgress(fraction) {
  const ring = el('ring-progress');
  const offset = RING_CIRCUMFERENCE * (1 - fraction);
  ring.style.strokeDashoffset = String(offset);
}

function renderStep() {
  const step = plan[planIndex];
  const isReps = step.mode === 'reps';

  el('phase-label').textContent = phaseText(step);
  applyPhaseClass(step.phase);
  el('round-label').textContent = step.phase === 'prepare'
    ? 'Prepara-te...'
    : `Série ${step.round} / ${step.totalRounds}`;

  el('ring-wrap').classList.toggle('manual', isReps);
  el('time-display').hidden = isReps;
  el('reps-count').hidden = !isReps;
  el('reps-hint').hidden = !isReps;
  el('run-actions-time').hidden = isReps;
  el('run-actions-reps').hidden = !isReps;

  if (isReps) {
    el('reps-count').textContent = `× ${step.reps}`;
    setRingProgress(1);
  } else {
    el('time-display').textContent = formatTime(remaining);
    setRingProgress(remaining / step.duration);
  }
}

// Time comes from the clock, not from counting ticks: Chrome slows down or freezes
// timers in the background, and the workout must not run late because of that.
function startTicking() {
  clearInterval(ticking);
  ticking = setInterval(tick, 100);
}

// Enters step `index`, which began at `startTime`. Returns false past the last step.
function enterStep(index, startTime) {
  if (index >= plan.length) return false;
  planIndex = index;
  const step = plan[index];
  const ms = step.mode === 'reps' ? 0 : step.duration * 1000;
  remaining = ms / 1000;
  stepEnd = startTime + ms;
  pausedMs = ms;
  return true;
}

function tick() {
  if (paused || !screens.run.classList.contains('active')) return;
  const now = Date.now();
  let advanced = false;
  while (plan[planIndex].mode === 'time' && now >= stepEnd) {
    const end = stepEnd;
    if (!enterStep(planIndex + 1, end)) {
      finishWorkout(end);
      return;
    }
    advanced = true;
  }
  const step = plan[planIndex];
  if (advanced) cuePhaseChange(step.phase === 'work');
  if (step.mode === 'time') {
    const seconds = Math.min(step.duration, Math.ceil((stepEnd - now) / 1000));
    if (seconds !== remaining) {
      remaining = seconds;
      if (!advanced && remaining <= 3) cueTick();
      if (!advanced) renderStep();
    }
  }
  if (advanced) renderStep();
}

// "Saltar" and "Concluído": the next step starts now, with its full time.
function advanceStep() {
  const now = Date.now();
  // The screen for repetitions has no pause button, so a pause cannot outlive it.
  if (plan[planIndex].mode === 'reps' || plan[planIndex + 1]?.mode === 'reps') {
    paused = false;
    showPauseIcon();
  }
  if (!enterStep(planIndex + 1, now)) {
    finishWorkout(now);
    return;
  }
  cuePhaseChange(plan[planIndex].phase === 'work');
  renderStep();
}

function finishWorkout(endTime) {
  clearInterval(ticking);
  releaseWakeLock();
  recordHistory(endTime);
  cueDone();
  showScreen('done');
}

function startWorkout(cfg = currentDraft()) {
  if (cfg.exercises.length === 0) {
    showTab('plano');
    el('plan-pick').focus();
    return;
  }
  const planName = cfg.name;
  if (planName && loadPresets().some((p) => p.name === planName)) {
    try { localStorage.setItem(LAST_PLAN_KEY, planName); } catch { /* storage unavailable */ }
    renderPresets();
  }
  plan = buildPlan(cfg);
  paused = false;
  currentCfg = cfg;
  workoutStartTime = Date.now();
  enterStep(0, workoutStartTime);
  showPauseIcon();
  renderStep();
  showScreen('run');
  requestWakeLock();
  startTicking();
}

el('btn-start').addEventListener('click', () => startWorkout());

// SVG elements have no `hidden` property, so the attribute has to be set.
function showPauseIcon() {
  el('icon-pause').toggleAttribute('hidden', false);
  el('icon-play').toggleAttribute('hidden', true);
}

function showPlayIcon() {
  el('icon-pause').toggleAttribute('hidden', true);
  el('icon-play').toggleAttribute('hidden', false);
}

el('btn-pause').addEventListener('click', () => {
  paused = !paused;
  if (paused) pausedMs = Math.max(0, stepEnd - Date.now());
  else stepEnd = Date.now() + pausedMs;
  if (paused) showPlayIcon(); else showPauseIcon();
});

el('btn-skip').addEventListener('click', () => {
  advanceStep();
});

el('btn-stop').addEventListener('click', stopWorkout);
el('btn-stop-reps').addEventListener('click', stopWorkout);
el('btn-done').addEventListener('click', () => advanceStep());

function stopWorkout() {
  clearInterval(ticking);
  releaseWakeLock();
  showScreen('setup');
}

el('btn-again').addEventListener('click', () => {
  showScreen('setup');
});

// ---------- init ----------

restoreDraft();
renderExerciseList();
renderPresets();
renderHistory();
renderCatalog();
try { showTab(localStorage.getItem(TAB_KEY)); } catch { showTab('treino'); }

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('service-worker.js').catch(() => {});
  });
}
