const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_FILE = path.join(__dirname, '..', 'data', 'public-signage.json');
const SPECIAL_IMAGES_DIR = path.join(__dirname, '..', 'data', 'special-event-images');

const ALLOWED_IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'webp']);

const DEFAULTS = {
  publishedAt: null,
  qrUrl: 'https://www.sciowa.org/programs-and-events/event-calendar/',
  qrLabel: 'sciowa.org/event-calendar',
  tickerText:
    "Welcome to the Science Center of Iowa — Programs run throughout the day, no reservation required for general admission · " +
    "Planetarium shows seat on a first-come basis, arrive 5 minutes early · " +
    "Ask any staff member in a green shirt for today's program locations · " +
    "Members visit free — join at the A-ha! Store · " +
    "401 W Martin Luther King Jr. Parkway · Des Moines, IA 50309 · 515.274.6868",
  titles: [],
  locations: ['Star Theater Planetarium', 'SCI Live Theater', 'What on Earth?', 'Innovation Lab'],
  categories: ['Planetarium', 'Live Programs', 'Special Events'],
  presenters: [],
  closingTime: '17:00',
  manualEvents: [],
  specialEvents: [],
  eveningEvents: [],
  hiddenWebsiteEvents: {},
  priorityEvents: {},
  presenterOverrides: {},
};

function signatureFor(ev) {
  return [ev.startTime || '', ev.endTime || '', ev.title || '', ev.location || ''].join('|');
}

function normalizeHiddenMap(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out = {};
  for (const [date, sigs] of Object.entries(input)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!Array.isArray(sigs)) continue;
    const seen = new Set();
    const clean = [];
    for (const s of sigs) {
      const v = typeof s === 'string' ? s : '';
      if (!v || seen.has(v)) continue;
      seen.add(v);
      clean.push(v);
    }
    if (clean.length) out[date] = clean;
  }
  return out;
}

function normalizePresenterMap(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out = {};
  for (const [date, sigs] of Object.entries(input)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (!sigs || typeof sigs !== 'object' || Array.isArray(sigs)) continue;
    const clean = {};
    for (const [sig, name] of Object.entries(sigs)) {
      const v = typeof name === 'string' ? name.trim() : '';
      if (sig && v) clean[sig] = v;
    }
    if (Object.keys(clean).length) out[date] = clean;
  }
  return out;
}

