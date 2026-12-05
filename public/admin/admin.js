let parsedRows = [];
let managedRows = [];
let rowOriginals = new WeakMap();   // row -> its values as last loaded or pushed (none = added since)
const removedRows = new Set();      // crossed out, but still listed until pushed
const MANAGE_FIELDS = ['startTime', 'programName', 'groupName', 'location'];
let previewWarnings = [];
const previewRemoved = new Set();   // crossed out in the upload preview, left out of Publish
let previewEdited = false;          // typed in or removed something since the file was read
let sortState = { column: null, ascending: true };
let previewSortState = { column: null, ascending: true };

// --- Notices (bottom corner) ---
// Confirmations clear themselves; problems stay until closed.
const NOTICE_MS = 5000;
function dismissErrors(topic) {
  document.querySelectorAll(`.notice-error[data-topic="${topic}"]`).forEach(n => n.remove());
}

// `topic` ties an error to what caused it, so trying again or cancelling clears it.
function notify(message, kind = 'error', topic = '') {
  const list = document.getElementById('notices');
  [...list.children].forEach(n => { if (n.dataset.message === message) n.remove(); });

  const note = document.createElement('div');
  note.className = `notice notice-${kind}`;
  note.dataset.message = message;
  note.dataset.topic = topic;
  if (kind === 'error') note.setAttribute('role', 'alert');
  const text = document.createElement('span');
  text.textContent = message;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'notice-close';
  close.setAttribute('aria-label', 'Dismiss message');
  close.textContent = '×';
  close.addEventListener('click', () => note.remove());
  note.append(text, close);
  list.appendChild(note);
  if (kind === 'success') setTimeout(() => note.remove(), NOTICE_MS);
}

// --- Theme ---
const THEME_KEY = 'sci-admin-theme';
function applyTheme(theme) {
  const bright = theme === 'bright';
  document.body.classList.toggle('bright-mode', bright);
  const sw = document.getElementById('theme-switch');
  if (sw) {
    sw.classList.toggle('on', bright);
    sw.setAttribute('aria-checked', bright ? 'true' : 'false');
    sw.setAttribute('data-tooltip', bright ? 'Switch to dark mode' : 'Switch to bright mode');
  }
}
applyTheme(localStorage.getItem(THEME_KEY) || 'dark');
document.getElementById('theme-switch').addEventListener('click', () => {
  const next = document.body.classList.contains('bright-mode') ? 'dark' : 'bright';
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
});

// --- Time override (preview displays at a specific time, this browser only) ---
const TIME_OVERRIDE_KEY = 'sciTimeOverride';
const TIME_OVERRIDE_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const toEl = {
  root: document.getElementById('time-override'),
  pill: document.getElementById('time-override-pill'),
  label: document.getElementById('time-override-label'),
  popover: document.getElementById('time-override-popover'),
  enabled: document.getElementById('time-override-enabled'),
  input: document.getElementById('time-override-input'),
  btnNow: document.getElementById('time-override-now'),
  btnClear: document.getElementById('time-override-clear'),
};

function readTimeOverride() {
  try {
    const raw = localStorage.getItem(TIME_OVERRIDE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || !s.enabled) return null;
    if (!/^\d{2}:\d{2}$/.test(s.anchorDisplayTime || '')) return null;
    if (typeof s.anchorRealTime !== 'number') return null;
    if (Date.now() - s.anchorRealTime > TIME_OVERRIDE_MAX_AGE_MS) return null;
    return s;
  } catch { return null; }
}

function computeVirtualHHMM(state) {
  const [h, m] = state.anchorDisplayTime.split(':').map(Number);
  const anchorDisplay = new Date(state.anchorRealTime);
  anchorDisplay.setHours(h, m, 0, 0);
  const virtual = new Date(anchorDisplay.getTime() + (Date.now() - state.anchorRealTime));
  return `${String(virtual.getHours()).padStart(2, '0')}:${String(virtual.getMinutes()).padStart(2, '0')}`;
}

function refreshTimeOverridePill() {
  const state = readTimeOverride();
  if (state) {
    toEl.pill.classList.add('active');
    toEl.label.textContent = `Time: ${computeVirtualHHMM(state)}`;
  } else {
    toEl.pill.classList.remove('active');
    toEl.label.textContent = 'Time: LIVE';
  }
}

function loadTimeOverrideIntoForm() {
  const state = readTimeOverride();
  if (state) {
    toEl.enabled.checked = true;
    toEl.input.value = computeVirtualHHMM(state);
  } else {
    toEl.enabled.checked = false;
    const raw = localStorage.getItem(TIME_OVERRIDE_KEY);
    if (raw) {
      try {
        const s = JSON.parse(raw);
        if (s && /^\d{2}:\d{2}$/.test(s.anchorDisplayTime || '')) {
          toEl.input.value = s.anchorDisplayTime;
          return;
        }
      } catch { /* ignore */ }
    }
    const now = new Date();
    toEl.input.value = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
  }
}

function writeTimeOverride(enabled, hhmm) {
  const payload = {
    enabled: !!enabled,
    anchorDisplayTime: /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : '12:00',
    anchorRealTime: Date.now(),
  };
  localStorage.setItem(TIME_OVERRIDE_KEY, JSON.stringify(payload));
  if (typeof window.__timeOverrideNotify === 'function') window.__timeOverrideNotify();
  refreshTimeOverridePill();
}

function clearTimeOverride() {
  localStorage.removeItem(TIME_OVERRIDE_KEY);
  if (typeof window.__timeOverrideNotify === 'function') window.__timeOverrideNotify();
  refreshTimeOverridePill();
}

function setPopoverOpen(open) {
  toEl.popover.hidden = !open;
  toEl.pill.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) loadTimeOverrideIntoForm();
}

toEl.pill.addEventListener('click', (e) => {
  e.stopPropagation();
  setPopoverOpen(toEl.popover.hidden);
});

toEl.enabled.addEventListener('change', () => {
  writeTimeOverride(toEl.enabled.checked, toEl.input.value);
});

toEl.input.addEventListener('change', () => {
  writeTimeOverride(toEl.enabled.checked, toEl.input.value);
});

toEl.btnNow.addEventListener('click', () => {
  const now = new Date();
  toEl.input.value = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;
  writeTimeOverride(toEl.enabled.checked, toEl.input.value);
});

toEl.btnClear.addEventListener('click', () => {
  toEl.enabled.checked = false;
  clearTimeOverride();
});

document.addEventListener('click', (e) => {
  if (toEl.popover.hidden) return;
  if (!toEl.root.contains(e.target)) setPopoverOpen(false);
});

window.addEventListener('storage', (e) => {
  if (e.key === TIME_OVERRIDE_KEY || e.key === null) refreshTimeOverridePill();
});

refreshTimeOverridePill();
setInterval(refreshTimeOverridePill, 1000);

const states = {
  upload: document.getElementById('state-upload'),
  preview: document.getElementById('state-preview'),
  confirm: document.getElementById('state-confirm'),
  published: document.getElementById('state-published'),
  manage: document.getElementById('state-manage'),
  publicSignage: document.getElementById('state-public-signage'),
};

const GROUP_STATES = ['upload', 'preview', 'confirm', 'published', 'manage'];

// Group and public keep their own state, so visiting one tab doesn't reset the other.
function showState(name) {
  if (name === 'publicSignage') {
    states.publicSignage.classList.add('active');
    return;
  }
  GROUP_STATES.forEach(key => states[key].classList.toggle('active', key === name));
}

function csvAwaitingPublish() {
  return ['preview', 'confirm'].some(key => states[key].classList.contains('active'));
}

// --- Unsaved edits ---
// Reloading from the server must never replace something typed but not yet saved.
const PS_LIST_IDS = ['ps-list-titles', 'ps-list-locations', 'ps-list-categories', 'ps-list-presenters'];
const PS_CONFIG_IDS = ['ps-ticker', 'ps-qr-url', 'ps-closing-time', ...PS_LIST_IDS];
const GS_LIST_IDS = ['gs-list-programs', 'gs-list-groups', 'gs-list-locations'];

function fieldIsDirty(id) {
  const el = document.getElementById(id);
  return el._savedValue !== undefined && el.value !== el._savedValue;
}

// Show the server's value unless the field holds unsaved typing.
// `force` is for a field that has just been saved or wiped.
function fillField(id, value, force) {
  const el = document.getElementById(id);
  const keep = !force && fieldIsDirty(id);
  const typed = el.value;
  el.value = value;
  el._savedValue = el.value;
  if (keep) el.value = typed;
}

// The server's list of event cards, keeping any card that hasn't been saved yet.
function keepUnsavedCards(local, server) {
  const edited = new Map(local.filter(e => e._dirty && !e._new).map(e => [e.id, e]));
  return [
    ...local.filter(e => e._new),
    ...server.map(e => edited.has(e.id) ? Object.assign(edited.get(e.id), { _saved: e._saved }) : e),
  ];
}

// --- Unpushed group schedule edits ---
function setManagedRows(rows) {
  rowOriginals = new WeakMap();
  removedRows.clear();
  managedRows = rows.map(r => {
    const row = { ...r };
    delete row._new;   // older pushes saved this flag, which left rows highlighted
    rowOriginals.set(row, { ...row });
    return row;
  });
}

function fieldChanged(row, field) {
  const original = rowOriginals.get(row);
  return !!original && String(row[field] || '').trim() !== String(original[field] || '').trim();
}

function rowState(row) {
  if (removedRows.has(row)) return 'removed';
  if (!rowOriginals.has(row)) return 'added';
  return MANAGE_FIELDS.some(f => fieldChanged(row, f)) ? 'edited' : 'clean';
}

function countManageChanges() {
  return managedRows.filter(r => rowState(r) !== 'clean').length;
}

function manageRowsDirty() {
  return countManageChanges() > 0;
}

// --- Start times ---
// A time the signs can't read blocks Push / Publish until it is fixed.
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function paintTimeCell(tr, text, ignore) {
  const control = tr.querySelector('[data-field="startTime"]');
  const cell = control.closest('td');
  const problem = ignore ? '' : readScheduleTime(text).problem || '';
  let note = cell.querySelector('.time-problem');
  if (!note) {
    note = document.createElement('div');
    note.className = 'time-problem';
    note.id = `${tr.parentElement.id}-time-${tr.dataset.index ?? tr.dataset.manageIndex}`;
    control.setAttribute('aria-describedby', note.id);
    cell.appendChild(note);
  }
  note.textContent = problem;
  cell.classList.toggle('bad-time', !!problem);
  control.setAttribute('aria-invalid', String(!!problem));
}

// Rewrite readable times the one way the signs show them ("2pm" becomes "2:00 PM").
function tidyRowTime(row) {
  const start = readScheduleTime(row.startTime);
  if (start.problem) return;
  row.startTime = start.time;
  row.startTimeISO = start.iso;
}

const countBadTimes = rows => rows.filter(r => readScheduleTime(r.startTime).problem).length;

// A blocked button says what to fix instead of what it normally does.
function paintBlockableButton(button, bad, verb, label, tooltip) {
  button.classList.toggle('btn-blocked', bad > 0);
  button.textContent = bad ? `Fix ${plural(bad, 'time')} to ${verb}` : label;
  button.setAttribute('data-tooltip', bad ? 'Go to the first time that needs fixing' : tooltip);
}

function jumpToBadTime(body) {
  const control = body.querySelector('.bad-time [data-field="startTime"]');
  if (!control) return;
  const tr = control.closest('tr');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  control.focus({ preventScroll: true });
  tr.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  tr.classList.add('row-flash');
  setTimeout(() => tr.classList.remove('row-flash'), 1500);
}

// --- Form errors: a red field with the reason under it ---
let fieldProblemCount = 0;

function setFieldError(control, text) {
  const field = control.closest('.ps-field');
  let note = field.querySelector('.field-problem');
  if (!note) {
    note = document.createElement('span');
    note.className = 'field-problem';
    note.id = `field-problem-${++fieldProblemCount}`;
    note.setAttribute('aria-hidden', 'true');   // read once, as the field's description
    field.appendChild(note);
  }
  note.textContent = text;
  control.setAttribute('aria-invalid', 'true');
  control.setAttribute('aria-describedby', note.id);
}

function clearFieldError(control) {
  control.closest('.ps-field').querySelector('.field-problem')?.remove();
  control.removeAttribute('aria-invalid');
  control.removeAttribute('aria-describedby');
}

