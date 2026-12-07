// Reads a group-schedule start time. Shared by the server (require) and the admin page (<script>),
// so both agree on what counts as a time.
// Returns { time: '2:00 PM', iso: '14:00' }, or { problem: '...' } when it can't be read.
function readScheduleTime(text) {
  const raw = String(text || '').trim().toLowerCase().replace(/\./g, '');
  if (!raw) return { problem: 'Enter a time' };

  const unreadable = { problem: 'Not a time. Try 10:30 AM' };
  const match = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?$/);
  if (!match) return unreadable;

  let hours = Number(match[1]);
  const minutes = Number(match[2] || 0);
  const period = match[3];
  if (minutes > 59) return unreadable;

  if (period) {
    if (hours < 1 || hours > 12) return unreadable;
    hours = (hours % 12) + (period.startsWith('p') ? 12 : 0);
  } else {
    if (match[2] === undefined || hours > 23) return unreadable;
    if (hours >= 1 && hours <= 12) return { problem: 'Add AM or PM' };   // could be either
  }

  const mm = String(minutes).padStart(2, '0');
  return {
    time: `${hours % 12 || 12}:${mm} ${hours >= 12 ? 'PM' : 'AM'}`,
    iso: `${String(hours).padStart(2, '0')}:${mm}`,
  };
}

// A row with a start time and nothing else would put an empty entry on the signs.
function hasOnlyTime(row) {
  const filled = key => String(row[key] || '').trim() !== '';
  return filled('startTime') && !['programName', 'groupName', 'location'].some(filled);
}

if (typeof module !== 'undefined') module.exports = { readScheduleTime, hasOnlyTime };
