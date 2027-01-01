/* TeikerShift — рабочий календарь. Чистый JS, без сборки. */
'use strict';

const APP_VERSION = '1.3.1';
const APP_NAME = 'TeikerShift';
const REPO = 'Teikereu/TeikerJOB';
const LS_KEY = 'teikerjob_v1'; // ключ хранения не меняем, чтобы сохранить данные пользователей

/* ---------------- Статусы ---------------- */
const STATUSES = {
  work:     { label: 'Рабочий',     icon: '✓', color: 'var(--work)' },
  dayoff:   { label: 'Отгул',       icon: '−', color: 'var(--dayoff)' },
  vacation: { label: 'Отпуск',      icon: '☀', color: 'var(--vacation)' },
  sick:     { label: 'Больничный',  icon: '+', color: 'var(--sick)' },
  trip:     { label: 'Командировка', icon: '✈', color: 'var(--trip)' },
  '':       { label: 'Без отметки', icon: '·', color: 'var(--muted)' }
};

const HOUR_PRESETS = [4, 8, 12, 16, 24];

const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const MONTHS_GEN = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const MONTHS_SHORT = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];
const WD_SHORT = ['Вс','Пн','Вт','Ср','Чт','Пт','Сб'];
const WD_FULL = ['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'];

/* Официальные нерабочие праздничные дни РФ (ст. 112 ТК РФ): подсказка для коэффициента */
const RU_HOLIDAYS = [[1,1],[1,2],[1,3],[1,4],[1,5],[1,6],[1,7],[1,8],[2,23],[3,8],[5,1],[5,9],[6,12],[11,4]];
function isRuHoliday(date) {
  const m = date.getMonth() + 1, d = date.getDate();
  return RU_HOLIDAYS.some(([hm, hd]) => hm === m && hd === d);
}

/* ---------------- Хранилище ---------------- */
function defaultSettings() {
  return {
    theme: 'dark',
    workWeek: [1, 2, 3, 4, 5],
    firstDay: 1,
    rate: 0,
    hoursPerDay: 24,
    overtimeRate: 1.5,
    holidayRate: 2,
    currency: '₽',
    schedule: { mode: 'cycle', work: 1, rest: 3, anchor: todayKey() },
    dismissedVersion: null,
    lastUpdateCheck: null
  };
}

function defaultState() {
  return { settings: defaultSettings(), days: {} };
}

function loadState() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const st = defaultState();
    if (parsed && typeof parsed === 'object') {
      if (parsed.settings && typeof parsed.settings === 'object') Object.assign(st.settings, parsed.settings);
      if (parsed.days && typeof parsed.days === 'object') st.days = parsed.days;
    }
    if (!Array.isArray(st.settings.workWeek)) st.settings.workWeek = [1,2,3,4,5];
    if (!st.settings.schedule || typeof st.settings.schedule !== 'object') st.settings.schedule = { mode: 'week', work: 1, rest: 3, anchor: todayKey() };
    if (st.settings.schedule.mode !== 'cycle' && st.settings.schedule.mode !== 'week') st.settings.schedule.mode = 'week';
    if (!st.settings.schedule.anchor) st.settings.schedule.anchor = todayKey();
    if (!(Number(st.settings.holidayRate) >= 1)) st.settings.holidayRate = 2;
    return st;
  } catch (e) {
    return defaultState();
  }
}

let state = loadState();
let view = { y: new Date().getFullYear(), m: new Date().getMonth() };
let editingKey = null;
let draft = null;
let latestRelease = null;
let latestVersion = null;
let saveTimer = null;
let updatingNow = false;
let updaterPlugin;
let snowCtl = null;

function save() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(state));
  } catch (e) {
    toast('Не удалось сохранить данные');
  }
}

function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 250);
}

/* ---------------- Утилиты ---------------- */
function pad2(n) { return String(n).padStart(2, '0'); }
function keyOf(y, m, d) { return `${y}-${pad2(m + 1)}-${pad2(d)}`; }
function todayKey() { const t = new Date(); return keyOf(t.getFullYear(), t.getMonth(), t.getDate()); }

function parseKey(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function money(n) {
  const cur = state.settings.currency || '₽';
  const val = Math.round(Number(n) || 0);
  return val.toLocaleString('ru-RU') + ' ' + cur;
}

/* ---------------- Расчёт оплаты ----------------
   Авто-расчёт для рабочей смены:
   - часы ≤ нормы → пропорционально ставке (12 ч из 24 ч = 50% ставки);
   - часы > нормы → ставка + переработка × коэффициент;
   - праздничный день → результат × праздничный коэффициент.
   Ручное переопределение (rec.pay) — итоговая сумма за день, без коэффициентов. */
function autoDayPay(rec) {
  const s = state.settings;
  if (!rec || rec.status !== 'work') return 0;
  const norm = Number(s.hoursPerDay) || 8;
  const rate = Number(s.rate) || 0;
  const h = rec.hours != null ? Number(rec.hours) : norm;
  let base;
  if (h <= norm) base = rate * (h / norm);
  else base = rate + (h - norm) * (rate / norm) * (Number(s.overtimeRate) || 1.5);
  if (rec.holiday) base *= (Number(s.holidayRate) || 2);
  return base;
}

function dayPay(rec) {
  if (!rec || rec.status !== 'work') return 0;
  if (rec.pay != null && isFinite(Number(rec.pay))) return Math.max(0, Number(rec.pay));
  return autoDayPay(rec);
}

/* График: дни недели или цикл смен (например 1/3 — сутки через трое) */
function isWorkdayBySchedule(date) {
  const sc = state.settings.schedule || { mode: 'week' };
  if (sc.mode === 'cycle') {
    const w = Math.max(1, Math.round(Number(sc.work) || 1));
    const r = Math.max(0, Math.round(Number(sc.rest) || 0));
    const period = w + r;
    const anchor = parseKey(sc.anchor || todayKey());
    const a = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate());
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const diff = Math.round((d - a) / 86400000);
    const idx = ((diff % period) + period) % period;
    return idx < w;
  }
  return (state.settings.workWeek || []).includes(date.getDay());
}

function cycleText(work, rest) {
  const w = Number(work) || 1, r = Number(rest) || 0;
  const map = { '1/1': 'сутки через сутки', '1/2': 'сутки через двое', '1/3': 'сутки через трое', '1/4': 'сутки через четверо', '2/2': 'двое через двое', '3/3': 'трое через трое', '4/4': 'четверо через четверо' };
  return map[`${w}/${r}`] || `${w} через ${r}`;
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 2400);
}

