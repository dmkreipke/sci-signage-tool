const { parse } = require('csv-parse/sync');
const { readScheduleTime } = require('../public/admin/schedule-time');

const COLUMN_MAP = {
  'QUERYRECID': 'id',
  'Itineraries\\Items\\Start time': 'startTime',
  'Itineraries\\Items\\Name': 'programName',
  'Name': 'groupName',
  'Itineraries\\Items\\Program\\Locations\\Name': 'location',
};

const FIELD_LABELS = {
  id: 'record ID',
  startTime: 'start time',
  programName: 'program name',
  groupName: 'group name',
  location: 'location',
};

const KNOWN_LOCATIONS = ['Star Theater Planetarium', 'SCI Live Theater', 'Full Facility', 'Innovation Hallway'];

// Suggested (not enforced): longer names wrap past two lines on the group schedules display.
// Keep in step with GROUP_NAME_LIMIT in public/admin/admin.js.
const GROUP_NAME_LIMIT = 32;

function scrubGroupName(name) {
  if (!name) return '';
  return name.replace(/\s*-.*$/, '').trim();
}

function normalizeHeaders(headers) {
  const map = {};
  for (const header of headers) {
    const normalized = header.replace(/\//g, '\\');
    for (const [key, field] of Object.entries(COLUMN_MAP)) {
      if (normalized.toLowerCase() === key.toLowerCase()) {
        map[header] = field;
        break;
      }
    }
  }
  return map;
}

function parseCSV(buffer) {
  const content = buffer.toString('utf8').replace(/^\uFEFF/, '');
  let records;
  try {
    records = parse(content, { columns: true, skip_empty_lines: true, trim: true });
  } catch (err) {
    const where = err.lines ? ` around line ${err.lines}` : '';
    throw new Error(`This file is damaged${where}, so it couldn't be read. Export it from Altru again and upload the new file.`);
  }

  if (records.length === 0) {
    throw new Error('This file has no schedule rows. Check the Altru export covers the day you want, then export it again.');
  }

  const headers = Object.keys(records[0]);
  const headerMap = normalizeHeaders(headers);

  // Name the columns as Altru heads them, which is what staff can find and fix.
  const missing = Object.entries(COLUMN_MAP)
    .filter(([, field]) => !Object.values(headerMap).includes(field))
    .map(([column, field]) => `"${column}" (${FIELD_LABELS[field]})`);
  if (missing.length > 0) {
    const columns = missing.length === 1 ? 'a column' : `${missing.length} columns`;
    throw new Error(`This file is missing ${columns} the signs need: ${missing.join(', ')}. Add ${missing.length === 1 ? 'it' : 'them'} to the Altru export, then upload the new file.`);
  }

  const rows = [];
  const warnings = [];
  const longNames = new Set();   // warn once per group, not once per row

  for (let i = 0; i < records.length; i++) {
    const raw = records[i];
    const row = {};
    for (const [rawKey, fieldName] of Object.entries(headerMap)) {
      row[fieldName] = raw[rawKey] || '';
    }

    if (!row.startTime && !row.programName && !row.groupName && !row.location) continue;

    row.groupName = scrubGroupName(row.groupName);

    // The admin page puts the row's time, program and group in front of each of these.
    const start = readScheduleTime(row.startTime);
    if (start.problem) {
      const issue = !row.startTime
        ? 'No start time. Type one in the Time column, like 10:30 AM.'
        : start.problem === 'Add AM or PM'
          ? `Start time "${row.startTime}" needs AM or PM. Fix it in the Time column.`
          : `Start time "${row.startTime}" can't be read. Fix it in the Time column, like 10:30 AM.`;
      warnings.push({ rowIndex: rows.length, id: row.id, field: 'startTime', issue });
    } else {
      row.startTime = start.time;
    }
    row.startTimeISO = start.iso || '';

    if (!row.location) {
      warnings.push({ rowIndex: rows.length, id: row.id, field: 'location', issue: 'No location. Add one in the Location column.' });
    } else if (!KNOWN_LOCATIONS.includes(row.location)) {
      warnings.push({ rowIndex: rows.length, id: row.id, field: 'location', usual: KNOWN_LOCATIONS, issue: `"${row.location}" isn't one of the usual locations. Check the spelling.` });
    }

    if (row.groupName.length > GROUP_NAME_LIMIT && !longNames.has(row.groupName)) {
      longNames.add(row.groupName);
      const over = row.groupName.length - GROUP_NAME_LIMIT;
      warnings.push({ rowIndex: rows.length, id: row.id, issue: `Group name is ${over} character${over > 1 ? 's' : ''} over the suggested ${GROUP_NAME_LIMIT}. Shorten it if you can.` });
    }

    rows.push(row);
  }

  return { rows, warnings };
}

module.exports = { parseCSV };
