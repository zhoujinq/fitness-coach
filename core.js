/* Fitness Coach v0.1.4 — pure logic, seed data and GitHub Contents API helpers.
   Works as a browser global (window.FitnessCore) and as a CommonJS module for Node tests. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FitnessCore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const APP_VERSION = '0.1.4';
  const SCHEMA_VERSION = 1;
  const STORAGE_KEYS = {
    records: 'fitness-coach-records-v1',
    sync: 'fitness-coach-sync-v1'
  };
  const DEFAULT_CLOUD = {
    owner: 'zhoujinq',
    repo: 'fitness-coach',
    branch: 'main',
    path: 'data/records.json'
  };
  const DEFAULT_OWNER_REPO = 'zhoujinq/fitness-coach';

  /* ------------------------------------------------------------------ *
   * 1. 动作库（5 个主练动作 + 3 个补强/可选动作）
   * ------------------------------------------------------------------ */
  const EXERCISES = [
    {
      id: 'squat', name: '深蹲', muscle: '大腿 / 臀', group: 'leg',
      type: 'reps', prMode: 'e1rm', equipment: '哑铃或自重', primary: true,
      tip: '髋部向后坐，膝盖对齐脚尖；双手持哑铃时，负重填两只合计。'
    },
    {
      id: 'horse_stance', name: '四匹马静态深蹲', muscle: '大腿', group: 'leg',
      type: 'hold', prMode: 'hold', equipment: '自重', primary: true,
      tip: '保留你的原动作名；膝髋稳定，记录单组保持秒数。'
    },
    {
      id: 'curl', name: '哑铃弯举', muscle: '二头', group: 'biceps',
      type: 'reps', prMode: 'e1rm', equipment: '哑铃', primary: true,
      tip: '大臂贴近身体，不借力摆动；双手各持一只哑铃时，负重填两只合计。'
    },
    {
      id: 'lateral_raise', name: '侧平举', muscle: '肩', group: 'shoulder',
      type: 'reps', prMode: 'e1rm', equipment: '哑铃', primary: true,
      tip: '小重量慢速，抬到与肩同高即可；负重填两只合计。'
    },
    {
      id: 'gripper', name: '捏握力器', muscle: '前臂 / 握力', group: 'grip',
      type: 'reps', prMode: 'reps', equipment: '握力器', primary: true,
      tip: '每手分别完成或轮换，记录每手次数；负重填 0，不参与 kg 容量。'
    },
    {
      id: 'pushup', name: '俯卧撑', muscle: '胸 / 三头', group: 'chest',
      type: 'reps', prMode: 'reps', equipment: '自重', primary: false,
      tip: '补胸与三头；身体成直线，做不动可跪姿或上斜。'
    },
    {
      id: 'bench_dip', name: '凳上臂屈伸', muscle: '三头', group: 'triceps',
      type: 'reps', prMode: 'reps', equipment: '椅面 / 床沿', primary: false,
      tip: '补三头；肘部向后、不耸肩，肩不适换窄距俯卧撑。'
    },
    {
      id: 'situp', name: '仰卧起坐', muscle: '核心', group: 'core',
      type: 'reps', prMode: 'reps', equipment: '自重', primary: false, optional: true,
      tip: '偶尔做；不要用猛甩代偿。'
    }
  ];

  /* ------------------------------------------------------------------ *
   * 2. 周训练计划：周一 / 周三 / 周六，三练覆盖全身
   * ------------------------------------------------------------------ */
  const PLAN_TEMPLATE = [
    {
      id: 'dayA', day: '周一', weekday: 1, title: '全身 A · 推力 + 腿',
      focus: '胸 / 肩 / 二头 / 大腿 / 握力', duration: '约 40 分钟',
      items: [
        { exerciseId: 'squat', sets: 4, repMin: 8, repMax: 12, restSec: 90, loadHint: '自重或哑铃 12–16 kg（总重）', note: '腿部主项，慢而稳' },
        { exerciseId: 'pushup', sets: 3, repMin: 8, repMax: 12, restSec: 75, loadHint: '自重；做不动改跪姿', note: '补胸与三头' },
        { exerciseId: 'lateral_raise', sets: 3, repMin: 12, repMax: 15, restSec: 60, loadHint: '哑铃 2×2–4 kg（总 4–8 kg）', note: '肩部宽度' },
        { exerciseId: 'curl', sets: 3, repMin: 10, repMax: 12, restSec: 60, loadHint: '哑铃 2×4–6 kg（总 8–12 kg）', note: '二头主项' },
        { exerciseId: 'gripper', sets: 3, repMin: 12, repMax: 15, restSec: 45, loadHint: '每手 12–15 次', note: '握力主项' },
        { exerciseId: 'situp', sets: 2, repMin: 12, repMax: 15, restSec: 45, loadHint: '自重', note: '可选，状态好再练', optional: true }
      ]
    },
    {
      id: 'dayB', day: '周三', weekday: 3, title: '腿 + 手臂 + 握力',
      focus: '大腿 / 二头 / 三头 / 肩 / 握力', duration: '约 35 分钟',
      items: [
        { exerciseId: 'horse_stance', sets: 3, targetSec: 45, targetSecMax: 60, restSec: 75, loadHint: '自重保持 45–60 秒', note: '腿部等长耐力，记秒数' },
        { exerciseId: 'squat', sets: 3, repMin: 10, repMax: 12, restSec: 90, loadHint: '比周一轻 2–4 kg', note: '轻重量技术与泵感' },
        { exerciseId: 'curl', sets: 3, repMin: 10, repMax: 12, restSec: 60, loadHint: '同周一', note: '二头第二练' },
        { exerciseId: 'bench_dip', sets: 3, repMin: 8, repMax: 12, restSec: 60, loadHint: '自重；屈膝降低难度', note: '补三头' },
        { exerciseId: 'lateral_raise', sets: 3, repMin: 12, repMax: 15, restSec: 60, loadHint: '同周一', note: '肩部第二练' },
        { exerciseId: 'gripper', sets: 3, repMin: 15, repMax: 18, restSec: 45, loadHint: '每手 15–18 次', note: '握力耐力' }
      ]
    },
    {
      id: 'dayC', day: '周六', weekday: 6, title: '全身 C · 胸肩 + 腿',
      focus: '胸 / 腿 / 肩 / 二头 / 握力', duration: '约 40 分钟',
      items: [
        { exerciseId: 'squat', sets: 4, repMin: 8, repMax: 12, restSec: 90, loadHint: '同周一或 +2 kg', note: '腿主项' },
        { exerciseId: 'pushup', sets: 3, repMin: 10, repMax: 15, restSec: 75, loadHint: '自重；可垫高脚加难度', note: '胸第二练' },
        { exerciseId: 'horse_stance', sets: 2, targetSec: 50, targetSecMax: 60, restSec: 60, loadHint: '自重保持 50–60 秒', note: '腿部静态收尾' },
        { exerciseId: 'lateral_raise', sets: 3, repMin: 12, repMax: 15, restSec: 60, loadHint: '同周一', note: '肩第三练' },
        { exerciseId: 'curl', sets: 3, repMin: 10, repMax: 12, restSec: 60, loadHint: '同周一', note: '二头第三练' },
        { exerciseId: 'gripper', sets: 3, repMin: 12, repMax: 15, restSec: 45, loadHint: '每手 12–15 次', note: '握力' }
      ]
    }
  ];

  /* ------------------------------------------------------------------ *
   * 3. 初始记录（演示日志统一标记 demo:true，可一键清空）
   * ------------------------------------------------------------------ */
  function set(weight, reps, sec) {
    return { weight: weight || 0, reps: reps || 0, sec: sec || 0 };
  }
  function setsReps(weight, repsList) {
    return repsList.map(r => set(weight, r, 0));
  }
  function setsHold(secList) {
    return secList.map(s => set(0, 0, s));
  }

  function buildSeedRecords() {
    const logs = [
      {
        id: 'demo-2026-12-07', date: '2026-12-07', dayId: 'dayA', title: '全身 A · 推力 + 腿', demo: true, note: '演示记录：找动作感觉',
        exercises: [
          { exerciseId: 'squat', sets: setsReps(12, [10, 10, 9, 8]) },
          { exerciseId: 'pushup', sets: setsReps(0, [8, 8, 7]) },
          { exerciseId: 'lateral_raise', sets: setsReps(4, [12, 12, 11]) },
          { exerciseId: 'curl', sets: setsReps(8, [10, 10, 9]) },
          { exerciseId: 'gripper', sets: setsReps(0, [12, 12, 11]) },
          { exerciseId: 'situp', sets: setsReps(0, [12, 12]) }
        ]
      },
      {
        id: 'demo-2026-12-09', date: '2026-12-09', dayId: 'dayB', title: '腿 + 手臂 + 握力', demo: true, note: '演示记录：第一次加入静态深蹲',
        exercises: [
          { exerciseId: 'horse_stance', sets: setsHold([40, 40, 38]) },
          { exerciseId: 'squat', sets: setsReps(10, [10, 10, 10]) },
          { exerciseId: 'curl', sets: setsReps(8, [10, 10, 10]) },
          { exerciseId: 'bench_dip', sets: setsReps(0, [8, 8, 7]) },
          { exerciseId: 'lateral_raise', sets: setsReps(4, [12, 12, 12]) },
          { exerciseId: 'gripper', sets: setsReps(0, [15, 15, 14]) }
        ]
      },
      {
        id: 'demo-2026-12-12', date: '2026-12-12', dayId: 'dayC', title: '全身 C · 胸肩 + 腿', demo: true, note: '演示记录：多项刷新',
        exercises: [
          { exerciseId: 'squat', sets: setsReps(12, [11, 10, 10, 9]) },
          { exerciseId: 'pushup', sets: setsReps(0, [10, 9, 9]) },
          { exerciseId: 'horse_stance', sets: setsHold([45, 42]) },
          { exerciseId: 'lateral_raise', sets: setsReps(4, [13, 12, 12]) },
          { exerciseId: 'curl', sets: setsReps(8, [11, 10, 10]) },
          { exerciseId: 'gripper', sets: setsReps(0, [14, 13, 12]) }
        ]
      },
      {
        id: 'demo-2026-12-14', date: '2026-12-14', dayId: 'dayA', title: '全身 A · 推力 + 腿', demo: true, note: '演示记录：深蹲加到 14 kg',
        exercises: [
          { exerciseId: 'squat', sets: setsReps(14, [9, 9, 8, 8]) },
          { exerciseId: 'pushup', sets: setsReps(0, [11, 10, 9]) },
          { exerciseId: 'lateral_raise', sets: setsReps(4, [14, 13, 12]) },
          { exerciseId: 'curl', sets: setsReps(10, [8, 8, 7]) },
          { exerciseId: 'gripper', sets: setsReps(0, [15, 14, 13]) },
          { exerciseId: 'situp', sets: setsReps(0, [15, 14]) }
        ]
      },
      {
        id: 'demo-2026-12-16', date: '2026-12-16', dayId: 'dayB', title: '腿 + 手臂 + 握力', demo: true, note: '演示记录：马步破 50 秒',
        exercises: [
          { exerciseId: 'horse_stance', sets: setsHold([50, 48, 45]) },
          { exerciseId: 'squat', sets: setsReps(12, [12, 11, 10]) },
          { exerciseId: 'curl', sets: setsReps(10, [9, 8, 8]) },
          { exerciseId: 'bench_dip', sets: setsReps(0, [10, 9, 8]) },
          { exerciseId: 'lateral_raise', sets: setsReps(4, [13, 13, 12]) },
          { exerciseId: 'gripper', sets: setsReps(0, [16, 15, 14]) }
        ]
      },
      {
        id: 'demo-2026-12-19', date: '2026-12-19', dayId: 'dayC', title: '全身 C · 胸肩 + 腿', demo: true, note: '演示记录：本周收尾，继续渐进',
        exercises: [
          { exerciseId: 'squat', sets: setsReps(14, [10, 10, 9, 8]) },
          { exerciseId: 'pushup', sets: setsReps(0, [12, 11, 10]) },
          { exerciseId: 'horse_stance', sets: setsHold([55, 50]) },
          { exerciseId: 'lateral_raise', sets: setsReps(5, [12, 11, 10]) },
          { exerciseId: 'curl', sets: setsReps(10, [10, 9, 8]) },
          { exerciseId: 'gripper', sets: setsReps(0, [17, 16, 15]) }
        ]
      }
    ];

    const measurements = [
      {
        id: 'demo-m-2026-10-20', date: '2026-10-20', demo: true,
        weightKg: 56.2, bodyFatPct: 15.8,
        chest: 86, shoulder: 112, arm: 28.5, waist: 72, thigh: 50, calf: 34.5,
        note: '演示月度记录'
      },
      {
        id: 'demo-m-2026-11-20', date: '2026-11-20', demo: true,
        weightKg: 56.6, bodyFatPct: 15.4,
        chest: 87, shoulder: 112.5, arm: 29, waist: 72.5, thigh: 50.5, calf: 34.8,
        note: '演示月度记录'
      },
      {
        id: 'm-2026-12-20-baseline', date: '2026-12-20', demo: false,
        weightKg: 57, bodyFatPct: 15,
        chest: null, shoulder: null, arm: null, waist: null, thigh: null, calf: null,
        note: '初始档案：172 cm / 57 kg / 体脂约 15%，围度待补测'
      }
    ];

    return {
      schema: SCHEMA_VERSION,
      meta: {
        app: 'fitness-coach',
        version: APP_VERSION,
        updatedAt: '2026-12-20T09:00:00+08:00',
        demo: true,
        note: '包含演示训练日志与演示围度记录，可在页面一键清空后开始正式记录。'
      },
      profile: {
        name: 'Gavin',
        sex: 'male',
        age: 22,
        heightCm: 172,
        weightKg: 57,
        bodyFatPct: 15,
        goal: '增肌增力：上半身优先，兼顾腿与握力',
        level: '新手',
        weeklyGoal: 3,
        focus: ['胸', '肩', '二头', '三头', '大腿', '握力'],
        note: '身高按 172 cm 建档（原输入 72 cm 视为笔误，可修改）；体脂约 15%，肌肉量偏少，目标稳步增重并提升上肢与握力。'
      },
      exercises: JSON.parse(JSON.stringify(EXERCISES)),
      plan: JSON.parse(JSON.stringify(PLAN_TEMPLATE)),
      logs: logs,
      measurements: measurements,
      settings: { units: 'metric' }
    };
  }

  /* ------------------------------------------------------------------ *
   * 4. 日期与格式化工具
   * ------------------------------------------------------------------ */
  const pad2 = n => String(n).padStart(2, '0');
  const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function toDateStr(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
  }
  function todayStr(now) {
    return toDateStr(now || new Date());
  }
  function parseDate(dateStr) {
    const parts = String(dateStr || '').split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) return new Date(NaN);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }
  /** True only for real calendar dates written as YYYY-MM-DD (rejects 2026-13-45, 2026-02-30). */
  function isValidDateStr(dateStr) {
    if (typeof dateStr !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
    const parts = dateStr.split('-').map(Number);
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    return dt.getFullYear() === parts[0] && dt.getMonth() === parts[1] - 1 && dt.getDate() === parts[2];
  }
  function addDaysStr(dateStr, days) {
    const dt = parseDate(dateStr);
    dt.setDate(dt.getDate() + days);
    return toDateStr(dt);
  }
  function weekdayOf(dateStr) {
    return parseDate(dateStr).getDay();
  }
  function weekdayName(dateStr) {
    return WEEKDAY_NAMES[weekdayOf(dateStr)];
  }
  function startOfWeek(dateStr) {
    const dow = weekdayOf(dateStr);
    const diff = dow === 0 ? -6 : 1 - dow; // Monday as first day
    return addDaysStr(dateStr, diff);
  }
  function weekRangeLabel(mondayStr) {
    const end = addDaysStr(mondayStr, 6);
    return mondayStr.slice(5).replace('-', '/') + '–' + end.slice(5).replace('-', '/');
  }
  function formatDateShort(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '—';
    return dateStr.slice(5).replace('-', '/') + ' ' + weekdayName(dateStr);
  }
  function formatDateFull(dateStr) {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return '—';
    return dateStr + ' ' + weekdayName(dateStr);
  }
  function enumerateWeeks(records, refDateStr) {
    const ref = refDateStr || todayStr();
    const current = startOfWeek(ref);
    const weeks = new Set();
    for (let i = -5; i <= 1; i++) weeks.add(addDaysStr(current, i * 7));
    ((records && records.logs) || []).forEach(l => {
      if (l && isValidDateStr(l.date)) weeks.add(startOfWeek(l.date));
    });
    return Array.from(weeks).sort().reverse();
  }

  /* ------------------------------------------------------------------ *
   * 5. 数值与训练容量 / PR 计算
   * ------------------------------------------------------------------ */
  const num = v => {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  };
  /** Workout values must be numbers or numeric strings, never booleans, arrays or objects. */
  const isNumericInput = v => typeof v === 'number' || typeof v === 'string';
  const setNumber = v => isNumericInput(v) ? num(v) : 0;
  /** Finite and >= 0 stays; negative, NaN, Infinity and non-numeric text become 0. */
  const nonNeg = v => {
    if (!isNumericInput(v)) return 0;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  function roundTo(v, digits) {
    const f = Math.pow(10, digits);
    return Math.round((Number(v) + Number.EPSILON) * f) / f;
  }
  const round1 = v => roundTo(v, 1);
  const round2 = v => roundTo(v, 2);
  const fmt1 = v => round1(v).toFixed(1);
  const fmt2 = v => round2(v).toFixed(2);
  const fmtInt = v => String(Math.round(num(v)));
  function fmtNum(v) {
    return fmt2(num(v)).replace(/\.?0+$/, '');
  }

  function getExercise(records, exerciseId) {
    const fromRecords = records && Array.isArray(records.exercises)
      ? records.exercises.find(e => e.id === exerciseId) : null;
    if (fromRecords) return fromRecords;
    return EXERCISES.find(e => e.id === exerciseId) || null;
  }

  function epley1RM(weightKg, reps) {
    const w = setNumber(weightKg), r = setNumber(reps);
    if (w <= 0 || r <= 0) return 0;
    return w * (1 + r / 30);
  }

  /** A single set's training volume in kg (weight × reps; holds and bodyweight = 0). */
  function setVolume(exercise, item) {
    if (!exercise || exercise.type === 'hold' || !item || typeof item !== 'object') return 0;
    const vol = nonNeg(item.weight) * nonNeg(item.reps);
    return Number.isFinite(vol) ? vol : 0;
  }

  /** PR metric for a set, based on the exercise's fixed prMode. */
  function setMetric(exercise, item) {
    if (!exercise) return { value: 0, unit: '', kind: 'none', label: '—' };
    const it = item && typeof item === 'object' ? item : {};
    if (exercise.prMode === 'hold') {
      return { value: nonNeg(it.sec), unit: '秒', kind: 'hold', label: '单组时长' };
    }
    if (exercise.prMode === 'reps') {
      return { value: nonNeg(it.reps), unit: '次', kind: 'reps', label: '单组次数' };
    }
    const raw = epley1RM(nonNeg(it.weight), nonNeg(it.reps));
    const value = Number.isFinite(raw) ? round1(raw) : 0;
    return { value: value, unit: 'kg', kind: 'e1rm', label: '估算 1RM' };
  }

  /** Format a PR metric value for display. */
  function fmtMetric(exercise, metric) {
    if (!metric || !(metric.value > 0)) return '—';
    const kind = metric.kind || metric.metricKind;
    if (kind === 'e1rm') return fmt1(metric.value) + ' kg';
    if (kind === 'hold') return fmtInt(metric.value) + ' 秒';
    return fmtInt(metric.value) + ' 次';
  }

  function _sortedLogs(records) {
    return (records && Array.isArray(records.logs) ? records.logs : [])
      .filter(log => log && typeof log === 'object')
      .map((log, idx) => ({ log: log, idx: idx }))
      .sort((a, b) => {
        const da = a.log.date || '';
        const db = b.log.date || '';
        if (da !== db) return da < db ? -1 : 1;
        return a.idx - b.idx;
      })
      .map(x => x.log);
  }

  /**
   * Walk all logs chronologically and flag PR baselines / breakthroughs.
   * Flags are keyed by `${log.id}|${exerciseId}|${setIndex}`.
   */
  /** PR 标记键。同一训练日同一动作分成多块时，第 2 块起带块序号，避免互相覆盖；第 1 块沿用旧格式。 */
  function prFlagKey(logId, exerciseId, blockIndex, setIndex) {
    return blockIndex > 0
      ? logId + '|' + exerciseId + '|b' + blockIndex + '|' + setIndex
      : logId + '|' + exerciseId + '|' + setIndex;
  }

  /** 每周目标次数：正整数或正整数字符串有效，其余（非数字、小数、布尔、负数、0、缺失）回到默认 3。 */
  function weeklyGoalOf(records) {
    const raw = records && records.profile ? records.profile.weeklyGoal : undefined;
    if (typeof raw !== 'number' && typeof raw !== 'string') return 3;
    if (typeof raw === 'string' && !/^\s*\d+\s*$/.test(raw)) return 3;
    const n = Number(raw);
    return Number.isInteger(n) && n > 0 ? n : 3;
  }

  function analyzePRs(records) {
    const flags = Object.create(null);
    const bests = Object.create(null);
    const breakthroughs = [];
    const sessionsByExercise = Object.create(null);
    const logs = _sortedLogs(records);

    logs.forEach(log => {
      (Array.isArray(log.exercises) ? log.exercises : []).forEach((block, blockIndex) => {
        if (!block || typeof block !== 'object') return;
        const exercise = getExercise(records, block.exerciseId);
        if (!exercise) return;
        const sessionValues = [];
        (Array.isArray(block.sets) ? block.sets : []).forEach((item, setIndex) => {
          if (!item || typeof item !== 'object') return;
          const metric = setMetric(exercise, item);
          if (!(metric.value > 0)) return;
          sessionValues.push(metric.value);
          const key = prFlagKey(log.id, block.exerciseId, blockIndex, setIndex);
          const prevBest = bests[exercise.id];
          if (!prevBest) {
            flags[key] = {
              kind: 'baseline', isPR: true, isBreakthrough: false,
              value: metric.value, unit: metric.unit, metricKind: metric.kind,
              prev: null, delta: 0
            };
            bests[exercise.id] = {
              exerciseId: exercise.id, value: metric.value, unit: metric.unit,
              kind: metric.kind, metricKind: metric.kind, label: metric.label,
              date: log.date, logId: log.id, setIndex: setIndex,
              weight: nonNeg(item.weight), reps: nonNeg(item.reps), sec: nonNeg(item.sec),
              baselineDate: log.date, breakthroughs: 0, lastBreakthroughDate: null
            };
          } else if (metric.value > prevBest.value + 1e-9) {
            const delta = roundTo(metric.value - prevBest.value, metric.kind === 'e1rm' ? 1 : 0);
            flags[key] = {
              kind: 'breakthrough', isPR: true, isBreakthrough: true,
              value: metric.value, unit: metric.unit, metricKind: metric.kind,
              prev: prevBest.value, delta: delta
            };
            prevBest.value = metric.value;
            prevBest.date = log.date;
            prevBest.logId = log.id;
            prevBest.setIndex = setIndex;
            prevBest.weight = nonNeg(item.weight);
            prevBest.reps = nonNeg(item.reps);
            prevBest.sec = nonNeg(item.sec);
            prevBest.breakthroughs += 1;
            prevBest.lastBreakthroughDate = log.date;
            breakthroughs.push({
              key: key, logId: log.id, exerciseId: exercise.id, exerciseName: exercise.name,
              date: log.date, setIndex: setIndex, value: metric.value,
              prev: flags[key].prev, delta: delta, unit: metric.unit, metricKind: metric.kind,
              weight: nonNeg(item.weight), reps: nonNeg(item.reps), sec: nonNeg(item.sec)
            });
          } else {
            flags[key] = {
              kind: 'normal', isPR: false, isBreakthrough: false,
              value: metric.value, unit: metric.unit, metricKind: metric.kind,
              prev: prevBest.value, delta: 0
            };
          }
        });
        if (sessionValues.length) {
          if (!sessionsByExercise[exercise.id]) sessionsByExercise[exercise.id] = [];
          sessionsByExercise[exercise.id].push({
            date: log.date, logId: log.id, value: Math.max.apply(null, sessionValues)
          });
        }
      });
    });

    breakthroughs.sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return (b.logId || '').localeCompare(a.logId || '');
    });

    return {
      flags: flags,
      bests: bests,
      breakthroughs: breakthroughs,
      sessionsByExercise: sessionsByExercise,
      totalBreakthroughs: breakthroughs.length
    };
  }

  function summarizeWeek(records, weekStart, prAnalysis) {
    const pr = prAnalysis || analyzePRs(records);
    const logs = _sortedLogs(records).filter(l => isValidDateStr(l.date) && startOfWeek(l.date) === weekStart);
    const totals = {
      weekStart: weekStart,
      weekEnd: addDaysStr(weekStart, 6),
      sessions: logs.length,
      volume: 0, sets: 0, reps: 0, holdSec: 0, breakthroughs: 0,
      byExercise: Object.create(null), logs: logs, logIds: logs.map(l => l.id)
    };
    logs.forEach(log => {
      (Array.isArray(log.exercises) ? log.exercises : []).forEach((block, blockIndex) => {
        if (!block || typeof block !== 'object') return;
        const ex = getExercise(records, block.exerciseId);
        if (!ex) return;
        if (!totals.byExercise[ex.id]) {
          totals.byExercise[ex.id] = { exerciseId: ex.id, sets: 0, volume: 0, reps: 0, holdSec: 0 };
        }
        const bucket = totals.byExercise[ex.id];
        (Array.isArray(block.sets) ? block.sets : []).forEach((item, setIndex) => {
          if (!item || typeof item !== 'object') return;
          const vol = setVolume(ex, item);
          totals.sets += 1;
          totals.volume += vol;
          bucket.sets += 1;
          bucket.volume += vol;
          if (ex.type === 'hold') {
            totals.holdSec += nonNeg(item.sec);
            bucket.holdSec += nonNeg(item.sec);
          } else {
            totals.reps += nonNeg(item.reps);
            bucket.reps += nonNeg(item.reps);
          }
          const flag = pr.flags[prFlagKey(log.id, ex.id, blockIndex, setIndex)];
          if (flag && flag.isBreakthrough) totals.breakthroughs += 1;
        });
      });
    });
    totals.volume = round1(totals.volume);
    Object.keys(totals.byExercise).forEach(id => {
      totals.byExercise[id].volume = round1(totals.byExercise[id].volume);
    });
    return totals;
  }

  function weeklySummaries(records, prAnalysis) {
    const pr = prAnalysis || analyzePRs(records);
    const byWeek = Object.create(null);
    const weeks = new Set();
    ((records && records.logs) || []).forEach(l => {
      if (l && typeof l === 'object' && isValidDateStr(l.date)) weeks.add(startOfWeek(l.date));
    });
    Array.from(weeks).sort().forEach(w => { byWeek[w] = summarizeWeek(records, w, pr); });
    return { byWeek: byWeek, weeks: Array.from(weeks).sort() };
  }

  /* ------------------------------------------------------------------ *
   * 6. 身体数据与 BMI
   * ------------------------------------------------------------------ */
  function sortedMeasurements(records) {
    return (records && Array.isArray(records.measurements) ? records.measurements : [])
      .filter(m => m && typeof m === 'object').slice().sort((a, b) => {
      if (a.date === b.date) return 0; // Same day: keep the order in which entries were recorded.
      return a.date < b.date ? -1 : 1;
    });
  }

  function latestMeasurement(records) {
    const list = sortedMeasurements(records);
    return list.length ? list[list.length - 1] : null;
  }

  /** Profile overlaid with the latest non-empty body measurements. */
  function effectiveProfile(records) {
    const p = (records && records.profile) || {};
    const measurements = sortedMeasurements(records);
    const latestValue = field => {
      for (let i = measurements.length - 1; i >= 0; i--) {
        const value = num(measurements[i][field]);
        if (value > 0) return value;
      }
      return num(p[field]);
    };
    const weightKg = latestValue('weightKg');
    const bodyFatPct = latestValue('bodyFatPct');
    const heightCm = num(p.heightCm);
    return Object.assign({}, p, {
      heightCm: heightCm,
      weightKg: weightKg,
      bodyFatPct: bodyFatPct,
      bmi: round2(calcBMI(heightCm, weightKg))
    });
  }

  function calcBMI(heightCm, weightKg) {
    const h = num(heightCm) / 100;
    const w = num(weightKg);
    if (!(h > 0) || !(w > 0)) return 0;
    const bmi = w / (h * h);
    return Number.isFinite(bmi) ? bmi : 0;
  }

  const BMI_CATS = {
    under: {
      key: 'under', label: '偏瘦', sub: '低于健康区间',
      advice: '体重低于正常下限；增肌期优先把热量和蛋白质吃够，配合力量训练稳步增重。'
    },
    normal: {
      key: 'normal', label: '正常', sub: '健康区间',
      advice: '处于健康区间；如果肌肉量偏少，可以在保持体脂不飙升的前提下慢慢增肌。'
    },
    over: {
      key: 'over', label: '超重', sub: '高于健康区间',
      advice: '体重高于正常上限；建议控制精制碳水与油脂，增加日常活动，同时保留力量训练。'
    },
    obese: {
      key: 'obese', label: '肥胖', sub: '建议重点关注',
      advice: '建议在医生或营养师指导下制定饮食与运动计划，循序渐进减重。'
    }
  };

  /** Round to displayed 2 decimals first, so 23.996 shows 24.00 and classifies as 超重. */
  function bmiCategory(bmi) {
    const v = round2(num(bmi));
    if (v < 18.5) return BMI_CATS.under;
    if (v < 24) return BMI_CATS.normal;
    if (v < 28) return BMI_CATS.over;
    return BMI_CATS.obese;
  }

  function healthyWeightRange(heightCm) {
    const h = num(heightCm) / 100;
    const low = 18.5 * h * h;
    const high = 23.9 * h * h;
    return { low: round1(low), high: round1(high), lowRaw: low, highRaw: high };
  }

  function gainTargetRange(heightCm, lowBmi, highBmi) {
    const h = num(heightCm) / 100;
    const lo = (lowBmi || 20.5) * h * h;
    const hi = (highBmi || 21.5) * h * h;
    return { low: round1(lo), high: round1(hi) };
  }

  function bodyMetricDelta(records, field) {
    const list = sortedMeasurements(records).filter(m => num(m[field]) > 0);
    if (!list.length) return null;
    const latest = list[list.length - 1];
    const prev = list.length > 1 ? list[list.length - 2] : null;
    const first = list[0];
    return {
      latest: num(latest[field]), date: latest.date,
      prev: prev ? num(prev[field]) : null,
      deltaPrev: prev ? round1(num(latest[field]) - num(prev[field])) : null,
      first: num(first[field]),
      deltaFirst: round1(num(latest[field]) - num(first[field]))
    };
  }

  /* ------------------------------------------------------------------ *
   * 7. 渐进超负荷建议与教练简报
   * ------------------------------------------------------------------ */
  function findLatestExerciseBlock(records, exerciseId) {
    const logs = _sortedLogs(records);
    for (let i = logs.length - 1; i >= 0; i--) {
      const log = logs[i];
      const blocks = (Array.isArray(log.exercises) ? log.exercises : [])
        .filter(b => b && typeof b === 'object' && b.exerciseId === exerciseId && Array.isArray(b.sets) && b.sets.length);
      if (blocks.length === 1) return { log: log, block: blocks[0], blocks: blocks };
      if (blocks.length > 1) return { log: log, block: { exerciseId: exerciseId, sets: blocks.flatMap(b => b.sets) }, blocks: blocks };
    }
    return null;
  }

  function topSet(exercise, block) {
    const scored = (block && Array.isArray(block.sets) ? block.sets : []).map((item, index) => ({
      item: item, index: index, metric: setMetric(exercise, item)
    })).filter(x => x.metric.value > 0);
    if (!scored.length) return null;
    scored.sort((a, b) => {
      const wa = setNumber(a.item.weight), wb = setNumber(b.item.weight);
      if (wa !== wb) return wb - wa;
      return b.metric.value - a.metric.value;
    });
    return scored[0];
  }

  function planItemFor(records, dayId, exerciseId) {
    const plan = (records && records.plan) || [];
    const day = plan.find(d => d.id === dayId);
    if (!day) return null;
    return (day.items || []).find(it => it.exerciseId === exerciseId) || null;
  }

  /** Double-progression suggestion using the latest log for that exercise. */
  function suggestNext(records, exerciseId, planItem) {
    const exercise = getExercise(records, exerciseId);
    if (!exercise) return { text: '—', lastText: '—', hasHistory: false };
    let found = null;
    // Combine all blocks of this exercise in the most recent session that recorded it.
    const logs = _sortedLogs(records);
    for (let i = logs.length - 1; i >= 0; i--) {
      const blocks = (Array.isArray(logs[i].exercises) ? logs[i].exercises : [])
        .filter(b => b && typeof b === 'object' && b.exerciseId === exerciseId && Array.isArray(b.sets) && b.sets.length);
      if (!blocks.length) continue;
      found = { log: logs[i], block: blocks.length === 1 ? blocks[0] : { exerciseId: exerciseId, sets: blocks.flatMap(b => b.sets) } };
      break;
    }
    if (!found) {
      const hint = planItem && planItem.loadHint ? planItem.loadHint : '按计划起始重量';
      return { text: '首次：' + hint, lastText: '暂无记录', hasHistory: false };
    }
    const log = found.log;
    const block = found.block;
    const top = topSet(exercise, block);
    if (!top) return { text: '按计划起始重量', lastText: '暂无有效记录', hasHistory: false };
    const item = top.item;
    const dateLabel = log.date.slice(5).replace('-', '/');

    if (exercise.prMode === 'hold') {
      const sec = num(item.sec);
      const target = planItem && planItem.targetSec ? planItem.targetSec : 45;
      const targetMax = planItem && planItem.targetSecMax ? planItem.targetSecMax : 60;
      const lastText = '上次 ' + fmt1(sec) + ' 秒 (' + dateLabel + ')';
      if (sec >= targetMax) return { text: '下次冲 ' + fmtInt(sec + 5) + ' 秒 × ' + ((planItem && planItem.sets) || 3) + ' 组', lastText: lastText, hasHistory: true };
      return { text: '保持 ' + fmtInt(target) + '–' + fmtInt(targetMax) + ' 秒 × ' + ((planItem && planItem.sets) || 3) + ' 组', lastText: lastText, hasHistory: true };
    }

    if (exercise.prMode === 'reps') {
      const reps = num(top.metric.value);
      const repMax = (planItem && planItem.repMax) || 12;
      const repMin = (planItem && planItem.repMin) || 8;
      const lastText = '上次 ' + fmtInt(reps) + ' 次 (' + dateLabel + ')';
      if (reps >= repMax) return { text: '自重冲 ' + fmtInt(reps + 2) + ' 次，或加 1 组', lastText: lastText, hasHistory: true };
      const nextReps = Math.min(repMax, reps + 1);
      return { text: '自重目标 ' + fmtInt(Math.max(repMin, nextReps)) + ' 次 × ' + ((planItem && planItem.sets) || 3) + ' 组', lastText: lastText, hasHistory: true };
    }

    // e1rm weighted exercises: double progression
    const weight = setNumber(item.weight), reps = setNumber(item.reps);
    const repMax = (planItem && planItem.repMax) || 12;
    const repMin = (planItem && planItem.repMin) || 8;
    const stepKg = 2;
    const lastText = '上次 ' + fmtNum(weight) + ' kg × ' + fmtInt(reps) + ' (' + dateLabel + ')';
    if (reps >= repMax) {
      return {
        text: '下次 ' + fmtNum(weight + stepKg) + ' kg × ' + fmtInt(repMin) + '–' + fmtInt(repMax) + '（+ ' + stepKg + ' kg）',
        lastText: lastText, hasHistory: true, nextWeight: weight + stepKg, nextReps: repMin
      };
    }
    return {
      text: '保持 ' + fmtNum(weight) + ' kg，次数推到 ' + fmtInt(Math.min(repMax, reps + 1)) + '–' + fmtInt(repMax) + ' 次',
      lastText: lastText, hasHistory: true, nextWeight: weight, nextReps: Math.min(repMax, reps + 1)
    };
  }

  function nextPlanDay(records, weekStart) {
    const plan = (records && records.plan) || [];
    if (!plan.length) return null;
    const weekLogs = (records && Array.isArray(records.logs) ? records.logs : []).filter(l => l && typeof l === 'object' && isValidDateStr(l.date) && startOfWeek(l.date) === weekStart);
    const doneDayIds = new Set(weekLogs.map(l => l.dayId));
    const pending = plan.find(d => !doneDayIds.has(d.id));
    if (pending) return { day: pending, isNextWeek: false, doneCount: doneDayIds.size };
    return { day: plan[0], isNextWeek: true, doneCount: doneDayIds.size };
  }

  function _pctChange(curr, prev) {
    if (!(prev > 0)) return null;
    return round1(((curr - prev) / prev) * 100);
  }

  function buildCoachInsights(records, weekStart, prAnalysis) {
    const pr = prAnalysis || analyzePRs(records);
    const summaries = weeklySummaries(records, pr);
    const summary = summarizeWeek(records, weekStart, pr);
    const profile = effectiveProfile(records);
    const goal = weeklyGoalOf(records);
    const prevWeekStart = addDaysStr(weekStart, -7);
    const prevSummary = summaries.byWeek[prevWeekStart] || null;
    const insights = [];

    // 1) Weekly completion + next session
    const nextInfo = nextPlanDay(records, weekStart);
    if (summary.sessions >= goal) {
      insights.push({
        tone: 'good', tag: '本周节奏',
        title: '本周 ' + summary.sessions + '/' + goal + ' 次已完成',
        text: '训练频率达标。下周继续把三次排进日历（' + ((records.plan || []).map(d => d.day).join(' / ')) + '），别连续两周断档。'
      });
    } else {
      const day = nextInfo ? nextInfo.day : null;
      const remain = Math.max(0, goal - summary.sessions);
      insights.push({
        tone: 'warn', tag: '本周节奏',
        title: '本周已完成 ' + summary.sessions + '/' + goal + ' 次',
        text: day
          ? '还差 ' + remain + ' 次。下一个训练日：' + day.day + '「' + day.title + '」，先去把第一组做完。'
          : '还差 ' + remain + ' 次，选最近空闲的一天补上。'
      });
    }

    // 2) Next-session progression from latest records
    if (nextInfo && nextInfo.day) {
      const day = nextInfo.day;
      const weighted = (day.items || []).filter(it => {
        const ex = getExercise(records, it.exerciseId);
        return ex && (ex.prMode === 'e1rm' || ex.id === 'horse_stance') && !it.optional;
      }).slice(0, 2);
      const parts = weighted.map(it => {
        const ex = getExercise(records, it.exerciseId);
        const sg = suggestNext(records, it.exerciseId, it);
        return ex.name + ' ' + sg.text.replace(/^下次\s*/, '').replace(/^保持\s*/, '保持 ');
      });
      insights.push({
        tone: 'tip', tag: '下次怎么练',
        title: day.day + ' · ' + day.title,
        text: parts.length
          ? parts.join('；') + '。到顶次数再加重量，动作变形就先不加。'
          : '按计划完成每组，组间休息 60–90 秒；能多做 1 次就记下来。'
      });
    }

    // 3) PR breakthroughs this week
    const weekBreak = pr.breakthroughs.filter(b => startOfWeek(b.date) === weekStart);
    if (weekBreak.length) {
      const top = weekBreak.slice(0, 2).map(b =>
        b.exerciseName + ' ' + fmtMetric(getExercise(records, b.exerciseId), { value: b.value, kind: b.metricKind, unit: b.unit })
      ).join('、');
      insights.push({
        tone: 'pr', tag: 'PR 突破',
        title: '本周 ' + weekBreak.length + ' 次刷新个人最佳',
        text: top + ' 有进步。下周只在动作标准的前提下加一点量，不要一次冲太猛。'
      });
    } else {
      insights.push({
        tone: 'tip', tag: 'PR 突破',
        title: '本周还没有新 PR',
        text: '把每个动作的最后一组做到接近力竭，并如实记下重量与次数；下次同重量多 1 次就是突破。'
      });
    }

    // 4) Volume trend
    if (prevSummary) {
      const pct = _pctChange(summary.volume, prevSummary.volume);
      const dir = summary.volume >= prevSummary.volume ? '增加' : '减少';
      insights.push({
        tone: pct !== null && pct < -20 ? 'warn' : 'tip', tag: '周容量',
        title: '本周容量 ' + fmtInt(summary.volume) + ' kg',
        text: '较上周' + dir + (pct === null ? '' : ' ' + Math.abs(pct) + '%') +
          '，共 ' + summary.sets + ' 组。周容量不是越高越好，动作质量和恢复优先。'
      });
    } else {
      insights.push({
        tone: 'tip', tag: '周容量',
        title: '本周容量 ' + fmtInt(summary.volume) + ' kg',
        text: '共 ' + summary.sets + ' 组 · ' + summary.reps + ' 次 · 静态保持 ' + fmtInt(summary.holdSec) + ' 秒。容量 = 负重 × 次数，自重动作只计次数。'
      });
    }

    // 5) Body weight / nutrition
    const mList = sortedMeasurements(records).filter(m => num(m.weightKg) > 0);
    const proteinLow = Math.round(profile.weightKg * 1.6);
    const proteinHigh = Math.round(profile.weightKg * 2.2);
    if (mList.length >= 2) {
      const first = mList[0], last = mList[mList.length - 1];
      const delta = round1(num(last.weightKg) - num(first.weightKg));
      if (delta <= 0.2) {
        insights.push({
          tone: 'warn', tag: '体重趋势',
          title: '体重 ' + fmt1(profile.weightKg) + ' kg，近 ' + mList.length + ' 次变化 ' + (delta >= 0 ? '+' : '') + fmt1(delta) + ' kg',
          text: '太瘦的人增肌需要热量盈余：每天多吃约 200–300 kcal，蛋白约 ' + proteinLow + '–' + proteinHigh + ' g，每月目标 +0.5–1.0 kg。'
        });
      } else {
        insights.push({
          tone: 'good', tag: '体重趋势',
          title: '体重 ' + fmt1(profile.weightKg) + ' kg，累计 +' + fmt1(delta) + ' kg',
          text: '增重方向正确。每月 +0.5–1.0 kg 比较稳；蛋白保持 ' + proteinLow + '–' + proteinHigh + ' g/天，睡眠 7–8 小时。'
        });
      }
    } else {
      insights.push({
        tone: 'tip', tag: '饮食底座',
        title: '当前 BMI ' + fmt2(profile.bmi) + ' · ' + bmiCategory(profile.bmi).label + '偏低边缘',
        text: '每天蛋白约 ' + proteinLow + '–' + proteinHigh + ' g（1.6–2.2 g/kg），热量盈余 200–300 kcal，每月称重 2–4 次。'
      });
    }

    // 6) Muscle coverage check (chest/triceps supplements)
    const doneIds = Object.keys(summary.byExercise);
    const chestDone = doneIds.includes('pushup');
    const triDone = doneIds.includes('bench_dip') || chestDone;
    if (summary.sessions > 0 && (!chestDone || !triDone)) {
      const missing = [];
      if (!chestDone) missing.push('胸（俯卧撑）');
      if (!triDone) missing.push('三头（凳上臂屈伸）');
      insights.push({
        tone: 'warn', tag: '上肢补强',
        title: '本周还缺：' + missing.join('、'),
        text: '你列出的 5 个动作没有直接练胸和三头。每个上肢日加 3 组俯卧撑或凳上臂屈伸，胸肩手臂会更均衡。'
      });
    }

    return insights;
  }

  /* ------------------------------------------------------------------ *
   * 8. 演示数据、校验与更新辅助
   * ------------------------------------------------------------------ */
  function hasDemoData(records) {
    if (!records) return false;
    return ((records.logs || []).some(l => l && l.demo)) ||
      ((records.measurements || []).some(m => m && m.demo));
  }

  function recomputeDemoFlag(records) {
    if (!records) return records;
    const demo = hasDemoData(records);
    if (records.meta) records.meta.demo = demo;
    return records;
  }

  /** Return a new records object without demo logs / demo measurements. Profile and plan stay. */
  function clearDemoData(records) {
    const copy = JSON.parse(JSON.stringify(records));
    copy.logs = (copy.logs || []).filter(l => !l.demo);
    copy.measurements = (copy.measurements || []).filter(m => !m.demo);
    copy.meta = copy.meta || {};
    copy.meta.demo = false;
    copy.meta.note = '演示数据已清空，开始正式记录。';
    return copy;
  }

  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

  /* Upper bounds for one stored set / body field. Values above these are treated as corrupt. */
  const SET_LIMITS = { weight: 1000, reps: 10000, sec: 86400 };
  const BODY_LIMITS = {
    weightKg: [20, 400], bodyFatPct: [2, 70],
    chest: [10, 250], shoulder: [10, 250], arm: [10, 250],
    waist: [10, 250], thigh: [10, 250], calf: [10, 250]
  };

  function cleanSetNumber(v, max) {
    if (v === null || v === undefined || v === '') return 0;
    if (!isNumericInput(v)) return 0;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return n > max ? max : n;
  }

  /**
   * Repair a structurally valid records object that came from localStorage, an imported
   * file or GitHub: drop null / non-object entries, force nested lists to arrays, turn
   * negative, non-numeric or absurd set values into safe numbers, blank impossible dates.
   * Returns a new object and leaves the input untouched. Call validateRecords first.
   */

  /** Give repeated ids a stable suffix so PR flags, edit and delete address one record. */
  function uniquifyIds(list, bump) {
    const seen = new Set();
    list.forEach(item => {
      let id = String(item.id);
      if (seen.has(id)) {
        let n = 2;
        let next = id + '-dup-' + n;
        while (seen.has(next)) { n += 1; next = id + '-dup-' + n; }
        item.id = next;
        bump();
      }
      seen.add(String(item.id));
    });
  }

  function normalizeRecords(input) {
    const copy = JSON.parse(JSON.stringify(input));
    let repaired = 0;
    const bump = () => { repaired += 1; };

    const exercises = copy.exercises.filter(e => {
      if (isObj(e) && typeof e.id === 'string' && e.id) return true;
      bump(); return false;
    });
    copy.exercises = exercises.length ? exercises : JSON.parse(JSON.stringify(EXERCISES));

    const plan = [];
    copy.plan.forEach(day => {
      if (!isObj(day)) { bump(); return; }
      if (!Array.isArray(day.items)) { if (day.items !== undefined) bump(); day.items = []; }
      const items = day.items.filter(it => {
        if (isObj(it)) return true;
        bump(); return false;
      });
      day.items = items;
      plan.push(day);
    });
    copy.plan = plan.length ? plan : JSON.parse(JSON.stringify(PLAN_TEMPLATE));

    const logs = [];
    copy.logs.forEach((log, i) => {
      if (!isObj(log)) { bump(); return; }
      if (log.id === undefined || log.id === null || log.id === '') { log.id = 'log-repaired-' + (i + 1); bump(); }
      else log.id = String(log.id);
      if (log.date !== undefined && log.date !== '' && !isValidDateStr(log.date)) { log.date = ''; bump(); }
      if (log.date === undefined) log.date = '';
      if (!Array.isArray(log.exercises)) { if (log.exercises !== undefined && log.exercises !== null) bump(); log.exercises = []; }
      const blocks = [];
      log.exercises.forEach(block => {
        if (!isObj(block)) { bump(); return; }
        if (!Array.isArray(block.sets)) { if (block.sets !== undefined && block.sets !== null) bump(); block.sets = []; }
        const sets = [];
        block.sets.forEach(item => {
          if (!isObj(item)) { bump(); return; }
          ['weight', 'reps', 'sec'].forEach(k => {
            if (item[k] === undefined || item[k] === null || item[k] === '') return;
            const cleaned = cleanSetNumber(item[k], SET_LIMITS[k]);
            if (cleaned !== item[k]) { item[k] = cleaned; bump(); }
          });
          sets.push(item);
        });
        block.sets = sets;
        blocks.push(block);
      });
      log.exercises = blocks;
      logs.push(log);
    });
    uniquifyIds(logs, bump);
    copy.logs = logs;

    const measurements = [];
    copy.measurements.forEach((m, i) => {
      if (!isObj(m)) { bump(); return; }
      if (m.id === undefined || m.id === null || m.id === '') { m.id = 'm-repaired-' + (i + 1); bump(); }
      else m.id = String(m.id);
      if (m.date === undefined || m.date === null) { m.date = ''; bump(); }
      else if (m.date !== '' && !isValidDateStr(m.date)) { m.date = ''; bump(); }
      Object.keys(BODY_LIMITS).forEach(k => {
        const v = m[k];
        if (v === undefined || v === null || v === '') return;
        const n = Number(v);
        const [lo, hi] = BODY_LIMITS[k];
        if (!Number.isFinite(n) || n < lo || n > hi) { m[k] = null; bump(); }
        else if (typeof v !== 'number') { m[k] = n; }
      });
      measurements.push(m);
    });
    uniquifyIds(measurements, bump);
    copy.measurements = measurements;

    if (copy.meta !== undefined && !isObj(copy.meta)) { copy.meta = {}; bump(); }
    return { records: copy, repaired: repaired };
  }

  /** Normalize stored sync settings; anything that is not a plain object falls back to defaults. */
  function normalizeSyncConfig(input) {
    if (!isObj(input)) return null;
    const out = {};
    ['owner', 'repo', 'branch', 'path', 'token', 'lastSha', 'lastSyncedHash', 'lastSyncAt'].forEach(k => {
      if (input[k] === undefined || input[k] === null) return;
      if (typeof input[k] === 'string') out[k] = input[k];
    });
    if (typeof input.autoSync === 'boolean') out.autoSync = input.autoSync;
    return out;
  }

  function validateRecords(obj) {
    if (!obj || typeof obj !== 'object') return { ok: false, error: 'JSON 根节点不是对象' };
    const p = obj.profile;
    if (!p || typeof p !== 'object') return { ok: false, error: '缺少 profile 档案' };
    if (!(num(p.heightCm) >= 80 && num(p.heightCm) <= 260)) return { ok: false, error: 'profile.heightCm 不合理' };
    if (!(num(p.weightKg) >= 20 && num(p.weightKg) <= 400)) return { ok: false, error: 'profile.weightKg 不合理' };
    if (!Array.isArray(obj.exercises) || !obj.exercises.length) return { ok: false, error: '缺少 exercises 动作库' };
    if (!Array.isArray(obj.plan) || !obj.plan.length) return { ok: false, error: '缺少 plan 周计划' };
    if (!Array.isArray(obj.logs)) return { ok: false, error: '缺少 logs 训练日志' };
    if (!Array.isArray(obj.measurements)) return { ok: false, error: '缺少 measurements 身体数据' };
    return { ok: true, error: '' };
  }

  function touchRecords(records, now) {
    if (!records) return records;
    records.meta = records.meta || {};
    records.meta.updatedAt = (now instanceof Date ? now : new Date()).toISOString();
    return records;
  }

  function makeId(prefix, now) {
    const rand = Math.random().toString(36).slice(2, 7);
    return prefix + '-' + Date.now() + '-' + rand;
  }

  function parseOwnerRepo(text) {
    const cleaned = String(text || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/^\/+|\/+$/g, '');
    const parts = cleaned.split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    return { owner: parts[0], repo: parts[1] };
  }

  function normalizeCloudConfig(input) {
    const cfg = input || {};
    return {
      owner: String(cfg.owner || DEFAULT_CLOUD.owner).trim(),
      repo: String(cfg.repo || DEFAULT_CLOUD.repo).trim(),
      branch: String(cfg.branch || DEFAULT_CLOUD.branch).trim(),
      path: String(cfg.path || DEFAULT_CLOUD.path).trim().replace(/^\/+/, '')
    };
  }

  function buildContentsUrl(config) {
    const cfg = normalizeCloudConfig(config);
    const path = cfg.path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
    return 'https://api.github.com/repos/' + encodeURIComponent(cfg.owner) + '/' + encodeURIComponent(cfg.repo) + '/contents/' + path;
  }

  function utf8ToBase64(str) {
    if (typeof Buffer !== 'undefined') return Buffer.from(String(str), 'utf8').toString('base64');
    const bytes = new TextEncoder().encode(String(str));
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToUtf8(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    if (typeof Buffer !== 'undefined') return Buffer.from(clean, 'base64').toString('utf8');
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function _cloudHeaders(token, extra) {
    const headers = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (token) headers['Authorization'] = 'Bearer ' + token;
    return Object.assign(headers, extra || {});
  }

  function cloudError(code, message, extra) {
    const err = new Error(message);
    err.code = code;
    if (extra) Object.keys(extra).forEach(k => { err[k] = extra[k]; });
    return err;
  }

  /** GET the JSON file from GitHub Contents API. Public repos work without a token. */
  async function fetchCloudRecords(config, fetchImpl, options) {
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) throw cloudError('FETCH', '当前环境没有 fetch');
    const cfg = normalizeCloudConfig(config);
    const token = config && config.token ? config.token : '';
    const opts = options || {};
    const url = buildContentsUrl(cfg) + '?ref=' + encodeURIComponent(cfg.branch) + (opts.cacheBust === false ? '' : '&t=' + Date.now());
    let res;
    try {
      res = await doFetch(url, { method: 'GET', headers: _cloudHeaders(token), cache: 'no-store' });
    } catch (e) {
      throw cloudError('NETWORK', '无法连接 GitHub：' + (e && e.message ? e.message : '网络错误'));
    }
    if (res.status === 404) {
      throw cloudError('NOT_FOUND', '云端还没有这个 JSON 文件（' + cfg.path + '）', { status: 404 });
    }
    if (res.status === 401 || res.status === 403) {
      throw cloudError('AUTH', 'GitHub 读取被拒绝：请检查 Token 权限或仓库是否公开', { status: res.status });
    }
    if (!res.ok) {
      throw cloudError('HTTP', 'GitHub 读取失败（HTTP ' + res.status + '）', { status: res.status });
    }
    let data;
    try { data = await res.json(); } catch (e) { throw cloudError('PARSE', 'GitHub 返回内容不是合法 JSON'); }
    if (!data || !data.content || (data.encoding && data.encoding !== 'base64')) {
      throw cloudError('PARSE', 'GitHub 返回的文件格式不支持');
    }
    let text;
    try { text = base64ToUtf8(data.content); } catch (e) { throw cloudError('PARSE', '文件内容 Base64 解码失败'); }
    let records;
    try { records = JSON.parse(text); } catch (e) { throw cloudError('PARSE', 'records.json 不是合法 JSON'); }
    const check = validateRecords(records);
    if (!check.ok) throw cloudError('PARSE', 'records.json 结构不完整：' + check.error);
    records = normalizeRecords(records).records;
    return {
      records: records,
      sha: data.sha,
      size: data.size,
      htmlUrl: data.html_url || '',
      contentHash: text
    };
  }

  /** PUT the JSON file to GitHub Contents API. Requires a token with Contents write. */
  async function pushCloudRecords(config, records, sha, fetchImpl, options) {
    const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) throw cloudError('FETCH', '当前环境没有 fetch');
    const cfg = normalizeCloudConfig(config);
    const token = config && config.token ? config.token : '';
    if (!token) throw cloudError('AUTH', '写入 GitHub 需要先填写 Fine-grained PAT（Contents: Read and write）');
    const opts = options || {};
    const body = {
      message: opts.message || ('chore(records): 更新健身记录 ' + todayStr()),
      content: utf8ToBase64(JSON.stringify(records, null, 2) + '\n'),
      branch: cfg.branch
    };
    if (sha) body.sha = sha;
    let res;
    try {
      res = await doFetch(buildContentsUrl(cfg), {
        method: 'PUT',
        headers: _cloudHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(body)
      });
    } catch (e) {
      throw cloudError('NETWORK', '无法连接 GitHub：' + (e && e.message ? e.message : '网络错误'));
    }
    if (res.status === 409) {
      throw cloudError('CONFLICT', '云端 JSON 已被其他设备更新（sha 不一致）', { status: 409 });
    }
    if (res.status === 401 || res.status === 403) {
      throw cloudError('AUTH', 'GitHub 写入被拒绝：请检查 Token 是否有 Contents: Read and write 权限', { status: res.status });
    }
    if (res.status === 404) {
      throw cloudError('NOT_FOUND', 'GitHub 仓库或分支不存在，请检查仓库名 / 分支', { status: 404 });
    }
    if (!res.ok) {
      let detail = '';
      try { const j = await res.json(); detail = j && j.message ? '：' + j.message : ''; } catch (e) { /* noop */ }
      throw cloudError('HTTP', 'GitHub 写入失败（HTTP ' + res.status + '）' + detail, { status: res.status });
    }
    const data = await res.json();
    return {
      sha: data && data.content ? data.content.sha : '',
      commitSha: data && data.commit ? data.commit.sha : '',
      htmlUrl: data && data.content ? data.content.html_url : ''
    };
  }

  return {
    APP_VERSION: APP_VERSION,
    SCHEMA_VERSION: SCHEMA_VERSION,
    STORAGE_KEYS: STORAGE_KEYS,
    DEFAULT_CLOUD: DEFAULT_CLOUD,
    DEFAULT_OWNER_REPO: DEFAULT_OWNER_REPO,
    EXERCISES: EXERCISES,
    PLAN_TEMPLATE: PLAN_TEMPLATE,
    WEEKDAY_NAMES: WEEKDAY_NAMES,
    BMI_CATS: BMI_CATS,
    buildSeedRecords: buildSeedRecords,
    toDateStr: toDateStr,
    todayStr: todayStr,
    parseDate: parseDate,
    addDaysStr: addDaysStr,
    weekdayOf: weekdayOf,
    weekdayName: weekdayName,
    startOfWeek: startOfWeek,
    weekRangeLabel: weekRangeLabel,
    formatDateShort: formatDateShort,
    formatDateFull: formatDateFull,
    enumerateWeeks: enumerateWeeks,
    num: num,
    roundTo: roundTo,
    round1: round1,
    round2: round2,
    fmt1: fmt1,
    fmt2: fmt2,
    fmtInt: fmtInt,
    fmtNum: fmtNum,
    getExercise: getExercise,
    epley1RM: epley1RM,
    setVolume: setVolume,
    setMetric: setMetric,
    fmtMetric: fmtMetric,
    analyzePRs: analyzePRs,
    prFlagKey: prFlagKey,
    weeklyGoalOf: weeklyGoalOf,
    summarizeWeek: summarizeWeek,
    weeklySummaries: weeklySummaries,
    sortedMeasurements: sortedMeasurements,
    latestMeasurement: latestMeasurement,
    effectiveProfile: effectiveProfile,
    calcBMI: calcBMI,
    bmiCategory: bmiCategory,
    healthyWeightRange: healthyWeightRange,
    gainTargetRange: gainTargetRange,
    bodyMetricDelta: bodyMetricDelta,
    findLatestExerciseBlock: findLatestExerciseBlock,
    topSet: topSet,
    planItemFor: planItemFor,
    suggestNext: suggestNext,
    nextPlanDay: nextPlanDay,
    buildCoachInsights: buildCoachInsights,
    hasDemoData: hasDemoData,
    recomputeDemoFlag: recomputeDemoFlag,
    clearDemoData: clearDemoData,
    validateRecords: validateRecords,
    normalizeRecords: normalizeRecords,
    normalizeSyncConfig: normalizeSyncConfig,
    isValidDateStr: isValidDateStr,
    nonNeg: nonNeg,
    setNumber: setNumber,
    touchRecords: touchRecords,
    makeId: makeId,
    parseOwnerRepo: parseOwnerRepo,
    normalizeCloudConfig: normalizeCloudConfig,
    buildContentsUrl: buildContentsUrl,
    utf8ToBase64: utf8ToBase64,
    base64ToUtf8: base64ToUtf8,
    fetchCloudRecords: fetchCloudRecords,
    pushCloudRecords: pushCloudRecords
  };
});