/* ---------------- Календарь ---------------- */
function renderWeekdays() {
  const first = Number(state.settings.firstDay) === 0 ? 0 : 1;
  const mode = (state.settings.schedule || {}).mode || 'week';
  const grid = document.getElementById('weekdays');
  let html = '';
  for (let i = 0; i < 7; i++) {
    const wd = (first + i) % 7;
    const weekend = mode === 'week' ? !state.settings.workWeek.includes(wd) : (wd === 0 || wd === 6);
    html += `<div class="weekday${weekend ? ' weekend' : ''}">${WD_SHORT[wd]}</div>`;
  }
  grid.innerHTML = html;
}

function renderCalendar() {
  const { y, m } = view;
  document.getElementById('monthName').textContent = MONTHS[m];
  document.getElementById('monthYear').textContent = String(y);
  renderWeekdays();
  renderTodaySubtitle();

  const first = Number(state.settings.firstDay) === 0 ? 0 : 1;
  const firstDate = new Date(y, m, 1);
  const startOffset = (firstDate.getDay() - first + 7) % 7;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;

  const tKey = todayKey();
  let html = '';
  for (let i = 0; i < totalCells; i++) {
    const date = new Date(y, m, 1 - startOffset + i);
    const key = keyOf(date.getFullYear(), date.getMonth(), date.getDate());
    const rec = state.days[key];
    const out = date.getMonth() !== m;
    const isToday = key === tKey;
    const rest = !isWorkdayBySchedule(date);
    const cls = ['day'];
    if (out) cls.push('day-out');
    if (isToday) cls.push('day-today');
    if (rest) cls.push('day-weekend');
    if (rec && rec.status) cls.push('status-' + rec.status);
    if (rec && rec.holiday) cls.push('day-holiday');
    const hoursLabel = rec && rec.status === 'work' && rec.hours != null && Number(rec.hours) !== Number(state.settings.hoursPerDay)
      ? `${Number(rec.hours)}ч` : '';
    html += `<button class="${cls.join(' ')}" data-key="${key}" aria-label="${MONTHS_GEN[date.getMonth()]} ${date.getDate()}">
      <span class="day-num">${date.getDate()}</span>
      ${rec && rec.holiday ? '<span class="day-holiday-star" aria-hidden="true">★</span>' : ''}
      ${hoursLabel ? `<span class="day-hours">${hoursLabel}</span>` : ''}
      ${rec && rec.note ? '<span class="day-note-dot"></span>' : ''}
      ${rec && rec.status ? '<span class="day-mark" aria-hidden="true"></span>' : ''}
    </button>`;
  }
  const daysEl = document.getElementById('days');
  daysEl.innerHTML = html;

  daysEl.querySelectorAll('.day').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.key;
      const d = parseKey(key);
      if (d.getMonth() !== view.m || d.getFullYear() !== view.y) {
        view.y = d.getFullYear(); view.m = d.getMonth();
        renderCalendar();
      }
      openDay(key);
    });
  });

  renderSummary();
  renderLegend();
  renderScheduleUI();
}

function renderTodaySubtitle() {
  const t = new Date();
  const el = document.getElementById('todaySubtitle');
  if (!el) return;
  const ny = t.getMonth() === 11 || (t.getMonth() === 0 && t.getDate() <= 10);
  el.textContent = `${ny ? '❄ ' : ''}${WD_FULL[t.getDay()]}, ${t.getDate()} ${MONTHS_GEN[t.getMonth()]}`;
}

function monthStats(y, m) {
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  let planned = 0, marked = 0, hours = 0, earn = 0, holidayShifts = 0;
  const perStatus = {};
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(y, m, d);
    const key = keyOf(y, m, d);
    const rec = state.days[key];
    if (isWorkdayBySchedule(date)) planned++;
    if (rec && rec.status) {
      perStatus[rec.status] = (perStatus[rec.status] || 0) + 1;
      if (rec.status === 'work') {
        marked++;
        if (rec.holiday) holidayShifts++;
        hours += rec.hours != null ? Number(rec.hours) : Number(state.settings.hoursPerDay);
        earn += dayPay(rec);
      }
    }
  }
  return { planned, marked, hours, earn, perStatus, holidayShifts };
}

function renderSummary() {
  const s = monthStats(view.y, view.m);
  document.getElementById('statMarked').textContent = s.marked;
  document.getElementById('statPlanned').textContent = s.planned;
  document.getElementById('statHours').textContent = Number(s.hours.toFixed(1)).toLocaleString('ru-RU');
  document.getElementById('statEarn').textContent = money(s.earn);

  const pct = s.planned ? Math.min(100, Math.round((s.marked / s.planned) * 100)) : 0;
  document.getElementById('ringPct').textContent = pct + '%';
  const ring = document.getElementById('ringFill');
  const C = 2 * Math.PI * 42;
  ring.style.strokeDasharray = C.toFixed(2);
  ring.style.strokeDashoffset = (C * (1 - pct / 100)).toFixed(2);

  document.getElementById('progressText').textContent = s.planned
    ? `План месяца: ${s.marked} из ${s.planned} смен · выполнено ${pct}%`
    : 'В этом месяце нет рабочих дней по графику';
  updateTodayBtn();
}

function renderLegend() {
  const items = [
    ['work', 'Рабочий день'],
    ['dayoff', 'Отгул / выходной'],
    ['vacation', 'Отпуск'],
    ['sick', 'Больничный'],
    ['trip', 'Командировка']
  ];
  let html = items.map(([id, label]) =>
    `<span class="legend-item"><span class="legend-dot" style="background:${STATUSES[id].color}"></span>${label}</span>`
  ).join('');
  html += `<span class="legend-item"><span class="legend-star">★</span>Праздничный ×${Number(state.settings.holidayRate) || 2}</span>`;
  document.getElementById('legend').innerHTML = html;
}

function updateTodayBtn() {
  const btn = document.getElementById('todayWorkBtn');
  const tKey = todayKey();
  const rec = state.days[tKey];
  const isWork = rec && rec.status === 'work';
  btn.classList.toggle('done', !!isWork);
  document.getElementById('todayWorkLabel').textContent = isWork ? 'Сегодня отмечено как рабочий день' : 'Сегодня — рабочий день';
}