function normalizeList(input) {
  if (!Array.isArray(input)) return null;
  const seen = new Set();
  const out = [];
  for (const raw of input) {
    const v = String(raw == null ? '' : raw).trim();
    if (!v) continue;
    const key = v.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

function read() {
  try {
    const content = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(content);
    return {
      ...DEFAULTS,
      ...parsed,
      manualEvents: parsed.manualEvents || [],
      specialEvents: Array.isArray(parsed.specialEvents) ? parsed.specialEvents : [],
      eveningEvents: Array.isArray(parsed.eveningEvents) ? parsed.eveningEvents : [],
      titles: Array.isArray(parsed.titles) ? parsed.titles : DEFAULTS.titles,
      locations: Array.isArray(parsed.locations) ? parsed.locations : DEFAULTS.locations,
      categories: Array.isArray(parsed.categories) ? parsed.categories : DEFAULTS.categories,
      presenters: Array.isArray(parsed.presenters) ? parsed.presenters : DEFAULTS.presenters,
      hiddenWebsiteEvents: normalizeHiddenMap(parsed.hiddenWebsiteEvents),
      priorityEvents: normalizeHiddenMap(parsed.priorityEvents),
      presenterOverrides: normalizePresenterMap(parsed.presenterOverrides),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function writeAll(data) {
  const out = {
    ...data,
    publishedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(out, null, 2), 'utf8');
  return out;
}

function getConfig() {
  const data = read();
  return {
    qrUrl: data.qrUrl,
    qrLabel: data.qrLabel,
    tickerText: data.tickerText,
    titles: data.titles,
    locations: data.locations,
    categories: data.categories,
    presenters: data.presenters,
    closingTime: data.closingTime,
    publishedAt: data.publishedAt,
  };
}

function saveConfig(patch) {
  const data = read();
  if (typeof patch.qrUrl === 'string') data.qrUrl = patch.qrUrl.trim();
  if (typeof patch.qrLabel === 'string') data.qrLabel = patch.qrLabel.trim();
  if (typeof patch.tickerText === 'string') data.tickerText = patch.tickerText;
  if (typeof patch.closingTime === 'string') data.closingTime = patch.closingTime.trim();
  if ('titles' in patch) {
    const norm = normalizeList(patch.titles);
    if (norm !== null) data.titles = norm;
  }
  if ('locations' in patch) {
    const norm = normalizeList(patch.locations);
    if (norm !== null) data.locations = norm;
  }
  if ('categories' in patch) {
    const norm = normalizeList(patch.categories);
    if (norm !== null) data.categories = norm;
  }
  if ('presenters' in patch) {
    const norm = normalizeList(patch.presenters);
    if (norm !== null) data.presenters = norm;
  }
  return writeAll(data);
}

function listManual() {
  return read().manualEvents;
}

function validateManual(input) {
  const errors = [];
  const date = String(input.date || '').trim();
  const startTime = String(input.startTime || '').trim();
  const endTime = String(input.endTime || '').trim();
  const title = String(input.title || '').trim();
  const location = String(input.location || '').trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) errors.push('date must be YYYY-MM-DD');
  if (!/^\d{2}:\d{2}$/.test(startTime)) errors.push('startTime must be HH:MM (24-hour)');
  if (!/^\d{2}:\d{2}$/.test(endTime)) errors.push('endTime must be HH:MM (24-hour)');
  else if (endTime <= startTime) errors.push('endTime must be after startTime');
  if (!title) errors.push('title is required');
  if (!location) errors.push('location is required');
  return errors;
}

function normalizeManual(input, id) {
  return {
    id,
    source: 'manual',
    date: String(input.date).trim(),
    startTime: String(input.startTime).trim(),
    endTime: String(input.endTime).trim(),
    title: String(input.title).trim(),
    location: String(input.location).trim(),
    category: String(input.category || 'Live Programs').trim(),
    description: String(input.description || '').trim(),
    presenter: String(input.presenter || '').trim(),
  };
}

function addManual(input) {
  const errors = validateManual(input);
  if (errors.length) return { ok: false, errors };
  const data = read();
  const id = `manual-${crypto.randomUUID()}`;
  const evt = normalizeManual(input, id);
  data.manualEvents.push(evt);
  writeAll(data);
  return { ok: true, event: evt };
}

function updateManual(id, patch) {
  const data = read();
  const idx = data.manualEvents.findIndex(e => e.id === id);
  if (idx === -1) return { ok: false, errors: ['not found'] };
  const merged = { ...data.manualEvents[idx], ...patch, id };
  const errors = validateManual(merged);
  if (errors.length) return { ok: false, errors };
  data.manualEvents[idx] = normalizeManual(merged, id);
  writeAll(data);
  return { ok: true, event: data.manualEvents[idx] };
}

function removeManual(id) {
  return removeAndKeep('manualEvents', id);
}

function manualForDate(iso) {
  return read().manualEvents
    .filter(e => e.date === iso)
    .map(({ date, ...rest }) => rest);
}

function sanitizeImageExt(ext) {
  const cleaned = String(ext || '').trim().toLowerCase().replace(/^\./, '');
  return ALLOWED_IMAGE_EXTS.has(cleaned) ? cleaned : null;
}

function writeSpecialImage(id, buffer, ext) {
  const safeExt = sanitizeImageExt(ext);
  if (!safeExt) return null;
  fs.mkdirSync(SPECIAL_IMAGES_DIR, { recursive: true });
  const filename = `${id}.${safeExt}`;
  fs.writeFileSync(path.join(SPECIAL_IMAGES_DIR, filename), buffer);
  return filename;
}

function deleteSpecialImage(filename) {
  if (!filename) return;
  const safeName = path.basename(String(filename));
  const fullPath = path.join(SPECIAL_IMAGES_DIR, safeName);
  try { fs.unlinkSync(fullPath); } catch { /* file may already be gone */ }
}

// ---------- Undo for deleted events ----------
// Deleted events are held here so the admin can undo. In memory on purpose: a restart forgets
// them. A special event's image is renamed rather than removed, so it can come back too.
const TRASH_LIMIT = 30;
const trash = new Map();   // event id -> { list, item }
const orders = {};         // list -> every id in order, deleted ones included
const asDeleted = filename => `${filename}.deleted`;

function renameSpecialImage(from, to) {
  const full = name => path.join(SPECIAL_IMAGES_DIR, path.basename(String(name)));
  try { fs.renameSync(full(from), full(to)); } catch { /* file may already be gone */ }
}

// Images left from deletes before the last restart can't be restored any more.
try {
  fs.readdirSync(SPECIAL_IMAGES_DIR).filter(name => name.endsWith('.deleted')).forEach(deleteSpecialImage);
} catch { /* no image folder yet */ }

// The live order with deleted events slotted back in, so undos land right in any sequence.
function fullOrder(list, liveIds) {
  const order = [...liveIds];
  const previous = orders[list] || [];
  for (let i = previous.length - 1; i >= 0; i -= 1) {
    if (order.includes(previous[i]) || !trash.has(previous[i])) continue;
    const next = previous.slice(i + 1).find(id => order.includes(id));
    order.splice(next === undefined ? order.length : order.indexOf(next), 0, previous[i]);
  }
  return order;
}

function removeAndKeep(list, id) {
  const data = read();
  const index = data[list].findIndex(e => e.id === id);
  if (index === -1) return { ok: false };
  orders[list] = fullOrder(list, data[list].map(e => e.id));
  const [item] = data[list].splice(index, 1);
  writeAll(data);
  trash.set(id, { list, item });
  if (item.imageFilename) renameSpecialImage(item.imageFilename, asDeleted(item.imageFilename));
  while (trash.size > TRASH_LIMIT) {
    const [oldestId, oldest] = trash.entries().next().value;
    trash.delete(oldestId);
    if (oldest.item.imageFilename) deleteSpecialImage(asDeleted(oldest.item.imageFilename));
  }
  return { ok: true };
}

function restoreDeleted(id) {
  const entry = trash.get(id);
  if (!entry) return { ok: false, gone: true };
  const { list, item } = entry;
  const data = read();
  if (list === 'eveningEvents' && data.eveningEvents.some(e => e.date === item.date)) {
    return { ok: false, error: 'Another evening event is on that date now. Move or delete it first.' };
  }
  if (item.imageFilename) renameSpecialImage(asDeleted(item.imageFilename), item.imageFilename);
  orders[list] = fullOrder(list, data[list].map(e => e.id));
  const following = orders[list].slice(orders[list].indexOf(id) + 1);
  const at = data[list].findIndex(e => following.includes(e.id));
  data[list].splice(at === -1 ? data[list].length : at, 0, item);
  writeAll(data);
  trash.delete(id);
  return { ok: true, event: item };
}

function specialBool(v) {
  if (typeof v === 'boolean') return v;
  const s = String(v == null ? '' : v).trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'on' || s === 'yes';
}

function normalizeSpecial(input, id, existing) {
  const fitRaw = String(input.fit || '').trim().toLowerCase();
  return {
    id,
    title: String(input.title || '').trim(),
    subtitle: String(input.subtitle || '').trim(),
    dateLabel: String(input.dateLabel || '').trim(),
    location: String(input.location || '').trim(),
    url: String(input.url || '').trim(),
    fit: fitRaw === 'contain' ? 'contain' : 'cover',
    transparent: specialBool(input.transparent),
    hidden: specialBool(input.hidden),
    imageFilename: existing && existing.imageFilename ? existing.imageFilename : '',
    createdAt: existing && existing.createdAt ? existing.createdAt : new Date().toISOString(),
  };
}

function listSpecial() {
  return read().specialEvents;
}

function addSpecial(input, imageBuffer, imageExt) {
  const title = String(input.title || '').trim();
  if (!title) return { ok: false, errors: ['title is required'] };
  const data = read();
  const id = `special-${crypto.randomUUID()}`;
  let imageFilename = '';
  if (imageBuffer && imageBuffer.length) {
    imageFilename = writeSpecialImage(id, imageBuffer, imageExt) || '';
  }
  const evt = normalizeSpecial(input, id, { imageFilename, createdAt: null });
  data.specialEvents.push(evt);
  writeAll(data);
  return { ok: true, event: evt };
}

function updateSpecial(id, patch, imageBuffer, imageExt, removeImage) {
  const data = read();
  const idx = data.specialEvents.findIndex(e => e.id === id);
  if (idx === -1) return { ok: false, errors: ['not found'] };
  const current = data.specialEvents[idx];
  const merged = { ...current, ...patch };
  const title = String(merged.title || '').trim();
  if (!title) return { ok: false, errors: ['title is required'] };

  let nextImageFilename = current.imageFilename || '';
  if (imageBuffer && imageBuffer.length) {
    if (current.imageFilename) deleteSpecialImage(current.imageFilename);
    nextImageFilename = writeSpecialImage(id, imageBuffer, imageExt) || '';
  } else if (removeImage && current.imageFilename) {
    deleteSpecialImage(current.imageFilename);
    nextImageFilename = '';
  }

  data.specialEvents[idx] = normalizeSpecial(merged, id, {
    imageFilename: nextImageFilename,
    createdAt: current.createdAt,
  });
  writeAll(data);
  return { ok: true, event: data.specialEvents[idx] };
}

function removeSpecial(id) {
  return removeAndKeep('specialEvents', id);
}

function duplicateSpecial(id) {
  const data = read();
  const idx = data.specialEvents.findIndex(e => e.id === id);
  if (idx === -1) return { ok: false, errors: ['not found'] };
  const source = data.specialEvents[idx];
  const newId = `special-${crypto.randomUUID()}`;
  let newImageFilename = '';
  if (source.imageFilename) {
    const srcPath = path.join(SPECIAL_IMAGES_DIR, path.basename(source.imageFilename));
    try {
      const buffer = fs.readFileSync(srcPath);
      const extMatch = source.imageFilename.match(/\.([a-zA-Z0-9]+)$/);
      const ext = extMatch ? extMatch[1] : '';
      newImageFilename = writeSpecialImage(newId, buffer, ext) || '';
    } catch {
      newImageFilename = '';
    }
  }
  const newEvent = {
    ...source,
    id: newId,
    imageFilename: newImageFilename,
    createdAt: new Date().toISOString(),
  };
  data.specialEvents.splice(idx + 1, 0, newEvent);
  writeAll(data);
  return { ok: true, event: newEvent };
}

function reorderSpecial(ids) {
  if (!Array.isArray(ids)) return { ok: false, errors: ['ids array required'] };
  const data = read();
  const byId = new Map(data.specialEvents.map(e => [e.id, e]));
  const seen = new Set();
  const next = [];
  for (const id of ids) {
    if (typeof id !== 'string') continue;
    if (seen.has(id)) continue;
    const ev = byId.get(id);
    if (!ev) continue;
    seen.add(id);
    next.push(ev);
  }
  for (const ev of data.specialEvents) {
    if (!seen.has(ev.id)) next.push(ev);
  }
  data.specialEvents = next;
  writeAll(data);
  return { ok: true, events: next };
}

function getHiddenSignatures(dateISO) {
  const data = read();
  const list = data.hiddenWebsiteEvents[dateISO] || [];
  return new Set(list);
}

// Add/remove a signature in one of the per-date signature maps (only that date is kept,
// which also prunes old days).
function toggleSignature(field, dateISO, signature, on) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return { ok: false, errors: ['date must be YYYY-MM-DD'] };
  }
  if (typeof signature !== 'string' || !signature) {
    return { ok: false, errors: ['signature required'] };
  }
  const data = read();
  const pruned = {};
  if (Array.isArray(data[field][dateISO])) {
    pruned[dateISO] = data[field][dateISO].slice();
  }
  const current = new Set(pruned[dateISO] || []);
  if (on) current.add(signature);
  else current.delete(signature);
  if (current.size) pruned[dateISO] = Array.from(current);
  else delete pruned[dateISO];
  data[field] = pruned;
  writeAll(data);
  return { ok: true };
}

function setHidden(dateISO, signature, hidden) {
  return toggleSignature('hiddenWebsiteEvents', dateISO, signature, hidden);
}

// Priority programs get the big "Now Showing" cards ahead of others running at the same time.
// Keyed by title so every showing of a repeating program (e.g. Zap) that day is covered.
function priorityKey(title) {
  return String(title == null ? '' : title).trim().toLowerCase();
}

function getPrioritySignatures(dateISO) {
  const data = read();
  return new Set(data.priorityEvents[dateISO] || []);
}

function setPriority(dateISO, title, priority) {
  const key = priorityKey(title);
  if (!key) return { ok: false, errors: ['title required'] };
  return toggleSignature('priorityEvents', dateISO, key, priority);
}

function getPresenterOverrides(dateISO) {
  const data = read();
  return data.presenterOverrides[dateISO] || {};
}

function setPresenter(dateISO, signature, presenter) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) {
    return { ok: false, errors: ['date must be YYYY-MM-DD'] };
  }
  if (typeof signature !== 'string' || !signature) {
    return { ok: false, errors: ['signature required'] };
  }
  const name = String(presenter == null ? '' : presenter).trim();
  const data = read();
  const pruned = {};
  if (data.presenterOverrides[dateISO]) {
    pruned[dateISO] = { ...data.presenterOverrides[dateISO] };
  }
  const current = pruned[dateISO] || {};
  if (name) current[signature] = name;
  else delete current[signature];
  if (Object.keys(current).length) pruned[dateISO] = current;
  else delete pruned[dateISO];
  data.presenterOverrides = pruned;
  writeAll(data);
  return { ok: true };
}

