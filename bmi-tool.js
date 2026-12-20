/* BMI linked calculator module — integrated into the fitness coach page.
   Four linkage rules, sliders, inputs, steppers and a draggable BMI curve. */
(function () {
  'use strict';
  const Core = window.FitnessCore;

  const KEYS = ['h', 'w', 'b'];
  const R = {
    h: { min: 100, max: 250, step: 0.5 },
    w: { min: 20, max: 300, step: 0.5 },
    b: { min: 10, max: 60, step: 0.1 }
  };
  const LOCK = { lockW: 'w', lockH: 'h', lockB: 'b' };
  const MODE_LABEL = { free: '自由联调', lockW: '固定体重', lockH: '固定身高', lockB: '固定 BMI' };
  const MODE_DRIVER = { lockW: 'h', lockH: 'w', lockB: 'h' };
  const ROLE_TEXT = { locked: '已固定', driver: '刚改', retained: '保留', auto: '自动算', ready: '可调' };

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const roundTo = (v, digits) => {
    const f = Math.pow(10, digits);
    return Math.round((Number(v) + Number.EPSILON) * f) / f;
  };
  const round1 = v => roundTo(v, 1);
  const round2 = v => roundTo(v, 2);
  const fmt1 = v => round1(v).toFixed(1);
  const fmt2 = v => round2(v).toFixed(2);
  const fmtNum = v => fmt2(v).replace(/\.?0+$/, '');
  const fmtMeters = h => {
    const s = (Math.round((h / 100) * 10000) / 10000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    return s || '0';
  };
  const calcB = (h, w) => w / Math.pow(h / 100, 2);
  const clampVal = (key, v) => clamp(v, R[key].min, R[key].max);

  const state = {
    h: 172, w: 57, b: calcB(172, 57),
    mode: 'free',
    recency: ['h', 'w'],
    lastChanged: null
  };
  let els = null;
  let opts = {};
  let suppressInput = false;
  let chartDragging = false;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function isLocked(key) {
    return state.mode !== 'free' && LOCK[state.mode] === key;
  }

  function categoryOf(b) {
    return Core.bmiCategory(b);
  }

  function cacheEls() {
    els = {
      root: $('#view-bmi'),
      modeBtns: $$('.bm-mode-btn'),
      modeHint: $('#bm-modeHint'),
      inputs: { h: $('#bm-input-h'), w: $('#bm-input-w'), b: $('#bm-input-b') },
      ranges: { h: $('#bm-range-h'), w: $('#bm-range-w'), b: $('#bm-range-b') },
      metrics: { h: $('#bm-metric-h'), w: $('#bm-metric-w'), b: $('#bm-metric-b') },
      badges: { h: $('#bm-badge-h'), w: $('#bm-badge-w'), b: $('#bm-badge-b') },
      wraps: { h: $('#bm-wrap-h'), w: $('#bm-wrap-w'), b: $('#bm-wrap-b') },
      stepBtns: $$('.bm-step'),
      big: $('#bm-big'),
      catPill: $('#bm-catPill'),
      catSub: $('#bm-catSub'),
      advice: $('#bm-advice'),
      healthyRange: $('#bm-healthyRange'),
      deltaChip: $('#bm-deltaChip'),
      formula: $('#bm-formula'),
      zones: $$('#bm-zones .bm-zone'),
      gaugeArcs: $('#bm-gaugeArcs'),
      gaugeLabels: $('#bm-gaugeLabels'),
      gaugeKnob: $('#bm-gaugeKnob'),
      chart: $('#bm-chart'),
      chartZones: $('#bm-chartZones'),
      chartGrid: $('#bm-chartGrid'),
      chartCurves: $('#bm-chartCurves'),
      chartCurrent: $('#bm-chartCurrent'),
      chartAxes: $('#bm-chartAxes'),
      crossX: $('#bm-crossX'),
      crossY: $('#bm-crossY'),
      chartPoint: $('#bm-chartPoint'),
      chipHW: $('#bm-chipHW'),
      chipB: $('#bm-chipB'),
      chartHint: $('#bm-chartHint'),
      coachNote: $('#bm-coachNote'),
      copyBtn: $('#bm-copyBtn'),
      writeBtn: $('#bm-writeWeightBtn'),
      syncBtn: $('#bm-syncBtn')
    };
  }

  /* ---------------- gauge ---------------- */
  const GAUGE = { cx: 200, cy: 186, r: 140, min: 14, max: 34 };
  const GAUGE_ZONES = [
    { cat: 'under', a: 14, b: 18.5 },
    { cat: 'normal', a: 18.5, b: 24 },
    { cat: 'over', a: 24, b: 28 },
    { cat: 'obese', a: 28, b: 34 }
  ];
  function gaugeAngle(bmi) {
    const ratio = clamp((bmi - GAUGE.min) / (GAUGE.max - GAUGE.min), 0, 1);
    return Math.PI + ratio * Math.PI;
  }
  function polar(r, theta) {
    return { x: GAUGE.cx + r * Math.cos(theta), y: GAUGE.cy + r * Math.sin(theta) };
  }
  function arcPath(r, a0, a1) {
    const p0 = polar(r, a0);
    const p1 = polar(r, a1);
    const large = (a1 - a0) > Math.PI ? 1 : 0;
    return 'M ' + p0.x.toFixed(2) + ' ' + p0.y.toFixed(2) +
      ' A ' + r + ' ' + r + ' 0 ' + large + ' 1 ' + p1.x.toFixed(2) + ' ' + p1.y.toFixed(2);
  }
  function buildGauge() {
    const NS = 'http://www.w3.org/2000/svg';
    const frag = document.createDocumentFragment();
    const track = document.createElementNS(NS, 'path');
    track.setAttribute('class', 'gauge-track');
    track.setAttribute('d', arcPath(GAUGE.r, gaugeAngle(GAUGE.min), gaugeAngle(GAUGE.max)));
    frag.appendChild(track);

    const gap = 0.026;
    GAUGE_ZONES.forEach((z, i) => {
      const a0 = gaugeAngle(z.a) + (i > 0 ? gap : 0);
      const a1 = gaugeAngle(z.b) - (i < GAUGE_ZONES.length - 1 ? gap : 0);
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('class', 'gauge-arc arc-' + z.cat);
      p.dataset.cat = z.cat;
      p.setAttribute('d', arcPath(GAUGE.r, a0, a1));
      frag.appendChild(p);
    });
    els.gaugeArcs.appendChild(frag);

    const lfrag = document.createDocumentFragment();
    [18.5, 24, 28].forEach(v => {
      const p = polar(108, gaugeAngle(v));
      const t = document.createElementNS(NS, 'text');
      t.setAttribute('x', p.x.toFixed(1));
      t.setAttribute('y', (p.y + 3).toFixed(1));
      t.setAttribute('text-anchor', 'middle');
      t.setAttribute('class', 'bm-gauge-label');
      t.textContent = String(v);
      lfrag.appendChild(t);
    });
    els.gaugeLabels.appendChild(lfrag);
  }
  function updateGauge(catKey) {
    const theta = gaugeAngle(state.b);
    const p = polar(GAUGE.r, theta);
    els.gaugeKnob.setAttribute('transform', 'translate(' + p.x.toFixed(2) + ' ' + p.y.toFixed(2) + ')');
    $$('.gauge-arc', els.gaugeArcs).forEach(arc => {
      arc.classList.toggle('is-dim', arc.dataset.cat !== catKey);
    });
  }

  /* ---------------- chart ---------------- */
  const CH = {
    W: 760, H: 240,
    x0: 52, x1: 738, y0: 26, y1: 196,
    h0: 140, h1: 220, w0: 30, w1: 160
  };
  const CH_BOUNDS = [18.5, 24, 28];
  const chartX = h => CH.x0 + (h - CH.h0) / (CH.h1 - CH.h0) * (CH.x1 - CH.x0);
  const chartY = w => CH.y1 - (w - CH.w0) / (CH.w1 - CH.w0) * (CH.y1 - CH.y0);
  const weightAt = (bmi, h) => bmi * Math.pow(h / 100, 2);
  const clampChartY = y => clamp(y, -800, 1200);

  function sampleCurve(bmi) {
    const pts = [];
    for (let h = CH.h0; h <= CH.h1 + 0.001; h += 2) {
      pts.push({ x: chartX(h), y: clampChartY(chartY(weightAt(bmi, h))) });
    }
    return pts;
  }
  function ptsToPath(pts) {
    return pts.map((p, i) => (i === 0 ? 'M ' : 'L ') + p.x.toFixed(2) + ' ' + p.y.toFixed(2)).join(' ');
  }
  function reversed(pts) { return pts.slice().reverse(); }

  function buildChart() {
    const NS = 'http://www.w3.org/2000/svg';
    const mk = (tag, attrs, parent) => {
      const el = document.createElementNS(NS, tag);
      Object.keys(attrs).forEach(k => el.setAttribute(k, attrs[k]));
      if (parent) parent.appendChild(el);
      return el;
    };
    const c185 = sampleCurve(18.5);
    const c24 = sampleCurve(24);
    const c28 = sampleCurve(28);

    const zoneUnder = 'M ' + CH.x0 + ' ' + CH.y1 + ' L ' + ptsToPath(c185).slice(2) + ' L ' + CH.x1 + ' ' + CH.y1 + ' Z';
    const zoneNormal = ptsToPath(c185) + ' L ' + ptsToPath(reversed(c24)).slice(2) + ' Z';
    const zoneOver = ptsToPath(c24) + ' L ' + ptsToPath(reversed(c28)).slice(2) + ' Z';
    const zoneObese = 'M ' + CH.x0 + ' ' + CH.y0 + ' L ' + ptsToPath(c28).slice(2) + ' L ' + CH.x1 + ' ' + CH.y0 + ' Z';
    mk('path', { d: zoneUnder, class: 'zone-under' }, els.chartZones);
    mk('path', { d: zoneNormal, class: 'zone-normal' }, els.chartZones);
    mk('path', { d: zoneOver, class: 'zone-over' }, els.chartZones);
    mk('path', { d: zoneObese, class: 'zone-obese' }, els.chartZones);

    [40, 80, 120, 160].forEach(w => {
      const y = chartY(w);
      mk('line', { x1: CH.x0, y1: y, x2: CH.x1, y2: y, class: 'grid-line' }, els.chartGrid);
      mk('text', { x: CH.x0 - 8, y: y + 3.4, 'text-anchor': 'end', class: 'axis-text' }, els.chartAxes).textContent = String(w);
    });
    [150, 170, 190, 210].forEach(h => {
      const x = chartX(h);
      mk('line', { x1: x, y1: CH.y0, x2: x, y2: CH.y1, class: 'grid-line' }, els.chartGrid);
      mk('text', { x: x, y: CH.y1 + 16, 'text-anchor': 'middle', class: 'axis-text' }, els.chartAxes).textContent = String(h);
    });
    mk('text', { x: CH.x0 - 8, y: CH.y0 - 12, 'text-anchor': 'end', class: 'axis-unit' }, els.chartAxes).textContent = 'kg';
    mk('text', { x: CH.x1, y: CH.y1 + 16, 'text-anchor': 'end', class: 'axis-unit' }, els.chartAxes).textContent = 'cm';

    const lines = [
      { pts: c185, cls: 'line-under' },
      { pts: c24, cls: 'line-normal' },
      { pts: c28, cls: 'line-over' }
    ];
    lines.forEach(l => mk('path', { d: ptsToPath(l.pts), class: 'threshold-line ' + l.cls }, els.chartCurves));
    const cur = mk('path', { class: 'current-curve' }, els.chartCurrent);
    cur.id = 'bm-chartCurrentCurve';
  }

  function updateChart(cat) {
    const cur = $('#bm-chartCurrentCurve');
    if (cur) cur.setAttribute('d', ptsToPath(sampleCurve(state.b)));
    const px = clamp(chartX(state.h), CH.x0, CH.x1);
    const py = clamp(chartY(state.w), CH.y0, CH.y1);

    els.crossX.setAttribute('x1', px.toFixed(2));
    els.crossX.setAttribute('x2', px.toFixed(2));
    els.crossX.setAttribute('y1', py.toFixed(2));
    els.crossX.setAttribute('y2', CH.y1);
    els.crossY.setAttribute('x1', CH.x0);
    els.crossY.setAttribute('x2', px.toFixed(2));
    els.crossY.setAttribute('y1', py.toFixed(2));
    els.crossY.setAttribute('y2', py.toFixed(2));

    els.chartPoint.setAttribute('transform', 'translate(' + px.toFixed(2) + ' ' + py.toFixed(2) + ')');
    els.chart.dataset.mode = state.mode;
    els.chart.setAttribute('aria-label',
      '身高体重等 BMI 曲线图。当前身高 ' + fmt1(state.h) + ' 厘米，体重 ' + fmt1(state.w) +
      ' 千克，BMI ' + fmt2(state.b) + '，' + cat.label + '。');
  }

  function chartPointer(evt) {
    const rect = els.chart.getBoundingClientRect();
    if (!rect.width || !rect.height) return { sx: 0, sy: 0 };
    return {
      sx: (evt.clientX - rect.left) / rect.width * CH.W,
      sy: (evt.clientY - rect.top) / rect.height * CH.H
    };
  }
  function handleChartPointer(p) {
    const sx = clamp(p.sx, CH.x0, CH.x1);
    const sy = clamp(p.sy, CH.y0, CH.y1);
    const hRaw = CH.h0 + (sx - CH.x0) / (CH.x1 - CH.x0) * (CH.h1 - CH.h0);
    const wRaw = CH.w0 + (CH.y1 - sy) / (CH.y1 - CH.y0) * (CH.w1 - CH.w0);
    const hSnap = clamp(roundTo(Math.round(hRaw / 0.5) * 0.5, 1), CH.h0, CH.h1);
    const wSnap = clamp(roundTo(Math.round(wRaw / 0.5) * 0.5, 1), CH.w0, CH.w1);
    applyChartPoint(hSnap, wSnap);
  }
  function bindChart() {
    const svg = els.chart;
    svg.addEventListener('pointerdown', evt => {
      if (evt.pointerType === 'mouse' && evt.button !== 0) return;
      const p = chartPointer(evt);
      if (p.sx < CH.x0 - 14 || p.sx > CH.x1 + 14 || p.sy < CH.y0 - 14 || p.sy > CH.y1 + 14) return;
      evt.preventDefault();
      chartDragging = true;
      svg.classList.add('dragging');
      try { svg.setPointerCapture(evt.pointerId); } catch (e) { /* noop */ }
      handleChartPointer(p);
    });
    svg.addEventListener('pointermove', evt => {
      if (!chartDragging) return;
      evt.preventDefault();
      handleChartPointer(chartPointer(evt));
    });
    const end = evt => {
      if (!chartDragging) return;
      chartDragging = false;
      svg.classList.remove('dragging');
      try { svg.releasePointerCapture(evt.pointerId); } catch (e) { /* noop */ }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('lostpointercapture', () => { chartDragging = false; svg.classList.remove('dragging'); });
  }

  /* ---------------- roles / linkage ---------------- */
  function computeRoles() {
    const roles = {};
    if (state.mode === 'free') {
      const rec = state.recency;
      const derived = KEYS.find(k => !rec.slice(0, 2).includes(k)) || 'b';
      roles[derived] = 'auto';
      if (!state.lastChanged) {
        roles[rec[0]] = 'ready';
        roles[rec[1]] = 'ready';
      } else {
        roles[rec[0]] = 'driver';
        roles[rec[1]] = 'retained';
      }
      return roles;
    }
    const locked = LOCK[state.mode];
    const driver = (state.lastChanged && state.lastChanged !== locked) ? state.lastChanged : MODE_DRIVER[state.mode];
    const auto = KEYS.find(k => k !== locked && k !== driver);
    roles[locked] = 'locked';
    roles[driver] = state.lastChanged === driver ? 'driver' : 'ready';
    roles[auto] = 'auto';
    return roles;
  }

  function applyEdit(key, raw) {
    if (!KEYS.includes(key) || !Number.isFinite(raw)) return false;
    if (isLocked(key)) return false;
    const v = clampVal(key, raw);

    if (state.mode === 'lockW') {
      if (key === 'h') state.h = round1(v);
      else if (key === 'b') state.h = clampVal('h', round2(Math.sqrt(state.w / v) * 100));
      state.b = calcB(state.h, state.w);
      state.lastChanged = key;
    } else if (state.mode === 'lockH') {
      if (key === 'w') state.w = round1(v);
      else if (key === 'b') state.w = clampVal('w', round2(v * Math.pow(state.h / 100, 2)));
      state.b = calcB(state.h, state.w);
      state.lastChanged = key;
    } else if (state.mode === 'lockB') {
      const lockedB = state.b;
      if (key === 'h') {
        state.h = round1(v);
        state.w = clampVal('w', round2(lockedB * Math.pow(state.h / 100, 2)));
      } else if (key === 'w') {
        state.w = round1(v);
        state.h = clampVal('h', round2(Math.sqrt(state.w / lockedB) * 100));
      }
      state.b = calcB(state.h, state.w);
      state.lastChanged = key;
    } else {
      state.recency = [key].concat(state.recency.filter(k => k !== key)).slice(0, 3);
      const kept = state.recency.slice(0, 2);
      const has = k => kept.includes(k);
      if (has('h') && has('w')) {
        if (key === 'h') state.h = round1(v);
        else if (key === 'w') state.w = round1(v);
        state.b = calcB(state.h, state.w);
      } else if (has('h') && has('b')) {
        if (key === 'h') state.h = round1(v);
        const targetB = key === 'b' ? v : state.b;
        state.w = clampVal('w', round2(targetB * Math.pow(state.h / 100, 2)));
        state.b = calcB(state.h, state.w);
      } else {
        if (key === 'w') state.w = round1(v);
        const targetB = key === 'b' ? v : state.b;
        state.h = clampVal('h', round2(Math.sqrt(state.w / targetB) * 100));
        state.b = calcB(state.h, state.w);
      }
      state.lastChanged = key;
    }
    render();
    return true;
  }

  function setMode(mode) {
    if (!(mode in MODE_LABEL) || state.mode === mode) return;
    state.mode = mode;
    state.recency = ['h', 'w'];
    state.lastChanged = null;
    state.b = calcB(state.h, state.w);
    render();
  }

  function applyChartPoint(hSnap, wSnap) {
    if (state.mode === 'lockW') {
      applyEdit('h', hSnap);
    } else if (state.mode === 'lockH') {
      applyEdit('w', wSnap);
    } else if (state.mode === 'lockB') {
      applyEdit('h', hSnap);
    } else {
      state.h = clampVal('h', round1(hSnap));
      state.w = clampVal('w', round1(wSnap));
      state.b = calcB(state.h, state.w);
      state.recency = ['h', 'w'];
      state.lastChanged = 'h';
      render();
    }
  }

  /* ---------------- render ---------------- */
  function inputValue(key) {
    if (key === 'b') return fmt2(state.b);
    return fmt1(state[key]);
  }
  function modeHintHTML() {
    if (state.mode === 'lockW') return '固定体重 <strong>' + fmt1(state.w) + ' kg</strong>：拖身高或 BMI，另一项跟着变；体重先锁住。';
    if (state.mode === 'lockH') return '固定身高 <strong>' + fmt1(state.h) + ' cm</strong>：拖体重或 BMI，另一项跟着变；身高先锁住。';
    if (state.mode === 'lockB') return '固定 BMI <strong>' + fmt2(state.b) + '</strong>：改身高会自动推体重，改体重会自动推身高。';
    return '自由联调：<strong>最近改的两项保留</strong>，第三项自动算；在曲线上拖圆点可同时改身高和体重。';
  }
  function chartHintText() {
    if (state.mode === 'lockW') return '固定体重时拖动圆点只改身高，BMI 由身高 × 固定体重算出。';
    if (state.mode === 'lockH') return '固定身高时拖动圆点只改体重，BMI 由体重 ÷ 固定身高² 算出。';
    if (state.mode === 'lockB') return '固定 BMI 时拖动圆点沿等 BMI 曲线移动：改身高，体重跟着变。';
    return '拖动圆点：同时改身高和体重，BMI 自动算。曲线范围 身高 140–220 cm，体重 30–160 kg。';
  }
  function setBadge(key, role) {
    const badge = els.badges[key];
    badge.dataset.role = role;
    const rt = $('.role-text', badge);
    if (rt) rt.textContent = ROLE_TEXT[role];
  }
  function coachHTML(catKey) {
    const target = Core.gainTargetRange(state.h, 20.5, 21.5);
    const bStr = fmt2(state.b);
    if (catKey === 'under') {
      return '<strong>教练解读：</strong>当前 BMI ' + bStr + '（偏瘦）。按你的增肌目标，先把体重稳步吃到 ' + target.low + '–' + target.high + ' kg（BMI 20.5–21.5），每月 +0.5–1.0 kg 就够稳。';
    }
    if (catKey === 'normal') {
      if (state.b < 20.5) {
        return '<strong>教练解读：</strong>当前 BMI ' + bStr + '（正常但靠近下限）。建议先增肌到 ' + target.low + '–' + target.high + ' kg（BMI 20.5–21.5），配合每周三练和足量蛋白。';
      }
      return '<strong>教练解读：</strong>当前 BMI ' + bStr + '，处于健康区间；继续保持力量训练，用围度和力量进步判断增肌效果。';
    }
    if (catKey === 'over') return '<strong>教练解读：</strong>当前 BMI ' + bStr + '，高于正常上限；先稳住体重，增加日常活动，力量训练继续保留。';
    return '<strong>教练解读：</strong>当前 BMI ' + bStr + '，建议在医生或营养师指导下减重，循序渐进。';
  }
  function render() {
    if (!els) return;
    state.b = calcB(state.h, state.w);
    const cat = categoryOf(state.b);
    const catKey = cat.key;

    els.big.textContent = fmt2(state.b);
    els.catPill.textContent = cat.label;
    els.catPill.dataset.cat = catKey;
    els.catSub.textContent = cat.sub;
    els.advice.textContent = cat.advice;

    els.zones.forEach(item => item.classList.toggle('is-active', item.dataset.cat === catKey));

    const hM = state.h / 100;
    const low = 18.5 * hM * hM;
    const high = 23.9 * hM * hM;
    els.healthyRange.textContent = low.toFixed(1) + ' – ' + high.toFixed(1) + ' kg';
    let deltaText;
    if (catKey === 'under') deltaText = '距下限还差 ' + Math.max(0, low - state.w).toFixed(1) + ' kg';
    else if (catKey === 'normal') deltaText = '距上限还有 ' + Math.max(0, high - state.w).toFixed(1) + ' kg';
    else deltaText = '高于上限 ' + Math.max(0, state.w - high).toFixed(1) + ' kg';
    els.deltaChip.textContent = deltaText;
    els.formula.textContent = 'BMI = ' + fmtNum(state.w) + ' ÷ ' + fmtMeters(state.h) + '² = ' + fmt2(state.b);

    els.modeBtns.forEach(btn => {
      const active = btn.dataset.mode === state.mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    els.modeHint.innerHTML = modeHintHTML();

    const roles = computeRoles();
    KEYS.forEach(key => {
      const locked = roles[key] === 'locked';
      const input = els.inputs[key];
      const range = els.ranges[key];
      const card = els.metrics[key];
      card.classList.toggle('is-locked', locked);
      input.disabled = locked;
      range.disabled = locked;
      input.tabIndex = locked ? -1 : 0;
      range.tabIndex = locked ? -1 : 0;
      card.querySelectorAll('.bm-step').forEach(btn => {
        btn.disabled = locked;
        btn.tabIndex = locked ? -1 : 0;
      });
      setBadge(key, roles[key]);
      const isFocused = document.activeElement === input;
      if (!isFocused) {
        input.value = inputValue(key);
        input.removeAttribute('aria-invalid');
        els.wraps[key].classList.remove('invalid');
      }
      const shown = key === 'b' ? round2(state.b) : state[key];
      range.value = String(shown);
      const pct = clamp((shown - R[key].min) / (R[key].max - R[key].min) * 100, 0, 100);
      range.style.setProperty('--fill', pct.toFixed(2) + '%');
      const ariaVal = key === 'h' ? fmt1(state.h) + ' 厘米'
        : key === 'w' ? fmt1(state.w) + ' 千克'
        : 'BMI ' + fmt2(state.b) + '，' + cat.label;
      range.setAttribute('aria-valuetext', ariaVal);
    });

    updateGauge(catKey);
    updateChart(cat);
    els.chipHW.textContent = fmt1(state.h) + ' cm · ' + fmt1(state.w) + ' kg';
    els.chipB.textContent = 'BMI ' + fmt2(state.b);
    els.chartHint.textContent = chartHintText();
    els.coachNote.innerHTML = coachHTML(catKey);
  }

  /* ---------------- inputs ---------------- */
  function markInvalid(key, bad) {
    els.wraps[key].classList.toggle('invalid', !!bad);
    if (bad) els.inputs[key].setAttribute('aria-invalid', 'true');
    else els.inputs[key].removeAttribute('aria-invalid');
  }
  function restoreInput(key) {
    els.inputs[key].value = inputValue(key);
    markInvalid(key, false);
  }
  function commitInput(key) {
    if (suppressInput) return;
    const input = els.inputs[key];
    if (input.disabled) return;
    const raw = String(input.value).trim();
    const v = Number(raw);
    if (raw === '' || !Number.isFinite(v)) {
      markInvalid(key, true);
      return;
    }
    const clamped = clampVal(key, v);
    markInvalid(key, false);
    suppressInput = true;
    input.value = key === 'b' ? fmt2(clamped) : fmt1(clamped);
    suppressInput = false;
    applyEdit(key, clamped);
  }
  function bindEvents() {
    els.modeBtns.forEach(btn => btn.addEventListener('click', () => setMode(btn.dataset.mode)));
    KEYS.forEach(key => {
      const input = els.inputs[key];
      const range = els.ranges[key];
      input.addEventListener('change', () => commitInput(key));
      input.addEventListener('keydown', evt => {
        if (evt.key === 'Enter') {
          evt.preventDefault();
          commitInput(key);
          input.blur();
        }
      });
      input.addEventListener('blur', () => {
        if (els.wraps[key].classList.contains('invalid')) restoreInput(key);
        else if (!input.disabled) input.value = inputValue(key);
      });
      range.addEventListener('input', () => {
        markInvalid(key, false);
        applyEdit(key, Number(range.value));
      });
    });
    els.stepBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.key;
        const dir = Number(btn.dataset.dir) || 0;
        if (isLocked(key)) return;
        const current = key === 'b' ? round2(state.b) : state[key];
        const next = roundTo(current + dir * R[key].step, key === 'b' ? 1 : 1);
        applyEdit(key, next);
      });
    });
    els.copyBtn.addEventListener('click', copyResult);
    if (els.writeBtn) {
      els.writeBtn.addEventListener('click', () => {
        if (typeof opts.onWriteWeight === 'function') opts.onWriteWeight(state.w);
      });
    }
    if (els.syncBtn) {
      els.syncBtn.addEventListener('click', () => {
        if (typeof opts.onSyncArchive === 'function') opts.onSyncArchive();
      });
    }
    bindChart();
  }
  function buildResultText() {
    const cat = categoryOf(state.b);
    const range = Core.healthyWeightRange(state.h);
    return 'BMI ' + fmt2(state.b) + '（' + cat.label + '）｜身高 ' + fmt1(state.h) + ' cm｜体重 ' + fmt1(state.w) +
      ' kg｜正常体重范围 ' + range.low + '–' + range.high + ' kg｜BMI = ' + fmtNum(state.w) + ' ÷ ' + fmtMeters(state.h) + '² = ' + fmt2(state.b);
  }
  function toast(msg) {
    if (typeof opts.toast === 'function') opts.toast(msg);
  }
  function copyResult() {
    const text = buildResultText();
    const done = () => toast('已复制 BMI 结果');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }
  function fallbackCopy(text, done) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      done();
    } catch (e) {
      toast('复制失败，请手动选择结果');
    }
  }

  function reset(h, w) {
    state.h = round1(clampVal('h', Number.isFinite(Number(h)) ? Number(h) : 172));
    state.w = round1(clampVal('w', Number.isFinite(Number(w)) ? Number(w) : 57));
    state.mode = 'free';
    state.recency = ['h', 'w'];
    state.lastChanged = null;
    state.b = calcB(state.h, state.w);
    render();
  }

  function init(initialH, initialW, options) {
    opts = options || {};
    cacheEls();
    if (!els || !els.root) return;
    if (!els.gaugeArcs.children.length) buildGauge();
    if (!els.chartZones.children.length) buildChart();
    bindEvents();
    reset(initialH, initialW);
  }

  window.BmiTool = {
    init: init,
    reset: reset,
    getState: () => ({ h: state.h, w: state.w, b: state.b, mode: state.mode }),
    buildResultText: buildResultText
  };
})();