// `problems` returns [control, reason] pairs. Returns true when the form can be saved;
// otherwise marks the fields and goes to the first one.
function checkForm(form, problems) {
  const found = problems().sort((a, b) =>
    (a[0].compareDocumentPosition(b[0]) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  form.querySelectorAll('[aria-invalid]').forEach(clearFieldError);
  found.forEach(([control, text]) => setFieldError(control, text));
  form._problems = found.length ? problems : null;
  if (!found.length) return true;
  const first = found[0][0];
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  first.focus({ preventScroll: true });
  first.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  return false;
}

// A marked field clears as soon as it is put right.
document.addEventListener('input', e => {
  let form = e.target;
  while (form && !form._problems) form = form.parentElement;
  if (!form) return;
  const still = new Map(form._problems());
  form.querySelectorAll('[aria-invalid]').forEach(control =>
    (still.has(control) ? setFieldError(control, still.get(control)) : clearFieldError(control)));
});

const blankFields = (root, attr, fields) => fields
  .map(([name, text]) => [root.querySelector(`[${attr}="${name}"]`), text])
  .filter(([control]) => !control.value.trim());

// These mirror the server's rules in publicSignageStore.js.
const manualProblems = card => blankFields(card, 'data-psf', [
  ['date', 'Enter a date'], ['startTime', 'Enter a time'], ['endTime', 'Enter a time'],
  ['title', 'Enter a title'], ['location', 'Enter a location'],
]);

const specialProblems = card => blankFields(card, 'data-pssf', [['title', 'Enter a title']]);

function eveningProblems(editor) {
  const head = name => editor.querySelector(`[data-pse="${name}"]`);
  const found = blankFields(editor, 'data-pse', [
    ['name', 'Enter a name'], ['date', 'Enter a date'], ['switchAt', 'Enter a time'], ['endsAt', 'Enter a time'],
  ]);
  const from = head('switchAt').value;
  const to = head('endsAt').value;
  if (from && to && to <= from) found.push([head('endsAt'), 'Must be after the switch time']);
  const clash = psEveningList.find(ev => ev.date === head('date').value && ev.id !== psEveningDraft?.id);
  if (clash) found.push([head('date'), `“${clash.name}” is already on this date`]);
  editor.querySelectorAll('[data-pse-index]').forEach(row => {
    found.push(...blankFields(row, 'data-psep', [
      ['startTime', 'Enter a time'], ['endTime', 'Enter a time'], ['title', 'Enter a title'], ['location', 'Enter a location'],
    ]));
    const start = row.querySelector('[data-psep="startTime"]').value;
    const end = row.querySelector('[data-psep="endTime"]');
    if (start && end.value && end.value <= start) found.push([end, 'Must be after the start time']);
  });
  return found;
}

function eveningCopyProblems(row) {
  const input = row.querySelector('[data-pse-copy-date]');
  if (!input.value) return [[input, 'Enter a date']];
  const clash = psEveningList.find(ev => ev.date === input.value);
  return clash ? [[input, `“${clash.name}” is already on this date`]] : [];
}

// --- Tabs ---
const TAB_KEY = 'sci-admin-active-tab';
const tabPanels = {
  group: document.getElementById('tab-panel-group'),
  public: document.getElementById('tab-panel-public'),
};
const tabButtons = {
  group: document.getElementById('tab-group'),
  public: document.getElementById('tab-public'),
};

function activateTab(name) {
  if (!tabPanels[name]) name = 'group';
  const wasOnGroup = tabPanels.group.classList.contains('active');
  Object.entries(tabPanels).forEach(([key, el]) => el.classList.toggle('active', key === name));
  Object.entries(tabButtons).forEach(([key, el]) => {
    el.classList.toggle('active', key === name);
    el.setAttribute('aria-selected', key === name ? 'true' : 'false');
  });
  localStorage.setItem(TAB_KEY, name);

  if (name === 'group') {
    const hasState = GROUP_STATES.some(key => states[key].classList.contains('active'));
    // Refresh on the way back in, but leave a CSV that is still waiting to be published.
    if (!hasState || (!wasOnGroup && !csvAwaitingPublish())) loadManage();
  } else if (name === 'public') {
    loadPublicSignage();
  }
}

Object.entries(tabButtons).forEach(([name, btn]) => {
  btn.addEventListener('click', () => activateTab(name));
});

// --- Upload state ---
const dropZone = document.getElementById('drop-zone');
const fileInput = document.getElementById('file-input');
const uploadError = document.getElementById('upload-error');
const spinner = document.getElementById('spinner');

dropZone.addEventListener('click', () => fileInput.click());
dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('drag-over'); });
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
dropZone.addEventListener('drop', e => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer.files[0];
  if (file) uploadFile(file);
});
fileInput.addEventListener('change', () => { if (fileInput.files[0]) uploadFile(fileInput.files[0]); });

async function uploadFile(file) {
  uploadError.hidden = true;
  spinner.hidden = false;
  const formData = new FormData();
  formData.append('file', file);
  try {
    const res = await fetch('/api/schedule/upload', { method: 'POST', body: formData });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    parsedRows = data.rows;
    previewWarnings = data.warnings || [];
    previewRemoved.clear();
    previewEdited = false;
    previewSortState = { column: null, ascending: true };
    renderPreview(data.rows, data.warnings);
    updatePreviewSortIndicators(null);
    showState('preview');
  } catch (err) {
    uploadError.textContent = err.message;
    uploadError.hidden = false;
  } finally {
    spinner.hidden = true;
    fileInput.value = '';
  }
}

// --- Preview/Edit state ---
function previewRows() {
  return parsedRows.filter(r => !previewRemoved.has(r));
}

function renderPreviewWarnings(allWarnings) {
  const warnings = allWarnings.filter(w => !previewRemoved.has(parsedRows[w.rowIndex]));
  const warningCount = document.getElementById('warning-count');
  const warningsPanel = document.getElementById('warnings-panel');
  warningsPanel.hidden = warnings.length === 0;
  warningCount.textContent = warnings.length ? plural(warnings.length, 'warning') : '';
  warningsPanel.innerHTML = warnings.length === 0 ? '' : `<strong>Warnings — please review before publishing:</strong><ul>${
    warnings.map(w => `<li>Row ${w.rowIndex + 1} (ID ${w.id}): ${esc(w.issue)}</li>`).join('')
  }</ul>`;
}

function updatePublishButton() {
  paintBlockableButton(document.getElementById('btn-publish'), countBadTimes(previewRows()),
    'publish', 'Publish to Displays', 'Send the current schedule to all display screens');
}

function renderPreview(rows, warnings) {
  const body = document.getElementById('preview-body');
  const rowCount = document.getElementById('row-count');

  rowCount.textContent = plural(previewRows().length, 'row');
  renderPreviewWarnings(warnings);

  const warnSet = new Set(warnings.map(w => w.rowIndex));

  const sortedRows = rows.map((row, i) => ({ row, i }));
  if (previewSortState.column) {
    sortedRows.sort((a, b) => {
      let aVal = a.row[previewSortState.column] || '';
      let bVal = b.row[previewSortState.column] || '';
      if (previewSortState.column === 'startTime') {
        aVal = parseTime(aVal);
        bVal = parseTime(bVal);
      } else {
        aVal = String(aVal).toLowerCase();
        bVal = String(bVal).toLowerCase();
      }
      if (aVal < bVal) return previewSortState.ascending ? -1 : 1;
      if (aVal > bVal) return previewSortState.ascending ? 1 : -1;
      return 0;
    });
  }

  body.innerHTML = sortedRows.map(({ row, i }) => `
    <tr class="${warnSet.has(i) ? 'warn-row' : ''}" data-index="${i}">
      <td class="time-cell"><div contenteditable="true" data-field="startTime">${esc(row.startTime)}</div></td>
      <td><input data-field="programName" list="gs-programs" value="${esc(row.programName)}"></td>
      ${groupNameCell(row.groupName)}
      <td class="${!row.location ? 'warn-cell' : ''}"><input data-field="location" list="gs-locations" value="${esc(row.location)}"></td>
      <td class="row-actions">${previewRemoved.has(row)
        ? `<button class="btn-row-undo" data-restore-index="${i}">Undo</button>`
        : `<button class="btn-row-remove" data-remove-index="${i}" data-tooltip="Remove this row" aria-label="Remove this row">×</button>`}</td>
    </tr>
  `).join('');
  body.querySelectorAll('tr').forEach(tr => {
    const row = parsedRows[tr.dataset.index];
    const removed = previewRemoved.has(row);
    paintTimeCell(tr, row.startTime, removed);
    if (!removed) return;
    tr.classList.add('row-removed');
    tr.querySelectorAll('input[data-field]').forEach(el => { el.disabled = true; });
    tr.querySelector('[contenteditable]').contentEditable = 'false';
    tr.querySelector('.btn-row-undo').setAttribute('aria-label',
      `Undo removing ${[row.startTime, row.programName].filter(Boolean).join(' ') || 'blank row'}`);
  });
  labelRowControls(body);
  updatePublishButton();
}

// Preview table header sort
const previewHeaders = document.querySelectorAll('#preview-table thead th');
['startTime', 'programName', 'groupName', 'location'].forEach((field, idx) => {
  previewHeaders[idx].addEventListener('click', () => {
    if (previewSortState.column === field) {
      previewSortState.ascending = !previewSortState.ascending;
    } else {
      previewSortState.column = field;
      previewSortState.ascending = true;
    }
    updatePreviewSortIndicators(field);
    renderPreview(parsedRows, previewWarnings);
  });
});

function updatePreviewSortIndicators(activeColumn) {
  const headers = document.querySelectorAll('#preview-table thead th');
  headers.forEach((th, idx) => {
    const fields = ['startTime', 'programName', 'groupName', 'location'];
    th.classList.remove('sort-asc', 'sort-desc');
    if (fields[idx] === activeColumn) {
      th.classList.add(previewSortState.ascending ? 'sort-asc' : 'sort-desc');
    }
  });
}

document.getElementById('preview-body').addEventListener('input', e => {
  const target = e.target.closest('[data-field]');
  if (!target) return;
  const tr = target.closest('tr[data-index]');
  if (!tr) return;
  const index = parseInt(tr.dataset.index, 10);
  const value = target.tagName === 'INPUT' ? target.value : target.textContent;
  parsedRows[index][target.dataset.field] = value.trim();
  previewEdited = true;
  if (target.dataset.field === 'startTime') {
    paintTimeCell(tr, parsedRows[index].startTime);
    updatePublishButton();
  }
});

document.getElementById('preview-body').addEventListener('focusout', e => {
  const target = e.target.closest('[data-field="startTime"]');
  const tr = target?.closest('tr[data-index]');
  if (!tr) return;
  const index = parseInt(tr.dataset.index, 10);
  const row = parsedRows[index];
  if (!row || readScheduleTime(row.startTime).problem) return;
  tidyRowTime(row);
  target.textContent = row.startTime;
  // The upload's warning about this time no longer applies.
  previewWarnings = previewWarnings.filter(w => !(w.rowIndex === index && w.issue.startsWith('Invalid time')));
  renderPreviewWarnings(previewWarnings);
  tr.classList.toggle('warn-row', previewWarnings.some(w => w.rowIndex === index));
});

document.getElementById('preview-body').addEventListener('click', e => {
  const btn = e.target.closest('button[data-remove-index], button[data-restore-index]');
  if (!btn) return;
  const index = parseInt(btn.closest('tr').dataset.index, 10);
  if (btn.hasAttribute('data-restore-index')) previewRemoved.delete(parsedRows[index]);
  else previewRemoved.add(parsedRows[index]);
  previewEdited = true;
  renderPreview(parsedRows, previewWarnings);
  document.querySelector(`#preview-body tr[data-index="${index}"] button`)?.focus();
});

document.getElementById('btn-reset').addEventListener('click', () => {
  if (previewEdited && !confirm('Discard your changes to this file? Nothing has been published yet.')) return;
  previewEdited = false;
  showState('upload');
});

document.getElementById('btn-publish').addEventListener('click', () => {
  if (countBadTimes(previewRows())) { jumpToBadTime(document.getElementById('preview-body')); return; }
  previewRows().forEach(tidyRowTime);
  const count = previewRows().length;
  document.getElementById('confirm-msg').textContent =
    `This replaces the schedule now on the displays with ${plural(count, 'row')}.`;
  const unpushed = countManageChanges();
  const warning = document.getElementById('confirm-warning');
  warning.hidden = !unpushed;
  warning.textContent = unpushed ? `${plural(unpushed, 'change')} you haven't pushed will be lost.` : '';
  showState('confirm');
});