/* ---------------- Лист дня ---------------- */
function openDay(key) {
  editingKey = key;
  const rec = state.days[key];
  const norm = Number(state.settings.hoursPerDay) || 8;
  const d = parseKey(key);
  draft = {
    status: rec && rec.status ? rec.status : '',
    hours: rec && rec.hours != null ? Number(rec.hours) : norm,
    note: rec && rec.note ? rec.note : '',
    pay: rec && rec.pay != null && isFinite(Number(rec.pay)) ? Number(rec.pay) : null,
    holiday: rec ? !!rec.holiday : isRuHoliday(d)
  };
  if (!draft.status && isWorkdayBySchedule(d)) draft.status = 'work';

  document.getElementById('dayTitle').textContent = `${WD_FULL[d.getDay()]}, ${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}`;
  document.getElementById('dayNote').value = draft.note;

  const order = ['work', 'dayoff', 'vacation', 'sick', 'trip', ''];
  const grid = document.getElementById('statusGrid');
  grid.innerHTML = order.map(id => {
    const st = STATUSES[id];
    return `<button class="status-btn${draft.status === id ? ' selected' : ''}" data-status="${id}">
      <span class="s-ico">${st.icon}</span><span>${st.label}</span>
    </button>`;
  }).join('');
  grid.querySelectorAll('.status-btn').forEach(b => {
    b.addEventListener('click', () => {
      draft.status = b.dataset.status;
      grid.querySelectorAll('.status-btn').forEach(x => x.classList.toggle('selected', x === b));
      syncDayDraftUI();
    });
  });

  document.getElementById('hoursInput').value = draft.hours;
  document.getElementById('hoursChips').innerHTML = HOUR_PRESETS.map(h =>
    `<button data-h="${h}">${h} ч</button>`
  ).join('');
  document.getElementById('hoursChips').querySelectorAll('button').forEach(b => {
    b.addEventListener('click', () => {
      draft.hours = Number(b.dataset.h);
      document.getElementById('hoursInput').value = draft.hours;
      syncDayDraftUI();
    });
  });

  document.getElementById('dayHolidayBtn').classList.toggle('active', !!draft.holiday);
  document.getElementById('dayHolidayBtn').querySelector('.holiday-coef').textContent = `×${Number(state.settings.holidayRate) || 2}`;
  const payInput = document.getElementById('dayPay');
  payInput.value = draft.pay != null ? Math.round(draft.pay) : '';
  payInput.oninput = () => {
    const v = payInput.value.trim();
    if (v === '') { draft.pay = null; }
    else {
      const n = parseFloat(v);
      if (isFinite(n)) draft.pay = Math.max(0, n);
    }
    updatePayHint();
  };

  document.getElementById('dayClear').style.display = rec ? '' : 'none';
  syncDayDraftUI();
  openSheet('dayBackdrop');
}

function syncDayDraftUI() {
  const isWork = draft.status === 'work';
  const wb = document.getElementById('workBlock');
  wb.style.display = isWork ? '' : 'none';
  document.getElementById('hoursRow').classList.remove('disabled-row');
  document.getElementById('hoursChips').classList.remove('disabled-row');
  const chips = document.getElementById('hoursChips');
  chips.querySelectorAll('button').forEach(b => b.classList.toggle('active', Number(b.dataset.h) === Number(draft.hours)));
  const hb = document.getElementById('dayHolidayBtn');
  hb.classList.toggle('active', !!draft.holiday);
  syncPayUI();
}

function syncPayUI() {
  const s = state.settings;
  document.getElementById('dayPayCur').textContent = s.currency || '₽';
  const inp = document.getElementById('dayPay');
  const isOv = draft.pay != null;
  const auto = autoDayPay({ status: 'work', hours: draft.hours, holiday: draft.holiday });
  if (document.activeElement !== inp) {
    inp.value = isOv ? Math.round(draft.pay) : '';
  }
  inp.placeholder = isOv ? '' : 'авто ' + Math.round(auto).toLocaleString('ru-RU');
  updatePayHint();
}

function updatePayHint() {
  const s = state.settings;
  const el = document.getElementById('dayPayHint');
  if (!el || !draft) return;
  const norm = Number(s.hoursPerDay) || 8;
  const h = Number(draft.hours) || 0;
  const isOv = draft.pay != null && isFinite(Number(draft.pay));
  const auto = autoDayPay({ status: 'work', hours: draft.hours, holiday: draft.holiday });
  let hint;
  if (isOv) {
    hint = `Своя стоимость дня: <b>${money(draft.pay)}</b> — итоговая сумма, праздничный коэффициент не применяется`;
  } else {
    const parts = [];
    if (h < norm) parts.push(`${Math.round((h / norm) * 100)}% ставки (${h} из ${norm} ч)`);
    else if (h > norm) parts.push(`ставка + ${h - norm} ч ×${Number(s.overtimeRate) || 1.5}`);
    else parts.push('полная ставка');
    if (draft.holiday) parts.push(`праздничный ×${Number(s.holidayRate) || 2}`);
    hint = `Авто: <b>${money(auto)}</b> · ${parts.join(' · ')}`;
    if (!(Number(s.rate) > 0)) hint += ' · задайте ставку в настройках';
    else if (editingKey && isRuHoliday(parseKey(editingKey)) && !draft.holiday) hint += ` · гос. праздник РФ — можно включить ×${Number(s.holidayRate) || 2}`;
  }
  el.innerHTML = hint;
}

function clampHours(v) {
  const n = Number(v);
  if (!isFinite(n) || n < 0) return 0;
  if (n > 24) return 24;
  return Math.round(n * 2) / 2;
}

function saveDay() {
  if (!editingKey || !draft) return;
  const note = (document.getElementById('dayNote').value || '').trim().slice(0, 300);
  const hours = clampHours(document.getElementById('hoursInput').value);

  if (!draft.status) {
    if (note) state.days[editingKey] = { status: '', hours: null, note };
    else delete state.days[editingKey];
  } else {
    const rec = { status: draft.status };
    if (draft.status === 'work') {
      rec.hours = hours;
      if (draft.pay != null && isFinite(Number(draft.pay))) rec.pay = Math.max(0, Math.round(Number(draft.pay)));
      if (draft.holiday) rec.holiday = true;
    }
    if (note) rec.note = note;
    state.days[editingKey] = rec;
  }
  const saved = state.days[editingKey];
  save();
  closeSheet('dayBackdrop');
  renderCalendar();
  if (draft.status === 'work') toast(`Смена ${hours} ч · ${money(dayPay(saved))}${draft.holiday ? ' · праздничный' : ''}`);
  else if (draft.status) toast(`Отмечено: ${STATUSES[draft.status].label}`);
  else toast('Отметка снята');
}

function clearDay() {
  if (!editingKey) return;
  delete state.days[editingKey];
  save();
  closeSheet('dayBackdrop');
  renderCalendar();
  toast('Отметка снята');
}

/* ---------------- Листы ---------------- */
function openSheet(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('open');
  document.body.style.overflow = 'hidden';
  if (snowCtl) snowCtl.pause();
}
function closeSheet(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('open');
  if (!document.querySelector('.sheet-backdrop.open')) {
    document.body.style.overflow = '';
    if (snowCtl) snowCtl.resume();
  }
}

