(() => {
  'use strict';

  const STORAGE_KEY = 'tracker-app:v1';
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const GRAPH_W = 170;
  const GRAPH_PAD = 14;
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

  const TYPES = ['daily', 'avoid', 'count'];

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
  const table = document.getElementById('tracker');
  const title = document.getElementById('title');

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
    head.append(el('th', null, addHabit));

    for (const m of state.metrics) {
      const btn = el('button', { className: 'vlabel', title: 'Edit graph' }, m.name);
      btn.onclick = () => openDialog('metric', m);
      head.append(el('th', { className: 'metric' }, btn));

      const axis = svgEl('svg', { width: GRAPH_W, height: 20 });
      for (const t of ticksFor(m)) {
        const text = svgEl('text', { x: xOf(m, t), y: 14, class: 'tick' });
        text.textContent = t;
        axis.append(text);
      }
      head.append(el('th', { className: 'graph' }, axis));
    }
    const addMetric = el('button', { className: 'add wide', title: 'Add graph' }, '+ graph');
    addMetric.onclick = () => openDialog('metric');
    head.append(el('th', null, addMetric));

    // body
    const body = el('tbody');
    for (let d = 1; d <= days; d++) {
      const key = dateKey(d);
      const tr = el('tr', null, el('td', { className: 'day' }, String(d)));
      if (isThisMonth && d === now.getDate()) tr.className = 'today';

      for (const h of cols) {
        if (!h) { tr.append(el('td', { className: 'sep' })); continue; }
        const on = !!(state.checks[key] && state.checks[key][h.id]);
        const btn = el('button', { className: on ? 'on' : '' });
        btn.setAttribute('aria-pressed', on);
        btn.setAttribute('aria-label', `${h.name}, ${MONTHS[month]} ${d}`);
        btn.onclick = () => toggle(key, h.id, btn);
        tr.append(el('td', { className: `check t-${h.type}` }, btn));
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
          const svg = svgEl('svg', { width: GRAPH_W, class: 'plot' });
          svg.dataset.metric = m.id;
          svg.addEventListener('click', e => onGraphClick(e, m, svg));
          const td = el('td', { className: 'graph', rowSpan: days }, svg);
          tr.append(td);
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
    state.metrics.forEach(drawGraph);
  }

  // Measure where each day's row actually sits so points line up with the grid.
  function rowEdges(svg) {
    svg.setAttribute('height', 0);
    const rows = [...table.tBodies[0].rows];
    const top = rows[0].getBoundingClientRect().top;
    const edges = rows.map(r => r.getBoundingClientRect().top - top);
    edges.push(rows[rows.length - 1].getBoundingClientRect().bottom - top);
    return edges;
  }

  function drawGraph(m) {
    const svg = table.querySelector(`svg.plot[data-metric="${m.id}"]`);
    if (!svg) return;
    const days = daysInMonth();
    const edges = rowEdges(svg);
    const height = edges[days];
    svg.setAttribute('height', height);
    svg.replaceChildren();

    for (const t of ticksFor(m)) {
      const x = xOf(m, t);
      svg.append(svgEl('line', { x1: x, x2: x, y1: 0, y2: height, class: 'grid-line' }));
    }
    for (let d = 1; d < days; d++) {
      svg.append(svgEl('line', { x1: 0, x2: GRAPH_W, y1: edges[d], y2: edges[d], class: 'row-line' }));
    }

    const points = [];
    for (let d = 1; d <= days; d++) {
      const v = state.values[dateKey(d)] && state.values[dateKey(d)][m.id];
      if (v != null && !Number.isNaN(v)) points.push([xOf(m, v), (edges[d - 1] + edges[d]) / 2]);
    }
    if (points.length > 1) {
      svg.append(svgEl('polyline', { points: points.map(p => p.join(',')).join(' '), class: 'series' }));
    }
    for (const [x, y] of points) {
      svg.append(svgEl('circle', { cx: x, cy: y, r: 3.5, class: 'dot' }));
    }
  }

  // ---------- actions ----------
  function toggle(key, habitId, btn) {
    const day = state.checks[key] || (state.checks[key] = {});
    if (day[habitId]) delete day[habitId]; else day[habitId] = true;
    if (!Object.keys(day).length) delete state.checks[key];
    const on = !!(state.checks[key] && state.checks[key][habitId]);
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-pressed', on);
    const habit = state.habits.find(h => h.id === habitId);
    const count = table.querySelector(`td.count[data-habit="${habitId}"]`);
    if (habit && count) count.textContent = monthCount(habit);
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
    f.range.hidden = kind !== 'metric';
    f.range.style.display = kind === 'metric' ? '' : 'none';
    f.type.style.display = kind === 'habit' ? '' : 'none';
    const type = item && kind === 'habit' ? item.type : 'daily';
    form.elements.type.value = type;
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
  function shiftMonth(delta) {
    const d = new Date(year, month + delta, 1);
    year = d.getFullYear();
    month = d.getMonth();
    render();
  }
  document.getElementById('prev').onclick = () => shiftMonth(-1);
  document.getElementById('next').onclick = () => shiftMonth(1);
  document.getElementById('today').onclick = () => {
    year = now.getFullYear();
    month = now.getMonth();
    render();
  };

  render();
})();