// --- Confirm state ---
document.getElementById('btn-cancel').addEventListener('click', () => showState('preview'));

let publishWindowOpen = false;
new MutationObserver(() => {
  const open = states.confirm.classList.contains('active');
  if (open === publishWindowOpen) return;
  publishWindowOpen = open;
  document.querySelectorAll('.header, main').forEach(el => { el.inert = open; });   // keeps focus inside
  const next = document.getElementById(open ? 'btn-cancel' : 'btn-publish');
  if (next.offsetParent) next.focus();
}).observe(states.confirm, { attributes: true, attributeFilter: ['class'] });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && publishWindowOpen) showState('preview');
});

document.getElementById('btn-confirm').addEventListener('click', async () => {
  dismissErrors('schedule');
  spinner.hidden = false;
  try {
    const res = await fetch('/api/schedule/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: previewRows(), mode: 'replace' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Publish failed');
    // A newly published CSV replaces the schedule, including any unpushed edits to the old one.
    setManagedRows([]);
    if (data.lists) {
      fillGsListsForm(data.lists);
      renderGsDatalists(data.lists);
    }
    document.getElementById('published-msg').textContent =
      `${data.count} rows published at ${new Date(data.publishedAt).toLocaleTimeString()}.`;
    showState('published');
  } catch (err) {
    notify(`Publish failed: ${err.message}`, 'error', 'schedule');
    showState('preview');
  } finally {
    spinner.hidden = true;
  }
});

// --- Published state ---
document.getElementById('btn-new').addEventListener('click', () => showState('upload'));
document.getElementById('btn-manage').addEventListener('click', () => loadManage());

// --- Wipe schedule (from within the Manage toolbar) ---
document.getElementById('btn-manage-wipe').addEventListener('click', async () => {
  if (!confirm('Wipe the published schedule? All displays will go blank until a new CSV is uploaded. Non-permanent dropdown list values will also be cleared.')) return;
  spinner.hidden = false;
  try {
    const res = await fetch('/api/schedule', { method: 'DELETE' });
    if (!res.ok) throw new Error('Wipe failed');
    const data = await res.json().catch(() => ({}));
    if (data && data.lists) {
      fillGsListsForm(data.lists, true);
      renderGsDatalists(data.lists);
    }
    parsedRows = [];
    setManagedRows([]);
    showState('upload');
    notify('Schedule wiped. Upload a new CSV to publish.', 'success');
  } catch (err) {
    notify(`Wipe failed: ${err.message}`);
  } finally {
    spinner.hidden = true;
  }
});

// --- Manage state ---
document.getElementById('btn-manage-upload').addEventListener('click', () => showState('upload'));
document.getElementById('btn-upload-manage').addEventListener('click', () => loadManage());

document.getElementById('btn-manage-add-row').addEventListener('click', () => {
  managedRows.unshift(blankRow());
  renderManageTable();
  const body = document.getElementById('manage-body');
  body.firstElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});

async function loadManage() {
  spinner.hidden = false;
  try {
    const [scheduleRes, listsRes] = await Promise.all([
      fetch('/api/schedule'),
      fetch('/api/schedule/lists'),
    ]);
    const data = await scheduleRes.json();
    const lists = await listsRes.json();
    if (!manageRowsDirty()) setManagedRows(data.rows || []);
    sortState = { column: null, ascending: true };
    document.getElementById('manage-published-at').textContent =
      data.publishedAt ? `Published ${new Date(data.publishedAt).toLocaleString()}` : '';
    fillGsListsForm(lists);
    renderGsDatalists(lists);
    renderManageTable();
    updateSortIndicators(null);
    showState('manage');
  } catch (err) {
    notify(`Failed to load schedule: ${err.message}`);
  } finally {
    spinner.hidden = true;
  }
}

function pushableRows() {
  return managedRows.filter(r => !removedRows.has(r));
}

function updateManageToolbar() {
  const changes = countManageChanges();
  const live = pushableRows();
  document.getElementById('manage-row-count').textContent = plural(live.length, 'row');
  document.getElementById('manage-change-count').textContent = changes ? `${changes} unsaved ${changes === 1 ? 'change' : 'changes'}` : '';
  document.getElementById('btn-manage-discard').hidden = !changes;
  paintBlockableButton(document.getElementById('btn-manage-save'), countBadTimes(live), 'push',
    changes ? `Push ${plural(changes, 'change')}` : 'Push changes', 'Save changes and push to display screens');
}

// Mark a row as edited, added or removed without re-rendering it, so typing keeps its cursor.
function paintManageRow(tr, row) {
  const state = rowState(row);
  ['edited', 'added', 'removed'].forEach(s => tr.classList.toggle(`row-${s}`, state === s));

  MANAGE_FIELDS.forEach(field => {
    const control = tr.querySelector(`[data-field="${field}"]`);
    const cell = control.closest('td');
    const changed = state === 'edited' && fieldChanged(row, field);
    cell.classList.toggle('changed', changed);
    let note = cell.querySelector('.was-note');
    if (!note) {
      note = document.createElement('div');
      note.className = 'was-note';
      cell.appendChild(note);
    }
    note.textContent = changed ? `was ${rowOriginals.get(row)[field] || 'blank'}` : '';

    const locked = state === 'removed';
    if (control.tagName === 'INPUT') control.disabled = locked;
    else if (control.contentEditable !== String(!locked)) control.contentEditable = String(!locked);
  });

  paintTimeCell(tr, row.startTime, state === 'removed');

  const undo = tr.querySelector('.btn-row-undo');
  undo.hidden = state !== 'edited' && state !== 'removed';
  const label = [row.startTime, row.programName].filter(Boolean).join(' ') || 'blank row';
  undo.setAttribute('aria-label', `${state === 'removed' ? 'Undo removing' : 'Undo changes to'} ${label}`);
  tr.querySelector('.btn-row-remove').hidden = state === 'removed';
}

function renderManageTable() {
  const sortedRows = [...managedRows];
  if (sortState.column) {
    sortedRows.sort((a, b) => {
      let aVal = a[sortState.column] || '';
      let bVal = b[sortState.column] || '';

      if (sortState.column === 'startTime') {
        aVal = parseTime(aVal);
        bVal = parseTime(bVal);
      } else {
        aVal = String(aVal).toLowerCase();
        bVal = String(bVal).toLowerCase();
      }

      if (aVal < bVal) return sortState.ascending ? -1 : 1;
      if (aVal > bVal) return sortState.ascending ? 1 : -1;
      return 0;
    });
  }

  const body = document.getElementById('manage-body');
  body.innerHTML = sortedRows.map((row) => {
    const originalIndex = managedRows.indexOf(row);
    return `
    <tr data-manage-index="${originalIndex}">
      <td class="time-cell"><div contenteditable="true" data-field="startTime">${esc(row.startTime)}</div><div class="new-tag">New</div></td>
      <td><input data-field="programName" list="gs-programs" value="${esc(row.programName)}"></td>
      ${groupNameCell(row.groupName)}
      <td class="${!row.location ? 'warn-cell' : ''}"><input data-field="location" list="gs-locations" value="${esc(row.location)}"></td>
      <td class="row-actions"><button class="btn-row-undo" data-undo-index="${originalIndex}">Undo</button><button class="btn-row-remove" data-remove-index="${originalIndex}" data-tooltip="Remove this row" aria-label="Remove this row">×</button></td>
    </tr>
  `;
  }).join('');
  body.querySelectorAll('tr').forEach(tr => paintManageRow(tr, managedRows[tr.dataset.manageIndex]));
  labelRowControls(body);
  updateManageToolbar();
}

// Manage table header sort
const manageHeaders = document.querySelectorAll('#state-manage table thead th');
['startTime', 'programName', 'groupName', 'location'].forEach((field, idx) => {
  manageHeaders[idx].style.cursor = 'pointer';
  manageHeaders[idx].addEventListener('click', () => {
    if (sortState.column === field) {
      sortState.ascending = !sortState.ascending;
    } else {
      sortState.column = field;
      sortState.ascending = true;
    }
    updateSortIndicators(field);
    renderManageTable();
  });
});

function updateSortIndicators(activeColumn) {
  const headers = document.querySelectorAll('#state-manage table thead th');
  headers.forEach((th, idx) => {
    const fields = ['startTime', 'programName', 'groupName', 'location'];
    th.classList.remove('sort-asc', 'sort-desc');
    if (fields[idx] === activeColumn) {
      th.classList.add(sortState.ascending ? 'sort-asc' : 'sort-desc');
    }
  });
}

// Single delegated listeners — attached once, not inside renderManageTable
document.getElementById('manage-body').addEventListener('input', e => {
  const target = e.target.closest('[data-field]');
  if (!target) return;
  const tr = target.closest('tr[data-manage-index]');
  if (!tr) return;
  const index = parseInt(tr.dataset.manageIndex, 10);
  const value = target.tagName === 'INPUT' ? target.value : target.textContent;
  managedRows[index][target.dataset.field] = value.trim();
  paintManageRow(tr, managedRows[index]);
  updateManageToolbar();
});

document.getElementById('manage-body').addEventListener('focusout', e => {
  const target = e.target.closest('[data-field="startTime"]');
  const tr = target?.closest('tr[data-manage-index]');
  if (!tr) return;
  const row = managedRows[tr.dataset.manageIndex];
  if (!row || rowState(row) === 'clean' || readScheduleTime(row.startTime).problem) return;
  tidyRowTime(row);
  target.textContent = row.startTime;
  paintManageRow(tr, row);
  updateManageToolbar();
});

document.getElementById('manage-body').addEventListener('click', e => {
  const btn = e.target.closest('button[data-remove-index], button[data-undo-index]');
  if (!btn) return;
  const index = parseInt(btn.closest('tr').dataset.manageIndex, 10);
  const row = managedRows[index];

  if (btn.hasAttribute('data-undo-index')) {
    // A removed row comes back first; undo again to revert any edits it had.
    if (!removedRows.delete(row)) {
      MANAGE_FIELDS.forEach(f => { row[f] = rowOriginals.get(row)[f] || ''; });
    }
  } else if (rowOriginals.has(row)) {
    removedRows.add(row);
  } else {
    managedRows.splice(index, 1);   // never been live, so there is nothing to bring back
    renderManageTable();
    return;
  }
  renderManageTable();
  document.querySelector(`#manage-body tr[data-manage-index="${index}"] button:not([hidden])`)?.focus();
});

document.getElementById('btn-manage-discard').addEventListener('click', () => {
  const changes = countManageChanges();
  if (!confirm(`Discard ${changes} unsaved change${changes === 1 ? '' : 's'}? The table goes back to what is live on the displays.`)) return;
  setManagedRows(managedRows.filter(r => rowOriginals.has(r)).map(r => rowOriginals.get(r)));
  renderManageTable();
  loadManage();   // pick up anything published since this page loaded
});

document.getElementById('btn-manage-save').addEventListener('click', async () => {
  const rows = pushableRows();
  if (countBadTimes(rows)) { jumpToBadTime(document.getElementById('manage-body')); return; }
  rows.forEach(tidyRowTime);
  dismissErrors('schedule');
  spinner.hidden = false;
  try {
    const res = await fetch('/api/schedule/publish', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows, mode: 'merge' }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Save failed');
    if (data.lists) {
      fillGsListsForm(data.lists);
      renderGsDatalists(data.lists);
    }
    setManagedRows(rows);
    renderManageTable();
    document.getElementById('manage-published-at').textContent =
      `Saved at ${new Date(data.publishedAt).toLocaleTimeString()}`;
    notify(`Saved. ${data.count} rows are now live.`, 'success');
  } catch (err) {
    notify(`Save failed: ${err.message}`, 'error', 'schedule');
  } finally {
    spinner.hidden = true;
  }
});

// --- Group Schedule dropdown lists ---
function parseGsList(textareaId) {
  return document.getElementById(textareaId).value
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
}

function fillGsListsForm(lists, force) {
  fillField('gs-list-programs', (lists.programs || []).join('\n'), force);
  fillField('gs-list-groups', (lists.groups || []).join('\n'), force);
  fillField('gs-list-locations', (lists.locations || []).join('\n'), force);
}