/* ---------------- Настройки ---------------- */
function syncSettingsUI() {
  const s = state.settings;
  document.documentElement.setAttribute('data-theme', s.theme);
  const tc = document.querySelector('meta[name="theme-color"]');
  if (tc) tc.setAttribute('content', s.theme === 'dark' ? '#0a0716' : '#f3f0fb');

  document.querySelectorAll('#themeSeg button').forEach(b => b.classList.toggle('active', b.dataset.theme === s.theme));
  document.querySelectorAll('#firstDaySeg button').forEach(b => b.classList.toggle('active', Number(b.dataset.fd) === Number(s.firstDay)));
  document.querySelectorAll('#scheduleModeSeg button').forEach(b => b.classList.toggle('active', b.dataset.mode === s.schedule.mode));

  const order = [1, 2, 3, 4, 5, 6, 0];
  document.getElementById('workWeekChips').innerHTML = order.map(wd =>
    `<button data-wd="${wd}" class="${s.workWeek.includes(wd) ? 'active' : ''}">${WD_SHORT[wd]}</button>`
  ).join('');
  document.getElementById('workWeekChips').querySelectorAll('button').forEach(b => {
    b.addEventListener('click', () => {
      const wd = Number(b.dataset.wd);
      const arr = new Set(s.workWeek);
      if (arr.has(wd)) {
        if (arr.size <= 1) { toast('Хотя бы один рабочий день должен остаться'); return; }
        arr.delete(wd);
      } else arr.add(wd);
      s.workWeek = [...arr].sort((a, b) => a - b);
      save(); syncSettingsUI(); renderCalendar();
    });
  });

  document.getElementById('setRate').value = s.rate;
  document.getElementById('setHours').value = s.hoursPerDay;
  document.getElementById('setOvertime').value = s.overtimeRate;
  document.getElementById('setHoliday').value = s.holidayRate;
  document.getElementById('setCurrency').value = s.currency;
  document.getElementById('unitAfterRate').textContent = s.currency || '₽';
  document.getElementById('currentVersion').textContent = APP_VERSION;
  renderScheduleUI();
}

function renderScheduleUI() {
  const s = state.settings;
  const sc = s.schedule;
  document.getElementById('weekBlock').style.display = sc.mode === 'week' ? '' : 'none';
  const cb = document.getElementById('cycleBlock');
  cb.classList.toggle('show', sc.mode === 'cycle');
  if (sc.mode === 'cycle') {
    document.getElementById('cycWork').value = sc.work;
    document.getElementById('cycRest').value = sc.rest;
    document.getElementById('cycAnchor').value = sc.anchor || todayKey();
    document.getElementById('cycleHint').textContent = `График ${sc.work}/${sc.rest} — ${cycleText(sc.work, sc.rest)} · смена ${s.hoursPerDay} ч`;
  }
  document.querySelectorAll('#schedulePresets button').forEach(b => {
    const p = b.dataset.preset;
    let active = false;
    if (p === '5/2') active = sc.mode === 'week' && [1,2,3,4,5].every(d => s.workWeek.includes(d)) && s.workWeek.length === 5 && Number(s.hoursPerDay) === 8;
    else {
      const [w, r] = p.split('/').map(Number);
      active = sc.mode === 'cycle' && Number(sc.work) === w && Number(sc.rest) === r && Number(s.hoursPerDay) === (w === 1 ? 24 : 12);
    }
    b.classList.toggle('active', active);
  });
}

function applyPreset(preset) {
  const s = state.settings;
  if (preset === '5/2') {
    s.workWeek = [1,2,3,4,5]; s.schedule.mode = 'week'; s.hoursPerDay = 8;
  } else {
    const [w, r] = preset.split('/').map(Number);
    s.schedule = { mode: 'cycle', work: w, rest: r, anchor: todayKey() };
    s.hoursPerDay = w === 1 ? 24 : 12;
  }
  save(); syncSettingsUI(); renderCalendar();
  toast(s.schedule.mode === 'cycle' ? `График ${preset} — ${cycleText(s.schedule.work, s.schedule.rest)}, смена ${s.hoursPerDay} ч` : 'График 5/2 · 8 ч');
}

function fillMonthBySchedule() {
  const { y, m } = view;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const norm = Number(state.settings.hoursPerDay) || 8;
  let added = 0, holidays = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const date = new Date(y, m, d);
    if (!isWorkdayBySchedule(date)) continue;
    const key = keyOf(y, m, d);
    const rec = state.days[key];
    if (rec && rec.status) continue;
    const r = Object.assign({}, rec || {}, { status: 'work', hours: norm });
    if (isRuHoliday(date)) { r.holiday = true; holidays++; }
    state.days[key] = r;
    added++;
  }
  save(); renderCalendar();
  toast(added ? `Отмечено по графику: ${added} дн.${holidays ? ` (праздничных: ${holidays})` : ''} · смена ${norm} ч` : 'Все дни по графику уже отмечены');
}

function bindSettings() {
  document.querySelectorAll('#themeSeg button').forEach(b => b.addEventListener('click', () => {
    state.settings.theme = b.dataset.theme; save(); syncSettingsUI();
  }));
  document.querySelectorAll('#firstDaySeg button').forEach(b => b.addEventListener('click', () => {
    state.settings.firstDay = Number(b.dataset.fd); save(); syncSettingsUI(); renderCalendar();
  }));
  document.querySelectorAll('#scheduleModeSeg button').forEach(b => b.addEventListener('click', () => {
    state.settings.schedule.mode = b.dataset.mode;
    save(); syncSettingsUI(); renderCalendar();
  }));

  const cyc = (id, prop) => {
    const el = document.getElementById(id);
    el.addEventListener('input', () => {
      let v = parseInt(el.value, 10);
      if (!isFinite(v)) return;
      v = Math.max(prop === 'work' ? 1 : 0, Math.min(14, v));
      state.settings.schedule[prop] = v;
      save(); renderScheduleUI(); renderCalendar();
    });
    el.addEventListener('blur', () => { el.value = state.settings.schedule[prop]; });
  };
  cyc('cycWork', 'work');
  cyc('cycRest', 'rest');
  const anchor = document.getElementById('cycAnchor');
  anchor.addEventListener('change', () => {
    if (anchor.value) { state.settings.schedule.anchor = anchor.value; save(); renderCalendar(); }
  });

  document.querySelectorAll('#schedulePresets button').forEach(b => b.addEventListener('click', () => applyPreset(b.dataset.preset)));
  document.getElementById('fillScheduleBtn').addEventListener('click', fillMonthBySchedule);

  const onNum = (id, prop, min, max) => {
    const el = document.getElementById(id);
    el.addEventListener('input', () => {
      let v = parseFloat(el.value.replace(',', '.'));
      if (!isFinite(v)) return;
      if (min != null) v = Math.max(min, v);
      if (max != null) v = Math.min(max, v);
      state.settings[prop] = v;
      save(); renderSummary(); renderScheduleUI();
      if (prop === 'holidayRate') renderLegend();
    });
    el.addEventListener('blur', () => { el.value = state.settings[prop]; });
  };
  onNum('setRate', 'rate', 0, null);
  onNum('setHours', 'hoursPerDay', 0.5, 24);
  onNum('setOvertime', 'overtimeRate', 1, 10);
  onNum('setHoliday', 'holidayRate', 1, 10);

  const cur = document.getElementById('setCurrency');
  cur.addEventListener('input', () => {
    state.settings.currency = (cur.value || '₽').trim().slice(0, 4) || '₽';
    document.getElementById('unitAfterRate').textContent = state.settings.currency;
    save(); renderSummary();
  });

  document.getElementById('clearAllBtn').addEventListener('click', () => {
    if (!confirm('Стереть ВСЕ отметки за все дни? Настройки сохранятся.')) return;
    state.days = {}; save(); renderCalendar(); toast('Все отметки стёрты');
  });
}

