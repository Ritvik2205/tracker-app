(() => {
  'use strict';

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
  let metricId = state.metrics.length ? state.metrics[0].id : null; // the graph on show

  // ---------- helpers ----------
  const clamp = (lo, hi, v) => Math.min(hi, Math.max(lo, v));
  const pad2 = n => String(n).padStart(2, '0');
  const dateKey = (d, y = year, m = month) => `${y}-${pad2(m + 1)}-${pad2(d)}`;
  const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
  const isNow = (y, m) => y === now.getFullYear() && m === now.getMonth();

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

  const place = (node, x, y, w) => {
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    if (w != null) node.style.width = `${w}px`;
    return node;
  };

  // Animate strokes as if they were being drawn by pen.
  function penIn(root, vars) {
    const paths = [...root.querySelectorAll('path')];
    for (const p of paths) {
      const len = p.getTotalLength();
      p.style.strokeDasharray = len;
      p.style.strokeDashoffset = len;
    }
    return gsap.to(paths, Object.assign({
      strokeDashoffset: 0, duration: 0.24, stagger: 0.11, ease: 'power2.out',
    }, vars));
  }

  // ---------- layout ----------
  const book = document.getElementById('book');
  const leaves = document.getElementById('leaves');
  const dim = document.getElementById('dim');
  const tab = document.getElementById('tab');
  const panel = document.getElementById('panel');

  // Invisible strips as tall as the notch and home-indicator areas.
  const insetTop = el('div', { className: 'inset inset-top' });
  const insetBottom = el('div', { className: 'inset inset-bottom' });
  book.append(insetTop, insetBottom);

  const TOP = 56;    // title bar
  const DAY_W = 42;  // day numbers
  const RIGHT = 46;  // room for the + button and the graphs ribbon
  const MIN_ROW = 14;
  let W, H, CH, HEAD;

  // Rows are sized so that 31 days plus the totals exactly fill the screen.
  function measure() {
    W = book.clientWidth;
    H = book.clientHeight;
    const sat = insetTop.offsetHeight;
    const sab = insetBottom.offsetHeight;
    HEAD = clamp(84, 128, H * 0.125);
    const room = H - sat - Math.max(14, sab * 0.75) - TOP - HEAD;
    CH = clamp(MIN_ROW, 30, room / 32);
    const s = document.documentElement.style;
    s.setProperty('--top', `${TOP}px`);
    s.setProperty('--head', `${HEAD}px`);
    s.setProperty('--ch', `${CH}px`);
    s.setProperty('--fs', `${clamp(11, 20, CH * 0.8)}px`);
  }

  // Label size that lets a habit's name fit the header without being cut off.
  const pen2d = document.createElement('canvas').getContext('2d');
  function labelSize(name, colW) {
    pen2d.font = '100px "Patrick Hand"';
    const perPx = pen2d.measureText(name.toUpperCase()).width / 100 + name.length * 0.05;
    return clamp(9.5, Math.min(17, colW * 0.8), (HEAD - 12) / perPx);
  }

  function ruler(svg) {
    const rc = rough.svg(svg);
    return (x1, y1, x2, y2, color, width, key, multi) => {
      const s = seedOf(key);
      const over = 1 + s % 3; // lines overshoot their corners a little
      const dx = x1 === x2 ? 0 : over;
      const dy = y1 === y2 ? 0 : over;
      const g = rc.line(x1 - dx, y1 - dy, x2 + dx, y2 + dy, {
        stroke: color, strokeWidth: width, roughness: 0.6, bowing: 0.4,
        disableMultiStroke: !multi, seed: s,
      });
      svg.append(g);
      return g;
    };
  }

  function dayNumbers(sheet, y, m) {
    for (let d = 1; d <= daysIn(y, m); d++) {
      const today = isNow(y, m) && d === now.getDate();
      sheet.append(place(el('div', { className: `day${today ? ' is-today' : ''}` }, String(d)),
        0, HEAD + (d - 1) * CH, DAY_W));
    }
  }

  function printedGrid(days) {
    const print = el('div', { className: 'print' });
    print.style.height = `${HEAD + (days + 1) * CH}px`;
    print.style.backgroundPosition = `${DAY_W - 14}px ${HEAD % CH}px`;
    return print;
  }

  // ---------- a month's page ----------
  function buildLeaf(y, m) {
    const days = daysIn(y, m);
    const cols = habitColumns();
    const SEP = 8;
    const seps = cols.filter(h => !h).length;
    const count = Math.max(1, cols.length - seps);
    const colW = Math.min(CH * 3.5, (W - DAY_W - RIGHT - seps * SEP) / count);
    const bottom = HEAD + days * CH;
    const name = `${MONTHS[m]} ${y}`;

    const node = el('article', { className: 'leaf paper' });
    if (CH <= MIN_ROW) node.classList.add('scrolls'); // e.g. a phone held sideways

    const titleText = el('span', null, name);
    const titleRule = svgEl('svg', { height: 10, 'aria-hidden': 'true' });
    const prev = el('button', { className: 'nav', ariaLabel: 'Previous month' }, '‹');
    const next = el('button', { className: 'nav', ariaLabel: 'Next month' }, '›');
    const today = el('button', { className: 'text-btn' }, 'Today');
    prev.onclick = () => shiftMonth(-1);
    next.onclick = () => shiftMonth(1);
    today.onclick = goToday;
    node.append(el('header', { className: 'top' }, prev, el('h1', null, titleText, titleRule), next, today));

    const sheet = el('div', { className: 'sheet' });
    sheet.style.height = `${bottom + CH + 10}px`;
    const marker = el('div', { className: 'marker' });
    const ink = svgEl('svg', { width: W, height: bottom + CH, class: 'ink', 'aria-hidden': 'true' });
    const rule = ruler(ink);
    sheet.append(printedGrid(days), marker, ink);
    dayNumbers(sheet, y, m);

    const markRow = (d, duration = 0.45) => gsap.to(marker, {
      y: HEAD + (d - 1) * CH, opacity: 1, duration, ease: 'power4.out', overwrite: true,
    });
    if (isNow(y, m)) gsap.set(marker, { y: HEAD + (now.getDate() - 1) * CH });
    else gsap.set(marker, { y: HEAD, opacity: 0 });

    const tally = h => {
      let n = 0;
      for (let d = 1; d <= days; d++) if ((state.checks[dateKey(d, y, m)] || {})[h.id]) n++;
      return String(n);
    };

    // each group of habits is a ruled box in its own pen
    let x = DAY_W;
    let group = null;
    const closeGroup = () => {
      if (!group) return;
      const c = PEN[group.type];
      for (let d = 1; d <= days; d++) {
        rule(group.x, HEAD + d * CH, x, HEAD + d * CH, c, 1.1, `h${group.type}${d}`);
      }
      rule(x, HEAD, x, bottom, c, 1.2, `v${group.type}end`);
      group = null;
    };
    cols.forEach((h, i) => {
      if (!h) { closeGroup(); x += SEP; return; }
      if (!group) group = { type: h.type, x };
      rule(x, HEAD, x, bottom, PEN[h.type], 1.2, `v${h.type}${i}`);

      const text = el('span', null, h.name);
      text.style.fontSize = `${labelSize(h.name, colW)}px`;
      const label = el('button', { className: `vlabel t-${h.type}`, title: 'Edit habit' }, text);
      label.onclick = () => openDialog('habit', h);
      sheet.append(place(label, x, 0, colW));

      const total = el('span', null, tally(h));
      const foot = el('div', { className: `count t-${h.type}` }, total);
      foot.setAttribute('aria-label', `${h.name}: total this month`);

      for (let d = 1; d <= days; d++) {
        const key = dateKey(d, y, m);
        const on = !!(state.checks[key] || {})[h.id];
        const cell = el('button', { className: 'cell' });
        cell.setAttribute('aria-pressed', on);
        cell.setAttribute('aria-label', `${h.name}, ${MONTHS[m]} ${d}`);
        cell.onpointerdown = () => markRow(d);
        cell.onclick = () => {
          toggle(key, h, cell, colW);
          total.textContent = tally(h);
          gsap.fromTo(total, { scale: 1.55 }, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.55)', overwrite: true });
        };
        if (on) drawX(cell, key, h, colW);
        sheet.append(place(cell, x, HEAD + (d - 1) * CH, colW));
      }
      sheet.append(place(foot, x, bottom, colW));
      x += colW;
    });
    closeGroup();

    rule(12, HEAD, W - 14, HEAD, INK, 1.8, 'head', true);
    rule(DAY_W, HEAD - 10, DAY_W, bottom + CH - 4, INK, 1.8, 'days', true);
    rule(12, bottom, x, bottom, INK, 1.6, 'foot', true);
    sheet.append(place(el('div', { className: 'day total' }, 'Total'), 0, bottom, DAY_W));

    const add = el('button', { className: 'add', title: 'Add habit', ariaLabel: 'Add habit' }, '+');
    add.onclick = () => openDialog('habit');
    sheet.append(place(add, Math.min(x + 7, W - RIGHT + 2), HEAD - 40));

    const shade = el('div', { className: 'shade' });
    node.append(sheet, shade);
    return {
      node, shade, ink, y, m, markRow,
      underline() { // needs the title to be on the page to know its width
        const w = titleText.offsetWidth + 14;
        titleRule.setAttribute('width', w);
        titleRule.replaceChildren(rough.svg(titleRule).line(2, 5, w - 2, 4, {
          stroke: INK, strokeWidth: 1.8, roughness: 1.1, bowing: 2, seed: seedOf(name),
        }));
      },
    };
  }

  function drawX(cell, key, h, colW) {
    const svg = svgEl('svg', { width: colW, height: CH, 'aria-hidden': 'true' });
    const rc = rough.svg(svg);
    const r = Math.min(CH, colW) * 0.34;
    const cx = colW / 2;
    const cy = CH / 2;
    const opts = n => ({
      stroke: PEN[h.type], strokeWidth: 2, roughness: 0.9, bowing: 1.5, seed: seedOf(key + h.id + n),
    });
    svg.append(rc.line(cx - r, cy - r, cx + r, cy + r, opts('a')), rc.line(cx + r, cy - r, cx - r, cy + r, opts('b')));
    cell.replaceChildren(svg);
    return svg;
  }

  function toggle(key, habit, cell, colW) {
    const day = state.checks[key] || (state.checks[key] = {});
    const on = !day[habit.id];
    if (on) day[habit.id] = true; else delete day[habit.id];
    if (!Object.keys(day).length) delete state.checks[key];
    save();
    cell.setAttribute('aria-pressed', on);
    if (on) {
      penIn(drawX(cell, key, habit, colW));
    } else {
      const old = cell.firstChild;
      if (old) gsap.to(old, {
        opacity: 0, scale: 0.4, transformOrigin: '50% 50%', duration: 0.2, ease: 'power2.in',
        onComplete: () => old.remove(),
      });
    }
  }

  function setValue(key, metricId, value) {
    const day = state.values[key] || (state.values[key] = {});
    if (value == null || Number.isNaN(value)) delete day[metricId]; else day[metricId] = value;
    if (!Object.keys(day).length) delete state.values[key];
    save();
  }

  // ---------- turning pages ----------
  let leaf = null;  // the page on show
  let turn = null;  // { dir, out, inc, top, under, p, tween } while a page is moving

  function mount(l) {
    leaves.append(l.node);
    l.underline();
  }

  function beginTurn(delta) {
    const dir = Math.sign(delta);
    const d = new Date(leaf.y, leaf.m + delta, 1);
    const inc = buildLeaf(d.getFullYear(), d.getMonth());
    mount(inc);
    // Forwards lifts this page off the next one; backwards lays the last page over this one.
    turn = { dir, out: leaf, inc, p: 0, top: dir > 0 ? leaf : inc, under: dir > 0 ? inc : leaf };
    turn.top.node.style.zIndex = 2;
    turn.under.node.style.zIndex = 1;
    applyTurn();
  }

  function applyTurn() {
    const lift = turn.dir > 0 ? turn.p : 1 - turn.p;
    gsap.set(turn.top.node, {
      rotationY: -94 * lift, skewY: -2.5 * Math.sin(lift * Math.PI), transformPerspective: 1800,
    });
    turn.top.shade.style.opacity = lift * 0.55;
    turn.under.shade.style.opacity = (1 - lift) * 0.6;
  }

  function finishTurn(commit) {
    const { out, inc } = turn;
    const keep = commit ? inc : out;
    (commit ? out : inc).node.remove();
    gsap.set(keep.node, { clearProps: 'transform,zIndex' });
    keep.shade.style.opacity = 0;
    leaf = keep;
    turn = null;
    year = leaf.y;
    month = leaf.m;
    if (commit) {
      buildPanel();
      if (isNow(year, month)) leaf.markRow(now.getDate());
    }
  }

  const moveTurn = (p, vars) => {
    turn.tween = gsap.to(turn, Object.assign({ p, onUpdate: applyTurn, overwrite: true }, vars));
  };
  const settleTurn = commit => {
    turn.commit = commit;
    moveTurn(commit ? 1 : 0, {
      duration: commit ? 0.75 : 0.5, ease: 'power3.out', onComplete: () => finishTurn(commit),
    });
  };
  // Never make a tap wait: a page still settling is dropped into place at once.
  function hurry() {
    if (!turn) return;
    turn.tween && turn.tween.kill();
    finishTurn(turn.commit !== false);
  }

  function shiftMonth(delta) {
    hurry();
    if (!delta) return;
    beginTurn(delta);
    turn.commit = true;
    moveTurn(1, { duration: 0.85, ease: 'power2.inOut', onComplete: () => finishTurn(true) });
  }

  function goToday() {
    hurry();
    const delta = (now.getFullYear() - year) * 12 + now.getMonth() - month;
    if (delta) { shiftMonth(delta); return; }
    leaf.markRow(now.getDate(), 0.7);
    gsap.fromTo(leaf.node.querySelector('.is-today'), { scale: 1.6 },
      { scale: 1, transformOrigin: '80% 50%', duration: 0.8, ease: 'elastic.out(1, 0.5)', overwrite: true });
  }

  // ---------- the graph page ----------
  const drawer = { p: 0 }; // 0 = tucked away, 1 = fully across
  let drawerOpen = false;
  let plot = null;

  function applyDrawer() {
    const x = (1 - drawer.p) * W;
    gsap.set(panel, { x });
    gsap.set(tab, { x: x - W });
    gsap.set(leaves, { x: -0.22 * W * drawer.p });
    dim.style.opacity = drawer.p * 0.6;
    panel.style.visibility = drawer.p > 0.001 ? 'visible' : 'hidden';
  }

  function setDrawer(open) {
    const opening = open && !drawerOpen;
    if (!open && panel.contains(document.activeElement)) document.activeElement.blur();
    drawerOpen = open;
    panel.inert = !open;
    leaves.inert = open;
    gsap.to(drawer, { p: open ? 1 : 0, duration: 0.7, ease: 'expo.out', onUpdate: applyDrawer, overwrite: true });
    if (opening && plot) plot.drawIn();
  }
  tab.onclick = () => setDrawer(true);

  const currentMetric = () => state.metrics.find(m => m.id === metricId) || state.metrics[0];

  function buildPanel() {
    const days = daysIn(year, month);
    const m = currentMetric();
    plot = null;

    const back = el('button', { className: 'text-btn' }, '‹ Habits');
    back.onclick = () => setDrawer(false);
    const sheet = el('div', { className: 'sheet' });
    const tabs = el('div', { className: 'metrics' });
    for (const x of state.metrics) {
      const on = x === m;
      const btn = el('button', { className: 'text-btn', title: on ? 'Edit graph' : 'Show graph' }, on ? `${x.name} ✎` : x.name);
      btn.setAttribute('aria-pressed', on);
      btn.onclick = () => {
        if (on) { openDialog('metric', x); return; }
        metricId = x.id;
        buildPanel();
        plot.drawIn(0);
      };
      tabs.append(btn);
    }
    const add = el('button', { className: 'text-btn new', title: 'Add graph' }, '+ graph');
    add.onclick = () => openDialog('metric');
    tabs.append(add);

    sheet.append(printedGrid(days), tabs);
    if (m) {
      dayNumbers(sheet, year, month);
      plot = buildPlot(m, sheet, days);
    } else {
      sheet.append(el('p', { className: 'empty' }, 'No graphs yet. Add one for sleep, weight, mood…'));
    }
    panel.replaceChildren(
      el('header', { className: 'top' }, back, el('h1', null, `${MONTHS[month]} ${year}`)), sheet);
    tabs.classList.toggle('long', tabs.scrollWidth > tabs.clientWidth); // needs its own sideways scroll
  }

  function buildPlot(m, sheet, days) {
    const VAL_W = 50;
    const left = DAY_W + VAL_W;
    const PAD = 16;
    const w = W - left - 18;
    const h = days * CH;
    const xOf = v => PAD + (clamp(m.min, m.max, v) - m.min) / (m.max - m.min) * (w - 2 * PAD);
    const valueOf = d => (state.values[dateKey(d)] || {})[m.id];

    const frame = svgEl('svg', { width: W, height: HEAD + h, class: 'ink', 'aria-hidden': 'true' });
    const rule = ruler(frame);
    for (const t of ticksFor(m)) {
      const x = left + xOf(t);
      const text = svgEl('text', { x, y: HEAD - 14, class: 'tick' });
      text.textContent = t;
      frame.append(text);
      rule(x, HEAD - 8, x, HEAD, INK, 1.3, `t${t}`);
      rule(x, HEAD, x, HEAD + h, 'rgba(58, 32, 10, .28)', 1, `g${t}`);
    }
    rule(12, HEAD, W - 14, HEAD, INK, 1.8, 'head', true);
    rule(DAY_W, HEAD - 10, DAY_W, HEAD + h, INK, 1.8, 'days', true);
    rule(left, HEAD, left, HEAD + h, INK, 1.4, 'axis', true);
    sheet.append(frame);

    const svg = svgEl('svg', { width: w, height: h, class: 'plot' });
    const inputs = [];
    for (let d = 1; d <= days; d++) {
      const input = el('input', { type: 'number', step: 'any', inputMode: 'decimal' });
      input.setAttribute('aria-label', `${m.name}, ${MONTHS[month]} ${d}`);
      if (valueOf(d) != null) input.value = valueOf(d);
      const key = dateKey(d);
      input.oninput = () => {
        setValue(key, m.id, input.value === '' ? null : Number(input.value));
        draw(d);
      };
      input.onkeydown = e => { if (e.key === 'Enter') input.blur(); };
      inputs[d] = input;
      sheet.append(place(el('div', { className: 'value' }, input), DAY_W + 3, HEAD + (d - 1) * CH, VAL_W - 6));
    }

    function draw(popDay) {
      const rc = rough.svg(svg);
      svg.replaceChildren(svgEl('rect', { width: w, height: h, fill: 'transparent' }));
      const pts = [];
      for (let d = 1; d <= days; d++) {
        if (valueOf(d) != null) pts.push([xOf(valueOf(d)), (d - 0.5) * CH, d]);
      }
      if (pts.length > 1) {
        const line = rc.linearPath(pts.map(p => [p[0], p[1]]), {
          stroke: INK, strokeWidth: 1.7, roughness: 0.5, bowing: 0.3, seed: seedOf(m.id),
        });
        line.setAttribute('class', 'line');
        svg.append(line);
      }
      for (const [x, y, d] of pts) {
        const dot = rc.circle(x, y, 8, {
          stroke: INK, fill: INK, fillStyle: 'solid', roughness: 0.5, seed: seedOf(`${m.id}${d}`),
        });
        dot.setAttribute('class', 'dot');
        dot.dataset.origin = `${x} ${y}`;
        svg.append(dot);
        if (d === popDay) {
          gsap.from(dot, { scale: 0, svgOrigin: `${x} ${y}`, duration: 0.55, ease: 'elastic.out(1, 0.55)' });
        }
      }
    }

    // Press a day's row to plot it and slide to adjust; the point clings to the finger.
    const range = m.max - m.min;
    const snap = range <= 12 ? 0.5 : range <= 40 ? 1 : Math.pow(10, Math.floor(Math.log10(range)) - 1);
    let drag = null;
    const valueAt = e => {
      const frac = (e.clientX - svg.getBoundingClientRect().left - PAD) / (w - 2 * PAD);
      const v = Math.round((m.min + frac * range) / snap) * snap;
      return Math.round(clamp(m.min, m.max, v) * 1000) / 1000;
    };
    const put = (d, v, pop) => {
      setValue(dateKey(d), m.id, v);
      inputs[d].value = v == null ? '' : v;
      draw(pop ? d : 0);
    };
    svg.onpointerdown = e => {
      const d = clamp(1, days, Math.floor((e.clientY - svg.getBoundingClientRect().top) / CH) + 1);
      drag = { d, was: valueOf(d), v: valueAt(e), moved: false };
      svg.setPointerCapture(e.pointerId);
      if (drag.v !== drag.was) put(d, drag.v, true);
    };
    svg.onpointermove = e => {
      if (!drag) return;
      const v = valueAt(e);
      if (v === drag.v) return;
      drag.v = v;
      drag.moved = true;
      put(drag.d, v);
    };
    svg.onpointerup = () => {
      if (drag && !drag.moved && drag.v === drag.was) put(drag.d, null); // tap a point to remove it
      drag = null;
    };
    svg.onpointercancel = () => {
      if (drag) put(drag.d, drag.was);
      drag = null;
    };

    sheet.append(place(svg, left, HEAD));
    draw();
    return {
      drawIn(delay = 0.15) {
        const line = svg.querySelector('.line');
        if (line) penIn(line, { duration: 1.1, stagger: 0, delay, ease: 'power2.inOut' });
        svg.querySelectorAll('.dot').forEach((dot, i, all) => gsap.from(dot, {
          scale: 0, svgOrigin: dot.dataset.origin, duration: 0.5, ease: 'back.out(2)',
          delay: delay + 0.9 * i / all.length,
        }));
      },
    };
  }

  // ---------- gestures: drag sideways to turn a page or pull the graphs across ----------
  let g = null;
  let swallowClick = false;

  book.addEventListener('pointerdown', e => {
    swallowClick = false;
    if (!e.isPrimary || e.button || e.target.closest('.plot, input, .metrics.long')) return;
    const kind = tab.contains(e.target) || panel.contains(e.target) ? 'drawer' : 'turn';
    g = { kind, id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastT: e.timeStamp, v: 0, on: false };
  });

  book.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    const dx = e.clientX - g.x;
    if (!g.on) {
      if (Math.hypot(dx, e.clientY - g.y) < 9) return;
      if (Math.abs(dx) < Math.abs(e.clientY - g.y)) { g = null; return; }
      g.on = true;
      swallowClick = true;
      book.setPointerCapture(e.pointerId);
      if (g.kind === 'turn') {
        hurry();
        beginTurn(dx < 0 ? 1 : -1);
      } else {
        g.from = drawer.p;
        panel.style.visibility = 'visible';
      }
    }
    const dt = e.timeStamp - g.lastT;
    if (dt > 0) g.v = 0.6 * (e.clientX - g.lastX) / dt + 0.4 * g.v;
    g.lastX = e.clientX;
    g.lastT = e.timeStamp;

    // A short trailing tween is what makes the page cling to the finger instead of jittering.
    if (g.kind === 'turn') {
      const pulled = clamp(0, 1, -dx * turn.dir / (W * 0.85));
      const angle = Math.acos(1 - pulled) / (Math.PI / 2);
      moveTurn(turn.dir > 0 ? angle : pulled, { duration: 0.22, ease: 'power3.out' });
    } else {
      gsap.to(drawer, {
        p: clamp(0, 1, g.from - dx / W), duration: 0.18, ease: 'power3.out', onUpdate: applyDrawer, overwrite: true,
      });
    }
  });

  function release(e, cancelled) {
    if (!g || e.pointerId !== g.id) return;
    const { on, kind, x, v, lastT } = g;
    g = null;
    if (!on) return;
    const speed = cancelled || e.timeStamp - lastT > 80 ? 0 : v; // px per ms
    const dx = cancelled ? 0 : e.clientX - x;
    if (kind === 'turn') {
      const along = -dx * turn.dir;
      const flick = -speed * turn.dir;
      settleTurn(flick > 0.35 || (along > W * 0.28 && flick > -0.2));
    } else {
      const toOpen = !drawerOpen;
      const along = toOpen ? -dx : dx;
      const flick = toOpen ? -speed : speed;
      const go = flick > 0.35 || (along > W * 0.25 && flick > -0.2);
      setDrawer(go ? toOpen : drawerOpen);
    }
  }
  book.addEventListener('pointerup', e => release(e, false));
  book.addEventListener('pointercancel', e => release(e, true));
  book.addEventListener('click', e => { // the end of a drag is not a tap
    if (!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);

  document.addEventListener('keydown', e => {
    if (dlg.open || e.target.matches('input')) return;
    if (e.key === 'Escape' && drawerOpen) setDrawer(false);
    else if (!drawerOpen && e.key === 'ArrowLeft') shiftMonth(-1);
    else if (!drawerOpen && e.key === 'ArrowRight') shiftMonth(1);
  });

  // Springy press feedback on the buttons.
  const pressable = e => e.target.closest && e.target.closest('.nav, .text-btn, .add, .tab span, .actions button');
  document.addEventListener('pointerdown', e => {
    const b = pressable(e);
    if (b) gsap.to(b, { scale: 0.9, duration: 0.12, ease: 'power2.out', overwrite: true });
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerout']) {
    document.addEventListener(type, e => {
      const b = pressable(e);
      if (b) gsap.to(b, { scale: 1, duration: 0.6, ease: 'elastic.out(1, 0.5)', overwrite: true });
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
      { y: 0, opacity: 1, rotation: -0.8, scale: 1, duration: 0.5, ease: 'back.out(1.25)' });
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
      else {
        state.metrics.push({ id: uid(), name, min, max });
        metricId = state.metrics[state.metrics.length - 1].id;
      }
    }
    save();
    closeDialog(() => {
      rebuild();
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
      rebuild();
    });
  };

  // ---------- start ----------
  function rebuild() {
    hurry();
    measure();
    const old = leaf;
    leaf = buildLeaf(year, month);
    mount(leaf);
    if (old) old.node.remove();
    buildPanel();
    applyDrawer();
  }

  // The on-screen keyboard can resize or nudge the page; put it right once typing ends.
  let resizeTimer;
  let stale = false;
  const typing = () => document.activeElement && document.activeElement.matches('input');
  function refit() {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (typing()) { stale = true; return; }
      const was = [W, H, CH].join();
      measure();
      if (was !== [W, H, CH].join()) rebuild();
    }, 80);
  }
  document.addEventListener('focusout', () => setTimeout(() => {
    if (typing()) return;
    window.scrollTo(0, 0);
    if (stale) { stale = false; rebuild(); }
  }, 60));

  panel.inert = true;
  const start = () => {
    rebuild();
    // iOS can report the screen size and safe areas late, so watch them rather than read them once.
    const watch = new ResizeObserver(refit);
    [book, insetTop, insetBottom].forEach(n => watch.observe(n));
    gsap.from(leaf.ink.children, { opacity: 0, duration: 0.35, stagger: { amount: 0.5 }, ease: 'none' });
    gsap.from(tab.firstElementChild, { x: 40, duration: 1, delay: 0.5, ease: 'elastic.out(1, 0.6)' });
  };
  // Lettering is measured, so wait briefly for the handwriting font.
  const font = document.fonts ? document.fonts.load('20px "Patrick Hand"') : Promise.resolve();
  Promise.race([font, new Promise(r => setTimeout(r, 1200))]).then(start, start);
})();