function renderGsDatalists(lists) {
  const fill = (id, items) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = (items || []).map(v => `<option value="${esc(v)}"></option>`).join('');
  };
  fill('gs-programs', lists.programs);
  fill('gs-groups', lists.groups);
  fill('gs-locations', lists.locations);
}

document.getElementById('btn-gs-save-lists').addEventListener('click', async () => {
  const payload = {
    programs:  parseGsList('gs-list-programs'),
    groups:    parseGsList('gs-list-groups'),
    locations: parseGsList('gs-list-locations'),
  };
  const status = document.getElementById('gs-lists-status');
  status.textContent = '';
  dismissErrors('btn-gs-save-lists');
  spinner.hidden = false;
  try {
    const res = await fetch('/api/schedule/lists', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    fillGsListsForm(data, true);
    renderGsDatalists(data);
    status.textContent = `Saved ${new Date(data.publishedAt).toLocaleTimeString()}`;
  } catch (err) {
    notify(`Save failed: ${err.message}`, 'error', 'btn-gs-save-lists');
  } finally {
    spinner.hidden = true;
  }
});

// --- Helpers ---
function blankRow() {
  return {
    id: `manual-${Date.now()}`,
    startTime: '',
    startTimeISO: '',
    programName: '',
    groupName: '',
    location: '',
  };
}

function esc(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

// Suggested (not enforced): longer names wrap past two lines on the group schedules display.
// Keep in step with GROUP_NAME_LIMIT in src/csvParser.js.
const GROUP_NAME_LIMIT = 32;

function groupNameHint(name) {
  const over = String(name || '').trim().length - GROUP_NAME_LIMIT;
  return over > 0
    ? `${over} character${over > 1 ? 's' : ''} over. Try a shorter name so it fits the screen.`
    : '';
}

function groupNameCell(name) {
  const hint = groupNameHint(name);
  // value is attribute-quoted, so double quotes need escaping on top of esc()
  return `<td class="${hint ? 'long-name' : ''}"><input data-field="groupName" list="gs-groups" value="${esc(name).replace(/"/g, '&quot;')}"><div class="name-hint" aria-live="polite">${hint}</div></td>`;
}

// Screen readers hear which column and row a table field belongs to.
function labelRowControls(body) {
  const names = { startTime: 'Time', programName: 'Program', groupName: 'Group', location: 'Location' };
  body.querySelectorAll('tr').forEach((tr, i) => {
    tr.querySelectorAll('[data-field]').forEach(control => {
      control.setAttribute('aria-label', `${names[control.dataset.field]}, row ${i + 1}`);
      if (control.tagName !== 'INPUT') control.setAttribute('role', 'textbox');
    });
  });
}

// Update the hint as someone types, in both the preview and manage tables
document.addEventListener('input', e => {
  if (!e.target.matches('input[data-field="groupName"]')) return;
  const hint = groupNameHint(e.target.value);
  e.target.parentElement.classList.toggle('long-name', !!hint);
  e.target.parentElement.querySelector('.name-hint').textContent = hint;
});

function parseTime(timeStr) {
  if (!timeStr) return '';
  const match = timeStr.match(/(\d{1,2}):(\d{2})\s?(AM|PM)?/i);
  if (!match) return timeStr;
  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  const period = match[3] ? match[3].toUpperCase() : '';
  if (period === 'PM' && hours !== 12) hours += 12;
  if (period === 'AM' && hours === 12) hours = 0;
  return String(hours).padStart(2, '0') + ':' + minutes;
}

// ============================================================
// Public Day Signage
// ============================================================

let psManualLocal = [];   // working copy of manual events (may include unsaved edits)
let psTodayISO = null;

function psSignature(ev) {
  return [ev.startTime || '', ev.endTime || '', ev.title || '', ev.location || ''].join('|');
}

function psTimeTo12(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return hhmm || '';
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

function psRelTime(iso) {
  if (!iso) return 'never';
  const then = new Date(iso).getTime();
  const diff = Math.round((Date.now() - then) / 1000);
  if (diff < 5) return 'just now';
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.round(diff / 60)} min ago`;
  return `${Math.round(diff / 3600)} hr ago`;
}

async function loadPublicSignage() {
  spinner.hidden = false;
  try {
    const [todayRes, manualRes, configRes, specialRes, eveningRes] = await Promise.all([
      fetch('/api/public-signage/today'),
      fetch('/api/public-signage/manual'),
      fetch('/api/public-signage/config'),
      fetch('/api/public-signage/special'),
      fetch('/api/public-signage/evening'),
    ]);
    const today = await todayRes.json();
    const manual = await manualRes.json();
    const config = await configRes.json();
    const special = await specialRes.json();
    const evening = await eveningRes.json();

    psTodayISO = today.today;
    psManualLocal = keepUnsavedCards(psManualLocal,
      (manual.events || []).map(e => ({ ...e, _dirty: false, _new: false })));
    psSpecialLocal = keepUnsavedCards(psSpecialLocal,
      (special.events || []).map(e => attachPsSpecialSaved({ ...e, _dirty: false, _new: false })));

    renderPsTodayTable(today);
    renderPsScrapeStatus(today.scrape);
    renderPsDatalists(config);
    renderPsManualList();
    renderPsSpecialList();
    psEveningList = evening.events || [];
    renderPsEveningList();
    fillPsConfigForm(config);
    showState('publicSignage');
  } catch (err) {
    notify(`Failed to load public signage: ${err.message}`);
  } finally {
    spinner.hidden = true;
  }
}

function renderPsTodayTable(data) {
  const body = document.getElementById('ps-today-body');
  const events = data.events || [];
  if (events.length === 0) {
    body.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-secondary);padding:20px">No events scheduled for today.</td></tr>`;
    renderPsTonight();
    return;
  }
  body.innerHTML = events.map(ev => {
    const isWebsite = ev.source !== 'manual';
    const badge = ev.source === 'manual'
      ? `<span class="ps-badge ps-badge-manual">Manual</span>`
      : `<span class="ps-badge ps-badge-website">Website</span>`;
    const rowClass = isWebsite && ev.hidden ? ' class="ps-row-hidden"' : '';
    const startAttr = ` data-start="${esc(ev.startTime)}"`;
    const toggleCell = isWebsite
      ? `<td><label class="ps-hide-toggle tooltip-right" data-tooltip="Deselect to remove from displays. Select to keep on displays"><input type="checkbox" aria-label="Show ${esc(ev.title).replace(/"/g, '&quot;')} on the displays" data-ps-hide-sig="${esc(psSignature(ev))}"${ev.hidden ? '' : ' checked'}></label></td>`
      : `<td style="text-align:center;color:var(--text-secondary)">—</td>`;
    const presenterCell = isWebsite
      ? `<td><input type="text" list="ps-presenters" placeholder="—" aria-label="Presenter for ${esc(ev.title).replace(/"/g, '&quot;')}" data-ps-presenter-sig="${esc(psSignature(ev))}" value="${esc(ev.presenter || '')}"></td>`
      : `<td>${ev.presenter ? esc(ev.presenter) : '<span style="color:var(--text-secondary)">—</span>'}</td>`;
    return `
      <tr${rowClass}${startAttr}>
        ${toggleCell}
        <td>${badge}</td>
        <td>${esc(psTimeTo12(ev.startTime))} – ${esc(psTimeTo12(ev.endTime))}</td>
        <td>${esc(ev.title)}<div class="ps-offsign-note"></div></td>
        <td>${esc(ev.location)}</td>
        <td>${esc(ev.category || '')}</td>
        ${presenterCell}
      </tr>
    `;
  }).join('');
  renderPsTonight();
}

let psLastScrape = null;

function renderPsScrapeStatus(scrape) {
  psLastScrape = scrape;
  const el = document.getElementById('ps-scrape-status');
  if (!scrape) { el.textContent = ''; return; }
  const parts = [scrape.lastSuccessAt
    ? `Website schedule updated ${psRelTime(scrape.lastSuccessAt)}`
    : 'Website schedule not loaded yet'];
  if (scrape.lastErrorAt && (!scrape.lastSuccessAt || new Date(scrape.lastErrorAt) > new Date(scrape.lastSuccessAt))) {
    parts.push(`⚠ ${scrape.lastErrorMessage || 'unknown error'}`);
  }
  el.textContent = parts.join(' · ');
  el.style.color = scrape.lastErrorAt && (!scrape.lastSuccessAt || new Date(scrape.lastErrorAt) > new Date(scrape.lastSuccessAt))
    ? 'var(--accent-gold)' : 'var(--text-secondary)';
}

setInterval(async () => {
  if (document.hidden || !tabPanels.public.classList.contains('active')) return;
  try {
    psLastScrape = (await (await fetch('/api/public-signage/today')).json()).scrape;
  } catch { /* server unreachable: the age below still counts up */ }
  renderPsScrapeStatus(psLastScrape);
}, 15 * 1000);

function renderPsManualList() {
  const list = document.getElementById('ps-manual-list');
  if (psManualLocal.length === 0) {
    list.innerHTML = `<div class="ps-empty">No manual events yet. Click <strong>+ Add manual event</strong> to add one.</div>`;
    return;
  }
  const sorted = [...psManualLocal].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return (a.startTime || '').localeCompare(b.startTime || '');
  });
  const card = ev => {
    const idx = psManualLocal.indexOf(ev);
    const cls = ev._new ? 'ps-new' : (ev._dirty ? 'ps-dirty' : '');
    return `
      <div class="ps-manual-card ${cls}" data-ps-index="${idx}">
        <label class="ps-field"><span>Date</span>
          <input type="date" data-psf="date" value="${esc(ev.date)}">
        </label>
        <label class="ps-field"><span>Start</span>
          <input type="time" data-psf="startTime" value="${esc(ev.startTime)}">
        </label>
        <label class="ps-field"><span>End</span>
          <input type="time" data-psf="endTime" value="${esc(ev.endTime)}">
        </label>
        <label class="ps-field"><span>Title</span>
          <input type="text" data-psf="title" list="ps-titles" value="${esc(ev.title)}">
        </label>
        <label class="ps-field"><span>Location</span>
          <input type="text" data-psf="location" list="ps-locations" value="${esc(ev.location)}">
        </label>
        <label class="ps-field"><span>Category</span>
          <input type="text" data-psf="category" list="ps-categories" value="${esc(ev.category)}">
        </label>
        <label class="ps-field"><span>Presenter</span>
          <input type="text" data-psf="presenter" list="ps-presenters" value="${esc(ev.presenter || '')}">
        </label>
        <label class="ps-field ps-field-full"><span>Description</span>
          <textarea data-psf="description" rows="2" placeholder="Optional — shown on the 'Now Showing' card">${esc(ev.description)}</textarea>
        </label>
        <div class="ps-field-actions">
          ${ev._dirty ? '<span class="ps-dirty-note">unsaved changes</span>' : ''}
          ${ev._new
            ? `<button class="btn-secondary" data-ps-cancel="${idx}" data-tooltip="Discard and remove this new event">Cancel</button><button class="btn-primary" data-ps-save="${idx}" data-tooltip="Save this event to the signage">Save event</button>`
            : `<button class="btn-danger" data-ps-delete="${idx}" data-tooltip="Permanently delete this event">Delete</button>${ev._dirty ? `<button class="btn-primary" data-ps-save="${idx}" data-tooltip="Save changes to this event">Save changes</button>` : ''}`
          }
        </div>
      </div>
    `;
  };

  // Saved events from earlier days fold away; anything unsaved always stays in view.
  const isPast = ev => !ev._new && !ev._dirty && Boolean(psTodayISO) && ev.date < psTodayISO;
  const current = sorted.filter(ev => !isPast(ev));
  const past = sorted.filter(isPast).reverse();
  const pastOpen = !!list.querySelector('details[open]');
  let html = current.map(card).join('') || '<div class="ps-empty">No upcoming manual events.</div>';
  if (past.length) {
    html += `<details class="ps-evening-past ps-manual-past"${pastOpen ? ' open' : ''}><summary>Past events (${past.length})</summary>${past.map(card).join('')}</details>`;
  }
  list.innerHTML = html;
}