/* ---------------- Статистика ---------------- */
function allTimeStats() {
  let shifts = 0, hours = 0, earn = 0, overtimeHours = 0, notes = 0, holidayShifts = 0;
  const norm = Number(state.settings.hoursPerDay) || 8;
  const perStatus = {};
  for (const k of Object.keys(state.days)) {
    const r = state.days[k];
    if (!r) continue;
    if (r.note) notes++;
    if (r.status) perStatus[r.status] = (perStatus[r.status] || 0) + 1;
    if (r.status === 'work') {
      shifts++;
      if (r.holiday) holidayShifts++;
      const h = r.hours != null ? Number(r.hours) : norm;
      hours += h;
      earn += dayPay(r);
      if (h > norm) overtimeHours += (h - norm);
    }
  }
  return { shifts, hours, earn, overtimeHours, notes, perStatus, holidayShifts };
}

function lastSixMonths() {
  const now = new Date();
  const arr = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const st = monthStats(d.getFullYear(), d.getMonth());
    arr.push({ y: d.getFullYear(), m: d.getMonth(), shifts: st.marked, hours: st.hours, earn: st.earn });
  }
  return arr;
}

function renderStats() {
  const a = allTimeStats();
  const ms = monthStats(view.y, view.m);
  const months = lastSixMonths();
  const maxShifts = Math.max(1, ...months.map(x => x.shifts));
  const monthLabel = `${MONTHS[view.m]} ${view.y}`;

  let html = '';
  html += `<div class="stats-grid">
    <div class="stat-tile"><div class="st-label">Смен всего</div><div class="st-value">${a.shifts}</div><div class="st-sub">${a.holidayShifts ? `праздничных: ${a.holidayShifts}` : `${a.notes} заметок`}</div></div>
    <div class="stat-tile"><div class="st-label">Часов всего</div><div class="st-value">${Number(a.hours.toFixed(1)).toLocaleString('ru-RU')}</div><div class="st-sub">переработка ${Number(a.overtimeHours.toFixed(1)).toLocaleString('ru-RU')} ч</div></div>
    <div class="stat-tile"><div class="st-label">Заработок всего</div><div class="st-value">${money(a.earn)}</div><div class="st-sub">ставка ${money(state.settings.rate)}</div></div>
    <div class="stat-tile"><div class="st-label">${monthLabel}</div><div class="st-value">${ms.marked} / ${ms.planned}</div><div class="st-sub">${money(ms.earn)} · ${Number(ms.hours.toFixed(1)).toLocaleString('ru-RU')} ч</div></div>
  </div>`;

  html += `<div class="stats-section-title">Смены за 6 месяцев</div><div class="chart">`;
  for (const mm of months) {
    const pct = Math.round((mm.shifts / maxShifts) * 100);
    const isCur = mm.m === nowMonth() && mm.y === nowYear();
    html += `<div class="chart-col">
      <div class="chart-val">${mm.shifts || ''}</div>
      <div class="chart-bar-wrap"><div class="chart-bar${mm.shifts ? '' : ' dim'}" style="height:${Math.max(pct, mm.shifts ? 6 : 4)}%"></div></div>
      <div class="chart-lbl">${MONTHS_SHORT[mm.m]}${isCur ? ' •' : ''}</div>
    </div>`;
  }
  html += `</div>`;

  const statusIds = ['work', 'dayoff', 'vacation', 'sick', 'trip'];
  const rows = statusIds.map(id => {
    const cnt = a.perStatus[id] || 0;
    if (!cnt) return '';
    return `<div class="break-row"><span class="break-dot" style="background:${STATUSES[id].color}"></span>${STATUSES[id].label}<b>${cnt}</b></div>`;
  }).join('');
  if (rows) html += `<div class="stats-section-title">По статусам за всё время</div><div class="status-breakdown">${rows}</div>`;

  document.getElementById('statsBody').innerHTML = html;
}

function nowYear() { return new Date().getFullYear(); }
function nowMonth() { return new Date().getMonth(); }

function monthReportText() {
  const s = monthStats(view.y, view.m);
  const pct = s.planned ? Math.round((s.marked / s.planned) * 100) : 0;
  let txt = `${APP_NAME} · ${MONTHS[view.m]} ${view.y}\nСмен: ${s.marked} · Часов: ${Number(s.hours.toFixed(1)).toLocaleString('ru-RU')} · Заработок: ${money(s.earn)}\nПо графику: ${s.planned} дн. · Выполнено: ${pct}%`;
  if (s.holidayShifts) txt += ` · Праздничных смен: ${s.holidayShifts}`;
  return txt;
}

async function copyAny(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      toast('Скопировано в буфер');
      return true;
    }
  } catch (e) {}
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus(); ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    toast(ok ? 'Скопировано в буфер' : 'Не удалось скопировать');
    return ok;
  } catch (e) {
    toast('Не удалось скопировать');
    return false;
  }
}

function bindStats() {
  document.getElementById('statsBtn').addEventListener('click', () => {
    renderStats();
    openSheet('statsBackdrop');
  });
  document.getElementById('copyReportBtn').addEventListener('click', () => { copyAny(monthReportText()); });
}

/* ---------------- Экспорт / импорт ---------------- */
function exportJson() {
  return JSON.stringify({ app: APP_NAME, version: APP_VERSION, exportedAt: new Date().toISOString(), data: state }, null, 2);
}

