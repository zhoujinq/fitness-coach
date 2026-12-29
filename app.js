/* Fitness Coach v0.1.4 — UI controller, storage, logging dialogs and GitHub sync. */
(function () {
  'use strict';
  const Core = window.FitnessCore;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const VIEWS = ['overview', 'plan', 'log', 'body', 'pr', 'bmi'];
  const BODY_METRICS = [
    { key: 'weightKg', label: '体重', unit: 'kg' },
    { key: 'bodyFatPct', label: '体脂率', unit: '%' },
    { key: 'arm', label: '上臂围', unit: 'cm' },
    { key: 'waist', label: '腰围', unit: 'cm' },
    { key: 'thigh', label: '大腿围', unit: 'cm' }
  ];
  const CIRC_FIELDS = [
    { key: 'chest', label: '胸围' }, { key: 'shoulder', label: '肩围' },
    { key: 'arm', label: '上臂围' }, { key: 'waist', label: '腰围' },
    { key: 'thigh', label: '大腿围' }, { key: 'calf', label: '小腿围' }
  ];

  let records = null;
  let syncConfig = null;
  let selectedWeek = '';
  let currentView = 'overview';
  let bodyChartMetric = 'weightKg';
  let pr = null;
  let summaries = null;
  let profile = null;
  let editingLogId = null;
  let editingMeasureId = null;
  let logDraft = null;
  let autoPushTimer = null;
  let toastTimer = null;
  let confirmResolver = null;
  let confirmOpen = false;

  const cloudState = {
    status: 'local', // local | syncing | synced | dirty | conflict | error | offline
    busy: false,
    remoteLoaded: false,
    error: '',
    info: '',
    pendingConflict: null
  };

  /* ------------------------------------------------------------------ *
   * 1. Small helpers
   * ------------------------------------------------------------------ */
  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtThousands(v) {
    const n = Math.round(Number(v) || 0);
    return n.toLocaleString('en-US');
  }
  function signed(v, digits) {
    const n = Number(v) || 0;
    const s = digits ? n.toFixed(digits) : String(Math.round(n));
    return (n > 0 ? '+' : '') + s;
  }
  function stableStringify(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
    return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  }
  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }
  function hashRecords(r) {
    return hashString(stableStringify(r));
  }
  function formatDateTime(value) {
    const d = value instanceof Date ? value : new Date(value);
    if (isNaN(d.getTime())) return '—';
    return Core.toDateStr(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function shortSha(sha) { return sha ? String(sha).slice(0, 7) : '—'; }
  function showToast(msg) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }
  window.FitnessApp = { toast: showToast };

  /* ------------------------------------------------------------------ *
   * 2. Persistence
   * ------------------------------------------------------------------ */
  function persistRecords() {
    try { localStorage.setItem(Core.STORAGE_KEYS.records, JSON.stringify(records)); } catch (e) { /* ignore */ }
  }
  function persistSync() {
    try { localStorage.setItem(Core.STORAGE_KEYS.sync, JSON.stringify(syncConfig)); } catch (e) { /* ignore */ }
  }
  function loadInitialState() {
    let localRecords = null;
    try {
      const raw = localStorage.getItem(Core.STORAGE_KEYS.records);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Core.validateRecords(parsed).ok) localRecords = Core.normalizeRecords(parsed).records;
      }
    } catch (e) { localRecords = null; }
    let localSync = null;
    try {
      const rawS = localStorage.getItem(Core.STORAGE_KEYS.sync);
      if (rawS) localSync = JSON.parse(rawS);
    } catch (e) { localSync = null; }
    const defaults = {
      owner: Core.DEFAULT_CLOUD.owner, repo: Core.DEFAULT_CLOUD.repo,
      branch: Core.DEFAULT_CLOUD.branch, path: Core.DEFAULT_CLOUD.path,
      token: '', autoSync: true, lastSha: null, lastSyncedHash: null, lastSyncAt: null
    };
    syncConfig = Object.assign(defaults, Core.normalizeSyncConfig(localSync) || {});
    if (typeof syncConfig.autoSync !== 'boolean') syncConfig.autoSync = true;
    records = localRecords || Core.buildSeedRecords();
    if (!records.meta) records.meta = {};
    selectedWeek = localRecords ? pickDefaultWeek() : Core.startOfWeek(Core.todayStr());
  }
  function pickDefaultWeek() {
    const cur = Core.startOfWeek(Core.todayStr());
    const weeks = (records.logs || []).filter(l => l && Core.isValidDateStr(l.date)).map(l => Core.startOfWeek(l.date));
    if (weeks.includes(cur)) return cur;
    if (weeks.length) return weeks.slice().sort().slice(-1)[0];
    return cur;
  }
  function commitChange() {
    Core.touchRecords(records);
    Core.recomputeDemoFlag(records);
    persistRecords();
    renderAll();
    scheduleAutoPush();
  }

  /* ------------------------------------------------------------------ *
   * 3. Navigation / top bar
   * ------------------------------------------------------------------ */
  function applyView() {
    VIEWS.forEach(v => {
      const section = $('#view-' + v);
      if (section) section.classList.toggle('active', v === currentView);
      const tab = $('#tab-' + v);
      if (tab) {
        tab.classList.toggle('active', v === currentView);
        tab.setAttribute('aria-selected', v === currentView ? 'true' : 'false');
      }
    });
  }
  function setView(view, opts) {
    if (!VIEWS.includes(view)) view = 'overview';
    currentView = view;
    applyView();
    if (!opts || opts.updateHash !== false) {
      try { history.replaceState(null, '', '#' + view); } catch (e) { /* file:// */ }
    }
    renderAll();
    window.scrollTo({ top: 0, behavior: 'auto' });
  }
  function renderHeader() {
    if (!profile) profile = Core.effectiveProfile(records);
    const pill = $('#profilePill');
    if (pill) pill.textContent = (profile.name || '我') + ' · ' + profile.age + '岁 · ' + Core.fmtNum(profile.heightCm) + ' cm / ' + Core.fmt1(profile.weightKg) + ' kg';
    const demoPill = $('#demoPill');
    if (demoPill) demoPill.hidden = !Core.hasDemoData(records);
    updateSyncPill();
  }
  function updateSyncPill() {
    const pill = $('#syncPill');
    const txt = $('#syncText');
    if (!pill || !txt) return;
    let label = '本地模式', cls = 'is-local', title = '记录已保存在当前浏览器';
    const currentHash = hashRecords(records);
    if (cloudState.busy || cloudState.status === 'syncing') {
      label = '同步中…'; cls = 'is-syncing'; title = '正在与 GitHub 同步';
    } else if (cloudState.pendingConflict || cloudState.status === 'conflict') {
      label = '同步冲突'; cls = 'is-dirty'; title = '云端和本机不一致，点开处理';
    } else if (cloudState.status === 'error') {
      label = '同步失败'; cls = 'is-error'; title = cloudState.error || 'GitHub 同步失败';
    } else if (cloudState.status === 'offline') {
      label = '离线 · 已存本机'; cls = 'is-local'; title = '无法连接 GitHub，数据已保存在本机';
    } else if (syncConfig.token) {
      if (syncConfig.lastSyncedHash && syncConfig.lastSyncedHash === currentHash) {
        label = '已同步 GitHub'; cls = 'is-synced'; title = '本机与 GitHub JSON 一致';
      } else {
        label = '待同步'; cls = 'is-dirty'; title = '有改动尚未推送到 GitHub';
      }
    } else if (cloudState.remoteLoaded && syncConfig.lastSyncedHash && syncConfig.lastSyncedHash === currentHash) {
      label = '云端已读取'; cls = 'is-synced'; title = '正在读取公开 GitHub JSON（只读）';
    }
    pill.className = 'sync-pill ' + cls;
    txt.textContent = label;
    pill.title = title;
  }
  function renderDemoBanner() {
    const banner = $('#demoBanner');
    if (!banner) return;
    const demoLogs = (records.logs || []).filter(l => l.demo).length;
    const demoMs = (records.measurements || []).filter(m => m.demo).length;
    const demo = demoLogs + demoMs > 0;
    banner.hidden = !demo;
    if (!demo) return;
    const span = banner.querySelector('span');
    if (span) {
      span.innerHTML = '<strong>演示数据：</strong>包含 ' + demoLogs + ' 条示例训练日志和 ' + demoMs +
        ' 条示例月度围度，用来展示容量、周汇总和 PR 高亮；你的初始档案是男 · ' + profile.age + ' 岁 · ' +
        Core.fmtNum(profile.heightCm) + ' cm · ' + Core.fmt1(profile.weightKg) + ' kg · 体脂约 ' + Core.fmtNum(profile.bodyFatPct) + ' %。';
    }
  }
  function renderWeekSelect() {
    const sel = $('#weekSelect');
    if (!sel) return;
    let weeks = Core.enumerateWeeks(records, Core.todayStr());
    if (!weeks.includes(selectedWeek)) {
      weeks = weeks.concat([selectedWeek]).sort().reverse();
    }
    const cur = Core.startOfWeek(Core.todayStr());
    sel.innerHTML = weeks.map(w => {
      const label = Core.weekRangeLabel(w) + (w === cur ? ' · 本周' : '');
      return '<option value="' + w + '"' + (w === selectedWeek ? ' selected' : '') + '>' + label + '</option>';
    }).join('');
    sel.value = selectedWeek;
    const prev = $('#weekPrevBtn'), next = $('#weekNextBtn');
    const idx = weeks.indexOf(selectedWeek);
    if (prev) prev.disabled = idx >= weeks.length - 1;
    if (next) next.disabled = idx <= 0;
  }

  /* ------------------------------------------------------------------ *
   * 4. Render all views
   * ------------------------------------------------------------------ */
  function renderAll() {
    pr = Core.analyzePRs(records);
    summaries = Core.weeklySummaries(records, pr);
    profile = Core.effectiveProfile(records);
    renderWeekSelect();
    renderHeader();
    renderDemoBanner();
    renderOverview();
    renderPlan();
    renderLogs();
    renderBody();
    renderPR();
  }
  function kpiCard(o) {
    const tag = o.goto ? 'button' : 'div';
    const attrs = o.goto ? ' type="button" data-goto="' + esc(o.goto) + '"' : '';
    const cls = 'kpi' + (o.tone ? ' ' + o.tone : '');
    return '<' + tag + attrs + ' class="' + cls + '">' +
      '<div class="kpi-label"><span>' + esc(o.label) + '</span>' + (o.arrow ? '<span class="kpi-arrow">' + esc(o.arrow) + '</span>' : '') + '</div>' +
      '<div class="kpi-value">' + o.value + (o.unit ? '<span class="kpi-unit">' + esc(o.unit) + '</span>' : '') + '</div>' +
      '<div class="kpi-sub">' + esc(o.sub || '') + '</div>' +
      '</' + tag + '>';
  }
  function dateForPlanDay(weekStart, day) {
    const wd = Number(day && day.weekday) || 1;
    const offset = wd === 0 ? 6 : wd - 1;
    return Core.addDaysStr(weekStart, offset);
  }
  function weekLogs(weekStart) {
    return (records.logs || []).filter(l => l.date && Core.startOfWeek(l.date) === weekStart);
  }

  /* ---------------- overview ---------------- */
  function renderOverview() {
    const kpis = $('#overviewKpis');
    if (!kpis) return;
    const week = Core.summarizeWeek(records, selectedWeek, pr);
    const goal = Core.weeklyGoalOf(records);
    const prev = summaries.byWeek[Core.addDaysStr(selectedWeek, -7)] || null;
    const pct = prev && prev.volume > 0 ? Math.round((week.volume - prev.volume) / prev.volume * 100) : null;
    const weightDelta = Core.bodyMetricDelta(records, 'weightKg');
    const target = Core.gainTargetRange(profile.heightCm, 20.5, 21.5);
    const cat = Core.bmiCategory(profile.bmi);
    const weekBreak = pr.breakthroughs.filter(b => Core.startOfWeek(b.date) === selectedWeek);
    const breakNames = [];
    weekBreak.forEach(b => { if (!breakNames.includes(b.exerciseName)) breakNames.push(b.exerciseName); });
    const planDays = (records.plan || []).map(d => d.day).join(' / ');

    let weightSub = '基线与档案一致';
    if (weightDelta && weightDelta.deltaPrev !== null) {
      weightSub = '较上次 ' + signed(weightDelta.deltaPrev, 1) + ' kg · 体脂 ' + Core.fmt1(profile.bodyFatPct) + '%';
    } else if (profile.bodyFatPct) {
      weightSub = '体脂 ' + Core.fmt1(profile.bodyFatPct) + '% · 增肌期基线';
    }

    kpis.innerHTML =
      kpiCard({
        label: '本周完成', value: week.sessions + '/' + goal, unit: '次',
        tone: week.sessions >= goal ? 'good' : '',
        sub: planDays + ' · 每周 ' + goal + ' 练'
      }) +
      kpiCard({
        label: '周训练容量', value: fmtThousands(week.volume), unit: 'kg',
        sub: pct !== null ? '较上周 ' + (pct >= 0 ? '+' : '') + pct + '% · ' + week.sets + ' 组' : week.sets + ' 组 · ' + week.reps + ' 次'
      }) +
      kpiCard({
        label: '本周 PR 突破', value: week.breakthroughs + '', unit: '次',
        tone: week.breakthroughs > 0 ? 'good' : '',
        sub: week.breakthroughs > 0 ? breakNames.slice(0, 3).join(' / ') : '记录训练后自动识别'
      }) +
      kpiCard({
        label: '当前 BMI', value: Core.fmt2(profile.bmi), unit: '',
        tone: cat.key === 'normal' ? 'good' : '',
        sub: cat.label + ' · 增肌目标 ' + target.low + '–' + target.high + ' kg',
        goto: 'bmi'
      }) +
      kpiCard({
        label: '当前体重', value: Core.fmt1(profile.weightKg), unit: 'kg',
        sub: weightSub
      });

    const weekLabel = $('#coachWeekLabel');
    if (weekLabel) {
      const cur = Core.startOfWeek(Core.todayStr());
      weekLabel.textContent = Core.weekRangeLabel(selectedWeek) + (selectedWeek === cur ? ' · 本周' : '');
    }
    const insights = Core.buildCoachInsights(records, selectedWeek, pr);
    const insEl = $('#coachInsights');
    if (insEl) {
      insEl.innerHTML = insights.map(it =>
        '<div class="insight tone-' + esc(it.tone) + '">' +
          '<div class="insight-tag"><span>' + esc(it.tag) + '</span></div>' +
          '<h4>' + esc(it.title) + '</h4>' +
          '<p>' + esc(it.text) + '</p>' +
        '</div>'
      ).join('');
    }

    const planEl = $('#overviewPlan');
    if (planEl) {
      const doneLogs = week.logs;
      planEl.innerHTML = (records.plan || []).map(day => {
        const dayDone = doneLogs.filter(l => l.dayId === day.id);
        const done = dayDone.length > 0;
        const exNames = (day.items || []).map(it => {
          const ex = Core.getExercise(records, it.exerciseId);
          return ex ? ex.name : '';
        }).filter(Boolean);
        const setsCount = (day.items || []).reduce((s, it) => s + (Number(it.sets) || 0), 0);
        const date = dateForPlanDay(selectedWeek, day);
        return '<div class="ov-day' + (done ? ' done' : '') + '">' +
          '<div class="ov-day-top"><span class="day-tag">' + esc(day.day) + '</span>' +
            (done ? '<span class="done-tag">已完成 ×' + dayDone.length + '</span>' : '<span class="pending-tag">待完成</span>') +
          '</div>' +
          '<strong>' + esc(day.title) + '</strong>' +
          '<p>' + esc(exNames.slice(0, 4).join(' · ')) + (exNames.length > 4 ? ' 等' : '') + '</p>' +
          '<span class="ov-day-meta">' + setsCount + ' 组 · ' + esc(day.duration || '') + '</span>' +
          (done ? '' : '<button type="button" class="btn" data-log-day="' + esc(day.id) + '" data-log-date="' + esc(date) + '">＋ 记录</button>') +
        '</div>';
      }).join('');
    }

    const volEl = $('#overviewVolume');
    if (volEl) {
      const weeks4 = [-21, -14, -7, 0].map(d => Core.addDaysStr(selectedWeek, d));
      const vals = weeks4.map(w => (summaries.byWeek[w] && summaries.byWeek[w].volume) || 0);
      const max = Math.max.apply(null, vals.concat([1]));
      const bars = vals.map((v, i) => {
        const isCur = i === vals.length - 1;
        const h = v > 0 ? Math.max(6, Math.round(v / max * 100)) : 2;
        return '<div class="vol-col' + (isCur ? ' is-current' : '') + (v > 0 ? '' : ' no-data') + '">' +
          '<span class="vol-val">' + (v > 0 ? fmtThousands(v) : '0') + '</span>' +
          '<div class="vol-bar" style="height:' + h + '%"></div>' +
        '</div>';
      }).join('');
      const xLabels = weeks4.map((w, i) =>
        '<div class="' + (i === vals.length - 1 ? 'is-current' : '') + '">' + w.slice(5).replace('-', '/') + '</div>'
      ).join('');
      volEl.innerHTML =
        '<div class="vol-bars">' + bars + '</div>' +
        '<div class="vol-x">' + xLabels + '</div>' +
        '<div class="vol-summary">' +
          '<span class="chip mono">' + week.sessions + ' 次</span>' +
          '<span class="chip mono">容量 ' + fmtThousands(week.volume) + ' kg</span>' +
          '<span class="chip mono">' + week.sets + ' 组</span>' +
          '<span class="chip mono">' + week.reps + ' 次</span>' +
          '<span class="chip mono">静态 ' + week.holdSec + ' 秒</span>' +
          '<span class="chip' + (week.breakthroughs > 0 ? ' chip-pr' : '') + '">PR 突破 ' + week.breakthroughs + '</span>' +
        '</div>';
    }

    const prEl = $('#overviewPRs');
    if (prEl) {
      const list = pr.breakthroughs.slice(0, 4);
      if (!list.length) {
        prEl.innerHTML = '<div class="pr-empty">还没有 PR 突破记录。先完成一次训练，系统会为每个动作建立基准，之后再超越就会高亮。</div>';
      } else {
        prEl.innerHTML = list.map(b => {
          const ex = Core.getExercise(records, b.exerciseId);
          return '<div class="pr-mini-item">' +
            '<span class="pr-badge break">PR ↑</span>' +
            '<div class="pr-mini-main"><span class="pr-mini-name">' + esc(b.exerciseName) + '</span>' +
              '<span class="pr-mini-change">' + Core.fmtMetric(ex, { value: b.prev, kind: b.metricKind, unit: b.unit }) +
              ' → ' + Core.fmtMetric(ex, { value: b.value, kind: b.metricKind, unit: b.unit }) + '</span></div>' +
            '<span class="pr-mini-date">' + b.date.slice(5).replace('-', '/') + '</span>' +
          '</div>';
        }).join('');
      }
    }
  }

  /* ---------------- plan ---------------- */
  function renderPlan() {
    const root = $('#planContent');
    if (!root) return;
    const plan = records.plan || [];
    const totalItems = plan.reduce((s, d) => s + (d.items || []).length, 0);
    const totalSets = plan.reduce((s, d) => s + (d.items || []).reduce((a, it) => a + (Number(it.sets) || 0), 0), 0);
    const wLogs = weekLogs(selectedWeek);

    const cards = plan.map(day => {
      const dayLogs = wLogs.filter(l => l.dayId === day.id);
      const done = dayLogs.length > 0;
      const itemsHtml = (day.items || []).map(item => {
        const ex = Core.getExercise(records, item.exerciseId);
        if (!ex) return '';
        const sg = Core.suggestNext(records, item.exerciseId, item);
        const target = ex.type === 'hold'
          ? (item.sets + ' 组 × ' + item.targetSec + '–' + (item.targetSecMax || item.targetSec) + ' 秒 · 休 ' + item.restSec + 's')
          : (item.sets + ' 组 × ' + item.repMin + '–' + item.repMax + ' 次 · 休 ' + item.restSec + 's');
        return '<div class="plan-item' + (item.optional ? ' optional' : '') + '">' +
          '<div class="plan-item-top">' +
            '<div><span class="plan-ex-name">' + esc(ex.name) + '</span><span class="ex-chip">' + esc(ex.muscle) + '</span></div>' +
            '<span class="plan-target">' + esc(target) + '</span>' +
          '</div>' +
          '<div class="plan-lines">' +
            '<span class="plan-last">' + esc(sg.hasHistory ? sg.lastText : '暂无记录') + '</span>' +
            '<span class="plan-next">→ ' + esc(sg.text) + '</span>' +
          '</div>' +
          '<div class="plan-hint">' + esc(item.loadHint || '') + (item.note ? ' · ' + esc(item.note) : '') + '</div>' +
        '</div>';
      }).join('');
      const date = dateForPlanDay(selectedWeek, day);
      return '<article class="panel plan-card' + (done ? ' done' : '') + '">' +
        '<div class="plan-card-top">' +
          '<span class="day-tag">' + esc(day.day) + '</span>' +
          '<h3>' + esc(day.title) + '</h3>' +
          (done ? '<span class="chip chip-green">本周已完成' + (dayLogs.length > 1 ? ' ×' + dayLogs.length : '') + '</span>' : '<span class="chip">待完成</span>') +
        '</div>' +
        '<p class="plan-focus">' + esc(day.focus || '') + ' · ' + esc(day.duration || '') + '</p>' +
        '<div class="plan-items">' + itemsHtml + '</div>' +
        '<div class="plan-card-foot">' +
          '<span class="plan-count">' + (day.items || []).length + ' 个动作 · ' + (day.items || []).reduce((s, it) => s + (Number(it.sets) || 0), 0) + ' 组</span>' +
          '<button type="button" class="btn btn-small' + (done ? '' : ' btn-primary') + '" data-log-day="' + esc(day.id) + '" data-log-date="' + esc(date) + '">' + (done ? '再记一次' : '记录这一天') + '</button>' +
        '</div>' +
      '</article>';
    }).join('');

    root.innerHTML =
      '<div class="view-head">' +
        '<div><div class="eyebrow">WEEKLY PLAN · 3 DAYS</div><h2>周训练计划</h2>' +
        '<p class="view-sub">周一 / 周三 / 周六 三练全身：胸、肩、二头、三头每周各 2–3 次，腿每次都有，握力每次收尾。你的 5 个主练动作全保留，另补 2 个自重动作补胸与三头。</p></div>' +
        '<div class="view-actions"><span class="chip mono">' + plan.length + ' 天 / ' + totalItems + ' 个动作位 / ' + totalSets + ' 组</span></div>' +
      '</div>' +
      '<div class="plan-grid">' + cards + '</div>';
  }

  /* ---------------- logs ---------------- */
  function prDeltaText(flag) {
    if (!flag || !flag.isBreakthrough) return '';
    const d = flag.metricKind === 'e1rm' ? Core.round1(flag.delta) : Math.round(flag.delta);
    const unit = flag.metricKind === 'e1rm' ? ' kg' : (flag.metricKind === 'hold' ? ' 秒' : ' 次');
    return '+' + (flag.metricKind === 'e1rm' ? Core.fmt1(d) : d) + unit;
  }
  function renderLogs() {
    const root = $('#logContent');
    if (!root) return;
    const week = Core.summarizeWeek(records, selectedWeek, pr);
    const logs = week.logs.slice().sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return String(b.id).localeCompare(String(a.id));
    });
    const summaryHtml =
      '<div class="log-summary">' +
        '<span class="chip mono">' + week.sessions + ' 次训练</span>' +
        '<span class="chip mono">容量 ' + fmtThousands(week.volume) + ' kg</span>' +
        '<span class="chip mono">' + week.sets + ' 组</span>' +
        '<span class="chip mono">' + week.reps + ' 次</span>' +
        '<span class="chip mono">静态 ' + week.holdSec + ' 秒</span>' +
        '<span class="chip' + (week.breakthroughs > 0 ? ' chip-pr' : '') + '">PR 突破 ' + week.breakthroughs + '</span>' +
      '</div>';
    let bodyHtml = '';
    if (!logs.length) {
      bodyHtml = '<div class="empty-state">' +
        '<div class="empty-mark">＋</div>' +
        '<h3>这一周还没有训练记录</h3>' +
        '<p>按周一 / 周三 / 周六的计划记下每组重量、次数（静态动作记秒数）。保存后自动算容量、汇总周总量，刷新 PR 的行会高亮。</p>' +
        '<button type="button" class="btn btn-primary" data-new-log>＋ 记录第一次训练</button>' +
      '</div>';
    } else {
      bodyHtml = '<div class="log-list">' + logs.map(log => {
        let logSets = 0, logVol = 0, logBr = 0;
        const rows = [];
        (log.exercises || []).forEach((block, blockIndex) => {
          const ex = Core.getExercise(records, block.exerciseId);
          if (!ex) return;
          const sets = block.sets || [];
          sets.forEach((item, idx) => {
            const vol = Core.setVolume(ex, item);
            logSets += 1;
            logVol += vol;
            const flag = pr.flags[Core.prFlagKey(log.id, ex.id, blockIndex, idx)];
            if (flag && flag.isBreakthrough) logBr += 1;
            const rowCls = flag && flag.isBreakthrough ? ' class="pr-breakthrough"' : '';
            const weightTxt = Core.setNumber(item.weight) > 0 ? Core.fmtNum(item.weight) + ' kg' : '—';
            const repsTxt = ex.type === 'hold' ? Core.fmtInt(item.sec) + ' 秒' : Core.fmtInt(item.reps) + ' 次';
            const volTxt = vol > 0 ? Core.fmtNum(Core.round1(vol)) + ' kg' : '—';
            let prTxt = '<span class="pr-none">—</span>';
            if (flag) {
              if (flag.isBreakthrough) prTxt = '<span class="pr-badge break">PR ↑ ' + prDeltaText(flag) + '</span>';
              else if (flag.kind === 'baseline') prTxt = '<span class="pr-badge base">PR 基准</span>';
            } else if (ex.prMode === 'e1rm' && Core.setNumber(item.weight) <= 0) {
              prTxt = '<span class="pr-none">—</span>';
            }
            rows.push('<tr' + rowCls + '>' +
              (idx === 0
                ? '<td class="ex-cell" rowspan="' + sets.length + '"><strong>' + esc(ex.name) + '</strong><span>' + esc(ex.muscle) + '</span></td>'
                : '') +
              '<td class="set-idx">' + (idx + 1) + '</td>' +
              '<td class="num">' + weightTxt + '</td>' +
              '<td class="num">' + repsTxt + '</td>' +
              '<td class="num">' + volTxt + '</td>' +
              '<td>' + prTxt + '</td>' +
            '</tr>');
          });
        });
        return '<article class="panel log-card" data-log-id="' + esc(log.id) + '">' +
          '<div class="log-head">' +
            '<div class="log-title">' +
              '<span class="log-date">' + esc(Core.formatDateShort(log.date)) + '</span>' +
              '<h3>' + esc(log.title || '训练') + '</h3>' +
              (log.demo ? '<span class="chip chip-demo">演示</span>' : '') +
              '<span class="chip mono">' + logSets + ' 组</span>' +
              '<span class="chip mono">容量 ' + fmtThousands(logVol) + ' kg</span>' +
              (logBr > 0 ? '<span class="chip chip-pr">PR 突破 ×' + logBr + '</span>' : '') +
            '</div>' +
            '<div class="log-actions">' +
              '<button type="button" class="btn" data-edit-log="' + esc(log.id) + '">编辑</button>' +
              '<button type="button" class="btn" data-del-log="' + esc(log.id) + '">删除</button>' +
            '</div>' +
          '</div>' +
          '<div class="table-scroll"><table class="set-table">' +
            '<thead><tr><th>动作</th><th>组</th><th>负重</th><th>次数 / 时长</th><th>单组容量</th><th>PR</th></tr></thead>' +
            '<tbody>' + rows.join('') + '</tbody>' +
          '</table></div>' +
          (log.note ? '<div class="micro" style="margin-top:5px">备注：' + esc(log.note) + '</div>' : '') +
        '</article>';
      }).join('') + '</div>';
    }
    root.innerHTML =
      '<div class="view-head">' +
        '<div><div class="eyebrow">TRAINING LOG</div><h2>训练日志</h2>' +
        '<p class="view-sub">逐组记录重量与次数（静态动作记秒数）；容量 = 负重 × 次数，周总量自动汇总，刷新 PR 的组用绿色底 + 左侧竖线高亮。</p></div>' +
        '<div class="view-actions"><button type="button" class="btn btn-primary" data-new-log>＋ 记录训练</button></div>' +
      '</div>' + summaryHtml + bodyHtml;
  }

  /* ---------------- body ---------------- */
  function renderBody() {
    const root = $('#bodyContent');
    if (!root) return;
    const weightD = Core.bodyMetricDelta(records, 'weightKg');
    const bfD = Core.bodyMetricDelta(records, 'bodyFatPct');
    const armD = Core.bodyMetricDelta(records, 'arm');
    const thighD = Core.bodyMetricDelta(records, 'thigh');
    const target = Core.gainTargetRange(profile.heightCm, 20.5, 21.5);
    const cat = Core.bmiCategory(profile.bmi);
    function deltaSub(d, unit) {
      if (!d) return '待补测';
      if (d.deltaPrev === null) return '初始基线 · 共 1 次';
      return '较上次 ' + signed(d.deltaPrev, 1) + ' ' + unit + ' · 累计 ' + signed(d.deltaFirst, 1) + ' ' + unit;
    }
    const kpis =
      kpiCard({ label: '当前体重', value: Core.fmt1(profile.weightKg), unit: 'kg', tone: weightD && weightD.deltaPrev > 0 ? 'good' : '', sub: deltaSub(weightD, 'kg') }) +
      kpiCard({ label: '体脂率', value: Core.fmt1(profile.bodyFatPct), unit: '%', sub: deltaSub(bfD, '%') }) +
      kpiCard({ label: 'BMI', value: Core.fmt2(profile.bmi), unit: '', tone: cat.key === 'normal' ? 'good' : '', sub: cat.label + ' · 目标 ' + target.low + '–' + target.high + ' kg', goto: 'bmi' }) +
      kpiCard({ label: '上臂围', value: armD ? Core.fmt1(armD.latest) : '—', unit: armD ? 'cm' : '', sub: armD ? deltaSub(armD, 'cm') : '围度待补测' }) +
      kpiCard({ label: '大腿围', value: thighD ? Core.fmt1(thighD.latest) : '—', unit: thighD ? 'cm' : '', sub: thighD ? deltaSub(thighD, 'cm') : '围度待补测' });

    const metric = BODY_METRICS.find(m => m.key === bodyChartMetric) || BODY_METRICS[0];
    const list = Core.sortedMeasurements(records);
    const pts = list.filter(m => Core.num(m[metric.key]) > 0);
    const tabs = '<div class="chart-tabs">' + BODY_METRICS.map(m =>
      '<button type="button" class="chart-tab' + (m.key === metric.key ? ' active' : '') + '" data-body-metric="' + m.key + '">' + m.label + '</button>'
    ).join('') + '</div>';
    let chartHtml;
    if (!pts.length) {
      chartHtml = '<div class="chart-note" style="padding:28px 0;text-align:center">还没有' + metric.label + '数据，点「＋ 记录身体数据」补一条。</div>';
    } else {
      chartHtml = buildBodyChart(pts, metric);
    }
    let chartNote;
    if (pts.length < 2) chartNote = '目前只有 1 个数据点，再记一次就能连成趋势线。';
    else {
      const first = Core.num(pts[0][metric.key]), last = Core.num(pts[pts.length - 1][metric.key]);
      chartNote = '共 ' + pts.length + ' 个数据点 · 最新 ' + Core.fmt1(last) + ' ' + metric.unit + ' · 较首次 ' + signed(Core.round1(last - first), 1) + ' ' + metric.unit;
    }
    const circHtml = CIRC_FIELDS.map(f => {
      const d = Core.bodyMetricDelta(records, f.key);
      if (!d) return '<div class="circ-card"><div class="circ-label">' + f.label + '</div><div class="circ-value none">待测</div><div class="circ-delta">没量可留空</div></div>';
      const cls = d.deltaPrev > 0 ? ' up' : (d.deltaPrev < 0 ? ' down' : '');
      const deltaTxt = d.deltaPrev === null ? '初始基线' : '较上次 ' + signed(d.deltaPrev, 1) + ' cm';
      return '<div class="circ-card"><div class="circ-label">' + f.label + '</div>' +
        '<div class="circ-value">' + Core.fmt1(d.latest) + '<small>cm</small></div>' +
        '<div class="circ-delta' + cls + '">' + deltaTxt + '</div></div>';
    }).join('');

    const rows = list.slice().reverse().map(m => {
      const cells = ['weightKg', 'bodyFatPct', 'chest', 'shoulder', 'arm', 'waist', 'thigh', 'calf'].map(k => {
        const v = m[k];
        return '<td class="num">' + (v === null || v === undefined || v === '' ? '—' : Core.fmt1(v)) + '</td>';
      }).join('');
      return '<tr' + (m.demo ? ' class="demo-row"' : '') + '>' +
        '<td class="num">' + esc(Core.formatDateFull(m.date)) + (m.demo ? ' <span class="chip chip-demo" style="font-size:9px;padding:0 4px">演示</span>' : '') + '</td>' +
        cells +
        '<td class="note-cell" title="' + esc(m.note || '') + '">' + esc(m.note || '—') + '</td>' +
        '<td><div class="row-actions">' +
          '<button type="button" class="row-btn" data-edit-measure="' + esc(m.id) + '">编辑</button>' +
          '<button type="button" class="row-btn del" data-del-measure="' + esc(m.id) + '">删除</button>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    root.innerHTML =
      '<div class="view-head">' +
        '<div><div class="eyebrow">BODY TRACKING</div><h2>身体数据</h2>' +
        '<p class="view-sub">体重 / 体脂 / 围度按月记录；最新体重自动同步到 BMI 工具。增肌期看趋势，不要被单日波动带偏。</p></div>' +
        '<div class="view-actions"><button type="button" class="btn btn-primary" data-new-measure>＋ 记录身体数据</button></div>' +
      '</div>' +
      '<div class="kpi-grid">' + kpis + '</div>' +
      '<div class="body-grid">' +
        '<section class="panel">' +
          '<div class="panel-head compact"><div><div class="eyebrow">TREND</div><h3>' + metric.label + ' · 变化曲线</h3></div>' + tabs + '</div>' +
          chartHtml + '<p class="chart-note">' + chartNote + '</p>' +
        '</section>' +
        '<section class="panel">' +
          '<div class="panel-head compact"><div><div class="eyebrow">GIRTH SNAPSHOT</div><h3>围度快照</h3></div><span class="micro">cm</span></div>' +
          '<div class="circ-grid">' + circHtml + '</div>' +
          '<p class="chart-note" style="margin-top:8px">围度取最近一次有值的记录；力量训练初期腿围/臂围先涨是好信号。</p>' +
        '</section>' +
      '</div>' +
      '<section class="panel">' +
        '<div class="panel-head compact"><div><div class="eyebrow">MONTHLY ARCHIVE</div><h3>月度身体档案</h3></div><span class="micro">' + list.length + ' 条记录</span></div>' +
        '<div class="table-scroll"><table class="data-table">' +
          '<thead><tr><th>日期</th><th>体重 kg</th><th>体脂 %</th><th>胸围</th><th>肩围</th><th>上臂围</th><th>腰围</th><th>大腿围</th><th>小腿围</th><th>备注</th><th>操作</th></tr></thead>' +
          '<tbody>' + (rows || '<tr><td colspan="11" style="color:var(--muted)">还没有身体数据，点右上角记录第一条。</td></tr>') + '</tbody>' +
        '</table></div>' +
      '</section>';
  }
  function buildBodyChart(pts, metric) {
    const W = 560, H = 220, l = 46, r = 18, t = 18, b = 28;
    const vals = pts.map(p => Core.num(p[metric.key]));
    let min = Math.min.apply(null, vals), max = Math.max.apply(null, vals);
    if (max - min < 1e-9) { const pad = metric.key === 'bodyFatPct' ? 1 : (metric.key === 'weightKg' ? 1 : 2); min -= pad; max += pad; }
    else { const pad = (max - min) * 0.16; min -= pad; max += pad; }
    if (metric.key === 'weightKg' || metric.key === 'bodyFatPct') min = Math.max(0, min);
    const xOf = i => pts.length === 1 ? (l + (W - l - r) / 2) : l + (W - l - r) * (i / (pts.length - 1));
    const yOf = v => t + (H - t - b) * (1 - (v - min) / (max - min));
    const ticks = 4;
    let grid = '', labels = '';
    for (let i = 0; i < ticks; i++) {
      const v = min + (max - min) * (i / (ticks - 1));
      const y = yOf(v);
      grid += '<line x1="' + l + '" y1="' + y.toFixed(1) + '" x2="' + (W - r) + '" y2="' + y.toFixed(1) + '" stroke="#E2E4DD" stroke-width="1" stroke-dasharray="2 3"/>';
      labels += '<text x="' + (l - 7) + '" y="' + (y + 3.2).toFixed(1) + '" text-anchor="end" font-family="Maple Mono, monospace" font-size="9.5" fill="#697068">' + Core.fmt1(v).replace(/\.0$/, '') + '</text>';
    }
    const xIdx = new Set([0, pts.length - 1]);
    if (pts.length <= 5) pts.forEach((_, i) => xIdx.add(i));
    else { xIdx.add(Math.floor((pts.length - 1) / 2)); xIdx.add(Math.floor((pts.length - 1) / 4)); xIdx.add(Math.floor((pts.length - 1) * 3 / 4)); }
    Array.from(xIdx).sort((a, b2) => a - b2).forEach(i => {
      const x = xOf(i);
      labels += '<text x="' + x.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-family="Maple Mono, monospace" font-size="9.5" fill="#697068">' + String(pts[i].date || '').slice(5).replace('-', '/') + '</text>';
    });
    let line = '', dots = '';
    const coords = pts.map((p, i) => ({ x: xOf(i), y: yOf(Core.num(p[metric.key])), v: Core.num(p[metric.key]), date: p.date }));
    if (coords.length >= 2) {
      line = '<polyline points="' + coords.map(c => c.x.toFixed(1) + ',' + c.y.toFixed(1)).join(' ') + '" fill="none" stroke="#235446" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    coords.forEach((c, i) => {
      const latest = i === coords.length - 1;
      dots += '<circle cx="' + c.x.toFixed(1) + '" cy="' + c.y.toFixed(1) + '" r="' + (latest ? 5.2 : 3.8) + '" fill="' + (latest ? '#235446' : '#FCFBF7') + '" stroke="#235446" stroke-width="2"/>';
      if (latest || coords.length <= 5) {
        dots += '<text x="' + c.x.toFixed(1) + '" y="' + (c.y - 9).toFixed(1) + '" text-anchor="middle" font-family="Maple Mono, monospace" font-size="9.5" font-weight="700" fill="#193F33">' + Core.fmt1(c.v) + '</text>';
      }
    });
    const aria = metric.label + '变化曲线，从 ' + Core.fmt1(coords[0].v) + ' 到 ' + Core.fmt1(coords[coords.length - 1].v) + ' ' + metric.unit;
    return '<svg class="body-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(aria) + '">' +
      '<text x="' + l + '" y="11" font-family="Maple Mono, monospace" font-size="9" fill="#8A9189">' + esc(metric.unit) + '</text>' +
      grid + line + dots + labels + '</svg>';
  }

  /* ---------------- PR ---------------- */
  function sparklineSvg(values, ex) {
    if (!values.length) return '<span class="pr-none">—</span>';
    const W = 76, H = 24, pad = 4;
    let min = Math.min.apply(null, values), max = Math.max.apply(null, values);
    if (max - min < 1e-9) { max += 1; min -= 1; }
    const xOf = i => values.length === 1 ? W / 2 : pad + (W - pad * 2) * (i / (values.length - 1));
    const yOf = v => pad + (H - pad * 2) * (1 - (v - min) / (max - min));
    const pts = values.map((v, i) => xOf(i).toFixed(1) + ',' + yOf(v).toFixed(1)).join(' ');
    const line = values.length >= 2 ? '<polyline points="' + pts + '" fill="none" stroke="#235446" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' : '';
    const last = values.length - 1;
    const dot = '<circle cx="' + xOf(last).toFixed(1) + '" cy="' + yOf(values[last]).toFixed(1) + '" r="2.4" fill="#235446"/>';
    const title = '近 ' + values.length + ' 次最佳：' + values.map(v => Core.fmtNum(v) + (ex.prMode === 'e1rm' ? 'kg' : ex.prMode === 'hold' ? '秒' : '次')).join(' → ');
    return '<svg class="spark" width="76" height="24" viewBox="0 0 76 24" role="img" aria-label="' + esc(title) + '"><title>' + esc(title) + '</title>' + line + dot + '</svg>';
  }
  function renderPR() {
    const root = $('#prContent');
    if (!root) return;
    const rows = (records.exercises || []).map(ex => {
      const best = pr.bests[ex.id];
      const sessions = (pr.sessionsByExercise[ex.id] || []).map(s => s.value);
      const metricLabel = ex.prMode === 'e1rm' ? '估算 1RM' : (ex.prMode === 'hold' ? '单组时长' : '单组次数');
      const highlight = best && best.lastBreakthroughDate && Core.startOfWeek(best.lastBreakthroughDate) === selectedWeek;
      let bestHtml, dateHtml, brHtml;
      if (best) {
        bestHtml = '<td class="best-cell"><strong>' + Core.fmtMetric(ex, best) + '</strong><span class="pr-detail">' +
          (ex.prMode === 'e1rm' ? Core.fmtNum(best.weight) + ' kg × ' + Core.fmtInt(best.reps) + ' 次'
            : ex.prMode === 'hold' ? '静态保持' : (Core.num(best.weight) > 0 ? Core.fmtNum(best.weight) + ' kg × ' + Core.fmtInt(best.reps) : '自重单组')) + '</span></td>';
        dateHtml = '<td class="num">' + esc(Core.formatDateShort(best.date)) + '</td>';
        brHtml = '<td>' + (best.breakthroughs > 0 ? '<span class="pr-badge break">共 ' + best.breakthroughs + ' 次突破</span>' : '<span class="pr-none">基准</span>') + '</td>';
      } else {
        bestHtml = '<td class="best-cell"><strong>—</strong><span class="pr-detail">等待记录</span></td>';
        dateHtml = '<td class="num">—</td>';
        brHtml = '<td><span class="pr-none">—</span></td>';
      }
      return '<tr' + (highlight ? ' class="pr-highlight"' : '') + '>' +
        '<td><strong style="font-size:11.5px">' + esc(ex.name) + '</strong><span class="ex-chip">' + esc(ex.muscle) + '</span></td>' +
        '<td>' + metricLabel + '</td>' + bestHtml + dateHtml + brHtml +
        '<td>' + (sessions.length ? sparklineSvg(sessions.slice(-5), ex) : '<span class="pr-none">—</span>') + '</td>' +
      '</tr>';
    }).join('');

    let timeline;
    if (!pr.breakthroughs.length) {
      timeline = '<div class="empty-state" style="padding:22px 14px"><div class="empty-mark">↑</div><h3>还没有 PR 突破</h3><p>第一次记录会为每个动作建立基准；之后同一动作超过此前最佳，就会带着「PR ↑」高亮出现在这里。</p></div>';
    } else {
      timeline = pr.breakthroughs.map(b => {
        const ex = Core.getExercise(records, b.exerciseId);
        const prevTxt = Core.fmtMetric(ex, { value: b.prev, kind: b.metricKind, unit: b.unit });
        const nextTxt = Core.fmtMetric(ex, { value: b.value, kind: b.metricKind, unit: b.unit });
        const sub = b.metricKind === 'hold' ? '静态保持 ' + Core.fmtInt(b.sec) + ' 秒'
          : (Core.num(b.weight) > 0 ? Core.fmtNum(b.weight) + ' kg × ' + Core.fmtInt(b.reps) + ' 次' : '自重 ' + Core.fmtInt(b.reps) + ' 次');
        return '<div class="pr-event">' +
          '<div class="pr-event-top"><span class="pr-date">' + esc(Core.formatDateShort(b.date)) + '</span><strong>' + esc(b.exerciseName) + '</strong>' +
            '<span class="pr-badge break">PR ↑ ' + prDeltaText({ isBreakthrough: true, delta: b.delta, metricKind: b.metricKind, unit: b.unit }) + '</span></div>' +
          '<div class="pr-event-change">' + prevTxt + ' → ' + nextTxt + '</div>' +
          '<div class="pr-event-sub">' + sub + '</div>' +
        '</div>';
      }).join('');
    }
    root.innerHTML =
      '<div class="view-head">' +
        '<div><div class="eyebrow">PERSONAL RECORDS</div><h2>个人最佳（PR）</h2>' +
        '<p class="view-sub">重量动作按 Epley 估算 1RM 比较（负重 × (1 + 次数 ÷ 30)）；自重动作看单组次数；静态动作看单组时长。第一次为基准，之后更高才算突破。</p></div>' +
        '<div class="view-actions"><span class="chip' + (pr.totalBreakthroughs > 0 ? ' chip-pr' : '') + '">共 ' + pr.totalBreakthroughs + ' 次突破</span><span class="chip mono">' + Object.keys(pr.bests).length + ' / ' + (records.exercises || []).length + ' 个动作有成绩</span></div>' +
      '</div>' +
      '<div class="pr-grid">' +
        '<section class="panel">' +
          '<div class="panel-head compact"><div><div class="eyebrow">BOARD</div><h3>PR 总榜</h3></div><span class="micro">重量动作比 1RM · 自重比次数 · 静态比秒</span></div>' +
          '<div class="table-scroll"><table class="data-table pr-table">' +
            '<thead><tr><th>动作</th><th>指标</th><th>最佳成绩</th><th>达成日期</th><th>突破</th><th>近 5 次</th></tr></thead>' +
            '<tbody>' + rows + '</tbody>' +
          '</table></div>' +
        '</section>' +
        '<section class="panel">' +
          '<div class="panel-head compact"><div><div class="eyebrow">TIMELINE</div><h3>突破时间线</h3></div><span class="micro">' + pr.breakthroughs.length + ' 条</span></div>' +
          '<div class="pr-timeline">' + timeline + '</div>' +
        '</section>' +
      '</div>';
  }

  /* ------------------------------------------------------------------ *
   * 5. Toast / confirm
   * ------------------------------------------------------------------ */
  function showConfirm(o) {
    return new Promise(resolve => {
      if (confirmOpen && confirmResolver) { const r = confirmResolver; confirmResolver = null; confirmOpen = false; r(false); }
      confirmResolver = resolve;
      confirmOpen = true;
      $('#confirmTitle').textContent = o.title || '确认操作';
      $('#confirmMsg').textContent = o.message || '';
      const ok = $('#confirmOkBtn');
      ok.textContent = o.okText || '确认';
      ok.className = 'btn ' + (o.danger === false ? 'btn-primary' : 'btn-danger');
      const dlg = $('#confirmDialog');
      if (!dlg.open) dlg.showModal();
    });
  }
  function settleConfirm(val) {
    if (!confirmOpen) return;
    confirmOpen = false;
    const r = confirmResolver;
    confirmResolver = null;
    const dlg = $('#confirmDialog');
    if (dlg.open) dlg.close();
    if (r) r(val);
  }

  /* ------------------------------------------------------------------ *
   * 6. Training log dialog
   * ------------------------------------------------------------------ */
  function copyDraftSet(src) {
    return { ...src, weight: Core.setNumber(src.weight), reps: Core.setNumber(src.reps), sec: Core.setNumber(src.sec) };
  }
  function copiedHistorySet(src) {
    return { weight: Core.setNumber(src.weight), reps: Core.setNumber(src.reps), sec: Core.setNumber(src.sec) };
  }
  function findLatestBlockExcluding(exerciseId, excludeId) {
    const temp = Object.assign({}, records, { logs: (records.logs || []).filter(l => l.id !== excludeId) });
    return Core.findLatestExerciseBlock(temp, exerciseId);
  }
  function defaultDayForDate(date) {
    const wd = Core.weekdayOf(date);
    const match = (records.plan || []).find(d => Number(d.weekday) === wd);
    if (match) return match.id;
    const pend = Core.nextPlanDay(records, Core.startOfWeek(date));
    return pend && pend.day ? pend.day.id : ((records.plan || [])[0] || {}).id || 'dayA';
  }
  function buildDraftExercisesForDay(dayId, excludeId) {
    const day = (records.plan || []).find(d => d.id === dayId) || (records.plan || [])[0];
    if (!day) return [];
    return (day.items || []).map(item => {
      const ex = Core.getExercise(records, item.exerciseId);
      if (!ex) return null;
      const last = findLatestBlockExcluding(ex.id, excludeId);
      const count = Math.max(1, Number(item.sets) || 3);
      const sets = [];
      for (let i = 0; i < count; i++) {
        if (last && last.block.sets && last.block.sets.length) {
          const src = last.block.sets[Math.min(i, last.block.sets.length - 1)];
          sets.push(copiedHistorySet(src));
        } else if (ex.type === 'hold') {
          sets.push({ weight: 0, reps: 0, sec: item.targetSec || 45 });
        } else {
          sets.push({ weight: 0, reps: item.repMin || 8, sec: 0 });
        }
      }
      return { exerciseId: ex.id, sets: sets };
    }).filter(Boolean);
  }
  function populateDaySelect(selectedId) {
    const sel = $('#logDay');
    if (!sel) return;
    sel.innerHTML = (records.plan || []).map(d =>
      '<option value="' + esc(d.id) + '">' + esc(d.day + ' · ' + d.title) + '</option>'
    ).join('');
    if ((records.plan || []).some(d => d.id === selectedId)) sel.value = selectedId;
  }
  function openLogDialog(opts) {
    opts = opts || {};
    const existing = opts.logId ? (records.logs || []).find(l => l.id === opts.logId) : null;
    editingLogId = existing ? existing.id : null;
    const date = existing ? existing.date : (opts.date || Core.todayStr());
    let dayId = existing ? existing.dayId : (opts.dayId || defaultDayForDate(date));
    if (!(records.plan || []).some(d => d.id === dayId)) dayId = ((records.plan || [])[0] || {}).id || 'dayA';
    let exercises;
    if (existing) {
      exercises = (existing.exercises || []).map(b => ({
        ...b,
        exerciseId: b.exerciseId,
        sets: (b.sets || []).map(s => copyDraftSet(s))
      }));
    } else {
      exercises = buildDraftExercisesForDay(dayId, null);
    }
    logDraft = { date: date, dayId: dayId, note: existing ? (existing.note || '') : '', exercises: exercises };
    const logDate = $('#logDate');
    logDate.value = date;
    populateDaySelect(dayId);
    $('#logNote').value = logDraft.note;
    $('#logDialogTitle').textContent = existing ? '编辑训练记录' : '记录这次训练';
    $('#logDialogEyebrow').textContent = existing ? 'EDIT SESSION' : 'NEW SESSION';
    $('#logSaveBtn').textContent = existing ? '保存修改' : '保存训练';
    $('#logFootHint').textContent = Core.hasDemoData(records)
      ? '检测到演示数据：保存正式训练时会先自动清空演示日志与演示围度，再保存本次记录。'
      : '保存后自动计算容量与 PR 突破，并高亮刷新行。';
    hideLogError();
    renderLogEditorFromDraft();
    updateAddExerciseOptions();
    updateDraftPreview();
    const dlg = $('#logDialog');
    if (!dlg.open) dlg.showModal();
  }
  function renderLogEditorFromDraft() {
    const root = $('#logExerciseEditor');
    if (!root) return;
    if (!logDraft.exercises.length) {
      root.innerHTML = '<div class="empty-state" style="padding:16px"><h3>还没有动作</h3><p style="margin-bottom:0">用下面的「加动作」添加一个，或切换计划日重新带出动作。</p></div>';
      return;
    }
    root.innerHTML = logDraft.exercises.map(block => {
      const ex = Core.getExercise(records, block.exerciseId);
      if (!ex) return '';
      const planItem = Core.planItemFor(records, logDraft.dayId, ex.id);
      const sg = Core.suggestNext(records, ex.id, planItem);
      const target = planItem
        ? (ex.type === 'hold'
          ? planItem.sets + ' 组 × ' + planItem.targetSec + '–' + (planItem.targetSecMax || planItem.targetSec) + ' 秒'
          : planItem.sets + ' 组 × ' + planItem.repMin + '–' + planItem.repMax + ' 次')
        : '自由加练';
      const valLabel = ex.type === 'hold' ? '时长 · 秒' : '次数';
      const placeholder = ex.type === 'hold'
        ? (planItem ? String(planItem.targetSec) : '45')
        : (planItem ? planItem.repMin + '–' + planItem.repMax : '8–12');
      const rows = (block.sets || []).map((s, idx) => {
        const weight = Core.setNumber(s.weight);
        const val = ex.type === 'hold' ? Core.setNumber(s.sec) : Core.setNumber(s.reps);
        return '<div class="log-set-row" data-set-index="' + idx + '">' +
          '<span class="set-no">' + (idx + 1) + '</span>' +
          '<input type="number" class="set-weight" inputmode="decimal" step="0.5" min="0" value="' + Core.fmtNum(weight) + '" aria-label="第 ' + (idx + 1) + ' 组负重 kg">' +
          '<input type="number" class="set-value" inputmode="numeric" step="1" min="0" value="' + (val > 0 ? Core.fmtNum(val) : '') + '" placeholder="' + esc(placeholder) + '" aria-label="第 ' + (idx + 1) + ' 组' + valLabel + '">' +
          '<span class="set-vol mono">—</span>' +
          '<span class="set-flag"></span>' +
          '<button type="button" class="icon-btn remove-set-btn" aria-label="删除第 ' + (idx + 1) + ' 组" title="删除这一组">×</button>' +
        '</div>';
      }).join('');
      return '<div class="log-ex-card" data-ex="' + esc(ex.id) + '">' +
        '<div class="log-ex-head">' +
          '<div class="log-ex-head-main"><strong>' + esc(ex.name) + '</strong><span class="ex-chip" style="margin-left:0">' + esc(ex.muscle) + '</span>' +
            '<span class="log-ex-target">' + esc(target) + '</span><span class="log-ex-last">' + esc(sg.hasHistory ? sg.lastText : '暂无记录') + '</span></div>' +
          '<button type="button" class="icon-btn remove-ex-btn" aria-label="移除动作 ' + esc(ex.name) + '" title="移除动作">×</button>' +
        '</div>' +
        '<p class="log-ex-tip">' + esc(ex.tip || '') + '</p>' +
        '<div class="log-sets">' +
          '<div class="log-set-head"><span style="text-align:center">组</span><span style="text-align:right">负重 kg（总）</span><span style="text-align:right">' + valLabel + '</span><span style="text-align:right">容量</span><span>PR</span><span></span></div>' +
          rows +
          '<button type="button" class="text-btn add-set-btn">＋ 加一组</button>' +
        '</div>' +
      '</div>';
    }).join('');
  }
  function updateAddExerciseOptions() {
    const sel = $('#logAddExercise');
    const btn = $('#logAddExerciseBtn');
    if (!sel || !btn) return;
    const have = new Set((logDraft && logDraft.exercises || []).map(b => b.exerciseId));
    const avail = (records.exercises || []).filter(ex => !have.has(ex.id));
    if (!avail.length) {
      sel.innerHTML = '<option value="">全部动作已添加</option>';
      sel.disabled = true;
      btn.disabled = true;
      return;
    }
    sel.disabled = false;
    btn.disabled = false;
    const prev = sel.value;
    sel.innerHTML = avail.map(ex => '<option value="' + esc(ex.id) + '">' + esc(ex.name + ' · ' + ex.muscle) + '</option>').join('');
    if (avail.some(ex => ex.id === prev)) sel.value = prev;
  }
  function readDraftFromDom() {
    const draft = {
      date: $('#logDate').value,
      dayId: $('#logDay').value,
      note: $('#logNote').value,
      exercises: []
    };
    const visible = logDraft && Array.isArray(logDraft.exercises)
      ? logDraft.exercises.filter(block => Core.getExercise(records, block.exerciseId)) : [];
    $$('#logExerciseEditor .log-ex-card').forEach((card, cardIndex) => {
      const exId = card.dataset.ex;
      const ex = Core.getExercise(records, exId);
      if (!ex) return;
      const candidate = visible[cardIndex];
      const source = candidate && candidate.exerciseId === exId ? candidate : { exerciseId: exId, sets: [] };
      const sets = $$('.log-set-row', card).map((row, idx) => {
        const weightRaw = Number($('.set-weight', row).value);
        const valRaw = Number($('.set-value', row).value);
        const weight = Number.isFinite(weightRaw) ? weightRaw : 0;
        const val = Number.isFinite(valRaw) ? valRaw : 0;
        const original = (source.sets || [])[idx] || {};
        return ex.type === 'hold'
          ? { ...original, weight: weight, reps: Core.setNumber(original.reps), sec: val }
          : { ...original, weight: weight, reps: val, sec: Core.setNumber(original.sec) };
      });
      draft.exercises.push({ ...source, exerciseId: exId, sets: sets });
    });
    return draft;
  }
  function syncDraftFromDom() {
    logDraft = readDraftFromDom();
  }
  function updateDraftPreview() {
    if (!logDraft) return;
    const draft = readDraftFromDom();
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(draft.date || '') ? draft.date : Core.todayStr();
    let baseLogs = records.logs || [];
    if (Core.hasDemoData(records)) baseLogs = baseLogs.filter(l => !l.demo);
    const prior = baseLogs.filter(l => l.id !== editingLogId && l.date && l.date <= validDate);
    const previewLog = { id: '__draft__', date: validDate, dayId: draft.dayId, title: 'draft', demo: false, exercises: draft.exercises };
    const previewPr = Core.analyzePRs(Object.assign({}, records, { logs: prior.concat([previewLog]) }));
    let validSets = 0, volume = 0, br = 0;
    $$('#logExerciseEditor .log-ex-card').forEach((card, blockIndex) => {
      const ex = Core.getExercise(records, card.dataset.ex);
      if (!ex) return;
      $$('.log-set-row', card).forEach((row, idx) => {
        const weight = Math.max(0, Number($('.set-weight', row).value) || 0);
        const val = Math.max(0, Number($('.set-value', row).value) || 0);
        const volCell = $('.set-vol', row);
        const flagCell = $('.set-flag', row);
        let vol = 0;
        if (ex.type === 'hold') volCell.textContent = '—';
        else {
          vol = weight * val;
          volCell.textContent = val > 0 ? Core.fmtNum(Core.round1(vol)) + ' kg' : '—';
        }
        if (val > 0) { validSets += 1; volume += vol; }
        const flag = previewPr.flags[Core.prFlagKey('__draft__', ex.id, blockIndex, idx)];
        let flagHtml = '', isPr = false;
        if (flag && val > 0) {
          if (flag.isBreakthrough) {
            isPr = true; br += 1;
            flagHtml = '<span class="pr-badge break" title="超过此前最佳">PR ↑</span>';
          } else if (flag.kind === 'baseline') {
            flagHtml = '<span class="pr-badge base">基准</span>';
          }
        }
        row.classList.toggle('pr-row', isPr);
        flagCell.innerHTML = flagHtml;
      });
    });
    $('#logDraftTotals').textContent = validSets + ' 组 · ' + fmtThousands(volume) + ' kg' + (br ? ' · ' + br + ' 次 PR 突破' : '');
  }
  function showLogError(msg) {
    const el = $('#logError');
    if (!el) return;
    if (msg) { el.textContent = msg; el.hidden = false; }
    else { el.textContent = ''; el.hidden = true; }
  }
  function hideLogError() { showLogError(''); }
  function saveLogFromDialog() {
    hideLogError();
    const draft = readDraftFromDom();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date || '')) { showLogError('请选择训练日期。'); return; }
    if (!draft.exercises.length) { showLogError('还没有动作，请先按计划带出动作或自行添加一个。'); return; }
    const exBlocks = [];
    let totalSets = 0;
    for (const block of draft.exercises) {
      const ex = Core.getExercise(records, block.exerciseId);
      if (!ex) continue;
      const sets = [];
      for (const raw of block.sets) {
        const rawW = Number(raw.weight);
        const rawVal = ex.type === 'hold' ? Number(raw.sec) : Number(raw.reps);
        if (!Number.isFinite(rawW) || rawW < 0) { showLogError(ex.name + ' 的负重不能为负数。'); return; }
        if (!Number.isFinite(rawVal) || rawVal < 0) { showLogError(ex.name + ' 的' + (ex.type === 'hold' ? '秒数' : '次数') + '不能为负数。'); return; }
        if (rawW > 1000) { showLogError(ex.name + ' 的负重超过 1000 kg，请检查是否填错。'); return; }
        if (ex.type === 'hold' ? rawVal > 86400 : rawVal > 10000) {
          showLogError(ex.name + ' 的' + (ex.type === 'hold' ? '秒数超过 86400 秒' : '次数超过 10000 次') + '，请检查是否填错。');
          return;
        }
        if (!(rawVal > 0)) continue;
        const weight = Math.round(rawW * 10) / 10;
        if (ex.type === 'hold') sets.push({ ...raw, weight: weight, reps: Core.nonNeg(raw.reps), sec: Math.round(rawVal * 10) / 10 });
        else sets.push({ ...raw, weight: weight, reps: Math.max(1, Math.round(rawVal)), sec: Core.nonNeg(raw.sec) });
      }
      if (sets.length) { exBlocks.push({ ...block, exerciseId: ex.id, sets: sets }); totalSets += sets.length; }
    }
    if (!exBlocks.length || totalSets === 0) {
      showLogError('至少填一组有效数据：次数或秒数要大于 0。');
      return;
    }
    const original = editingLogId ? (records.logs || []).find(l => l.id === editingLogId) : null;
    const hadDemo = Core.hasDemoData(records);
    if (hadDemo) records = Core.clearDemoData(records);
    if (editingLogId) records.logs = (records.logs || []).filter(l => l.id !== editingLogId);
    const keepId = editingLogId && (!hadDemo || (original && !original.demo));
    const logId = keepId ? editingLogId : Core.makeId('log');
    const day = (records.plan || []).find(d => d.id === draft.dayId) || (records.plan || [])[0];
    let title = day ? day.title : '自由训练';
    let savedDayId = day ? day.id : 'dayA';
    if (original) {
      const previousDay = (records.plan || []).find(d => d.id === original.dayId);
      const shownDay = previousDay || (records.plan || [])[0];
      const changedDay = !!day && (!shownDay || day.id !== shownDay.id);
      if (!changedDay && Object.prototype.hasOwnProperty.call(original, 'dayId')) savedDayId = original.dayId;
      if (original.title !== undefined && original.title !== null && original.title !== '') {
        title = original.title;
        if (changedDay && previousDay && original.title === previousDay.title) title = day.title;
      }
      // Keep blocks that the editor cannot display because their exercises are no longer in the library.
      if (Array.isArray(original.exercises)) {
        original.exercises.forEach((block, index) => {
          if (block && !Core.getExercise(records, block.exerciseId)) {
            exBlocks.splice(Math.min(index, exBlocks.length), 0, block);
          }
        });
      }
    }
    const newLog = {
      ...(original || {}),
      id: logId, date: draft.date, dayId: savedDayId,
      title: title, demo: false,
      note: String(draft.note || '').trim(), exercises: exBlocks
    };
    records.logs = records.logs || [];
    records.logs.push(newLog);
    Core.touchRecords(records);
    Core.recomputeDemoFlag(records);
    persistRecords();
    const dlg = $('#logDialog');
    if (dlg.open) dlg.close();
    editingLogId = null;
    const afterPr = Core.analyzePRs(records);
    let newBr = 0;
    Object.keys(afterPr.flags).forEach(k => {
      if (k.indexOf(logId + '|') === 0 && afterPr.flags[k].isBreakthrough) newBr += 1;
    });
    selectedWeek = Core.startOfWeek(newLog.date);
    setView('log');
    scheduleAutoPush();
    showToast((hadDemo ? '演示数据已清空，' : '') + '已保存训练' + (newBr > 0 ? ' · 新增 ' + newBr + ' 个 PR 突破' : ''));
  }
  async function deleteLog(id) {
    const log = (records.logs || []).find(l => l.id === id);
    if (!log) return;
    const ok = await showConfirm({
      title: '删除这条训练记录？',
      message: '将删除 ' + Core.formatDateShort(log.date) + '「' + log.title + '」以及其中所有组的数据，删除后无法恢复。',
      okText: '删除记录', danger: true
    });
    if (!ok) return;
    records.logs = records.logs.filter(l => l.id !== id);
    Core.recomputeDemoFlag(records);
    commitChange();
    showToast('已删除训练记录');
  }

  /* ------------------------------------------------------------------ *
   * 7. Body measurement dialog
   * ------------------------------------------------------------------ */
  function showMeasureError(msg) {
    const el = $('#measureError');
    if (!el) return;
    if (msg) { el.textContent = msg; el.hidden = false; }
    else { el.textContent = ''; el.hidden = true; }
  }
  function openMeasureDialog(opts) {
    opts = opts || {};
    const existing = opts.id ? (records.measurements || []).find(m => m.id === opts.id) : null;
    editingMeasureId = existing ? existing.id : null;
    $('#measureDialogTitle').textContent = existing ? '编辑身体数据' : '记录身体数据';
    $('#measureEyebrow').textContent = existing ? 'EDIT CHECK-IN' : 'BODY CHECK-IN';
    $('#measureSaveBtn').textContent = existing ? '保存修改' : '保存记录';
    const fields = { mWeight: 'weightKg', mBodyFat: 'bodyFatPct', mChest: 'chest', mShoulder: 'shoulder', mArm: 'arm', mWaist: 'waist', mThigh: 'thigh', mCalf: 'calf' };
    $('#mDate').value = existing ? existing.date : (opts.date || Core.todayStr());
    Object.keys(fields).forEach(id => {
      const key = fields[id];
      const val = existing ? existing[key] : null;
      if (val === null || val === undefined || val === '') $('#' + id).value = '';
      else $('#' + id).value = Number(val) === Core.round1(val) ? Core.fmt1(val) : String(val);
    });
    $('#mNote').value = existing ? (existing.note || '') : '';
    showMeasureError('');
    const dlg = $('#measureDialog');
    if (!dlg.open) dlg.showModal();
  }
  function readOptionalNum(id) {
    const raw = String($('#' + id).value || '').trim();
    if (raw === '') return null;
    const v = Number(raw);
    return Number.isFinite(v) ? v : NaN;
  }
  function saveMeasureFromDialog() {
    showMeasureError('');
    const date = $('#mDate').value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) { showMeasureError('请选择测量日期。'); return; }
    const numFields = [
      ['mWeight', 'weightKg', '体重', 20, 400],
      ['mBodyFat', 'bodyFatPct', '体脂率', 2, 70],
      ['mChest', 'chest', '胸围', 10, 250],
      ['mShoulder', 'shoulder', '肩围', 10, 250],
      ['mArm', 'arm', '上臂围', 10, 250],
      ['mWaist', 'waist', '腰围', 10, 250],
      ['mThigh', 'thigh', '大腿围', 10, 250],
      ['mCalf', 'calf', '小腿围', 10, 250]
    ];
    const values = {};
    let count = 0;
    for (const f of numFields) {
      const v = readOptionalNum(f[0]);
      if (v === null) { values[f[1]] = null; continue; }
      if (!Number.isFinite(v)) { showMeasureError(f[2] + ' 必须是数字，或留空。'); return; }
      if (v < f[3] || v > f[4]) { showMeasureError(f[2] + ' 看起来超出合理范围（' + f[3] + '–' + f[4] + '）。'); return; }
      values[f[1]] = Math.round(v * 10) / 10;
      count += 1;
    }
    if (!count) { showMeasureError('至少填写体重、体脂率或任意一项围度。'); return; }
    const hadDemo = Core.hasDemoData(records);
    const original = editingMeasureId ? (records.measurements || []).find(m => m.id === editingMeasureId) : null;
    if (original) {
      // Saving an edit must not round values that the user did not change.
      numFields.forEach(f => {
        const previous = original[f[1]];
        if (previous === null || previous === undefined || previous === '') return;
        if (typeof previous !== 'number' && typeof previous !== 'string') return;
        const entered = readOptionalNum(f[0]);
        if (entered !== null && entered === Number(previous)) values[f[1]] = previous;
      });
    }
    if (hadDemo) records = Core.clearDemoData(records);
    records.measurements = records.measurements || [];
    const note = String($('#mNote').value || '').trim();
    let message = '已保存身体数据';

    if (editingMeasureId) {
      // An explicit edit may correct or clear the values shown in the form.
      const keepId = !hadDemo || (original && !original.demo);
      const rec = {
        ...(original || {}),
        id: keepId ? editingMeasureId : Core.makeId('m'),
        date: date, demo: false, ...values, note: note
      };
      const index = records.measurements.findIndex(m => m.id === editingMeasureId);
      if (index >= 0 && original && original.date === date) {
        records.measurements.splice(index, 1, rec);
      } else {
        records.measurements = records.measurements.filter(m => m.id !== editingMeasureId);
        records.measurements.push(rec);
      }
    } else {
      const result = addMeasurement(date, values, note);
      if (result === 'merged') message += '（合并 ' + date + '）';
      else if (result === 'separate') message += '（' + date + ' 已有不同数值，另存为一条）';
    }
    Core.touchRecords(records);
    Core.recomputeDemoFlag(records);
    persistRecords();
    const dlg = $('#measureDialog');
    if (dlg.open) dlg.close();
    editingMeasureId = null;
    const p = Core.effectiveProfile(records);
    if (window.BmiTool) window.BmiTool.reset(p.heightCm, p.weightKg);
    renderAll();
    scheduleAutoPush();
    showToast((hadDemo ? '演示数据已清空，' : '') + message);
  }
  // Shared by the body dialog and the BMI tool so both follow the same same-day rules.
  function addMeasurement(date, values, note, preserveExistingNote) {
    const empty = v => v === null || v === undefined || v === '';
    records.measurements = records.measurements || [];
    const sameDay = Core.sortedMeasurements(records).filter(m => m.date === date);
    const current = sameDay[sameDay.length - 1];
    // Compare each entered value with the latest value recorded for that field on this day.
    const conflict = Object.keys(values).some(key => {
      if (values[key] === null) return false;
      for (let i = sameDay.length - 1; i >= 0; i--) {
        const previous = sameDay[i][key];
        if (empty(previous)) continue;
        return !((typeof previous === 'number' || typeof previous === 'string') && Number(previous) === values[key]);
      }
      return false;
    });
    const currentNote = current ? current.note : '';
    const noteSupported = empty(currentNote) || typeof currentNote === 'string';
    if (current && !conflict && noteSupported) {
      const rec = { ...current };
      Object.keys(values).forEach(key => {
        if (values[key] !== null && empty(rec[key])) rec[key] = values[key];
      });
      if (note && empty(currentNote)) rec.note = note;
      else if (note && currentNote !== note && !preserveExistingNote) rec.note = currentNote + '\n' + note;
      records.measurements.splice(records.measurements.indexOf(current), 1, rec);
      return 'merged';
    }
    const rec = { id: Core.makeId('m'), date: date, demo: false, ...values, note: note };
    records.measurements.push(rec);
    return current ? 'separate' : 'new';
  }
  async function deleteMeasure(id) {
    const m = (records.measurements || []).find(x => x.id === id);
    if (!m) return;
    const ok = await showConfirm({
      title: '删除这条身体数据？',
      message: '将删除 ' + Core.formatDateFull(m.date) + ' 的身体记录（体重、体脂与围度），删除后无法恢复。',
      okText: '删除记录', danger: true
    });
    if (!ok) return;
    records.measurements = records.measurements.filter(x => x.id !== id);
    Core.recomputeDemoFlag(records);
    Core.touchRecords(records);
    persistRecords();
    const p = Core.effectiveProfile(records);
    if (window.BmiTool) window.BmiTool.reset(p.heightCm, p.weightKg);
    renderAll();
    scheduleAutoPush();
    showToast('已删除身体记录');
  }
  function clearDemoNow() {
    if (!Core.hasDemoData(records)) return;
    records = Core.clearDemoData(records);
    selectedWeek = Core.startOfWeek(Core.todayStr());
    commitChange();
    showToast('已清空演示数据，开始正式记录');
  }
  function writeWeightFromBMI(weight) {
    const w = Core.round1(Number(weight));
    if (!(w > 0)) return;
    const hadDemo = Core.hasDemoData(records);
    if (hadDemo) records = Core.clearDemoData(records);
    const today = Core.todayStr();
    // The BMI tool records only weight; other body measurements are left as they are.
    const result = addMeasurement(today, {
      weightKg: w, bodyFatPct: null,
      chest: null, shoulder: null, arm: null, waist: null, thigh: null, calf: null
    }, '来自 BMI 工具', true);
    Core.touchRecords(records);
    Core.recomputeDemoFlag(records);
    persistRecords();
    renderAll();
    scheduleAutoPush();
    const suffix = result === 'separate' ? '（' + today + ' 已有记录，另存为一条）' : '';
    showToast((hadDemo ? '演示数据已清空，' : '') + '已把 ' + Core.fmt1(w) + ' kg 记入今日身体数据' + suffix);
  }

  /* ------------------------------------------------------------------ *
   * 8. GitHub cloud sync
   * ------------------------------------------------------------------ */
  function scheduleAutoPush(delay) {
    clearTimeout(autoPushTimer);
    if (!syncConfig.token || !syncConfig.autoSync) return;
    if (hashRecords(records) === syncConfig.lastSyncedHash) return;
    autoPushTimer = setTimeout(() => {
      if (!syncConfig.token || !syncConfig.autoSync) return;
      if (cloudState.busy) { scheduleAutoPush(2200); return; }
      if (hashRecords(records) !== syncConfig.lastSyncedHash) pushToCloud({ force: false, silent: true });
    }, delay || 1500);
  }
  function renderSyncStatus() {
    if (!$('#syncDialog')) return;
    const statusBox = $('#syncStatusBox');
    const alertEl = $('#syncAlert');
    const conflictBox = $('#syncConflictBox');
    const clearBtn = $('#syncClearTokenBtn');
    const foot = $('#syncFootStatus');
    if (statusBox) {
      const stateMap = {
        local: '仅本地 / 未连接', syncing: '同步中…', synced: '已同步', dirty: '有本地改动待同步',
        conflict: '云端有更新，待处理', error: '同步失败', offline: '离线，本机已保存'
      };
      const stateTxt = cloudState.busy ? '同步中…' : (stateMap[cloudState.status] || cloudState.status);
      statusBox.innerHTML =
        '云端文件：<strong>' + esc(syncConfig.owner + '/' + syncConfig.repo) + ' · ' + esc(syncConfig.path) + '</strong>（分支 ' + esc(syncConfig.branch) + '）<br>' +
        '状态：<strong>' + esc(stateTxt) + '</strong> ｜ 本机 Token：' + (syncConfig.token ? '<strong>已保存（仅本机）</strong>' : '未设置') +
        ' ｜ 云端 sha：<span class="mono">' + shortSha(syncConfig.lastSha) + '</span><br>' +
        '最近同步：' + (syncConfig.lastSyncAt ? esc(formatDateTime(syncConfig.lastSyncAt)) : '尚未同步') +
        ' ｜ 本机版本：<span class="mono">' + esc(shortSha(hashRecords(records))) + '</span>';
    }
    if (alertEl) {
      const msg = cloudState.error || cloudState.info || '';
      alertEl.hidden = !msg;
      alertEl.classList.toggle('error', !!cloudState.error);
      alertEl.textContent = msg;
    }
    if (conflictBox) {
      const hasConflict = !!cloudState.pendingConflict;
      conflictBox.hidden = !hasConflict;
      if (hasConflict) {
        const c = cloudState.pendingConflict || {};
        const txt = c.remoteSha
          ? '云端 JSON（sha ' + shortSha(c.remoteSha) + '）在你的上次同步之后发生了变化。拉取会用云端覆盖本机；覆盖会用本机当前记录写入云端。'
          : '云端 JSON 在写入时已发生变化（sha 不一致）。拉取会用云端覆盖本机；覆盖会用本机当前记录写入云端。';
        const span = $('#syncConflictText');
        if (span) span.textContent = txt;
      }
    }
    if (clearBtn) clearBtn.hidden = !syncConfig.token;
    if (foot) foot.textContent = '本机：' + (records.logs || []).length + ' 条训练 · ' + (records.measurements || []).length + ' 条身体记录' + (Core.hasDemoData(records) ? '（含演示）' : '');
  }
  function openSyncDialog() {
    const repoStr = syncConfig.owner + '/' + syncConfig.repo;
    $('#syncRepo').value = repoStr;
    $('#syncBranch').value = syncConfig.branch;
    $('#syncPath').value = syncConfig.path;
    $('#syncToken').value = '';
    $('#syncToken').placeholder = syncConfig.token ? '已保存（仅本机），留空表示不修改' : 'github_pat_…（写入才需要）';
    $('#syncAuto').checked = !!syncConfig.autoSync;
    cloudState.error = '';
    cloudState.info = '';
    renderSyncStatus();
    const dlg = $('#syncDialog');
    if (!dlg.open) dlg.showModal();
  }
  function refreshSyncUi() {
    updateSyncPill();
    if ($('#syncDialog').open) renderSyncStatus();
  }
  function applyRemoteSnapshot(remoteRecords, sha) {
    records = remoteRecords;
    if (!records.meta) records.meta = {};
    persistRecords();
    syncConfig.lastSha = sha || null;
    syncConfig.lastSyncedHash = hashRecords(records);
    syncConfig.lastSyncAt = new Date().toISOString();
    cloudState.pendingConflict = null;
    cloudState.error = '';
    cloudState.status = 'synced';
    cloudState.remoteLoaded = true;
    persistSync();
    selectedWeek = pickDefaultWeek();
    const p = Core.effectiveProfile(records);
    if (window.BmiTool) window.BmiTool.reset(p.heightCm, p.weightKg);
    renderAll();
  }
  async function pullFromCloud(manual) {
    if (cloudState.busy) { if (manual) showToast('正在同步中，稍等…'); return false; }
    cloudState.busy = true;
    cloudState.status = 'syncing';
    cloudState.error = '';
    cloudState.info = '';
    refreshSyncUi();
    try {
      const remote = await Core.fetchCloudRecords(syncConfig);
      applyRemoteSnapshot(remote.records, remote.sha);
      cloudState.busy = false;
      refreshSyncUi();
      if (manual !== false) showToast('已从 GitHub 拉取最新记录');
      return true;
    } catch (e) {
      cloudState.busy = false;
      cloudState.status = e.code === 'NETWORK' ? 'offline' : 'error';
      cloudState.error = e.code === 'NOT_FOUND'
        ? '云端还没有 ' + syncConfig.path + '，先点「上传当前记录」创建。'
        : e.message;
      refreshSyncUi();
      if (manual !== false) showToast(cloudState.error);
      return false;
    }
  }
  async function pushToCloud(opts) {
    opts = opts || {};
    const silent = !!opts.silent;
    const force = !!opts.force;
    if (!syncConfig.token) {
      cloudState.error = '写入 GitHub 需要先填写 Fine-grained PAT（Contents: Read and write）。';
      if (!silent) { openSyncDialog(); cloudState.error = '写入 GitHub 需要先填写 Fine-grained PAT（Contents: Read and write）。'; renderSyncStatus(); }
      showToast('写入 GitHub 需要先在「云端同步」里填 Token');
      return false;
    }
    if (cloudState.busy) { if (!silent) showToast('正在同步中，稍等…'); return false; }
    cloudState.busy = true;
    cloudState.status = 'syncing';
    cloudState.error = '';
    cloudState.info = '';
    refreshSyncUi();
    try {
      let remote = null;
      try {
        remote = await Core.fetchCloudRecords(syncConfig);
      } catch (e) {
        if (e.code !== 'NOT_FOUND') throw e;
      }
      const localHash = hashRecords(records);
      let sha = null;
      if (remote) {
        const remoteHash = hashRecords(remote.records);
        if (remoteHash === localHash) {
          syncConfig.lastSha = remote.sha;
          syncConfig.lastSyncedHash = localHash;
          syncConfig.lastSyncAt = new Date().toISOString();
          cloudState.status = 'synced';
          cloudState.pendingConflict = null;
          cloudState.busy = false;
          persistSync();
          refreshSyncUi();
          if (!silent) showToast('云端与本地已经一致，无需上传');
          return true;
        }
        if (!force && remoteHash !== syncConfig.lastSyncedHash) {
          cloudState.pendingConflict = { remoteRecords: remote.records, remoteSha: remote.sha, remoteHash: remoteHash };
          throw Object.assign(new Error('云端记录已被更新，需要先选择拉取或覆盖'), { code: 'CONFLICT' });
        }
        sha = remote.sha;
      }
      const res = await Core.pushCloudRecords(syncConfig, records, sha, undefined, {
        message: 'chore(records): 更新健身记录 ' + formatDateTime(new Date())
      });
      syncConfig.lastSha = res.sha || sha || null;
      syncConfig.lastSyncedHash = hashRecords(records);
      syncConfig.lastSyncAt = new Date().toISOString();
      cloudState.status = 'synced';
      cloudState.pendingConflict = null;
      cloudState.remoteLoaded = true;
      cloudState.busy = false;
      persistSync();
      renderAll();
      refreshSyncUi();
      if (!silent) showToast('已同步到 GitHub' + (res.commitSha ? ' · ' + res.commitSha.slice(0, 7) : ''));
      return true;
    } catch (e) {
      cloudState.busy = false;
      if (e.code === 'CONFLICT') {
        cloudState.status = 'conflict';
        cloudState.error = '';
        if (!cloudState.pendingConflict) cloudState.pendingConflict = { remoteRecords: null, remoteSha: null, remoteHash: null };
        refreshSyncUi();
        showToast('云端有更新：在弹窗里选「拉取」或「覆盖」');
      } else if (e.code === 'NETWORK') {
        cloudState.status = 'offline';
        cloudState.error = '';
        cloudState.info = '当前无法连接 GitHub，改动已保存在本机。';
        refreshSyncUi();
        if (!silent) showToast('当前离线，记录已保存在本机');
      } else {
        cloudState.status = 'error';
        cloudState.error = e.message || '同步失败';
        refreshSyncUi();
        if (!silent) showToast(cloudState.error);
      }
      return false;
    }
  }
  async function saveSyncSettings() {
    const repoInput = $('#syncRepo').value.trim();
    const parsed = Core.parseOwnerRepo(repoInput);
    if (!parsed) { cloudState.error = '仓库格式应为 owner/repo，例如 zhoujinq/fitness-coach。'; renderSyncStatus(); return; }
    const branch = $('#syncBranch').value.trim();
    const path = $('#syncPath').value.trim().replace(/^\/+/, '');
    if (!branch || !path) { cloudState.error = '分支和 JSON 路径不能为空。'; renderSyncStatus(); return; }
    const old = syncConfig;
    const next = Object.assign({}, syncConfig, {
      owner: parsed.owner, repo: parsed.repo, branch: branch, path: path,
      autoSync: $('#syncAuto').checked
    });
    const tokenInput = $('#syncToken').value.trim();
    if (tokenInput) next.token = tokenInput;
    const changedTarget = next.owner !== old.owner || next.repo !== old.repo || next.branch !== old.branch || next.path !== old.path;
    if (changedTarget) {
      next.lastSha = null; next.lastSyncedHash = null; next.lastSyncAt = null;
      cloudState.pendingConflict = null; cloudState.remoteLoaded = false;
    }
    syncConfig = next;
    $('#syncToken').value = '';
    $('#syncToken').placeholder = syncConfig.token ? '已保存（仅本机），留空表示不修改' : 'github_pat_…（写入才需要）';
    persistSync();
    cloudState.error = '';
    cloudState.info = '';
    cloudState.busy = true;
    cloudState.status = 'syncing';
    refreshSyncUi();
    try {
      const remote = await Core.fetchCloudRecords(syncConfig);
      const localHash = hashRecords(records), remoteHash = hashRecords(remote.records);
      syncConfig.lastSha = remote.sha;
      syncConfig.lastSyncAt = new Date().toISOString();
      if (localHash === remoteHash) {
        syncConfig.lastSyncedHash = localHash;
        cloudState.status = 'synced';
        cloudState.remoteLoaded = true;
        cloudState.info = '连接成功，云端与本地一致。';
      } else {
        // Remote exists and differs: remember which remote version we connected to,
        // so an explicit "上传当前记录" won't be blocked as a conflict on first push.
        syncConfig.lastSyncedHash = remoteHash;
        cloudState.status = syncConfig.token ? 'dirty' : 'local';
        cloudState.remoteLoaded = true;
        cloudState.info = '连接成功。云端已有记录；可选「从云端拉取」或「上传当前记录」。';
      }
      persistSync();
      showToast('已保存设置并连接 GitHub');
    } catch (e) {
      if (e.code === 'NOT_FOUND') {
        syncConfig.lastSha = null;
        syncConfig.lastSyncedHash = null;
        cloudState.status = syncConfig.token ? 'dirty' : 'local';
        cloudState.remoteLoaded = false;
        cloudState.info = '连接成功，但云端还没有 ' + syncConfig.path + '；点「上传当前记录」创建。';
        persistSync();
        showToast('连接成功，云端文件尚未创建');
      } else if (e.code === 'NETWORK') {
        cloudState.status = 'offline';
        cloudState.error = '';
        cloudState.info = '当前无法连接 GitHub，设置已保存在本机。';
        showToast('当前离线，设置已保存在本机');
      } else {
        cloudState.status = 'error';
        cloudState.error = e.message || '连接失败';
        showToast(cloudState.error);
      }
    } finally {
      cloudState.busy = false;
      renderAll();
      if ($('#syncDialog').open) renderSyncStatus();
    }
  }
  function clearToken() {
    syncConfig.token = '';
    syncConfig.lastSyncedHash = cloudState.remoteLoaded ? syncConfig.lastSyncedHash : null;
    persistSync();
    $('#syncToken').value = '';
    $('#syncToken').placeholder = 'github_pat_…（写入才需要）';
    cloudState.error = '';
    cloudState.info = '已清除本机保存的 Token。';
    if (cloudState.status === 'error') cloudState.status = cloudState.remoteLoaded ? 'local' : 'local';
    refreshSyncUi();
    showToast('已清除本机 Token');
  }
  function exportJSON() {
    try {
      const text = JSON.stringify(records, null, 2) + '\n';
      const blob = new Blob([text], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'fitness-records-' + Core.todayStr() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1200);
      showToast('已导出 JSON 备份（不含 Token）');
    } catch (e) {
      showToast('导出失败：' + e.message);
    }
  }
  function handleImportFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        const check = Core.validateRecords(parsed);
        if (!check.ok) throw new Error(check.error);
        records = Core.normalizeRecords(parsed).records;
        if (!records.meta) records.meta = {};
        records.meta.version = Core.APP_VERSION;
        Core.recomputeDemoFlag(records);
        Core.touchRecords(records);
        persistRecords();
        cloudState.error = '';
        cloudState.status = syncConfig.token ? 'dirty' : 'local';
        cloudState.info = '已导入本地 JSON；确认内容后点「上传当前记录」同步云端。';
        cloudState.pendingConflict = null;
        selectedWeek = pickDefaultWeek();
        const p = Core.effectiveProfile(records);
        if (window.BmiTool) window.BmiTool.reset(p.heightCm, p.weightKg);
        renderAll();
        if ($('#syncDialog').open) renderSyncStatus();
        showToast('已导入 JSON 记录');
      } catch (e) {
        cloudState.error = '导入失败：' + e.message;
        cloudState.info = '';
        if ($('#syncDialog').open) renderSyncStatus();
        showToast(cloudState.error);
      }
    };
    reader.onerror = () => { showToast('读取文件失败'); };
    reader.readAsText(file, 'utf-8');
  }
  async function bootCloud() {
    if (cloudState.busy) return;
    cloudState.busy = true;
    cloudState.status = 'syncing';
    cloudState.error = '';
    cloudState.info = '';
    updateSyncPill();
    try {
      let remote;
      try {
        remote = await Core.fetchCloudRecords(syncConfig);
      } catch (e) {
        if (e.code === 'AUTH' && syncConfig.token) {
          remote = await Core.fetchCloudRecords(Object.assign({}, syncConfig, { token: '' }));
          cloudState.error = '本机 Token 无效或权限不足，已回退只读读取公开 JSON。';
        } else {
          throw e;
        }
      }
      const localHash = hashRecords(records), remoteHash = hashRecords(remote.records);
      const localTime = Date.parse((records.meta && records.meta.updatedAt) || '') || 0;
      const remoteTime = Date.parse((remote.records.meta && remote.records.meta.updatedAt) || '') || 0;
      syncConfig.lastSha = remote.sha;
      syncConfig.lastSyncAt = new Date().toISOString();
      if (localHash === remoteHash || remoteTime + 1000 >= localTime) {
        if (localHash !== remoteHash) {
          records = remote.records;
          persistRecords();
          selectedWeek = pickDefaultWeek();
          const p = Core.effectiveProfile(records);
          if (window.BmiTool) window.BmiTool.reset(p.heightCm, p.weightKg);
        }
        syncConfig.lastSyncedHash = remoteHash;
        cloudState.status = 'synced';
        cloudState.remoteLoaded = true;
      } else {
        // local newer than remote: keep local, mark as dirty and auto-push if configured
        syncConfig.lastSyncedHash = remoteHash;
        cloudState.status = syncConfig.token ? 'dirty' : 'local';
        cloudState.remoteLoaded = true;
        cloudState.info = '本机记录比云端新，已保留本机版本。';
      }
      persistSync();
    } catch (e) {
      if (e.code === 'NOT_FOUND') {
        cloudState.status = syncConfig.token ? 'dirty' : 'local';
        cloudState.remoteLoaded = false;
        cloudState.info = '云端还没有 ' + syncConfig.path + '，上传一次即可创建。';
      } else if (e.code === 'NETWORK') {
        cloudState.status = 'offline';
        cloudState.remoteLoaded = false;
      } else {
        cloudState.status = 'error';
        cloudState.remoteLoaded = false;
        cloudState.error = e.message || '读取云端失败';
      }
    } finally {
      cloudState.busy = false;
      renderAll();
      if (syncConfig.token && syncConfig.autoSync && hashRecords(records) !== syncConfig.lastSyncedHash && cloudState.status === 'dirty') {
        scheduleAutoPush(1800);
      }
    }
  }

  /* ------------------------------------------------------------------ *
   * 9. Event bindings / boot
   * ------------------------------------------------------------------ */
  function bindEvents() {
    // tabs & top actions
    $$('.tab').forEach(tab => tab.addEventListener('click', () => setView(tab.dataset.view)));
    const tablist = $('.tabs');
    if (tablist) {
      tablist.addEventListener('keydown', e => {
        const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
        if (!keys.includes(e.key)) return;
        const tabs = $$('.tab', tablist);
        const i = tabs.indexOf(document.activeElement);
        if (i < 0 || !tabs.length) return;
        e.preventDefault();
        let next = i;
        if (e.key === 'ArrowLeft') next = (i - 1 + tabs.length) % tabs.length;
        if (e.key === 'ArrowRight') next = (i + 1) % tabs.length;
        if (e.key === 'Home') next = 0;
        if (e.key === 'End') next = tabs.length - 1;
        tabs[next].focus();
        setView(tabs[next].dataset.view);
      });
    }
    window.addEventListener('hashchange', () => {
      const h = location.hash.replace('#', '');
      if (VIEWS.includes(h) && h !== currentView) setView(h, { updateHash: false });
    });
    $('#newLogTopBtn').addEventListener('click', () => openLogDialog({}));
    $('#openSyncBtn').addEventListener('click', openSyncDialog);
    $('#syncPill').addEventListener('click', openSyncDialog);
    $('#clearDemoBtn').addEventListener('click', clearDemoNow);

    // week switch
    $('#weekSelect').addEventListener('change', e => { selectedWeek = e.target.value; renderAll(); });
    $('#weekPrevBtn').addEventListener('click', () => {
      const opts = Array.from($('#weekSelect').options).map(o => o.value);
      const i = opts.indexOf(selectedWeek);
      if (i >= 0 && i < opts.length - 1) { selectedWeek = opts[i + 1]; renderAll(); }
    });
    $('#weekNextBtn').addEventListener('click', () => {
      const opts = Array.from($('#weekSelect').options).map(o => o.value);
      const i = opts.indexOf(selectedWeek);
      if (i > 0) { selectedWeek = opts[i - 1]; renderAll(); }
    });

    // delegated dynamic content clicks
    document.addEventListener('click', e => {
      const goto = e.target.closest('[data-goto]');
      if (goto) { setView(goto.dataset.goto); return; }
      const logDayBtn = e.target.closest('[data-log-day]');
      if (logDayBtn) { openLogDialog({ dayId: logDayBtn.dataset.logDay, date: logDayBtn.dataset.logDate }); return; }
      const newLog = e.target.closest('[data-new-log]');
      if (newLog) { openLogDialog({}); return; }
      const editLogBtn = e.target.closest('[data-edit-log]');
      if (editLogBtn) { openLogDialog({ logId: editLogBtn.dataset.editLog }); return; }
      const delLogBtn = e.target.closest('[data-del-log]');
      if (delLogBtn) { deleteLog(delLogBtn.dataset.delLog); return; }
      const newMeasure = e.target.closest('[data-new-measure]');
      if (newMeasure) { openMeasureDialog({}); return; }
      const editMeasureBtn = e.target.closest('[data-edit-measure]');
      if (editMeasureBtn) { openMeasureDialog({ id: editMeasureBtn.dataset.editMeasure }); return; }
      const delMeasureBtn = e.target.closest('[data-del-measure]');
      if (delMeasureBtn) { deleteMeasure(delMeasureBtn.dataset.delMeasure); return; }
      const metricBtn = e.target.closest('[data-body-metric]');
      if (metricBtn) { bodyChartMetric = metricBtn.dataset.bodyMetric; renderBody(); return; }
    });

    // generic dialog close / backdrop
    document.addEventListener('click', e => {
      const closeBtn = e.target.closest('[data-close-dialog]');
      if (closeBtn) {
        const dlg = closeBtn.closest('dialog');
        if (dlg) dlg.close();
      }
    });
    $$('dialog.modal').forEach(dlg => {
      dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
    });
    $('#confirmCancelBtn').addEventListener('click', () => settleConfirm(false));
    $('#confirmOkBtn').addEventListener('click', () => settleConfirm(true));
    $('#confirmDialog').addEventListener('cancel', e => { e.preventDefault(); settleConfirm(false); });
    $('#confirmDialog').addEventListener('close', () => settleConfirm(false));

    // log dialog
    $('#logForm').addEventListener('submit', e => { e.preventDefault(); saveLogFromDialog(); });
    $('#logForm').addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') e.preventDefault();
    });
    $('#logDialog').addEventListener('close', () => { editingLogId = null; hideLogError(); });
    $('#logDate').addEventListener('change', updateDraftPreview);
    $('#logNote').addEventListener('input', updateDraftPreview);
    $('#logDay').addEventListener('change', () => {
      if (!logDraft) return;
      syncDraftFromDom();
      const dayId = $('#logDay').value;
      logDraft = { date: $('#logDate').value || Core.todayStr(), dayId: dayId, note: $('#logNote').value, exercises: buildDraftExercisesForDay(dayId, editingLogId) };
      renderLogEditorFromDraft();
      updateAddExerciseOptions();
      updateDraftPreview();
    });
    $('#logExerciseEditor').addEventListener('input', e => {
      if (e.target && e.target.matches && e.target.matches('.set-weight,.set-value')) updateDraftPreview();
    });
    $('#logExerciseEditor').addEventListener('click', e => {
      if (!logDraft) return;
      // syncDraftFromDom rebuilds the draft from visible cards in document order.
      // Use that index so repeated exercises in the same workout remain separate.
      const clickedIndex = $$('#logExerciseEditor .log-ex-card').indexOf(e.target.closest('.log-ex-card'));
      if (e.target.closest('.remove-ex-btn')) {
        syncDraftFromDom();
        if (clickedIndex >= 0) logDraft.exercises.splice(clickedIndex, 1);
        renderLogEditorFromDraft();
        updateAddExerciseOptions();
        updateDraftPreview();
        return;
      }
      if (e.target.closest('.add-set-btn')) {
        const card = e.target.closest('.log-ex-card');
        const exId = card.dataset.ex;
        const ex = Core.getExercise(records, exId);
        syncDraftFromDom();
        const block = logDraft.exercises[clickedIndex];
        if (block && ex) {
          const last = block.sets[block.sets.length - 1];
          block.sets.push(last ? Object.assign({}, last) : (ex.type === 'hold' ? { weight: 0, reps: 0, sec: 45 } : { weight: 0, reps: 8, sec: 0 }));
        }
        renderLogEditorFromDraft();
        updateDraftPreview();
        return;
      }
      if (e.target.closest('.remove-set-btn')) {
        const card = e.target.closest('.log-ex-card');
        const row = e.target.closest('.log-set-row');
        const idx = Number(row.dataset.setIndex);
        syncDraftFromDom();
        const block = logDraft.exercises[clickedIndex];
        if (block) block.sets.splice(idx, 1);
        renderLogEditorFromDraft();
        updateDraftPreview();
        return;
      }
    });
    $('#logAddExerciseBtn').addEventListener('click', () => {
      const sel = $('#logAddExercise');
      const exId = sel.value;
      if (!exId) return;
      const ex = Core.getExercise(records, exId);
      if (!ex) return;
      syncDraftFromDom();
      if (logDraft.exercises.some(b => b.exerciseId === exId)) return;
      const last = findLatestBlockExcluding(exId, editingLogId);
      let sets = [];
      if (last && last.block.sets && last.block.sets.length) {
        sets = last.block.sets.slice(0, 3).map(copiedHistorySet);
      } else if (ex.type === 'hold') {
        sets = [{ weight: 0, reps: 0, sec: 45 }, { weight: 0, reps: 0, sec: 45 }, { weight: 0, reps: 0, sec: 45 }];
      } else {
        sets = [{ weight: 0, reps: 8, sec: 0 }, { weight: 0, reps: 8, sec: 0 }, { weight: 0, reps: 8, sec: 0 }];
      }
      logDraft.exercises.push({ exerciseId: exId, sets: sets });
      renderLogEditorFromDraft();
      updateAddExerciseOptions();
      updateDraftPreview();
    });
    $('#logUseLastBtn').addEventListener('click', () => {
      if (!logDraft) return;
      syncDraftFromDom();
      let changed = 0;
      logDraft.exercises.forEach((block, blockIndex) => {
        const last = findLatestBlockExcluding(block.exerciseId, editingLogId);
        if (last && last.block.sets && last.block.sets.length) {
          const repeated = logDraft.exercises.filter(b => b.exerciseId === block.exerciseId);
          let sourceSets = last.block.sets;
          if (repeated.length > 1) {
            const previousBlocks = last.blocks || [last.block];
            const occurrence = logDraft.exercises.slice(0, blockIndex).filter(b => b.exerciseId === block.exerciseId).length;
            if (occurrence >= previousBlocks.length) return;
            // Extra earlier blocks are folded into the last current block so no previous set is omitted.
            sourceSets = occurrence === repeated.length - 1
              ? previousBlocks.slice(occurrence).flatMap(b => b.sets)
              : previousBlocks[occurrence].sets;
          }
          block.sets = sourceSets.filter(s => s && typeof s === 'object').map((s, i) => {
            const current = (block.sets || [])[i];
            return { ...(current || {}), ...copiedHistorySet(s) };
          });
          changed += 1;
        }
      });
      renderLogEditorFromDraft();
      updateDraftPreview();
      showToast(changed ? '已沿用上次记录的数据' : '这些动作还没有历史记录，先按计划起始重量填');
    });

    // measurement dialog
    $('#measureForm').addEventListener('submit', e => { e.preventDefault(); saveMeasureFromDialog(); });
    $('#measureDialog').addEventListener('close', () => { editingMeasureId = null; showMeasureError(''); });

    // sync dialog
    $('#syncForm').addEventListener('submit', e => { e.preventDefault(); saveSyncSettings(); });
    $('#syncSaveBtn').addEventListener('click', e => { e.preventDefault(); saveSyncSettings(); });
    $('#syncPullBtn').addEventListener('click', e => { e.preventDefault(); pullFromCloud(true); });
    $('#syncPushBtn').addEventListener('click', e => { e.preventDefault(); pushToCloud({ force: false, silent: false }); });
    $('#syncResolvePullBtn').addEventListener('click', () => {
      const c = cloudState.pendingConflict;
      if (c && c.remoteRecords) {
        applyRemoteSnapshot(c.remoteRecords, c.remoteSha);
        cloudState.busy = false;
        refreshSyncUi();
        showToast('已用云端记录覆盖本机');
      } else {
        pullFromCloud(true);
      }
    });
    $('#syncForceBtn').addEventListener('click', () => { pushToCloud({ force: true, silent: false }); });
    $('#syncClearTokenBtn').addEventListener('click', clearToken);
    $('#syncExportBtn').addEventListener('click', exportJSON);
    $('#syncImportBtn').addEventListener('click', () => $('#syncImportFile').click());
    $('#syncImportFile').addEventListener('change', e => {
      const f = e.target.files && e.target.files[0];
      if (f) handleImportFile(f);
      e.target.value = '';
    });
  }

  function init() {
    loadInitialState();
    bindEvents();
    const p = Core.effectiveProfile(records);
    if (window.BmiTool) {
      window.BmiTool.init(p.heightCm, p.weightKg, {
        toast: showToast,
        onWriteWeight: writeWeightFromBMI,
        onSyncArchive: () => {
          const cur = Core.effectiveProfile(records);
          if (window.BmiTool) window.BmiTool.reset(cur.heightCm, cur.weightKg);
          showToast('已按身体档案重置 BMI 工具');
        }
      });
    }
    const hash = location.hash.replace('#', '');
    currentView = VIEWS.includes(hash) ? hash : 'overview';
    applyView();
    renderAll();
    bootCloud();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();