function fillPsConfigForm(config, justSaved = []) {
  const values = {
    'ps-ticker': config.tickerText || '',
    'ps-qr-url': config.qrUrl || '',
    'ps-closing-time': config.closingTime || '',
    'ps-list-titles': (config.titles || []).join('\n'),
    'ps-list-locations': (config.locations || []).join('\n'),
    'ps-list-categories': (config.categories || []).join('\n'),
    'ps-list-presenters': (config.presenters || []).join('\n'),
  };
  PS_CONFIG_IDS.forEach(id => fillField(id, values[id], justSaved.includes(id)));
  checkConfigDirty();
  checkClosingDirty();
  checkPsListsDirty();
}

function renderPsDatalists(config) {
  const fill = (id, items) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = (items || []).map(v => `<option value="${esc(v)}"></option>`).join('');
  };
  fill('ps-titles', config.titles);
  fill('ps-locations', config.locations);
  fill('ps-categories', config.categories);
  fill('ps-presenters', config.presenters);
}

function parsePsList(textareaId) {
  return document.getElementById(textareaId).value
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
}

// Handlers
document.getElementById('ps-today-body').addEventListener('change', async e => {
  const input = e.target.closest('input[data-ps-hide-sig]');
  if (input) {
    const signature = input.getAttribute('data-ps-hide-sig');
    const shouldShow = input.checked;
    const hidden = !shouldShow;
    const tr = input.closest('tr');
    if (tr) tr.classList.toggle('ps-row-hidden', hidden);
    try {
      const res = await fetch('/api/public-signage/hidden', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: psTodayISO, signature, hidden }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      notify(shouldShow ? 'Showing on the displays.' : 'Hidden from the displays.', 'success');
    } catch (err) {
      input.checked = shouldShow ? false : true;
      if (tr) tr.classList.toggle('ps-row-hidden', !hidden);
      notify(`Failed to update visibility: ${err.message}`);
    }
    return;
  }

  const presInput = e.target.closest('input[data-ps-presenter-sig]');
  if (!presInput) return;
  const signature = presInput.getAttribute('data-ps-presenter-sig');
  const prev = presInput.defaultValue;
  try {
    const res = await fetch('/api/public-signage/presenter', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: psTodayISO, signature, presenter: presInput.value.trim() }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    presInput.defaultValue = presInput.value;
    notify('Presenter saved.', 'success');
  } catch (err) {
    presInput.value = prev;
    notify(`Failed to save presenter: ${err.message}`);
  }
});

document.getElementById('btn-ps-refresh').addEventListener('click', async () => {
  spinner.hidden = false;
  try {
    const res = await fetch('/api/public-signage/refresh', { method: 'POST' });
    const data = await res.json();
    if (!data.ok) notify(`Refresh reported an error: ${data.error || 'unknown'}`);
    const todayRes = await fetch('/api/public-signage/today');
    const today = await todayRes.json();
    renderPsTodayTable(today);
    renderPsScrapeStatus(today.scrape);
  } catch (err) {
    notify(`Refresh failed: ${err.message}`);
  } finally {
    spinner.hidden = true;
  }
});

document.getElementById('btn-ps-add-manual').addEventListener('click', () => {
  psManualLocal.unshift({
    id: null,
    date: psTodayISO || new Date().toISOString().slice(0, 10),
    startTime: '',
    endTime: '',
    title: '',
    location: '',
    category: 'Live Programs',
    description: '',
    presenter: '',
    _new: true,
    _dirty: true,
  });
  renderPsManualList();
  const added = document.querySelector('#ps-manual-list [data-ps-index="0"]');
  added.querySelector('[data-psf="startTime"]').focus({ preventScroll: true });
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  added.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
});

function handlePsManualFieldChange(e) {
  const input = e.target.closest('[data-psf]');
  if (!input) return;
  const card = input.closest('[data-ps-index]');
  if (!card) return;
  const idx = parseInt(card.dataset.psIndex, 10);
  const field = input.dataset.psf;
  psManualLocal[idx][field] = input.value;
  if (!psManualLocal[idx]._new) {
    if (!psManualLocal[idx]._dirty) {
      psManualLocal[idx]._dirty = true;
      card.classList.add('ps-dirty');
      const actions = card.querySelector('.ps-field-actions');
      if (actions && !actions.querySelector('[data-ps-save]')) {
        actions.insertAdjacentHTML('afterbegin', '<span class="ps-dirty-note">unsaved changes</span>');
        actions.insertAdjacentHTML('beforeend',
          `<button class="btn-primary" data-ps-save="${idx}">Save changes</button>`);
      }
    }
  }
}
document.getElementById('ps-manual-list').addEventListener('input', handlePsManualFieldChange);
document.getElementById('ps-manual-list').addEventListener('change', handlePsManualFieldChange);