function csvEscape(v) {
  const s = String(v == null ? '' : v).replace(/"/g, '""');
  return /[;"\n\r]/.test(s) ? `"${s}"` : s;
}

function exportCsv() {
  const keys = Object.keys(state.days).sort();
  const lines = ['Дата;Статус;Часы;Стоимость;Праздничный;Заметка'];
  for (const k of keys) {
    const r = state.days[k];
    lines.push([k, r.status || '', r.hours != null ? r.hours : '', r.pay != null ? r.pay : '', r.holiday ? 'да' : '', r.note || ''].map(csvEscape).join(';'));
  }
  return lines.join('\r\n') + '\r\n';
}

function parseCsv(text) {
  const rows = [];
  let row = [], cur = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; }
        else inQ = false;
      } else cur += ch;
    } else if (ch === '"') inQ = true;
    else if (ch === ';') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (ch !== '\r') cur += ch;
  }
  if (cur.length || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}

function importData(text) {
  const trimmed = (text || '').trim();
  if (!trimmed) { toast('Поле пустое — вставьте JSON или CSV'); return; }
  try {
    if (trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed);
      const src = parsed && parsed.data ? parsed.data : parsed;
      if (!src || typeof src !== 'object' || !src.days) { toast('В JSON нет данных дней'); return; }
      const st = defaultState();
      if (src.settings && typeof src.settings === 'object') Object.assign(st.settings, src.settings);
      if (!Array.isArray(st.settings.workWeek)) st.settings.workWeek = [1,2,3,4,5];
      if (!st.settings.schedule || typeof st.settings.schedule !== 'object') st.settings.schedule = { mode: 'week', work: 1, rest: 3, anchor: todayKey() };
      if (!st.settings.schedule.anchor) st.settings.schedule.anchor = todayKey();
      if (!(Number(st.settings.holidayRate) >= 1)) st.settings.holidayRate = 2;
      st.days = src.days || {};
      state = st;
      save(); syncSettingsUI(); renderCalendar(); closeSheet('dataBackdrop');
      toast('JSON импортирован');
      return;
    }
    const rows = parseCsv(trimmed);
    if (!rows.length) { toast('CSV пустой'); return; }
    const header = rows[0].map(c => c.trim().toLowerCase());
    const hasHeader = !/^\d{4}-\d{2}-\d{2}$/.test(header[0]);
    const start = hasHeader ? 1 : 0;
    const valid = new Set(Object.keys(STATUSES));
    const days = {};
    let imported = 0;
    for (let i = start; i < rows.length; i++) {
      const [date, status, hours, pay, holiday, note] = rows[i];
      const d = (date || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) continue;
      const st = (status || '').trim();
      const rec = { status: valid.has(st) ? st : '' };
      const h = parseFloat(String(hours || '').replace(',', '.'));
      if (isFinite(h)) rec.hours = h;
      const p = parseFloat(String(pay || '').replace(',', '.'));
      if (isFinite(p)) rec.pay = p;
      if (/^(да|1|true|yes)$/i.test((holiday || '').trim())) rec.holiday = true;
      if ((note || '').trim()) rec.note = note.trim();
      if (!rec.status && !rec.note) continue;
      if (rec.status === 'work' && rec.hours == null) rec.hours = Number(state.settings.hoursPerDay) || 8;
      days[d] = rec; imported++;
    }
    if (!imported) { toast('В CSV не найдено строк с датами ГГГГ-ММ-ДД'); return; }
    state.days = days;
    save(); renderCalendar(); closeSheet('dataBackdrop');
    toast(`Импортировано дней: ${imported}`);
  } catch (e) {
    toast('Не удалось разобрать данные: ' + e.message);
  }
}

function bindDataSheet() {
  document.getElementById('openExportBtn').addEventListener('click', () => {
    document.getElementById('dataArea').value = '';
    openSheet('dataBackdrop');
  });
  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    document.getElementById('dataArea').value = exportJson();
  });
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    document.getElementById('dataArea').value = exportCsv();
  });
  document.getElementById('copyDataBtn').addEventListener('click', () => {
    const v = document.getElementById('dataArea').value;
    if (!v) { toast('Сначала нажмите «Показать JSON» или «Показать CSV»'); return; }
    copyAny(v);
  });
  document.getElementById('importDataBtn').addEventListener('click', () => {
    importData(document.getElementById('dataArea').value);
  });
}

