const POLL_INTERVAL = 60 * 1000;
const PX_PER_SECOND = 100;        // scroll speed — increase to go faster
const PREVIEW_MODE = new URLSearchParams(location.search).has('preview');

let groups = [];
let lastGroupsJson = '';           // detect data changes so we don't re-render needlessly
let scrollX = 0;                   // current scroll offset in px
let halfWidth = 0;                 // width of one set of cards (loop boundary)
let rafId = null;
let lastTime = null;

// --- Clock ---
function updateClock() {
  const now = window.__nowDate();
  let h = now.getHours();
  const m = now.getMinutes();
  const period = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  document.getElementById('clock').textContent =
    `${h}:${String(m).padStart(2, '0')} ${period}`;
}
setInterval(updateClock, 1000);
updateClock();
window.addEventListener('timeoverridechange', updateClock);

// --- Preview banner ---
if (PREVIEW_MODE) {
  document.getElementById('preview-banner').hidden = false;
  document.getElementById('preview-banner').textContent = 'PREVIEW MODE — All groups shown';
}

// --- RAF scroll loop ---
function scrollTick(ts) {
  if (halfWidth <= 0) { rafId = requestAnimationFrame(scrollTick); return; }
  if (lastTime !== null) {
    const delta = (ts - lastTime) / 1000;   // seconds since last frame
    scrollX += PX_PER_SECOND * delta;
    if (scrollX >= halfWidth) scrollX -= halfWidth;   // seamless reset
    document.getElementById('card-track').style.transform = `translateX(-${scrollX}px)`;
  }
  lastTime = ts;
  rafId = requestAnimationFrame(scrollTick);
}

function startScroll() {
  if (rafId) cancelAnimationFrame(rafId);
  lastTime = null;
  rafId = requestAnimationFrame(scrollTick);
}

function stopScroll() {
  if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
}

// --- Fetch ---
async function fetchSchedule() {
  try {
    const res = await fetch('/api/schedule/group-schedules');
    if (!res.ok) return;
    const data = await res.json();
    const newJson = JSON.stringify(data.rows || []);
    if (newJson === lastGroupsJson) return;   // data unchanged — don't re-render
    lastGroupsJson = newJson;
    groups = data.rows || [];
    render();
  } catch (e) { /* keep current display on error */ }
}

// --- Render helpers ---
function esc(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function emptyCell() {
  return '<span class="empty-cell">&mdash;</span>';
}

function renderProgramItem(p) {
  return `
    <div class="program-item">
      <span class="program-time">${esc(p.time || '—')}</span>
      <span class="program-name">${esc(p.name)}</span>
      ${p.location ? `<span class="program-loc">${esc(p.location)}</span>` : ''}
    </div>
  `;
}

function renderLunchItem(l) {
  return `
    <div class="lunch-item">
      <span class="lunch-time">${esc(l.time || '—')}</span>
      ${l.location ? `<span class="lunch-loc">${esc(l.location)}</span>` : ''}
    </div>
  `;
}

function renderCard(g) {
  const arriveTag = g.arriveTime
    ? `<span class="card-arrive">${esc(g.arriveTime)} Arrival</span>`
    : '';
  const lunches = g.lunches && g.lunches.length
    ? `<div class="card-lunches">${g.lunches.map(renderLunchItem).join('')}</div>`
    : emptyCell();
  const programs = g.programs && g.programs.length
    ? `<div class="card-programs">${g.programs.map(renderProgramItem).join('')}</div>`
    : emptyCell();

  return `
    <div class="card">
      <div class="card-cell card-group-name">
        <span class="card-group-label">${esc(g.groupName || 'Group')}</span>
        ${arriveTag}
      </div>
      <div class="card-cell">${lunches}</div>
      <div class="card-cell">${programs}</div>
    </div>
  `;
}

// --- Auto-shrink ---
// A card with more programs than fit gets its program text scaled down (only that card),
// in small steps, until everything fits. Floor keeps text readable (~28px at 1920 wide).
const PROG_SCALE_MIN  = 0.66;
const PROG_SCALE_STEP = 0.04;

function fitPrograms(track) {
  track.querySelectorAll('.card').forEach(card => {
    const list = card.querySelector('.card-programs');
    card.style.removeProperty('--prog-scale');
    if (!list) return;
    const cell = list.parentElement;
    const cs = getComputedStyle(cell);
    const room = cell.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    let scale = 1;
    // list.scrollHeight is its full content height (it can be squeezed shorter by the flex cell)
    while (list.scrollHeight > room && scale > PROG_SCALE_MIN) {
      scale = Math.max(PROG_SCALE_MIN, scale - PROG_SCALE_STEP);
      card.style.setProperty('--prog-scale', scale.toFixed(2));
    }
  });
}

// A group name that would run past two lines is scaled down (only that card), so one long
// name doesn't make the whole group row taller. Extremely long names stop at the floor.
const NAME_SCALE_MIN  = 0.6;
const NAME_SCALE_STEP = 0.04;

function fitNames(track) {
  track.querySelectorAll('.card').forEach(card => {
    const label = card.querySelector('.card-group-label');
    card.style.removeProperty('--name-scale');
    let scale = 1;
    const lines = () => Math.round(label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight));
    while (lines() > 2 && scale > NAME_SCALE_MIN) {
      scale = Math.max(NAME_SCALE_MIN, scale - NAME_SCALE_STEP);
      card.style.setProperty('--name-scale', scale.toFixed(2));
    }
  });
}