document.getElementById('ps-manual-list').addEventListener('click', async e => {
  const saveBtn = e.target.closest('[data-ps-save]');
  const cancelBtn = e.target.closest('[data-ps-cancel]');
  const deleteBtn = e.target.closest('[data-ps-delete]');

  if (cancelBtn || deleteBtn || saveBtn) dismissErrors('manual');

  if (cancelBtn) {
    const idx = parseInt(cancelBtn.dataset.psCancel, 10);
    psManualLocal.splice(idx, 1);
    renderPsManualList();
    return;
  }

  if (deleteBtn) {
    const idx = parseInt(deleteBtn.dataset.psDelete, 10);
    const ev = psManualLocal[idx];
    if (!confirm(`Delete "${ev.title || '(untitled)'}"? This cannot be undone.`)) return;
    spinner.hidden = false;
    try {
      const res = await fetch(`/api/public-signage/manual/${encodeURIComponent(ev.id)}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      psManualLocal.splice(idx, 1);
      renderPsManualList();
      notify('Event deleted.', 'success');
      await refreshPsTodayView();
    } catch (err) {
      notify(`Delete failed: ${err.message}`, 'error', 'manual');
    } finally {
      spinner.hidden = true;
    }
    return;
  }

  if (saveBtn) {
    const card = saveBtn.closest('[data-ps-index]');
    if (!checkForm(card, () => manualProblems(card))) return;
    const idx = parseInt(saveBtn.dataset.psSave, 10);
    const ev = psManualLocal[idx];
    spinner.hidden = false;
    try {
      const payload = {
        date: ev.date, startTime: ev.startTime, endTime: ev.endTime,
        title: ev.title, location: ev.location,
        category: ev.category, description: ev.description,
        presenter: ev.presenter,
      };
      let res, data;
      if (ev._new) {
        res = await fetch('/api/public-signage/manual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      } else {
        res = await fetch(`/api/public-signage/manual/${encodeURIComponent(ev.id)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }
      data = await res.json();
      if (!res.ok) {
        const msg = data.details ? data.details.join('; ') : (data.error || `HTTP ${res.status}`);
        throw new Error(msg);
      }
      psManualLocal[idx] = { ...data, _dirty: false, _new: false };
      renderPsManualList();
      notify('Event saved.', 'success');
      await refreshPsTodayView();
    } catch (err) {
      notify(`Save failed: ${err.message}`, 'error', 'manual');
    } finally {
      spinner.hidden = true;
    }
  }
});

async function refreshPsTodayView() {
  try {
    const res = await fetch('/api/public-signage/today');
    const today = await res.json();
    renderPsTodayTable(today);
    renderPsScrapeStatus(today.scrape);
  } catch { /* ignore */ }
}

// ---------- Special events ----------

let psSpecialLocal = [];

const PS_SPECIAL_SAVED_FIELDS = ['title', 'subtitle', 'dateLabel', 'location', 'url', 'fit', 'transparent', 'hidden', 'imageFilename'];

function attachPsSpecialSaved(ev) {
  const saved = {};
  for (const k of PS_SPECIAL_SAVED_FIELDS) saved[k] = ev[k];
  ev._saved = saved;
  return ev;
}

function renderPsSpecialList() {
  const list = document.getElementById('ps-special-list');
  if (psSpecialLocal.length === 0) {
    list.innerHTML = `<div class="ps-empty">No special events yet. Click <strong>+ Add special event</strong> to add one.</div>`;
    return;
  }
  list.innerHTML = psSpecialLocal.map((ev, idx) => {
    const stateCls = ev._new ? 'ps-new' : (ev._dirty ? 'ps-dirty' : '');
    const hiddenCls = ev.hidden ? 'ps-special-hidden' : '';
    const cls = [stateCls, hiddenCls].filter(Boolean).join(' ');
    const previewCls = [
      'ps-special-preview',
      ev.transparent ? 'preview-transparent' : 'preview-framed',
      ev.fit === 'contain' ? 'preview-contain' : 'preview-cover',
    ].join(' ');
    const dropzone = `<div class="ps-special-dropzone" data-ps-special-filepick="${idx}" data-ps-special-droptarget="${idx}" data-tooltip="Drag an image here, or click to browse">
        <div class="ps-special-dropzone-icon">⬆</div>
        <div class="ps-special-dropzone-main">Drag image here</div>
        <div class="ps-special-dropzone-sub">or click to browse</div>
        <div class="ps-special-dropzone-dims">480 × 640 · 3:4</div>
      </div>`;
    const overlayButtons = `<button type="button" class="ps-special-img-action ps-special-img-replace" data-ps-special-filepick="${idx}" data-tooltip="Replace image" aria-label="Replace image">⇆</button><button type="button" class="ps-special-img-action ps-special-img-remove" data-ps-special-removeimg="${idx}" data-tooltip="Remove image" aria-label="Remove image">✕</button>`;
    const imgPreview = ev._pendingImagePreviewUrl
      ? `<img src="${esc(ev._pendingImagePreviewUrl)}" alt="" />${overlayButtons}`
      : (ev._pendingRemoveImage
        ? dropzone
        : (ev.imageFilename
          ? `<img src="/special-event-images/${esc(ev.imageFilename)}?t=${Date.now()}" alt="" />${overlayButtons}`
          : dropzone));
    const pendingCaption = ev._pendingImageName
      ? `<div class="ps-special-pending-caption">image ready: ${esc(ev._pendingImageName)}</div>`
      : (ev._pendingRemoveImage ? `<div class="ps-special-pending-caption">image will be removed</div>` : '');
    const hiddenBadge = ev.hidden ? '<span class="ps-special-hidden-badge">Hidden</span>' : '';
    return `
      <div class="ps-special-card ${cls}" data-ps-special-index="${idx}" data-ps-special-id="${esc(ev.id || '')}"${ev._new ? '' : ' draggable="true"'}>
        ${ev._new ? '<div class="ps-special-drag-handle ps-special-drag-disabled"></div>' : '<div class="ps-special-drag-handle" data-tooltip="Drag to reorder" aria-label="Drag to reorder">⋮⋮</div>'}
        <div class="ps-special-preview-col">
          <div class="${previewCls}">${imgPreview}${hiddenBadge}</div>
          ${pendingCaption}
          <div class="ps-seg-group">
            <div class="ps-seg-label">Fit</div>
            <div class="ps-seg" role="group">
              <button type="button" class="ps-seg-btn ${ev.fit !== 'contain' ? 'is-active' : ''}" data-pssf-fit="${idx}" data-val="cover" data-tooltip="Crop image to fill the frame">Crop</button>
              <button type="button" class="ps-seg-btn ${ev.fit === 'contain' ? 'is-active' : ''}" data-pssf-fit="${idx}" data-val="contain" data-tooltip="Fit entire image within the frame">Fit</button>
            </div>
            <div class="ps-seg-label">Frame</div>
            <div class="ps-seg" role="group">
              <button type="button" class="ps-seg-btn ${!ev.transparent ? 'is-active' : ''}" data-pssf-transparent="${idx}" data-val="false" data-tooltip="Show a gold border frame around the image">Frame</button>
              <button type="button" class="ps-seg-btn ${ev.transparent ? 'is-active' : ''}" data-pssf-transparent="${idx}" data-val="true" data-tooltip="No frame, transparent background">None</button>
            </div>
          </div>
        </div>
        <div class="ps-special-fields">
          <label class="ps-field"><span>Title</span>
            <input type="text" data-pssf="title" value="${esc(ev.title)}">
          </label>
          <label class="ps-field"><span>Subtitle</span>
            <input type="text" data-pssf="subtitle" value="${esc(ev.subtitle || '')}">
          </label>
          <label class="ps-field"><span>Date label</span>
            <input type="text" data-pssf="dateLabel" value="${esc(ev.dateLabel || '')}">
          </label>
          <label class="ps-field"><span>Location</span>
            <input type="text" data-pssf="location" value="${esc(ev.location || '')}">
          </label>
          <label class="ps-field ps-field-full"><span>URL <small style="text-transform:none;letter-spacing:normal;font-size:0.7rem;color:var(--text-secondary)">(optional — generates a QR on the display)</small></span>
            <input type="text" data-pssf="url" value="${esc(ev.url || '')}">
          </label>
          <div class="ps-field-actions">
            ${ev._new
              ? `<button class="btn-secondary" data-ps-special-cancel="${idx}" data-tooltip="Discard and remove this new event">Cancel</button><button class="btn-primary" data-ps-special-save="${idx}" data-tooltip="Save this event to the signage">Save event</button>`
              : `<button class="btn-danger" data-ps-special-delete="${idx}" data-tooltip="Permanently delete this event">Delete event</button><button class="btn-secondary ps-special-dup-btn" data-ps-special-duplicate="${idx}" data-tooltip="Duplicate this event card">Duplicate event</button><button class="btn-secondary ps-special-hide-btn" data-ps-special-toggle-hide="${idx}" data-tooltip="${ev.hidden ? 'Make this event visible on the public display' : 'Hide this event from the public display'}">${ev.hidden ? 'Unhide event' : 'Hide event'}</button>`
            }
          </div>
          ${!ev._new && ev._dirty ? `<div class="ps-field-actions ps-field-actions-dirty"><span class="ps-dirty-note ps-dirty-note-left">unsaved changes</span><button class="btn-primary ps-special-save-btn" data-ps-special-save="${idx}" data-tooltip="Save changes to this event">Save changes</button><button class="btn-danger ps-special-undo-btn" data-ps-special-undo="${idx}" data-tooltip="Discard unsaved changes and revert to the last saved version">Undo changes</button></div>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function markPsSpecialDirty(idx) {
  const ev = psSpecialLocal[idx];
  if (!ev || ev._new) return;
  if (ev._dirty) return;
  ev._dirty = true;
  const card = document.querySelector(`.ps-special-card[data-ps-special-index="${idx}"]`);
  if (!card) return;
  card.classList.add('ps-dirty');
  const fields = card.querySelector('.ps-special-fields');
  if (fields && !fields.querySelector('.ps-field-actions-dirty')) {
    fields.insertAdjacentHTML('beforeend',
      `<div class="ps-field-actions ps-field-actions-dirty"><span class="ps-dirty-note ps-dirty-note-left">unsaved changes</span><button class="btn-primary ps-special-save-btn" data-ps-special-save="${idx}" data-tooltip="Save changes to this event">Save changes</button><button class="btn-danger ps-special-undo-btn" data-ps-special-undo="${idx}" data-tooltip="Discard unsaved changes and revert to the last saved version">Undo changes</button></div>`);
  }
}

document.getElementById('btn-ps-add-special').addEventListener('click', () => {
  psSpecialLocal.unshift({
    id: null,
    title: '',
    subtitle: '',
    dateLabel: '',
    location: '',
    url: '',
    fit: 'cover',
    transparent: false,
    hidden: false,
    imageFilename: '',
    _new: true,
    _dirty: true,
  });
  renderPsSpecialList();
});

document.getElementById('ps-special-list').addEventListener('input', e => {
  const input = e.target.closest('[data-pssf]');
  if (!input) return;
  const card = input.closest('[data-ps-special-index]');
  if (!card) return;
  const idx = parseInt(card.dataset.psSpecialIndex, 10);
  psSpecialLocal[idx][input.dataset.pssf] = input.value;
  markPsSpecialDirty(idx);
});

// Single shared file picker — lives outside the list so re-renders never destroy it
let psSpecialFilePendingIdx = -1;
const psSpecialFilePicker = document.createElement('input');
psSpecialFilePicker.type = 'file';
psSpecialFilePicker.accept = 'image/jpeg,image/png,image/webp';
psSpecialFilePicker.style.cssText = 'position:absolute;width:0;height:0;opacity:0;pointer-events:none';
document.body.appendChild(psSpecialFilePicker);

function applyPsSpecialPendingImage(idx, file) {
  if (idx < 0 || !psSpecialLocal[idx] || !file) return;
  if (!file.type || !file.type.startsWith('image/')) {
    notify('That file does not look like an image. Use JPEG, PNG, or WebP.');
    return;
  }
  if (file.size > 25 * 1024 * 1024) {
    notify(`Image is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum is 25 MB.`);
    return;
  }
  if (psSpecialLocal[idx]._pendingImagePreviewUrl) {
    URL.revokeObjectURL(psSpecialLocal[idx]._pendingImagePreviewUrl);
  }
  psSpecialLocal[idx]._pendingImageFile = file;
  psSpecialLocal[idx]._pendingImageName = file.name;
  psSpecialLocal[idx]._pendingImagePreviewUrl = URL.createObjectURL(file);
  psSpecialLocal[idx]._pendingRemoveImage = false;
  if (!psSpecialLocal[idx]._new) psSpecialLocal[idx]._dirty = true;
  renderPsSpecialList();
}

psSpecialFilePicker.addEventListener('change', () => {
  const idx = psSpecialFilePendingIdx;
  const file = psSpecialFilePicker.files && psSpecialFilePicker.files[0];
  psSpecialFilePicker.value = '';
  applyPsSpecialPendingImage(idx, file);
});

(function wirePsSpecialDragDrop() {
  const list = document.getElementById('ps-special-list');
  function findDropTarget(el) {
    if (!el || !el.closest) return null;
    const dz = el.closest('.ps-special-dropzone');
    if (dz) return { el: dz, idx: parseInt(dz.dataset.psSpecialDroptarget, 10) };
    const card = el.closest('.ps-special-card');
    if (!card) return null;
    const preview = card.querySelector('.ps-special-preview');
    if (!preview || !preview.querySelector('img')) return null;
    return { el: preview, idx: parseInt(card.dataset.psSpecialIndex, 10) };
  }
  function isFileDrag(e) {
    const types = e.dataTransfer && e.dataTransfer.types;
    if (!types) return false;
    return Array.from(types).includes('Files');
  }
  list.addEventListener('dragover', e => {
    if (!isFileDrag(e)) return;
    const t = findDropTarget(e.target);
    if (!t) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (!t.el.classList.contains('is-drag-over')) {
      list.querySelectorAll('.is-drag-over').forEach(n => n.classList.remove('is-drag-over'));
      t.el.classList.add('is-drag-over');
    }
  });
  list.addEventListener('dragleave', e => {
    const t = findDropTarget(e.target);
    if (!t) return;
    if (!t.el.contains(e.relatedTarget)) t.el.classList.remove('is-drag-over');
  });
  list.addEventListener('drop', e => {
    if (!isFileDrag(e)) return;
    const t = findDropTarget(e.target);
    if (!t) return;
    e.preventDefault();
    t.el.classList.remove('is-drag-over');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    applyPsSpecialPendingImage(t.idx, file);
  });
  list.addEventListener('dragend', () => {
    list.querySelectorAll('.is-drag-over').forEach(n => n.classList.remove('is-drag-over'));
  });
})();

document.getElementById('ps-special-list').addEventListener('click', async e => {
  const fitBtn = e.target.closest('[data-pssf-fit]');
  if (fitBtn) {
    const idx = parseInt(fitBtn.dataset.pssfFit, 10);
    if (psSpecialLocal[idx].fit !== fitBtn.dataset.val) {
      psSpecialLocal[idx].fit = fitBtn.dataset.val;
      markPsSpecialDirty(idx);
      renderPsSpecialList();
    }
    return;
  }
  const transBtn = e.target.closest('[data-pssf-transparent]');
  if (transBtn) {
    const idx = parseInt(transBtn.dataset.pssfTransparent, 10);
    const next = transBtn.dataset.val === 'true';
    if (psSpecialLocal[idx].transparent !== next) {
      psSpecialLocal[idx].transparent = next;
      markPsSpecialDirty(idx);
      renderPsSpecialList();
    }
    return;
  }
  const filePickBtn = e.target.closest('[data-ps-special-filepick]');
  if (filePickBtn) {
    psSpecialFilePendingIdx = parseInt(filePickBtn.dataset.psSpecialFilepick, 10);
    psSpecialFilePicker.click();
    return;
  }
  const cancelBtn = e.target.closest('[data-ps-special-cancel]');
  const removeImgBtn = e.target.closest('[data-ps-special-removeimg]');
  const deleteBtn = e.target.closest('[data-ps-special-delete]');
  const duplicateBtn = e.target.closest('[data-ps-special-duplicate]');
  const toggleHideBtn = e.target.closest('[data-ps-special-toggle-hide]');
  const undoBtn = e.target.closest('[data-ps-special-undo]');
  const saveBtn = e.target.closest('[data-ps-special-save]');

  if (undoBtn || cancelBtn || deleteBtn || duplicateBtn || toggleHideBtn || saveBtn) dismissErrors('special');

  if (undoBtn) {
    const idx = parseInt(undoBtn.dataset.psSpecialUndo, 10);
    const ev = psSpecialLocal[idx];
    if (!ev || !ev._saved) return;
    if (ev._pendingImagePreviewUrl) URL.revokeObjectURL(ev._pendingImagePreviewUrl);
    psSpecialLocal[idx] = attachPsSpecialSaved({ ...ev._saved, id: ev.id, _dirty: false, _new: false });
    renderPsSpecialList();
    return;
  }

  if (duplicateBtn) {
    const idx = parseInt(duplicateBtn.dataset.psSpecialDuplicate, 10);
    const ev = psSpecialLocal[idx];
    spinner.hidden = false;
    try {
      const res = await fetch(`/api/public-signage/special/${encodeURIComponent(ev.id)}/duplicate`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      psSpecialLocal.splice(idx + 1, 0, attachPsSpecialSaved({ ...data, _dirty: false, _new: false }));
      renderPsSpecialList();
      notify('Event duplicated.', 'success');
    } catch (err) {
      notify(`Duplicate failed: ${err.message}`, 'error', 'special');
    } finally {
      spinner.hidden = true;
    }
    return;
  }

  if (toggleHideBtn) {
    const idx = parseInt(toggleHideBtn.dataset.psSpecialToggleHide, 10);
    const ev = psSpecialLocal[idx];
    const newHidden = !ev.hidden;
    spinner.hidden = false;
    try {
      const formData = new FormData();
      formData.append('hidden', newHidden ? 'true' : 'false');
      const res = await fetch(`/api/public-signage/special/${encodeURIComponent(ev.id)}`, { method: 'PATCH', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const fresh = attachPsSpecialSaved({ ...data, _dirty: false, _new: false });
      psSpecialLocal[idx] = ev._dirty
        ? Object.assign(ev, { hidden: fresh.hidden, _saved: fresh._saved })
        : fresh;
      renderPsSpecialList();
      notify(newHidden ? 'Hidden from the displays.' : 'Showing on the displays.', 'success');
    } catch (err) {
      notify(`Toggle failed: ${err.message}`, 'error', 'special');
    } finally {
      spinner.hidden = true;
    }
    return;
  }

  if (cancelBtn) {
    const idx = parseInt(cancelBtn.dataset.psSpecialCancel, 10);
    if (psSpecialLocal[idx]._pendingImagePreviewUrl) {
      URL.revokeObjectURL(psSpecialLocal[idx]._pendingImagePreviewUrl);
    }
    psSpecialLocal.splice(idx, 1);
    renderPsSpecialList();
    return;
  }

  if (removeImgBtn) {
    const idx = parseInt(removeImgBtn.dataset.psSpecialRemoveimg, 10);
    if (psSpecialLocal[idx]._pendingImagePreviewUrl) {
      URL.revokeObjectURL(psSpecialLocal[idx]._pendingImagePreviewUrl);
      psSpecialLocal[idx]._pendingImagePreviewUrl = '';
    }
    psSpecialLocal[idx]._pendingRemoveImage = true;
    psSpecialLocal[idx]._pendingImageFile = null;
    psSpecialLocal[idx]._pendingImageName = '';
    psSpecialLocal[idx]._dirty = true;
    renderPsSpecialList();
    return;
  }

  if (deleteBtn) {
    const idx = parseInt(deleteBtn.dataset.psSpecialDelete, 10);
    const ev = psSpecialLocal[idx];
    if (!confirm(`Delete "${ev.title || '(untitled)'}"? This cannot be undone.`)) return;
    spinner.hidden = false;
    try {
      const res = await fetch(`/api/public-signage/special/${encodeURIComponent(ev.id)}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      psSpecialLocal.splice(idx, 1);
      renderPsSpecialList();
      notify('Event deleted.', 'success');
    } catch (err) {
      notify(`Delete failed: ${err.message}`, 'error', 'special');
    } finally {
      spinner.hidden = true;
    }
    return;
  }

  if (saveBtn) {
    const card = saveBtn.closest('[data-ps-special-index]');
    if (!checkForm(card, () => specialProblems(card))) return;
    const idx = parseInt(saveBtn.dataset.psSpecialSave, 10);
    const ev = psSpecialLocal[idx];
    spinner.hidden = false;
    try {
      const formData = new FormData();
      formData.append('title', ev.title || '');
      formData.append('subtitle', ev.subtitle || '');
      formData.append('dateLabel', ev.dateLabel || '');
      formData.append('location', ev.location || '');
      formData.append('url', ev.url || '');
      formData.append('fit', ev.fit || 'cover');
      formData.append('transparent', ev.transparent ? 'true' : 'false');
      formData.append('hidden', ev.hidden ? 'true' : 'false');
      if (ev._pendingImageFile) formData.append('image', ev._pendingImageFile);
      if (ev._pendingRemoveImage) formData.append('removeImage', 'true');
      const url = ev._new
        ? '/api/public-signage/special'
        : `/api/public-signage/special/${encodeURIComponent(ev.id)}`;
      const method = ev._new ? 'POST' : 'PATCH';
      const res = await fetch(url, { method, body: formData });
      let data;
      try { data = await res.json(); } catch { data = {}; }
      if (!res.ok) {
        const msg = (data.details ? data.details.join('; ') : null) || data.error || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      if (ev._pendingImagePreviewUrl) URL.revokeObjectURL(ev._pendingImagePreviewUrl);
      psSpecialLocal[idx] = attachPsSpecialSaved({ ...data, _dirty: false, _new: false });
      renderPsSpecialList();
      notify('Event saved.', 'success');
    } catch (err) {
      notify(`Save failed: ${err.message}`, 'error', 'special');
    } finally {
      spinner.hidden = true;
    }
  }
});

function checkConfigDirty() {
  const ticker = document.getElementById('ps-ticker');
  const qrUrl = document.getElementById('ps-qr-url');
  const dirty = document.getElementById('ps-config-dirty');
  const changed = ticker.value !== (ticker._savedValue ?? '') || qrUrl.value !== (qrUrl._savedValue ?? '');
  dirty.hidden = !changed;
  if (changed) document.getElementById('ps-config-status').textContent = '';
  updatePsSettingsNote();
}

document.getElementById('ps-ticker').addEventListener('input', checkConfigDirty);
document.getElementById('ps-qr-url').addEventListener('input', checkConfigDirty);

document.getElementById('btn-ps-save-config').addEventListener('click', async () => {
  const ticker = document.getElementById('ps-ticker');
  const qrUrl = document.getElementById('ps-qr-url');
  const payload = {
    tickerText: ticker.value,
    qrUrl: qrUrl.value,
  };
  const status = document.getElementById('ps-config-status');
  status.textContent = '';
  dismissErrors('btn-ps-save-config');
  spinner.hidden = false;
  try {
    const res = await fetch('/api/public-signage/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    ticker._savedValue = ticker.value;
    qrUrl._savedValue = qrUrl.value;
    document.getElementById('ps-config-dirty').hidden = true;
    status.textContent = `Saved ${new Date(data.publishedAt).toLocaleTimeString()}`;
  } catch (err) {
    notify(`Save failed: ${err.message}`, 'error', 'btn-ps-save-config');
  } finally {
    spinner.hidden = true;
  }
});

function checkClosingDirty() {
  const input = document.getElementById('ps-closing-time');
  const dirty = document.getElementById('ps-closing-dirty');
  dirty.hidden = input.value === (input._savedValue ?? '');
  if (!dirty.hidden) document.getElementById('ps-closing-status').textContent = '';
  updatePsSettingsNote();
}

document.getElementById('ps-closing-time').addEventListener('input', checkClosingDirty);

document.getElementById('btn-ps-save-closing').addEventListener('click', async () => {
  const input = document.getElementById('ps-closing-time');
  const payload = { closingTime: input.value };
  const status = document.getElementById('ps-closing-status');
  status.textContent = '';
  dismissErrors('btn-ps-save-closing');
  spinner.hidden = false;
  try {
    const res = await fetch('/api/public-signage/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    input._savedValue = input.value;
    document.getElementById('ps-closing-dirty').hidden = true;
    status.textContent = `Saved ${new Date(data.publishedAt).toLocaleTimeString()}`;
  } catch (err) {
    notify(`Save failed: ${err.message}`, 'error', 'btn-ps-save-closing');
  } finally {
    spinner.hidden = true;
  }
});

function checkPsListsDirty() {
  const titles = document.getElementById('ps-list-titles');
  const locs = document.getElementById('ps-list-locations');
  const cats = document.getElementById('ps-list-categories');
  const pres = document.getElementById('ps-list-presenters');
  const changed =
    titles.value !== (titles._savedValue ?? '') ||
    locs.value !== (locs._savedValue ?? '') ||
    cats.value !== (cats._savedValue ?? '') ||
    pres.value !== (pres._savedValue ?? '');
  document.getElementById('ps-lists-dirty').hidden = !changed;
  if (changed) document.getElementById('ps-lists-status').textContent = '';
  updatePsSettingsNote();
}

document.getElementById('ps-list-titles').addEventListener('input', checkPsListsDirty);
document.getElementById('ps-list-locations').addEventListener('input', checkPsListsDirty);
document.getElementById('ps-list-categories').addEventListener('input', checkPsListsDirty);
document.getElementById('ps-list-presenters').addEventListener('input', checkPsListsDirty);

document.getElementById('btn-ps-save-lists').addEventListener('click', async () => {
  const payload = {
    titles: parsePsList('ps-list-titles'),
    locations: parsePsList('ps-list-locations'),
    categories: parsePsList('ps-list-categories'),
    presenters: parsePsList('ps-list-presenters'),
  };
  const status = document.getElementById('ps-lists-status');
  status.textContent = '';
  dismissErrors('btn-ps-save-lists');
  spinner.hidden = false;
  try {
    const res = await fetch('/api/public-signage/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    renderPsDatalists(data.config);
    fillPsConfigForm(data.config, PS_LIST_IDS);
    status.textContent = `Saved ${new Date(data.publishedAt).toLocaleTimeString()}`;
  } catch (err) {
    notify(`Save failed: ${err.message}`, 'error', 'btn-ps-save-lists');
  } finally {
    spinner.hidden = true;
  }
});

// --- Drag-and-drop reorder for special events ---
(function () {
  const list = document.getElementById('ps-special-list');
  if (!list) return;
  let draggingId = null;

  list.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.ps-special-card[draggable="true"]');
    if (!card) { e.preventDefault(); return; }
    draggingId = card.dataset.psSpecialId;
    card.classList.add('dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', draggingId); } catch {}
  });

  list.addEventListener('dragend', () => {
    list.querySelectorAll('.dragging, .drag-over-top, .drag-over-bottom')
      .forEach(el => el.classList.remove('dragging', 'drag-over-top', 'drag-over-bottom'));
    draggingId = null;
  });

  list.addEventListener('dragover', (e) => {
    const target = e.target.closest('.ps-special-card');
    if (!target || !draggingId) return;
    if (target.dataset.psSpecialId === draggingId) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch {}
    const rect = target.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;
    target.classList.toggle('drag-over-top', !after);
    target.classList.toggle('drag-over-bottom', after);
  });

  list.addEventListener('dragleave', (e) => {
    const target = e.target.closest('.ps-special-card');
    if (!target) return;
    target.classList.remove('drag-over-top', 'drag-over-bottom');
  });

  list.addEventListener('drop', async (e) => {
    const target = e.target.closest('.ps-special-card');
    if (!target || !draggingId) return;
    e.preventDefault();
    const targetId = target.dataset.psSpecialId;
    if (targetId === draggingId) return;
    const rect = target.getBoundingClientRect();
    const after = e.clientY > rect.top + rect.height / 2;

    const srcIdx = psSpecialLocal.findIndex(ev => ev.id === draggingId);
    const tgtIdx = psSpecialLocal.findIndex(ev => ev.id === targetId);
    if (srcIdx === -1 || tgtIdx === -1) return;
    const [moved] = psSpecialLocal.splice(srcIdx, 1);
    let insertAt = psSpecialLocal.findIndex(ev => ev.id === targetId);
    if (after) insertAt += 1;
    psSpecialLocal.splice(insertAt, 0, moved);
    renderPsSpecialList();

    const ids = psSpecialLocal.filter(ev => !ev._new).map(ev => ev.id);
    dismissErrors('special');
    try {
      const res = await fetch('/api/public-signage/special/order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      notify('Order saved.', 'success');
    } catch (err) {
      notify(`Reorder failed: ${err.message}. Reloading from server.`, 'error', 'special');
      loadPublicSignage();
    }
  });
})();

// ---------- Evening events ----------

let psEveningList = [];
let psEveningDraft = null;   // working copy of the event being edited (id: null while new)
let psEveningDirty = false;
let psEveningCopyId = null;  // event whose "copy to date" row is open

function escAttr(v) {
  return esc(v).replace(/"/g, '&quot;');
}

function psDateLabel(iso) {
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function psAddDays(iso, days) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function psBlankProgram() {
  return { id: '', startTime: '', endTime: '', title: '', location: '', category: 'Special Events', presenter: '', description: '' };
}

function psEveningSummaryHtml(ev) {
  const count = ev.programs.length;
  const copyRow = psEveningCopyId === ev.id
    ? `<div class="ps-evening-copy">
         <label class="ps-field"><span>Copy to date</span>
           <input type="date" data-pse-copy-date value="${escAttr(psAddDays(ev.date, 7))}">
         </label>
         <button class="btn-primary" data-pse-action="copy-confirm">Create copy</button>
         <button class="btn-secondary" data-pse-action="copy-cancel">Cancel</button>
       </div>`
    : '';
  return `
    <div class="ps-evening-card" data-pse-id="${escAttr(ev.id)}">
      <div class="ps-evening-row">
        <div class="ps-evening-info">
          <strong>${esc(ev.name)}</strong>
          ${ev.date === psTodayISO ? '<span class="ps-badge ps-badge-manual">Today</span>' : ''}
          <div class="ps-evening-meta">${esc(psDateLabel(ev.date))} · switches ${esc(psTimeTo12(ev.switchAt))} · ends ${esc(psTimeTo12(ev.endsAt))} · ${count} program${count === 1 ? '' : 's'}${count ? '' : ' (sign will not switch until you add one)'}</div>
        </div>
        <a class="btn-pill" href="/display/public-signage.html?eventPreview=${encodeURIComponent(ev.id)}" target="_blank" data-tooltip="See this event on the sign now, whatever the date">Preview</a>
        <button class="btn-secondary" data-pse-action="edit">Edit</button>
        <button class="btn-secondary" data-pse-action="copy" data-tooltip="Reuse this event and its programs on another date">Copy to date</button>
        <button class="btn-danger" data-pse-action="delete">Delete</button>
      </div>
      ${copyRow}
    </div>
  `;
}

function psEveningEditorHtml() {
  const d = psEveningDraft;
  const field = (label, name, type, value, list) => `
    <label class="ps-field ps-pse-${name}"><span>${label}</span>
      <input type="${type}" data-psep="${name}" value="${escAttr(value)}"${list ? ` list="${list}"` : ''}>
    </label>`;
  const programs = d.programs.map((p, i) => `
    <div class="ps-evening-program" data-pse-index="${i}">
      ${field('Start', 'startTime', 'time', p.startTime)}
      ${field('End', 'endTime', 'time', p.endTime)}
      ${field('Title', 'title', 'text', p.title, 'ps-titles')}
      ${field('Location', 'location', 'text', p.location, 'ps-locations')}
      ${field('Category', 'category', 'text', p.category, 'ps-categories')}
      ${field('Presenter', 'presenter', 'text', p.presenter, 'ps-presenters')}
      <button class="btn-row-remove" data-pse-action="remove-program" title="Remove program" aria-label="Remove program">✕</button>
      ${field('Description (optional)', 'description', 'text', p.description)}
    </div>`).join('');
  const head = (label, name, type) => `
    <label class="ps-field"><span>${label}</span>
      <input type="${type}" data-pse="${name}" value="${escAttr(d[name])}">
    </label>`;
  return `
    <div class="ps-evening-card ps-evening-editor">
      <div class="ps-evening-head">
        ${head('Event name', 'name', 'text')}
        ${head('Date', 'date', 'date')}
        ${head('Signage switches at', 'switchAt', 'time')}
        ${head('Event ends', 'endsAt', 'time')}
      </div>
      <div class="ps-evening-subhead">Event programs</div>
      ${programs || '<div class="ps-empty">No programs yet.</div>'}
      <div class="ps-evening-actions">
        <button class="btn-secondary" data-pse-action="add-program">+ Add program</button>
        <span class="ps-evening-spacer"></span>
        <button class="btn-secondary" data-pse-action="cancel">Cancel</button>
        <button class="btn-primary" data-pse-action="save">Save event</button>
      </div>
    </div>
  `;
}

function renderPsEveningList() {
  const list = document.getElementById('ps-evening-list');
  const sorted = [...psEveningList].sort((a, b) => a.date.localeCompare(b.date));
  const upcoming = sorted.filter(e => e.date >= psTodayISO);
  const past = sorted.filter(e => e.date < psTodayISO).reverse();
  const card = ev => (psEveningDraft && psEveningDraft.id === ev.id ? psEveningEditorHtml() : psEveningSummaryHtml(ev));
  const wasOpen = !!list.querySelector('details[open]');
  const pastOpen = wasOpen || (psEveningDraft && past.some(e => e.id === psEveningDraft.id));

  let html = psEveningDraft && !psEveningDraft.id ? psEveningEditorHtml() : '';
  html += upcoming.map(card).join('');
  if (!html) html = '<div class="ps-empty">No upcoming evening events.</div>';
  if (past.length) {
    html += `<details class="ps-evening-past"${pastOpen ? ' open' : ''}><summary>Past events (${past.length})</summary>${past.map(card).join('')}</details>`;
  }
  list.innerHTML = html;
  renderPsTonight();
}

function psDiscardEveningDraft() {
  if (psEveningDraft && psEveningDirty && !confirm('Discard unsaved changes to the evening event?')) return false;
  psEveningDraft = null;
  psEveningDirty = false;
  return true;
}

async function psEveningRequest(url, method, body) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.details ? data.details.join('\n') : (data.error || `HTTP ${res.status}`));
  return data;
}

async function psReloadEvening() {
  const data = await psEveningRequest('/api/public-signage/evening', 'GET');
  psEveningList = data.events || [];
  renderPsEveningList();
}

document.getElementById('btn-ps-add-evening').addEventListener('click', () => {
  if (!psDiscardEveningDraft()) return;
  let date = psTodayISO;   // one evening event per day, so start on the first free one
  while (psEveningList.some(ev => ev.date === date)) date = psAddDays(date, 1);
  psEveningDraft = { id: null, name: '', date, switchAt: '', endsAt: '', programs: [psBlankProgram()] };
  renderPsEveningList();
});

document.getElementById('ps-evening-list').addEventListener('input', e => {
  if (!psEveningDraft) return;
  const top = e.target.closest('[data-pse]');
  const prog = e.target.closest('[data-psep]');
  if (top) psEveningDraft[top.dataset.pse] = top.value;
  else if (prog) psEveningDraft.programs[Number(prog.closest('[data-pse-index]').dataset.pseIndex)][prog.dataset.psep] = prog.value;
  else return;
  psEveningDirty = true;
});

document.getElementById('ps-evening-list').addEventListener('click', async e => {
  const btn = e.target.closest('[data-pse-action]');
  if (!btn) return;
  const action = btn.dataset.pseAction;
  const card = btn.closest('[data-pse-id]');
  const id = card ? card.dataset.pseId : null;
  const url = id ? `/api/public-signage/evening/${encodeURIComponent(id)}` : null;
  if (['save', 'cancel', 'edit', 'copy-confirm', 'copy-cancel', 'delete'].includes(action)) dismissErrors('evening');
  if (action === 'save') {
    const editor = btn.closest('.ps-evening-editor');
    if (!checkForm(editor, () => eveningProblems(editor))) return;
  }
  if (action === 'copy-confirm') {
    const row = btn.closest('.ps-evening-copy');
    if (!checkForm(row, () => eveningCopyProblems(row))) return;
  }

  if (action === 'add-program') {
    const last = psEveningDraft.programs[psEveningDraft.programs.length - 1];
    psEveningDraft.programs.push({ ...psBlankProgram(), startTime: last ? last.endTime : '' });
    psEveningDirty = true;
  } else if (action === 'remove-program') {
    psEveningDraft.programs.splice(Number(btn.closest('[data-pse-index]').dataset.pseIndex), 1);
    psEveningDirty = true;
  } else if (action === 'cancel') {
    if (!psDiscardEveningDraft()) return;
  } else if (action === 'edit') {
    if (!psDiscardEveningDraft()) return;
    psEveningDraft = JSON.parse(JSON.stringify(psEveningList.find(ev => ev.id === id)));
    psEveningCopyId = null;
  } else if (action === 'copy') {
    psEveningCopyId = id;
  } else if (action === 'copy-cancel') {
    psEveningCopyId = null;
  } else {
    spinner.hidden = false;
    try {
      if (action === 'save') {
        const { id: draftId, ...payload } = psEveningDraft;
        await psEveningRequest(
          draftId ? `/api/public-signage/evening/${encodeURIComponent(draftId)}` : '/api/public-signage/evening',
          draftId ? 'PATCH' : 'POST',
          payload,
        );
        psEveningDraft = null;
        psEveningDirty = false;
        notify('Evening event saved.', 'success');
      } else if (action === 'copy-confirm') {
        const date = card.querySelector('[data-pse-copy-date]').value;
        await psEveningRequest(`${url}/copy`, 'POST', { date });
        psEveningCopyId = null;
        notify(`Copied to ${psDateLabel(date)}.`, 'success');
      } else if (action === 'delete') {
        const ev = psEveningList.find(x => x.id === id);
        if (!confirm(`Delete "${ev.name}" on ${psDateLabel(ev.date)}? This cannot be undone.`)) return;
        await psEveningRequest(url, 'DELETE');
        notify('Evening event deleted.', 'success');
      }
      await psReloadEvening();
    } catch (err) {
      notify(`Evening event: ${err.message}`, 'error', 'evening');
    } finally {
      spinner.hidden = true;
    }
    return;
  }
  renderPsEveningList();
});

// ---------- Tonight banner and today's timeline ----------

const PS_TODAY_HELP = document.getElementById('ps-today-sub').textContent;

function psTonightEvent() {
  return psEveningList.find(e => e.date === psTodayISO) || null;
}

// Says what the sign will do today: the banner, the evening rows under the daytime
// schedule, and a note on daytime events the takeover will cover.
function renderPsTonight() {
  const ev = psTonightEvent();
  const switches = Boolean(ev && ev.programs.length);   // the sign needs a program to switch
  const from = ev ? psTimeTo12(ev.switchAt) : '';
  const to = ev ? psTimeTo12(ev.endsAt) : '';

  document.getElementById('ps-tonight').hidden = !ev;
  document.getElementById('ps-today-sub').textContent = switches
    ? `The sign shows daytime events until ${from}, then the evening event until ${to}.`
    : PS_TODAY_HELP;

  document.querySelectorAll('#ps-today-body tr[data-start]').forEach(tr => {
    const covered = switches && tr.dataset.start >= ev.switchAt && tr.dataset.start < ev.endsAt;
    tr.classList.toggle('ps-row-offsign', covered);
    tr.querySelector('.ps-offsign-note').textContent = covered ? `Leaves the sign at ${from}` : '';
  });

  const rows = document.getElementById('ps-today-evening');
  rows.innerHTML = !switches ? '' : [
    `<tr class="ps-switch-row"><td colspan="7"><span>${esc(from)}: sign switches to <strong>${esc(ev.name)}</strong></span></td></tr>`,
    ...ev.programs.map(p => `
      <tr>
        <td></td>
        <td><span class="ps-badge ps-badge-evening">Evening</span></td>
        <td>${esc([p.startTime, p.endTime].filter(Boolean).map(psTimeTo12).join(' – '))}</td>
        <td>${esc(p.title)}</td>
        <td>${esc(p.location)}</td>
        <td>${esc(p.category || '')}</td>
        <td>${esc(p.presenter || '')}</td>
      </tr>`),
    `<tr class="ps-switch-row"><td colspan="7"><span>${esc(to)}: event ends and the daytime sign returns</span></td></tr>`,
  ].join('');

  if (!ev) return;
  const d = new Date();
  const now = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const count = `${ev.programs.length} program${ev.programs.length === 1 ? '' : 's'}`;
  let title = `Tonight at ${from} the sign switches to ${ev.name}`;
  let meta = `${count}, ends ${to}`;
  if (!switches) {
    title = `Tonight’s event, ${ev.name}, has no programs`;
    meta = 'The sign will not switch until you add one.';
  } else if (now >= ev.endsAt) {
    title = `${ev.name} ended at ${to}`;
    meta = 'The sign is back on the daytime schedule.';
  } else if (now >= ev.switchAt) {
    title = `The sign is showing ${ev.name} now`;
    meta = `${count}, until ${to}`;
  }
  document.getElementById('ps-tonight-title').textContent = title;
  document.getElementById('ps-tonight-meta').textContent = meta;
  const preview = document.getElementById('ps-tonight-preview');
  preview.hidden = !switches;
  preview.href = `/display/public-signage.html?eventPreview=${encodeURIComponent(ev.id)}`;
}
setInterval(renderPsTonight, 30 * 1000);   // the banner's wording follows the clock

// ---------- Jump links ----------

const psJumpNav = document.querySelector('.ps-jump');
const psJumpButtons = [...psJumpNav.querySelectorAll('[data-jump]')];

function psScrollTo(top) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
}

function psJumpTo(el) {
  if (!el) return;
  psScrollTo(el.getBoundingClientRect().top + window.scrollY - psJumpNav.offsetHeight - 8);
}

function psMarkJump() {
  if (!tabPanels.public.classList.contains('active')) return;
  const line = psJumpNav.getBoundingClientRect().bottom + 24;
  let current = psJumpButtons[0];
  psJumpButtons.forEach(b => {
    if (document.getElementById(b.dataset.jump).getBoundingClientRect().top <= line) current = b;
  });
  const atBottom = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
  if (atBottom) current = psJumpButtons[psJumpButtons.length - 1];
  psJumpButtons.forEach(b => b === current ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
}
window.addEventListener('scroll', psMarkJump, { passive: true });

psJumpNav.addEventListener('click', e => {
  const btn = e.target.closest('[data-jump]');
  if (!btn) return;
  // Today means the very top, so the header and tonight's banner are in view too.
  if (btn.dataset.jump === 'ps-sec-today') { psScrollTo(0); return; }
  const target = document.getElementById(btn.dataset.jump);
  if (target.tagName === 'DETAILS') target.open = true;
  psJumpTo(target);
});

document.getElementById('btn-ps-tonight-edit').addEventListener('click', () => {
  const ev = psTonightEvent();
  if (!ev) return;
  const editing = () => Boolean(psEveningDraft && psEveningDraft.id === ev.id);
  if (!editing()) {
    document.querySelector(`#ps-evening-list [data-pse-id="${CSS.escape(ev.id)}"] [data-pse-action="edit"]`)?.click();
    if (!editing()) return;   // chose to keep the other draft
  }
  psJumpTo(document.querySelector('#ps-evening-list .ps-evening-editor'));
});

function updatePsSettingsNote() {
  document.getElementById('ps-settings-dirty').hidden = !PS_CONFIG_IDS.some(fieldIsDirty);
}

// --- Warn before closing or reloading with unsaved work ---
function hasUnsavedEdits() {
  const unsaved = e => e._new || e._dirty;
  return psManualLocal.some(unsaved)
    || psSpecialLocal.some(unsaved)
    || Boolean(psEveningDraft && psEveningDirty)
    || [...PS_CONFIG_IDS, ...GS_LIST_IDS].some(fieldIsDirty)
    || manageRowsDirty()
    || csvAwaitingPublish();
}

window.addEventListener('beforeunload', e => {
  if (!hasUnsavedEdits()) return;
  e.preventDefault();
  e.returnValue = '';
});

// --- Initial tab activation (runs once all functions are defined) ---
activateTab(localStorage.getItem(TAB_KEY) || 'group');