/* ---------------- Автообновление через GitHub (внутри приложения) ---------------- */
function cmpVer(a, b) {
  const pa = String(a).replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function openExternal(url) {
  if (window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) {
    try {
      const n = window.Capacitor.Plugins && window.Capacitor.Plugins.Browser;
      if (n && n.open) { n.open({ url }); return; }
    } catch (e) {}
  }
  window.open(url, '_blank', 'noopener');
}

/* Нативный плагин Updater (android/app/src/main/java/.../UpdaterPlugin.java):
   скачивает APK и открывает системный установщик без браузера. */
function getUpdaterPlugin() {
  if (updaterPlugin !== undefined) return updaterPlugin;
  updaterPlugin = null;
  try {
    const C = window.Capacitor;
    if (!C || typeof C.isNativePlatform !== 'function' || !C.isNativePlatform()) return updaterPlugin;
    if (typeof C.isPluginAvailable === 'function' && !C.isPluginAvailable('Updater')) return updaterPlugin;
    if (typeof C.registerPlugin === 'function') {
      updaterPlugin = C.registerPlugin('Updater');
    } else if (C.Plugins && C.Plugins.Updater) {
      updaterPlugin = C.Plugins.Updater;
    }
  } catch (e) {
    updaterPlugin = null;
  }
  return updaterPlugin;
}

function bannerDefaultSub() {
  return latestVersion ? `v${latestVersion} · нажмите «Обновить»` : 'нажмите «Обновить»';
}

function setUpdateProgressText(msg) {
  const p = document.getElementById('updateProgress');
  if (p) p.textContent = msg || '';
  const sub = document.getElementById('updateBannerSub');
  if (sub) sub.textContent = msg || bannerDefaultSub();
}

function showUpdateBanner(rel, latest) {
  latestRelease = rel;
  if (latest) latestVersion = latest;
  const b = document.getElementById('updateBanner');
  if (!b) return;
  if (state.settings.dismissedVersion && latest && cmpVer(state.settings.dismissedVersion, latest) >= 0 && !updatingNow) {
    // пользователь скрыл именно эту версию — не показываем повторно до ручной проверки
    document.getElementById('updateBtn').classList.remove('hidden');
    return;
  }
  document.getElementById('updateBannerSub').textContent = bannerDefaultSub();
  b.classList.remove('hidden');
  b.style.animation = 'none';
  void b.offsetWidth;
  b.style.animation = '';
  document.getElementById('updateBtn').classList.remove('hidden');
}

function hideUpdateBanner(dismiss) {
  const b = document.getElementById('updateBanner');
  if (b) b.classList.add('hidden');
  if (dismiss && latestVersion) {
    state.settings.dismissedVersion = latestVersion;
    save();
  }
}

async function startUpdate() {
  if (updatingNow) return;
  let rel = latestRelease;
  if (!rel) {
    const r = await checkForUpdates(false);
    rel = r && r.release;
  }
  const apk = rel && (rel.assets || []).find(a => /\.apk$/i.test(a.name));
  if (!apk) { toast('В релизе не найден APK'); return; }

  const updater = getUpdaterPlugin();
  if (!updater) {
    // браузерная версия — просто открываем ссылку на скачивание
    openExternal(apk.browser_download_url);
    return;
  }

  updatingNow = true;
  const btn = document.getElementById('updateDownload');
  const bannerBtn = document.getElementById('updateBannerBtn');
  if (btn) btn.disabled = true;
  if (bannerBtn) { bannerBtn.disabled = true; bannerBtn.textContent = '…'; }
  setUpdateProgressText('Скачиваю обновление…');

  const poll = setInterval(async () => {
    try {
      const p = await updater.getProgress({});
      if (p && p.busy && typeof p.percent === 'number' && p.percent >= 0) {
        setUpdateProgressText(`Скачиваю обновление… ${p.percent}%`);
      }
    } catch (e) {}
  }, 350);

  try {
    await updater.downloadAndInstall({ url: apk.browser_download_url });
    setUpdateProgressText('Установщик открыт — нажмите «Установить»');
    toast('Запускаю установщик обновления…');
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (msg.indexOf('INSTALL_PERMISSION') >= 0) {
      setUpdateProgressText('Разрешите установку из этого источника и нажмите «Обновить» ещё раз');
      toast('Разрешите установку из этого источника в открывшихся настройках');
    } else {
      setUpdateProgressText('Не удалось скачать обновление: ' + msg);
      toast('Ошибка обновления: ' + msg);
    }
  } finally {
    clearInterval(poll);
    updatingNow = false;
    if (btn) btn.disabled = false;
    if (bannerBtn) { bannerBtn.disabled = false; bannerBtn.textContent = 'Обновить'; }
  }
}

async function checkForUpdates(manual) {
  const statusEl = document.getElementById('updateStatus');
  const noteEl = document.getElementById('updateNote');
  if (statusEl) statusEl.textContent = 'проверка…';
  if (noteEl && manual) noteEl.textContent = '';
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { 'Accept': 'application/vnd.github+json' },
      cache: 'no-store'
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const rel = await res.json();
    latestRelease = rel;
    const tag = (rel.tag_name || '').trim();
    const latest = tag.replace(/^v/i, '');
    state.settings.lastUpdateCheck = Date.now();
    saveSoon();

    if (!latest) throw new Error('нет тега у релиза');
    if (cmpVer(latest, APP_VERSION) > 0) {
      latestVersion = latest;
      if (statusEl) statusEl.textContent = `доступно обновление ${latest}`;
      if (noteEl) noteEl.textContent = `Есть новая версия ${latest} — обновитесь прямо в приложении.`;
      showUpdateBanner(rel, latest);
      if (manual) openUpdateSheet(rel, latest);
      return { available: true, latest, release: rel };
    }
    if (statusEl) statusEl.textContent = 'у вас последняя версия';
    if (manual) noteEl.textContent = 'Обновлений нет — установлена самая свежая версия.';
    if (state.settings.dismissedVersion && cmpVer(state.settings.dismissedVersion, latest) <= 0) {
      document.getElementById('updateBtn').classList.add('hidden');
    }
    return { available: false, latest };
  } catch (e) {
    if (statusEl) statusEl.textContent = 'нет связи с GitHub';
    if (noteEl && manual) noteEl.textContent = 'Не удалось проверить обновления: ' + e.message + '. Проверьте интернет и повторите.';
    return { available: false, error: e };
  }
}

function openUpdateSheet(rel, latest) {
  if (rel) latestRelease = rel;
  if (latest) latestVersion = latest;
  const shownLatest = latestVersion || APP_VERSION;
  document.getElementById('updateTitle').textContent = 'Доступна новая версия';
  document.getElementById('updateFrom').textContent = 'v' + APP_VERSION;
  document.getElementById('updateTo').textContent = 'v' + shownLatest;
  document.getElementById('updateNotes').textContent = (rel && rel.body || '').trim() || 'Список изменений не указан.';
  const updater = getUpdaterPlugin();
  const btn = document.getElementById('updateDownload');
  btn.textContent = updater ? 'Обновить сейчас' : 'Скачать APK';
  btn.disabled = false;
  document.getElementById('updateProgress').textContent = '';
  openSheet('updateBackdrop');
}

function bindUpdate() {
  document.getElementById('updateBtn').addEventListener('click', () => {
    if (latestRelease) openUpdateSheet(latestRelease, latestVersion);
    else checkForUpdates(true);
  });
  document.getElementById('checkUpdateBtn').addEventListener('click', () => checkForUpdates(true));

  document.getElementById('updateDownload').addEventListener('click', () => {
    if (getUpdaterPlugin()) { startUpdate(); return; }
    const rel = latestRelease;
    const apk = rel && (rel.assets || []).find(a => /\.apk$/i.test(a.name));
    const url = apk ? apk.browser_download_url : (rel && rel.html_url);
    if (url) openExternal(url);
  });

  document.getElementById('updateBannerBtn').addEventListener('click', (ev) => {
    ev.stopPropagation();
    startUpdate();
  });
  document.getElementById('updateBanner').addEventListener('click', (ev) => {
    if (ev.target && (ev.target.id === 'updateBannerBtn' || ev.target.id === 'updateBannerClose')) return;
    if (latestRelease) openUpdateSheet(latestRelease, latestVersion);
    else checkForUpdates(true);
  });
  document.getElementById('updateBannerClose').addEventListener('click', (ev) => {
    ev.stopPropagation();
    hideUpdateBanner(true);
  });
}

/* ---------------- Новогодние украшения ---------------- */
function initGarland() {
  const g = document.getElementById('garland');
  if (!g) return;
  const colors = ['#c084fc', '#f0abfc', '#7dd3fc', '#86efac', '#fde68a', '#fca5a5'];
  const n = 22;
  let html = '';
  for (let i = 0; i < n; i++) {
    const c = colors[i % colors.length];
    const delay = (Math.random() * 2.4).toFixed(2);
    html += `<span class="bulb" style="--c:${c};animation-delay:-${delay}s"></span>`;
  }
  g.innerHTML = html;
}