// ---------- Evening events ----------
// A one-night program list that takes over the public sign between switchAt and endsAt.
// (Not related to "specialEvents", which are the promo cards in the side rail.)

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function str(v) {
  return String(v == null ? '' : v).trim();
}

function normalizeProgram(input) {
  const p = input || {};
  return {
    id: str(p.id) || `program-${crypto.randomUUID()}`,
    startTime: str(p.startTime),
    endTime: str(p.endTime),
    title: str(p.title),
    location: str(p.location),
    category: str(p.category) || 'Special Events',
    description: str(p.description),
    presenter: str(p.presenter),
  };
}

function normalizeEvening(input, id, createdAt) {
  const programs = Array.isArray(input.programs) ? input.programs.map(normalizeProgram) : [];
  programs.sort((a, b) => a.startTime.localeCompare(b.startTime));
  return {
    id,
    name: str(input.name),
    date: str(input.date),
    switchAt: str(input.switchAt),
    endsAt: str(input.endsAt),
    programs,
    createdAt: createdAt || new Date().toISOString(),
  };
}

function validateEvening(evt, others) {
  const errors = [];
  if (!evt.name) errors.push('event name is required');
  if (!DATE_RE.test(evt.date)) errors.push('date is required');
  if (!TIME_RE.test(evt.switchAt)) errors.push('"signage switches at" time is required');
  if (!TIME_RE.test(evt.endsAt)) errors.push('"event ends" time is required');
  if (TIME_RE.test(evt.switchAt) && TIME_RE.test(evt.endsAt) && evt.endsAt <= evt.switchAt) {
    errors.push('event must end after the signage switches (events past midnight are not supported)');
  }
  const clash = others.find(o => o.date === evt.date);
  if (clash) errors.push(`"${clash.name}" is already scheduled on ${evt.date} (one evening event per day)`);
  evt.programs.forEach((p, i) => {
    const n = `program ${i + 1}`;
    if (!TIME_RE.test(p.startTime) || !TIME_RE.test(p.endTime)) errors.push(`${n}: start and end times are required`);
    else if (p.endTime <= p.startTime) errors.push(`${n}: end time must be after start time`);
    if (!p.title) errors.push(`${n}: title is required`);
    if (!p.location) errors.push(`${n}: location is required`);
  });
  return errors;
}

