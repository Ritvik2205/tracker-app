(() => {
  'use strict';

  const STORAGE_KEY = 'tracker-app:v1';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const CELL = 30;
  const GRAPH_W = 210;
  const GRAPH_PAD = 15;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
  const TYPES = ['daily', 'avoid', 'count'];

  const css = getComputedStyle(document.documentElement);
  const INK = css.getPropertyValue('--ink').trim();
  const PEN = {
    daily: INK,
    avoid: css.getPropertyValue('--red').trim(),
    count: css.getPropertyValue('--blue').trim(),
  };

  const uid = () => Math.random().toString(36).slice(2, 10);

  // ---------- state ----------
  // habits:  [{ id, name, type }]   type: 'daily' (black, every day), 'avoid' (red,
  //          things not to do), 'count' (blue, not daily but tallied over the month)
  // metrics: [{ id, name, min, max }]   (things plotted on a graph, e.g. sleep)
  // checks:  { 'YYYY-MM-DD': { [habitId]: true } }
  // values:  { 'YYYY-MM-DD': { [metricId]: number } }
  function defaultState() {
    return {
      habits: ['Exercise', 'Stretching', 'Journal', 'Read'].map(name => ({ id: uid(), name, type: 'daily' })),
      metrics: [{ id: uid(), name: 'Sleep (hours)', min: 4, max: 10 }],
      checks: {},
      values: {},
    };
  }

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (s && Array.isArray(s.habits) && Array.isArray(s.metrics)) {
        s.checks = s.checks || {};
        s.values = s.values || {};
        for (const h of s.habits) if (!TYPES.includes(h.type)) h.type = 'daily';
        return s;
      }
    } catch (e) { /* fall through to defaults */ }
    return defaultState();
  }

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  const state = load();
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth();

  // ---------- helpers ----------
  const pad2 = n => String(n).padStart(2, '0');
  const dateKey = d => `${year}-${pad2(month + 1)}-${pad2(d)}`;
  const daysInMonth = () => new Date(year, month + 1, 0).getDate();

  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    Object.assign(node, props || {});
    node.append(...children);
    return node;
  }

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    return node;
  }

  // Stable seed per stroke, so the hand-drawn wobble doesn't change on every redraw.
  function seedOf(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 2147483646 + 1;
  }

  const xOf = (m, v) => {
    const clamped = Math.min(m.max, Math.max(m.min, v));
    return GRAPH_PAD + (clamped - m.min) / (m.max - m.min) * (GRAPH_W - 2 * GRAPH_PAD);
  };

  function ticksFor(m) {
    const range = m.max - m.min;
    const rough = range / 6;
    const pow = Math.pow(10, Math.floor(Math.log10(rough)));
    const step = [1, 2, 5, 10].map(f => f * pow).find(s => s >= rough);
    const ticks = [];
    for (let v = Math.ceil(m.min / step) * step; v <= m.max + 1e-9; v += step) {
      ticks.push(Math.round(v * 1000) / 1000);
    }
    return ticks;
  }

  // Habits in display order, grouped by type, with a null between groups as a spacer.
  function habitColumns() {
    const cols = [];
    for (const type of TYPES) {
      const group = state.habits.filter(h => h.type === type);
      if (group.length && cols.length) cols.push(null);
      cols.push(...group);
    }
    return cols;
  }

  function monthCount(h) {
    let n = 0;
    for (let d = 1; d <= daysInMonth(); d++) {
      if (state.checks[dateKey(d)] && state.checks[dateKey(d)][h.id]) n++;
    }
    return n;
  }

  // ---------- rendering ----------
  const page = document.getElementById('page');
  const scroller = document.getElementById('scroll');
  const table = document.getElementById('tracker');
  const ink = document.getElementById('ink');
  const title = document.getElementById('title-text');
  const titleRule = document.getElementById('title-rule');

  function render() {
    title.textContent = `${MONTHS[month]} ${year}`;
    const days = daysInMonth();
    const isThisMonth = year === now.getFullYear() && month === now.getMonth();

    // header
    const head = el('tr', null, el('th', { className: 'corner' }));
    const cols = habitColumns();
    for (const h of cols) {
      if (!h) { head.append(el('th', { className: 'sep' })); continue; }
      const btn = el('button', { className: 'vlabel', title: 'Edit habit' }, h.name);
      btn.onclick = () => openDialog('habit', h);
      head.append(el('th', { className: `habit t-${h.type}` }, btn));
    }
    const addHabit = el('button', { className: 'add', title: 'Add habit', ariaLabel: 'Add habit' }, '+');
    addHabit.onclick = () => openDialog('habit');
    head.append(el('th', { className: 'addcol' }, addHabit));

    for (const m of state.metrics) {
      const btn = el('button', { className: 'vlabel', title: 'Edit graph' }, m.name);
      btn.onclick = () => openDialog('metric', m);
      head.append(el('th', { className: 'metric' }, btn));

      const axis = svgEl('svg', { width: GRAPH_W, height: CELL, class: 'axis' });
      const rc = rough.svg(axis);
      for (const t of ticksFor(m)) {
        const x = xOf(m, t);
        const text = svgEl('text', { x, y: 15, class: 'tick' });
        text.textContent = t;
        axis.append(text, rc.line(x, 22, x, CELL, {
          stroke: INK, strokeWidth: 1.3, roughness: 0.6, seed: seedOf(`tick${m.id}${t}`),
        }));
      }
      head.append(el('th', { className: 'graph' }, axis));
    }
    const addMetric = el('button', { className: 'add wide', title: 'Add graph' }, '+ graph');
    addMetric.onclick = () => openDialog('metric');
    head.append(el('th', { className: 'addcol' }, addMetric));

    // body
    const body = el('tbody');
    for (let d = 1; d <= days; d++) {
      const key = dateKey(d);
      const tr = el('tr', null, el('td', { className: 'day' }, el('span', null, String(d))));
      if (isThisMonth && d === now.getDate()) tr.className = 'today';

      for (const h of cols) {
        if (!h) { tr.append(el('td', { className: 'sep' })); continue; }
        const on = !!(state.checks[key] && state.checks[key][h.id]);
        const btn = el('button');
        btn.setAttribute('aria-pressed', on);
        btn.setAttribute('aria-label', `${h.name}, ${MONTHS[month]} ${d}`);
        btn.onclick = () => toggle(key, h, btn);
        if (on) drawX(btn, key, h);
        const td = el('td', { className: `check t-${h.type}` }, btn);
        td.dataset.type = h.type;
        tr.append(td);
      }
      tr.append(el('td', { className: 'gap' }));

      for (const m of state.metrics) {
        const input = el('input', { type: 'number', step: 'any', inputMode: 'decimal' });
        input.setAttribute('aria-label', `${m.name}, ${MONTHS[month]} ${d}`);
        const v = state.values[key] && state.values[key][m.id];
        if (v != null) input.value = v;
        input.dataset.metric = m.id;
        input.dataset.key = key;
        input.oninput = () => {
          setValue(key, m.id, input.value === '' ? null : Number(input.value));
          drawGraph(m);
        };
        tr.append(el('td', { className: 'value' }, input));

        if (d === 1) {
          const svg = svgEl('svg', { width: GRAPH_W, height: CELL, class: 'plot' });
          svg.dataset.metric = m.id;
          svg.addEventListener('click', e => onGraphClick(e, m, svg));
          tr.append(el('td', { className: 'graph', rowSpan: days }, svg));
        }
      }
      if (d === 1) tr.append(el('td', { rowSpan: days }));
      body.append(tr);
    }

    // footer: how many times each habit was ticked this month
    const foot = el('tr', null, el('td', { className: 'day total-label' }, 'Total'));
    for (const h of cols) {
      if (!h) { foot.append(el('td', { className: 'sep' })); continue; }
      const td = el('td', { className: `count t-${h.type}` }, String(monthCount(h)));
      td.dataset.habit = h.id;
      td.setAttribute('aria-label', `${h.name}: total this month`);
      foot.append(td);
    }
    foot.append(el('td', { colSpan: 2 + state.metrics.length * 2 }));

    table.replaceChildren(el('thead', null, head), body, el('tfoot', null, foot));
    drawAll();
  }

  function drawAll() {
    drawInk();
    state.metrics.forEach(drawGraph);
    drawTitleRule();
    // Line the page's printed grid up with the tracker's cells.
    page.style.backgroundPosition = `${scroller.offsetLeft}px ${scroller.offsetTop}px`;
  }

  function drawTitleRule() {
    const w = title.offsetWidth + 16;
    titleRule.setAttribute('width', w);
    titleRule.replaceChildren(rough.svg(titleRule).line(2, 5, w - 2, 4, {
      stroke: INK, strokeWidth: 2, roughness: 1.2, bowing: 2, seed: seedOf(title.textContent),
    }));
  }

  // The ruled lines of the tracker, drawn by hand over the printed grid.
  function drawInk() {
    const body = table.tBodies[0];
    const rows = [...body.rows];
    const top = body.offsetTop;
    const bottom = top + body.offsetHeight;
    ink.setAttribute('width', table.offsetWidth);
    ink.setAttribute('height', table.offsetHeight);
    ink.replaceChildren();
    const rc = rough.svg(ink);

    const stroke = (x1, y1, x2, y2, color, width, key, multi) => {
      const s = seedOf(key);
      const over = 1 + s % 4; // lines overshoot their corners a little, like a ruler
      const dx = x1 === x2 ? 0 : over;
      const dy = y1 === y2 ? 0 : over;
      ink.append(rc.line(x1 - dx, y1 - dy, x2 + dx, y2 + dy, {
        stroke: color, strokeWidth: width, roughness: 0.7, bowing: 0.5,
        disableMultiStroke: !multi, seed: s,
      }));
    };

    // one ruled box per habit group, in that group's pen
    const groups = [];
    for (const td of rows[0].querySelectorAll('td.check')) {
      const last = groups[groups.length - 1];
      if (last && last.type === td.dataset.type && last.x1 === td.offsetLeft) last.x1 += td.offsetWidth;
      else groups.push({ type: td.dataset.type, x0: td.offsetLeft, x1: td.offsetLeft + td.offsetWidth });
    }
    let right = table.rows[0].cells[0].offsetWidth;
    for (const g of groups) {
      const color = PEN[g.type];
      for (let x = g.x0; x <= g.x1 + 0.5; x += CELL) {
        stroke(x, top, x, bottom, color, 1.3, `v${g.type}${x}`);
      }
      rows.forEach((r, i) => { if (i) stroke(g.x0, r.offsetTop, g.x1, r.offsetTop, color, 1.3, `h${g.type}${i}`); });
      stroke(g.x0, bottom, g.x1, bottom, color, 1.3, `hb${g.type}`);
      right = Math.max(right, g.x1);
    }

    // the left axis of each graph
    for (const td of rows[0].querySelectorAll('td.graph')) {
      stroke(td.offsetLeft, top, td.offsetLeft, bottom, INK, 1.6, `axis${td.offsetLeft}`, true);
      right = Math.max(right, td.offsetLeft + td.offsetWidth);
    }

    // heavy rules: under the header and beside the day numbers
    const dayRight = table.rows[0].cells[0].offsetWidth;
    stroke(dayRight - 8, top, right, top, INK, 1.8, 'head', true);
    stroke(dayRight, top - 12, dayRight, table.offsetHeight - 4, INK, 1.8, 'days', true);
  }

  function drawX(btn, key, h) {
    const svg = svgEl('svg', { width: CELL, height: CELL, 'aria-hidden': 'true' });
    const rc = rough.svg(svg);
    const opts = n => ({
      stroke: PEN[h.type], strokeWidth: 2, roughness: 1.1, bowing: 1.5, seed: seedOf(key + h.id + n),
    });
    svg.append(rc.line(7, 7, 23, 23, opts('a')), rc.line(23, 7, 7, 23, opts('b')));
    btn.replaceChildren(svg);
  }

  function drawGraph(m) {
    const svg = table.querySelector(`svg.plot[data-metric="${m.id}"]`);
    if (!svg) return;
    const body = table.tBodies[0];
    const rows = [...body.rows];
    svg.setAttribute('height', body.offsetHeight);
    svg.replaceChildren();
    const rc = rough.svg(svg);

    const points = [];
    rows.forEach((r, i) => {
      const key = dateKey(i + 1);
      const v = state.values[key] && state.values[key][m.id];
      if (v != null && !Number.isNaN(v)) {
        points.push([xOf(m, v), r.offsetTop - body.offsetTop + r.offsetHeight / 2]);
      }
    });
    if (points.length > 1) {
      svg.append(rc.linearPath(points, {
        stroke: INK, strokeWidth: 1.5, roughness: 0.6, bowing: 0.4, seed: seedOf(m.id),
      }));
    }
    for (const [x, y] of points) {
      svg.append(rc.circle(x, y, 7, {
        stroke: INK, fill: INK, fillStyle: 'solid', roughness: 0.5, seed: seedOf(`${m.id}${y}`),
      }));
    }
  }

  // ---------- actions ----------
  function toggle(key, habit, btn) {
    const day = state.checks[key] || (state.checks[key] = {});
    if (day[habit.id]) delete day[habit.id]; else day[habit.id] = true;
    if (!Object.keys(day).length) delete state.checks[key];
    const on = !!(state.checks[key] && state.checks[key][habit.id]);
    if (on) drawX(btn, key, habit); else btn.replaceChildren();
    btn.setAttribute('aria-pressed', on);
    const count = table.querySelector(`td.count[data-habit="${habit.id}"]`);
    if (count) count.textContent = monthCount(habit);
    save();
  }

  function setValue(key, metricId, value) {
    const day = state.values[key] || (state.values[key] = {});
    if (value == null || Number.isNaN(value)) delete day[metricId]; else day[metricId] = value;
    if (!Object.keys(day).length) delete state.values[key];
    save();
  }

  // Tap the graph to place (or, tapping the same spot again, remove) a point.
  function onGraphClick(e, m, svg) {
    const rect = svg.getBoundingClientRect();
    const days = daysInMonth();
    const d = Math.min(days, Math.max(1, Math.floor((e.clientY - rect.top) / (rect.height / days)) + 1));
    const frac = (e.clientX - rect.left - GRAPH_PAD) / (GRAPH_W - 2 * GRAPH_PAD);
    const range = m.max - m.min;
    const snap = range <= 12 ? 0.5 : range <= 40 ? 1 : Math.pow(10, Math.floor(Math.log10(range)) - 1);
    let v = Math.round((m.min + frac * range) / snap) * snap;
    v = Math.round(Math.min(m.max, Math.max(m.min, v)) * 1000) / 1000;

    const key = dateKey(d);
    const current = state.values[key] && state.values[key][m.id];
    const next = current === v ? null : v;
    setValue(key, m.id, next);
    const input = table.querySelector(`input[data-metric="${m.id}"][data-key="${key}"]`);
    if (input) input.value = next == null ? '' : next;
    drawGraph(m);
  }

  // ---------- add / edit dialog ----------
  const dlg = document.getElementById('dlg');
  const form = document.getElementById('dlg-form');
  const f = {
    title: document.getElementById('dlg-title'),
    name: document.getElementById('dlg-name'),
    range: document.getElementById('dlg-range'),
    type: document.getElementById('dlg-type'),
    min: document.getElementById('dlg-min'),
    max: document.getElementById('dlg-max'),
    error: document.getElementById('dlg-error'),
    del: document.getElementById('dlg-delete'),
    cancel: document.getElementById('dlg-cancel'),
  };
  let editing = null; // { kind: 'habit' | 'metric', item?: existing }

  function openDialog(kind, item) {
    editing = { kind, item };
    const label = kind === 'habit' ? 'habit' : 'graph';
    f.title.textContent = `${item ? 'Edit' : 'New'} ${label}`;
    f.name.value = item ? item.name : '';
    f.name.placeholder = kind === 'habit' ? 'e.g. Meditation' : 'e.g. Sleep (hours)';
    f.range.style.display = kind === 'metric' ? '' : 'none';
    f.type.style.display = kind === 'habit' ? '' : 'none';
    form.elements.type.value = item && kind === 'habit' ? item.type : 'daily';
    f.min.value = item && kind === 'metric' ? item.min : 0;
    f.max.value = item && kind === 'metric' ? item.max : 10;
    f.error.hidden = true;
    f.del.hidden = !item;
    dlg.showModal();
    f.name.focus();
    f.name.select();
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    const { kind, item } = editing;
    const name = f.name.value.trim();
    if (!name) return;

    if (kind === 'habit') {
      const type = form.elements.type.value;
      if (item) Object.assign(item, { name, type }); else state.habits.push({ id: uid(), name, type });
    } else {
      const min = Number(f.min.value);
      const max = Number(f.max.value);
      if (f.min.value === '' || f.max.value === '' || !(max > min)) {
        f.error.textContent = 'Graph max must be greater than graph min.';
        f.error.hidden = false;
        return;
      }
      if (item) Object.assign(item, { name, min, max });
      else state.metrics.push({ id: uid(), name, min, max });
    }
    save();
    dlg.close();
    render();
  });

  f.cancel.onclick = () => dlg.close();

  f.del.onclick = () => {
    const { kind, item } = editing;
    if (!confirm(`Delete "${item.name}" and everything recorded for it, in every month?`)) return;
    const list = kind === 'habit' ? 'habits' : 'metrics';
    const store = kind === 'habit' ? state.checks : state.values;
    state[list] = state[list].filter(x => x.id !== item.id);
    for (const key of Object.keys(store)) {
      delete store[key][item.id];
      if (!Object.keys(store[key]).length) delete store[key];
    }
    save();
    dlg.close();
    render();
  };

  // ---------- month navigation ----------
  function turnPage(dir) {
    page.classList.remove('turn-next', 'turn-prev');
    void page.offsetWidth; // restart the animation
    page.classList.add(dir > 0 ? 'turn-next' : 'turn-prev');
  }

  function shiftMonth(delta) {
    const d = new Date(year, month + delta, 1);
    year = d.getFullYear();
    month = d.getMonth();
    render();
    turnPage(delta);
  }
  document.getElementById('prev').onclick = () => shiftMonth(-1);
  document.getElementById('next').onclick = () => shiftMonth(1);
  document.getElementById('today').onclick = () => {
    const delta = (now.getFullYear() - year) * 12 + now.getMonth() - month;
    if (delta) shiftMonth(delta);
  };

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(drawAll, 100);
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawAll);

  render();
})();