// --- Render ---
function render() {
  const track = document.getElementById('card-track');
  const empty = document.getElementById('empty-state');

  stopScroll();

  if (!groups.length) {
    track.innerHTML = '';
    track.style.transform = '';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;

  const maxPrograms = Math.max(1, ...groups.map(g => g.programs ? g.programs.length : 0));
  const maxLunches  = Math.max(1, ...groups.map(g => g.lunches  ? g.lunches.length  : 0));
  const rootStyle = document.documentElement.style;
  const programsWant = Math.max(200, 48 + maxPrograms * 140);
  const lunchRowMin  = Math.max(100, 24 + Math.min(maxLunches, 3) * 90);

  const cardsHtml = groups.map(renderCard).join('');
  track.innerHTML = cardsHtml + cardsHtml;   // duplicate for seamless loop
  track.style.transform = `translateX(-${scrollX}px)`;

  // Header row: size it to the tallest group name. With the row set to max-content,
  // each header cell's height is exactly what its content needs.
  rootStyle.setProperty('--row-group', 'max-content');
  fitNames(track);   // before measuring, so the row is sized to the shrunken names
  const headerPx = Math.ceil(Math.max(160,
    ...Array.from(track.querySelectorAll('.card-group-name')).map(el => el.getBoundingClientRect().height)));
  rootStyle.setProperty('--row-group', `${headerPx}px`);

  // Lunch + programs rows: programs get room for the busiest group, but never more than
  // the card actually has left, so the rows can't add up to more than the card's height.
  const cardH = track.querySelector('.card').clientHeight;
  const programsRowMin = Math.max(0, Math.min(programsWant, cardH - headerPx - lunchRowMin));
  rootStyle.setProperty('--row-lunch',    `minmax(${lunchRowMin}px, 1fr)`);
  rootStyle.setProperty('--row-programs', `minmax(${programsRowMin}px, 2fr)`);

  fitPrograms(track);

  requestAnimationFrame(() => {
    const lane = document.getElementById('card-lane');
    halfWidth = track.scrollWidth / 2;
    if (halfWidth > lane.clientWidth) {
      // Clamp scrollX in case the new set is shorter than the old one
      if (scrollX >= halfWidth) scrollX = scrollX % halfWidth;
      startScroll();
    } else {
      // All cards fit without scrolling — show them once, no duplicates
      track.innerHTML = cardsHtml;
      fitNames(track);      // new card elements, so re-apply the per-card shrinks
      fitPrograms(track);
      halfWidth = 0;
      scrollX = 0;
    }
  });
}

// --- Re-layout when the screen size changes ---
// Card widths, font sizes and row heights all depend on the viewport, so a render done at one
// size is wrong at another (e.g. the window settles at its final size after the first load,
// or display scaling changes). Re-render once the size stops changing, and again once fonts load.
// Watch the card lane's actual laid-out size (more reliable than window 'resize', which can
// fire before the new size has been applied).
let resizeTimer = null;
let lastLaneSize = '';
function scheduleRelayout() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (groups.length) render(); }, 200);
}
if (window.ResizeObserver) {
  new ResizeObserver(entries => {
    const r = entries[0].contentRect;
    const size = `${Math.round(r.width)}x${Math.round(r.height)}`;
    if (size === lastLaneSize) return;
    lastLaneSize = size;
    scheduleRelayout();
  }).observe(document.getElementById('card-lane'));
} else {
  window.addEventListener('resize', scheduleRelayout);
}
if (document.fonts && document.fonts.ready) {
  document.fonts.ready.then(() => { if (groups.length) render(); });
}

// --- Remove CSS animation class — we drive scroll via JS now ---
document.getElementById('card-track').classList.remove('scrolling');

// --- Init ---
fetchSchedule();
setInterval(fetchSchedule, POLL_INTERVAL);