function initSnow() {
  const canvas = document.getElementById('snow');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0;
  const flakes = [];
  let rafId = 0;
  let paused = false;
  let lastDraw = 0;
  let last = 0;
  const FRAME_MS = 33; // ~30 fps — плавно и не грузит телефон

  function count() {
    return Math.min(30, Math.max(16, Math.round((window.innerWidth || 360) / 26)));
  }

  function makeFlake(randomY) {
    return {
      x: Math.random() * Math.max(1, W),
      y: randomY ? Math.random() * Math.max(1, H) : -10,
      r: 1 + Math.random() * 2.0,
      s: 0.25 + Math.random() * 0.65,
      drift: (Math.random() - 0.5) * 0.35,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.22 + Math.random() * 0.42
    };
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(W * dpr));
    canvas.height = Math.max(1, Math.floor(H * dpr));
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const need = count();
    while (flakes.length < need) flakes.push(makeFlake(true));
    if (flakes.length > need) flakes.length = need;
  }

  function flakeColor() {
    return (state.settings.theme === 'light') ? 'rgba(140, 110, 220, 0.75)' : 'rgba(216, 204, 255, 0.95)';
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = flakeColor();
    for (const f of flakes) {
      ctx.globalAlpha = f.alpha;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function tick(now) {
    rafId = 0;
    if (paused || document.hidden) return;
    if (now - lastDraw < FRAME_MS) { rafId = requestAnimationFrame(tick); return; }
    const dt = last ? Math.min(50, now - last) / 16.67 : 1;
    last = now;
    lastDraw = now;
    for (const f of flakes) {
      f.y += f.s * dt;
      f.phase += 0.01 * dt;
      f.x += Math.sin(f.phase) * 0.25 * dt + f.drift * dt;
      if (f.y > H + 8) Object.assign(f, makeFlake(false));
      if (f.x < -10) f.x = W + 10; else if (f.x > W + 10) f.x = -10;
    }
    draw();
    rafId = requestAnimationFrame(tick);
  }

  function start() {
    if (reduce || paused || document.hidden || rafId) return;
    last = 0;
    lastDraw = 0;
    rafId = requestAnimationFrame(tick);
  }

  resize();
  window.addEventListener('resize', () => { resize(); if (paused || reduce) draw(); });

  snowCtl = {
    pause() {
      if (paused) return;
      paused = true;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      draw(); // оставляем статичный кадр, фон не мигает
    },
    resume() {
      if (!paused) return;
      paused = false;
      start();
    },
    isPaused() { return paused; }
  };

  if (reduce) { draw(); return; }
  start();
}

/* ---------------- Глобальные обработчики ---------------- */
function bindGlobal() {
  document.getElementById('prevMonth').addEventListener('click', () => {
    view.m--; if (view.m < 0) { view.m = 11; view.y--; } renderCalendar();
  });
  document.getElementById('nextMonth').addEventListener('click', () => {
    view.m++; if (view.m > 11) { view.m = 0; view.y++; } renderCalendar();
  });
  document.getElementById('monthTitle').addEventListener('click', () => {
    const t = new Date();
    view.y = t.getFullYear(); view.m = t.getMonth(); renderCalendar();
  });
  document.getElementById('settingsBtn').addEventListener('click', () => { syncSettingsUI(); openSheet('settingsBackdrop'); });
  document.getElementById('todayWorkBtn').addEventListener('click', () => {
    const t = new Date();
    const key = todayKey();
    const rec = state.days[key];
    if (rec && rec.status === 'work') {
      view.y = t.getFullYear(); view.m = t.getMonth();
      openDay(key);
      return;
    }
    const hours = rec && rec.hours != null ? Number(rec.hours) : (Number(state.settings.hoursPerDay) || 8);
    const next = Object.assign({}, rec || {}, { status: 'work', hours });
    if (!rec && isRuHoliday(t)) next.holiday = true;
    state.days[key] = next;
    view.y = t.getFullYear(); view.m = t.getMonth();
    save(); renderCalendar();
    toast('Сегодня отмечено как рабочий день');
  });

  document.getElementById('daySave').addEventListener('click', saveDay);
  document.getElementById('dayClear').addEventListener('click', clearDay);
  document.getElementById('hoursMinus').addEventListener('click', () => {
    draft.hours = clampHours(Number(draft.hours) - 1);
    document.getElementById('hoursInput').value = draft.hours;
    syncDayDraftUI();
  });
  document.getElementById('hoursPlus').addEventListener('click', () => {
    draft.hours = clampHours(Number(draft.hours) + 1);
    document.getElementById('hoursInput').value = draft.hours;
    syncDayDraftUI();
  });
  document.getElementById('hoursInput').addEventListener('input', () => {
    draft.hours = clampHours(document.getElementById('hoursInput').value);
    syncDayDraftUI();
  });
  document.getElementById('hoursInput').addEventListener('blur', () => {
    document.getElementById('hoursInput').value = draft.hours;
  });

  document.getElementById('dayPayReset').addEventListener('click', () => {
    draft.pay = null;
    document.getElementById('dayPay').value = '';
    syncPayUI();
  });
  document.getElementById('dayHolidayBtn').addEventListener('click', () => {
    draft.holiday = !draft.holiday;
    syncDayDraftUI();
  });

  document.querySelectorAll('.sheet-backdrop').forEach(bd => {
    bd.addEventListener('click', (e) => { if (e.target === bd) closeSheet(bd.id); });
  });
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeSheet(b.dataset.close)));

  const cal = document.querySelector('.calendar');
  let sx = 0, sy = 0, tracking = false;
  cal.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true;
  }, { passive: true });
  cal.addEventListener('touchend', (e) => {
    if (!tracking) return; tracking = false;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6) {
      if (dx < 0) { view.m++; if (view.m > 11) { view.m = 0; view.y++; } }
      else { view.m--; if (view.m < 0) { view.m = 11; view.y--; } }
      renderCalendar();
    }
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.querySelectorAll('.sheet-backdrop.open').forEach(s => closeSheet(s.id));
    }
  });
}

function registerSW() {
  const isNative = window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform();
  if (isNative) return;
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Веб-версия обновлена — перезапустите приложение');
          }
        });
      });
    }).catch(() => {});
  });
}

function init() {
  syncSettingsUI();
  bindGlobal();
  bindSettings();
  bindDataSheet();
  bindStats();
  bindUpdate();
  initGarland();
  initSnow();
  renderCalendar();
  registerSW();

  const last = state.settings.lastUpdateCheck || 0;
  if (Date.now() - last > 6 * 60 * 60 * 1000) {
    setTimeout(() => { checkForUpdates(false); }, 1500);
  } else if (state.settings.dismissedVersion && cmpVer(state.settings.dismissedVersion, APP_VERSION) <= 0) {
    document.getElementById('updateStatus').textContent = 'проверится позже';
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const last2 = state.settings.lastUpdateCheck || 0;
      if (Date.now() - last2 > 60 * 60 * 1000) checkForUpdates(false);
      renderCalendar();
      if (snowCtl && !document.querySelector('.sheet-backdrop.open')) snowCtl.resume();
    } else if (snowCtl) {
      snowCtl.pause();
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
