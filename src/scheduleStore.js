const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '..', 'data', 'schedule.json');

function read() {
  try {
    const content = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(content);
  } catch {
    return { publishedAt: null, rows: [] };
  }
}

// `wiped` is the schedule a wipe removed. It stays until a schedule with rows is published.
function write(rows, publishedBy = 'admin', wiped = rows.length ? null : read().wiped) {
  const data = {
    publishedAt: new Date().toISOString(),
    publishedBy,
    rows,
    ...(wiped ? { wiped } : {}),
  };
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
  return data;
}

// `lists` are the dropdown lists as they were, so restoring brings those back too.
function clear(lists) {
  const current = read();
  // Wiping an already empty schedule keeps the copy from the wipe before it.
  const wiped = current.rows?.length
    ? { wipedAt: new Date().toISOString(), publishedBy: current.publishedBy, rows: current.rows, lists }
    : current.wiped;
  write([], 'admin', wiped);
}

// The wiped schedule, if it can still be restored.
function wipedSchedule() {
  const { rows, wiped } = read();
  return wiped && !rows?.length ? wiped : null;
}

function restore() {
  const wiped = wipedSchedule();
  if (wiped) write(wiped.rows, wiped.publishedBy);
  return wiped;
}

module.exports = { read, write, clear, wipedSchedule, restore };
