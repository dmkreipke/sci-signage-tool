const { parse } = require('csv-parse/sync');

const COLUMN_MAP = {
  'QUERYRECID': 'id',
  'Itineraries\\Items\\Start time': 'startTime',
  'Itineraries\\Items\\Name': 'programName',
  'Name': 'groupName',
  'Itineraries\\Items\\Program\\Locations\\Name': 'location',
};

const KNOWN_LOCATIONS = ['Star Theater Planetarium', 'SCI Live Theater', 'Full Facility', 'Innovation Hallway'];

// Suggested (not enforced): longer names wrap past two lines on the group schedules display.
// Keep in step with GROUP_NAME_LIMIT in public/admin/admin.js.
const GROUP_NAME_LIMIT = 32;

function parseTimeToISO(timeStr) {
  if (!timeStr) return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if (!match) return null;
  let [, hours, minutes, period] = match;
  hours = parseInt(hours, 10);
  minutes = parseInt(minutes, 10);
  if (period.toUpperCase() === 'AM') {
    if (hours === 12) hours = 0;
  } else {
    if (hours !== 12) hours += 12;
  }
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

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
    throw new Error(`CSV parse error: ${err.message}`);
  }

  if (records.length === 0) throw new Error('CSV file is empty');

  const headers = Object.keys(records[0]);
  const headerMap = normalizeHeaders(headers);

  const missingFields = Object.values(COLUMN_MAP).filter(
    field => !Object.values(headerMap).includes(field)
  );
  if (missingFields.length > 0) {
    throw new Error(`Missing required columns: ${missingFields.join(', ')}`);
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

    const startTimeISO = parseTimeToISO(row.startTime);
    if (!startTimeISO) {
      warnings.push({ rowIndex: i, id: row.id, issue: `Invalid time format: "${row.startTime}"` });
    }
    row.startTimeISO = startTimeISO || '';

    if (!row.location) {
      warnings.push({ rowIndex: i, id: row.id, issue: 'Missing location' });
    } else if (!KNOWN_LOCATIONS.includes(row.location)) {
      warnings.push({ rowIndex: i, id: row.id, issue: `Unknown location: "${row.location}"` });
    }

    if (row.groupName.length > GROUP_NAME_LIMIT && !longNames.has(row.groupName)) {
      longNames.add(row.groupName);
      const over = row.groupName.length - GROUP_NAME_LIMIT;
      warnings.push({ rowIndex: rows.length, id: row.id, issue: `Group name "${row.groupName}" is ${over} character${over > 1 ? 's' : ''} over the suggested ${GROUP_NAME_LIMIT}` });
    }

    rows.push(row);
  }

  return { rows, warnings };
}

module.exports = { parseCSV, parseTimeToISO };
