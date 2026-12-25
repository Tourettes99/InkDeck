const MONTH_NAMES = [
  'Januar', 'Februar', 'Marts', 'April', 'Maj', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'December',
];
// High-contrast, clearly distinguishable playlist colors
const PALETTE = [
  '#334155', // slate
  '#15803d', // emerald
  '#2563eb', // blue
  '#d97706', // amber
  '#9333ea', // purple
  '#0f766e', // teal
  '#be123c', // crimson
  '#4f46e5', // indigo
  '#0891b2', // cyan
  '#65a30d', // lime
];

const $ = (id) => document.getElementById(id);
let calData = null;
let colorMap = new Map();
let selectedDate = '';
let filterPlaylistId = 'all';
let matchMode = 'any'; // 'any' | 'dominant'
let filterMonth = 'all';

function fmtMin(m) {
  if (m >= 1440) return '24:00';
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function dayMinutesFor(day, plId) {
  return (day.blocks || [])
    .filter((b) => b.playlistId === plId)
    .reduce((sum, b) => sum + (b.endMin - b.startMin), 0);
}

function doesDayMatch(day) {
  if (filterPlaylistId === 'all') return true;
  if (filterPlaylistId === 'booked') return Boolean(day.hasBooking);
  if (matchMode === 'dominant') return day.dominantPlaylistId === filterPlaylistId;
  return (day.blocks || []).some((b) => b.playlistId === filterPlaylistId);
}

function showDayDetail(dateKey) {
  if (!calData) return;
  const day = calData.days.find((d) => d.date === dateKey);
  if (!day) return;
  selectedDate = dateKey;
  document.querySelectorAll('.cal-day.selected').forEach((el) => el.classList.remove('selected'));
  const btn = document.querySelector(`.cal-day[data-date="${dateKey}"]`);
  if (btn) btn.classList.add('selected');

  const card = $('dayDetailCard');
  card.hidden = false;
  const [y, m, d] = dateKey.split('-').map(Number);
  $('dayDetailTitle').textContent = new Date(y, m - 1, d).toLocaleDateString('da-DK', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
  $('dayDetailBlocks').innerHTML = day.blocks.map((b) => {
    const dim = filterPlaylistId !== 'all' && filterPlaylistId !== 'booked' && b.playlistId !== filterPlaylistId;
    return `
      <div class="cal-block-row${dim ? ' cal-block-dim' : ''}" style="border-left:5px solid ${colorMap.get(b.playlistId) || '#444'}">
        <div>
          <strong>${b.playlistName}</strong>
          <span class="mini-tag" style="margin-left:8px">${b.bookingId ? 'Booket' : 'Fallback'}</span>
        </div>
        <span class="mono">${fmtMin(b.startMin)} – ${fmtMin(b.endMin)}</span>
      </div>
    `;
  }).join('');
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function renderFilters() {
  if (!calData) return;
  const pills = $('calFilterPills');
  const bookedActive = filterPlaylistId === 'booked' ? ' active' : '';
  const allActive = filterPlaylistId === 'all' ? ' active' : '';
  pills.innerHTML =
    `<button type="button" class="pill-btn${allActive}" data-pl="all">Alle playlister</button>` +
    calData.playlists.map((pl) => {
      const act = filterPlaylistId === pl.id ? ' active' : '';
      return `<button type="button" class="pill-btn${act}" data-pl="${pl.id}">
        <i class="cal-swatch" style="background:${colorMap.get(pl.id)};margin-right:6px;vertical-align:middle"></i>${pl.name}
      </button>`;
    }).join('') +
    `<button type="button" class="pill-btn${bookedActive}" data-pl="booked">Kun bookede</button>`;

  const mSel = $('selCalMonth');
  mSel.innerHTML =
    `<option value="all"${filterMonth === 'all' ? ' selected' : ''}>Hele året (12 mdr.)</option>` +
    MONTH_NAMES.map((nm, i) => `<option value="${i + 1}"${String(filterMonth) === String(i + 1) ? ' selected' : ''}>${nm}</option>`).join('');
}

function renderCalendarGrid() {
  if (!calData) return;
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  const monthsToShow = filterMonth === 'all'
    ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
    : [Number(filterMonth)];

  const grid = $('calYearGrid');
  grid.classList.toggle('single-month', monthsToShow.length === 1);
  grid.innerHTML = '';

  let matchedTotal = 0;
  let visibleTotal = 0;

  for (const m of monthsToShow) {
    const mDays = calData.days.filter((x) => x.month === m);
    const firstMon0 = (mDays[0].weekday + 6) % 7;
    const card = document.createElement('div');
    card.className = 'cal-month-card';
    let cells = '';
    for (let i = 0; i < firstMon0; i++) cells += `<span class="cal-day pad"></span>`;
    let monthMatches = 0;

    for (const day of mDays) {
      visibleTotal++;
      const matched = doesDayMatch(day);
      if (matched) {
        matchedTotal++;
        monthMatches++;
      }

      const isSinglePl = filterPlaylistId !== 'all' && filterPlaylistId !== 'booked';
      const bg = matched
        ? (isSinglePl ? colorMap.get(filterPlaylistId) : (colorMap.get(day.dominantPlaylistId) || '#555'))
        : '';
      const cls = `cal-day${day.date === todayKey ? ' today' : ''}${day.date === selectedDate ? ' selected' : ''}${matched ? '' : ' dimmed'}`;
      const extraMins = isSinglePl && matched ? dayMinutesFor(day, filterPlaylistId) : 0;
      const hrsNote = extraMins > 0 ? ` (${(extraMins / 60).toFixed(1)}t)` : '';
      const titleText = `${day.date} · ${isSinglePl && matched ? `${calData.playlists.find((p) => p.id === filterPlaylistId)?.name}${hrsNote}` : day.dominantPlaylistName}`;
      cells += `<button type="button" class="${cls}"${bg ? ` style="background:${bg}"` : ''} data-date="${day.date}" title="${titleText}">${day.day}</button>`;
    }

    card.innerHTML = `
      <div class="cal-month-head">
        <h3>${MONTH_NAMES[m - 1]}</h3>
        <span class="mono muted-sm">${filterPlaylistId === 'all' ? '' : `${monthMatches}/${mDays.length}`}</span>
      </div>
      <div class="cal-weekdays"><span>Ma</span><span>Ti</span><span>On</span><span>To</span><span>Fr</span><span>Lø</span><span>Sø</span></div>
      <div class="cal-days">${cells}</div>
    `;
    grid.appendChild(card);
  }

  $('calMatchSummary').textContent = filterPlaylistId === 'all'
    ? `${visibleTotal} dage vist`
    : `${matchedTotal} / ${visibleTotal} dage matcher filteret`;
}

async function loadCalendar(year) {
  const res = await fetch(`/api/calendar?year=${year}`);
  const d = await res.json();
  if (!d.ok) return;
  calData = d;
  colorMap = new Map();
  d.playlists.forEach((pl, i) => colorMap.set(pl.id, PALETTE[i % PALETTE.length]));

  $('calTitle').textContent = `Årskalender & planlægger · ${d.year}`;
  const bookedDays = d.days.filter((x) => x.hasBooking).length;
  $('calMeta').textContent = `${bookedDays}/${d.days.length} dage har bookinger`;

  const chip = $('calSchedState');
  chip.className = d.scheduleEnabled ? 'status-chip ok' : 'status-chip warn';
  chip.textContent = d.scheduleEnabled ? 'Planlægning aktiv' : 'Planlægning slået fra';

  $('calLegend').innerHTML = d.playlists.map((pl) => {
    const active = filterPlaylistId === pl.id ? ' active-legend' : '';
    return `
      <button type="button" class="cal-legend-item cal-legend-btn${active}" data-pl="${pl.id}">
        <i class="cal-swatch" style="background:${colorMap.get(pl.id)}"></i>
        ${pl.name}${pl.isFallback ? ' (fallback)' : ''}
      </button>
    `;
  }).join('');

  renderFilters();
  renderCalendarGrid();
}

const curYear = new Date().getFullYear();
$('selCalYear').innerHTML = [curYear - 1, curYear, curYear + 1, curYear + 2]
  .map((y) => `<option value="${y}"${y === curYear ? ' selected' : ''}>${y}</option>`)
  .join('');

$('selCalYear').addEventListener('change', (e) => {
  selectedDate = '';
  $('dayDetailCard').hidden = true;
  loadCalendar(Number(e.target.value));
});
$('selCalMatchMode').addEventListener('change', (e) => {
  matchMode = e.target.value;
  renderCalendarGrid();
  if (selectedDate) showDayDetail(selectedDate);
});
$('selCalMonth').addEventListener('change', (e) => {
  filterMonth = e.target.value;
  renderCalendarGrid();
});
$('btnCloseDay').addEventListener('click', () => { $('dayDetailCard').hidden = true; });

document.addEventListener('click', (e) => {
  const plBtn = e.target.closest('[data-pl]');
  if (plBtn) {
    const target = plBtn.dataset.pl;
    filterPlaylistId = (filterPlaylistId === target && target !== 'all') ? 'all' : target;
    renderFilters();
    renderCalendarGrid();
    document.querySelectorAll('.cal-legend-btn').forEach((el) => {
      el.classList.toggle('active-legend', el.dataset.pl === filterPlaylistId);
    });
    if (selectedDate) showDayDetail(selectedDate);
    return;
  }
  const b = e.target.closest('.cal-day[data-date]');
  if (b) showDayDetail(b.dataset.date);
});

loadCalendar(curYear);