function listEvening() {
  return read().eveningEvents;
}

function getEvening(id) {
  return read().eveningEvents.find(e => e.id === id) || null;
}

function eveningForDate(iso) {
  return read().eveningEvents.find(e => e.date === iso) || null;
}

function addEvening(input) {
  const data = read();
  const evt = normalizeEvening(input, `evening-${crypto.randomUUID()}`);
  const errors = validateEvening(evt, data.eveningEvents);
  if (errors.length) return { ok: false, errors };
  data.eveningEvents = [...data.eveningEvents, evt];
  writeAll(data);
  return { ok: true, event: evt };
}

function updateEvening(id, patch) {
  const data = read();
  const current = data.eveningEvents.find(e => e.id === id);
  if (!current) return { ok: false, errors: ['not found'] };
  const evt = normalizeEvening({ ...current, ...patch }, id, current.createdAt);
  const errors = validateEvening(evt, data.eveningEvents.filter(e => e.id !== id));
  if (errors.length) return { ok: false, errors };
  data.eveningEvents = data.eveningEvents.map(e => (e.id === id ? evt : e));
  writeAll(data);
  return { ok: true, event: evt };
}

function removeEvening(id) {
  return removeAndKeep('eveningEvents', id);
}

function copyEvening(id, date) {
  const source = getEvening(id);
  if (!source) return { ok: false, errors: ['not found'] };
  return addEvening({
    ...source,
    date,
    programs: source.programs.map(p => ({ ...p, id: '' })),
  });
}

module.exports = {
  read,
  listEvening,
  getEvening,
  eveningForDate,
  addEvening,
  updateEvening,
  removeEvening,
  restoreDeleted,
  copyEvening,
  getConfig,
  saveConfig,
  listManual,
  addManual,
  updateManual,
  removeManual,
  manualForDate,
  signatureFor,
  getHiddenSignatures,
  setHidden,
  getPrioritySignatures,
  priorityKey,
  setPriority,
  getPresenterOverrides,
  setPresenter,
  listSpecial,
  addSpecial,
  updateSpecial,
  removeSpecial,
  duplicateSpecial,
  reorderSpecial,
};
