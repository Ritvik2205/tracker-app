(() => {
  'use strict';

  gsap.registerPlugin(ScrollToPlugin);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) gsap.globalTimeline.timeScale(50);

  const STORAGE_KEY = 'tracker-app:v1';
  const SVG_NS = 'http://www.w3.org/2000/svg';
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

  // Everything is sized in squares of the printed grid (--u), which is larger on phones.
  let U, CELL, GRAPH_W, GRAPH_PAD;
  function measure() {
    const u = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--u'));
    const changed = u !== U;
    U = u;
    CELL = 2 * U;
    GRAPH_W = 14 * U;
    GRAPH_PAD = U;
    return changed;
  }
  measure();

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
  const isThisMonth = () => year === now.getFullYear() && month === now.getMonth();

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

  // Animate strokes as if they were being drawn by pen.
  function penIn(root, vars) {
    const paths = [...root.querySelectorAll('path')];
    for (const p of paths) {
      const len = p.getTotalLength();
      p.style.strokeDasharray = len;
      p.style.strokeDashoffset = len;
    }
    return gsap.to(paths, Object.assign({
      strokeDashoffset: 0, duration: 0.22, stagger: 0.12, ease: 'power2.out',
    }, vars));
  }

  // ---------- rendering ----------
  const page = document.getElementById('page');
  const scroller = document.getElementById('scroll');
  const sheet = document.getElementById('sheet');
  const table = document.getElementById('tracker');
  const ink = document.getElementById('ink');
  const title = document.getElementById('title');
  const titleText = document.getElementById('title-text');
  const titleRule = document.getElementById('title-rule');
  const rules = {
    h: document.getElementById('rule-h'),
    v: document.getElementById('rule-v'),
    f: document.getElementById('rule-f'),
  };

  function render() {
    measure();
    titleText.textContent = `${MONTHS[month]} ${year}`;
    const days = daysInMonth();
    const thisMonth = isThisMonth();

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
        const text = svgEl('text', { x, y: CELL / 2, class: 'tick' });
        text.textContent = t;
        axis.append(text, rc.line(x, CELL * 0.73, x, CELL, {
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
      if (thisMonth && d === now.getDate()) tr.className = 'today';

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
          drawGraph(m, key);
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
      const td = el('td', { className: `count t-${h.type}` }, el('span', null, String(monthCount(h))));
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
    state.metrics.forEach(m => drawGraph(m));
    drawTitleRule();
    // Line the page's printed grid up with the tracker's cells.
    page.style.backgroundPosition = `${scroller.offsetLeft}px ${scroller.offsetTop}px`;
  }

  function drawTitleRule() {
    const w = titleText.offsetWidth + 16;
    titleRule.setAttribute('width', w);
    titleRule.replaceChildren(rough.svg(titleRule).line(2, 5, w - 2, 4, {
      stroke: INK, strokeWidth: 2, roughness: 1.2, bowing: 2, seed: seedOf(titleText.textContent),
    }));
  }

  // The ruled lines of the tracker, drawn by hand over the printed grid.
  function drawInk() {
    const body = table.tBodies[0];
    const rows = [...body.rows];
    const top = body.offsetTop;
    const bottom = top + body.offsetHeight;
    const W = table.offsetWidth;
    const H = table.offsetHeight;
    ink.setAttribute('width', W);
    ink.setAttribute('height', H);
    ink.replaceChildren();

    const stroke = (svg, x1, y1, x2, y2, color, width, key, multi) => {
      const s = seedOf(key);
      const over = 1 + s % 4; // lines overshoot their corners a little, like a ruler
      const dx = x1 === x2 ? 0 : over;
      const dy = y1 === y2 ? 0 : over;
      svg.append(rough.svg(svg).line(x1 - dx, y1 - dy, x2 + dx, y2 + dy, {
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
    const dayRight = table.rows[0].cells[0].offsetWidth;
    let habitsRight = dayRight;
    for (const g of groups) {
      const color = PEN[g.type];
      for (let x = g.x0; x <= g.x1 + 0.5; x += CELL) {
        stroke(ink, x, top, x, bottom, color, 1.3, `v${g.type}${x}`);
      }
      rows.forEach((r, i) => {
        if (i) stroke(ink, g.x0, r.offsetTop, g.x1, r.offsetTop, color, 1.3, `h${g.type}${i}`);
      });
      stroke(ink, g.x0, bottom, g.x1, bottom, color, 1.3, `hb${g.type}`);
      habitsRight = Math.max(habitsRight, g.x1);
    }

    // the left axis of each graph
    let right = habitsRight;
    for (const td of rows[0].querySelectorAll('td.graph')) {
      stroke(ink, td.offsetLeft, top, td.offsetLeft, bottom, INK, 1.6, `axis${td.offsetLeft}`, true);
      right = Math.max(right, td.offsetLeft + td.offsetWidth);
    }

    // Heavy rules that stay pinned with the header, day numbers and totals while scrolling.
    const set = (rule, w, h) => {
      const svg = rule.querySelector('svg');
      svg.setAttribute('width', w);
      svg.setAttribute('height', h);
      svg.replaceChildren();
      const shade = rule.querySelector('.shade');
      if (shade) Object.assign(shade.style, w > h ? { width: `${W}px` } : { height: `${H}px` });
      return svg;
    };
    stroke(set(rules.h, W, 10), 5, 5, right, 5, INK, 1.8, 'head', true);
    stroke(set(rules.v, 10, H), 5, top - 12, 5, H - 4, INK, 1.8, 'days', true);
    stroke(set(rules.f, W, 10), 5, 5, habitsRight, 5, INK, 1.5, 'foot', true);
  }

  function drawX(btn, key, h) {
    const svg = svgEl('svg', { width: CELL, height: CELL, 'aria-hidden': 'true' });
    const rc = rough.svg(svg);
    const a = CELL * 0.24;
    const b = CELL * 0.76;
    const opts = n => ({
      stroke: PEN[h.type], strokeWidth: 2, roughness: 1.1, bowing: 1.5, seed: seedOf(key + h.id + n),
    });
    svg.append(rc.line(a, a, b, b, opts('a')), rc.line(b, a, a, b, opts('b')));
    btn.replaceChildren(svg);
    return svg;
  }

  // popKey: the day whose point was just added, so it can pop in.
  function drawGraph(m, popKey) {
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
        points.push([xOf(m, v), r.offsetTop - body.offsetTop + r.offsetHeight / 2, key]);
      }
    });
    if (points.length > 1) {
      svg.append(rc.linearPath(points.map(p => [p[0], p[1]]), {
        stroke: INK, strokeWidth: 1.5, roughness: 0.6, bowing: 0.4, seed: seedOf(m.id),
      }));
    }
    for (const [x, y, key] of points) {
      const dot = rc.circle(x, y, 7, {
        stroke: INK, fill: INK, fillStyle: 'solid', roughness: 0.5, seed: seedOf(`${m.id}${y}`),
      });
      svg.append(dot);
      if (key === popKey) {
        gsap.from(dot, { scale: 0, svgOrigin: `${x} ${y}`, duration: 0.45, ease: 'back.out(3)' });
      }
    }
  }

  // ---------- actions ----------
  function toggle(key, habit, btn) {
    const day = state.checks[key] || (state.checks[key] = {});
    if (day[habit.id]) delete day[habit.id]; else day[habit.id] = true;
    if (!Object.keys(day).length) delete state.checks[key];
    const on = !!(state.checks[key] && state.checks[key][habit.id]);
    btn.setAttribute('aria-pressed', on);

    const old = btn.firstChild;
    if (on) {
      penIn(drawX(btn, key, habit));
    } else if (old) {
      gsap.to(old, {
        opacity: 0, scale: 0.5, transformOrigin: '50% 50%', duration: 0.16, ease: 'power2.in',
        onComplete: () => old.remove(),
      });
    }

    const count = table.querySelector(`td.count[data-habit="${habit.id}"] span`);
    if (count) {
      count.textContent = monthCount(habit);
      gsap.fromTo(count, { scale: 1.6 }, { scale: 1, duration: 0.5, ease: 'back.out(2.5)' });
    }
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
    drawGraph(m, key);
  }

  // ---------- motion ----------
  // The page's lines appear as if freshly ruled.
  function reveal() {
    gsap.fromTo(ink.children, { opacity: 0 }, { opacity: 1, duration: 0.3, stagger: { amount: 0.4 }, ease: 'none' });
    penIn(rules.h, { duration: 0.5, stagger: 0 });
    penIn(rules.v, { duration: 0.6, stagger: 0 });
    penIn(rules.f, { duration: 0.5, stagger: 0 });
    penIn(titleRule, { duration: 0.4, stagger: 0, delay: 0.1 });
  }

  function scrollToToday(duration) {
    const row = table.querySelector('tr.today');
    if (!row || scroller.scrollHeight <= scroller.clientHeight) return;
    const head = table.tHead.offsetHeight;
    const foot = table.tFoot.offsetHeight;
    const room = scroller.clientHeight - head - foot;
    const y = row.offsetTop - head - room / 2 + CELL / 2;
    const max = scroller.scrollHeight - scroller.clientHeight;
    gsap.to(scroller, {
      scrollTo: { y: Math.max(0, Math.min(max, y)), autoKill: true },
      duration, ease: 'power3.out', overwrite: true,
    });
    gsap.fromTo(row.querySelector('td.day span'), { scale: 1.7 },
      { scale: 1, duration: 0.7, delay: duration * 0.5, ease: 'elastic.out(1, 0.5)' });
  }

  // Soft shadows under the pinned header and beside the pinned day numbers, once content slides beneath.
  const shadeH = gsap.quickTo(rules.h.querySelector('.shade'), 'opacity', { duration: 0.25, ease: 'power2.out' });
  const shadeV = gsap.quickTo(rules.v.querySelector('.shade'), 'opacity', { duration: 0.25, ease: 'power2.out' });
  scroller.addEventListener('scroll', () => {
    shadeH(Math.min(1, scroller.scrollTop / 24));
    shadeV(Math.min(1, scroller.scrollLeft / 24));
  }, { passive: true });

  // Springy press feedback on the round buttons.
  const pressable = e => e.target.closest && e.target.closest('.nav, .text-btn, .add, .actions button');
  document.addEventListener('pointerdown', e => {
    const b = pressable(e);
    if (b) gsap.to(b, { scale: 0.9, duration: 0.12, ease: 'power2.out', overwrite: true });
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerout']) {
    document.addEventListener(type, e => {
      const b = pressable(e);
      if (b) gsap.to(b, { scale: 1, duration: 0.5, ease: 'elastic.out(1, 0.45)', overwrite: true });
    });
  }

  // ---------- add / edit dialog ----------
  const dlg = document.getElementById('dlg');
  const scrim = document.getElementById('scrim');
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
    if (!item) f.name.focus();

    gsap.killTweensOf([dlg, scrim]);
    gsap.set(scrim, { display: 'block' });
    gsap.fromTo(scrim, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'power2.out' });
    gsap.fromTo(dlg, { y: 70, opacity: 0, rotation: -6, scale: 0.9 },
      { y: 0, opacity: 1, rotation: -0.8, scale: 1, duration: 0.5, ease: 'back.out(1.5)' });
  }

  function closeDialog(then) {
    gsap.killTweensOf([dlg, scrim]);
    gsap.to(scrim, { opacity: 0, duration: 0.2, ease: 'power2.in', onComplete: () => gsap.set(scrim, { display: 'none' }) });
    gsap.to(dlg, {
      y: 50, opacity: 0, rotation: 4, scale: 0.95, duration: 0.2, ease: 'power2.in',
      onComplete: () => {
        dlg.close();
        if (then) then();
      },
    });
  }

  dlg.addEventListener('cancel', e => { // Esc key
    e.preventDefault();
    closeDialog();
  });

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
        gsap.fromTo(dlg, { x: -8 }, { x: 0, duration: 0.5, ease: 'elastic.out(1.2, 0.25)' });
        return;
      }
      if (item) Object.assign(item, { name, min, max });
      else state.metrics.push({ id: uid(), name, min, max });
    }
    save();
    closeDialog(() => {
      render();
      reveal();
    });
  });

  f.cancel.onclick = () => closeDialog();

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
    closeDialog(() => {
      render();
      reveal();
    });
  };

  // ---------- month navigation ----------
  let turning = false;
  function shiftMonth(delta) {
    if (turning || !delta) return;
    turning = true;
    const dir = Math.sign(delta);
    const moving = [sheet, title];
    gsap.timeline({ onComplete: () => { turning = false; } })
      .to(moving, { x: -28 * dir, opacity: 0, duration: 0.16, ease: 'power2.in' })
      .add(() => {
        const d = new Date(year, month + delta, 1);
        year = d.getFullYear();
        month = d.getMonth();
        render();
        reveal();
        if (isThisMonth()) scrollToToday(0.8);
      })
      .fromTo(moving, { x: 28 * dir, opacity: 0 },
        { x: 0, opacity: 1, duration: 0.42, ease: 'power3.out', clearProps: 'transform,opacity' });
  }
  document.getElementById('prev').onclick = () => shiftMonth(-1);
  document.getElementById('next').onclick = () => shiftMonth(1);
  document.getElementById('today').onclick = () => {
    const delta = (now.getFullYear() - year) * 12 + now.getMonth() - month;
    if (delta) shiftMonth(delta); else scrollToToday(0.8);
  };

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (measure()) render(); else drawAll(); }, 100);
  });

  render();
  reveal();
  const settle = () => {
    drawAll();
    scrollToToday(1);
  };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(settle); else settle();
})();
