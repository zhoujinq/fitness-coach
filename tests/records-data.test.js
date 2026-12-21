'use strict';
// 回归：仓库内真实数据 data/records.json 必须永远符合 core.js 的结构要求。
// 覆盖 core.js validateRecords 的全部规则，并补充 core.js 读取数据时依赖的深层结构。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../core.js');

const RECORDS_PATH = path.join(__dirname, '..', 'data', 'records.json');
const EXERCISE_TYPES = ['reps', 'hold'];
const PR_MODES = ['e1rm', 'reps', 'hold'];

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isFiniteNum = v => typeof v === 'number' && Number.isFinite(v);
const isNonEmptyStr = v => typeof v === 'string' && v.trim() !== '';

function isValidDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Validate a records object. Returns a list of human-readable problems (empty = valid). */
function collectProblems(obj) {
  const errs = [];
  const bad = (where, msg) => errs.push(where + ': ' + msg);

  // --- core.js validateRecords 的规则（逐条复刻并定位到字段） ---
  if (!isObj(obj)) { errs.push('JSON 根节点不是对象'); return errs; }
  if (!isObj(obj.profile)) bad('profile', '缺少 profile 档案');
  else {
    const h = Number(obj.profile.heightCm), w = Number(obj.profile.weightKg);
    if (!(Number.isFinite(h) && h >= 80 && h <= 260)) bad('profile.heightCm', '不合理（需 80–260）');
    if (!(Number.isFinite(w) && w >= 20 && w <= 400)) bad('profile.weightKg', '不合理（需 20–400）');
  }
  if (!Array.isArray(obj.exercises) || !obj.exercises.length) bad('exercises', '缺少 exercises 动作库');
  if (!Array.isArray(obj.plan) || !obj.plan.length) bad('plan', '缺少 plan 周计划');
  if (!Array.isArray(obj.logs)) bad('logs', '缺少 logs 训练日志');
  if (!Array.isArray(obj.measurements)) bad('measurements', '缺少 measurements 身体数据');
  if (errs.length) return errs;

  // --- schema / meta ---
  if (obj.schema !== C.SCHEMA_VERSION) bad('schema', '应为 ' + C.SCHEMA_VERSION + '，实际 ' + JSON.stringify(obj.schema));
  if (!isObj(obj.meta)) bad('meta', '缺少 meta');
  else {
    if (obj.meta.app !== 'fitness-coach') bad('meta.app', '应为 fitness-coach');
    if (!isNonEmptyStr(obj.meta.version)) bad('meta.version', '应为非空字符串');
    if (!isNonEmptyStr(obj.meta.updatedAt) || Number.isNaN(Date.parse(obj.meta.updatedAt))) bad('meta.updatedAt', '应为合法时间字符串');
    if (typeof obj.meta.demo !== 'boolean') bad('meta.demo', '应为布尔值');
    else if (obj.meta.demo !== C.hasDemoData(obj)) bad('meta.demo', '与实际是否含演示数据不一致');
  }

  // --- profile ---
  const p = obj.profile;
  if (!isFiniteNum(p.heightCm)) bad('profile.heightCm', '应为数字');
  if (!isFiniteNum(p.weightKg)) bad('profile.weightKg', '应为数字');
  if (p.bodyFatPct !== undefined && p.bodyFatPct !== null && !(isFiniteNum(p.bodyFatPct) && p.bodyFatPct > 0 && p.bodyFatPct < 70)) bad('profile.bodyFatPct', '应为 0–70 之间的数字或 null');
  if (p.weeklyGoal !== undefined && !(Number.isInteger(p.weeklyGoal) && p.weeklyGoal >= 0)) bad('profile.weeklyGoal', '应为非负整数');
  if (p.focus !== undefined && !(Array.isArray(p.focus) && p.focus.every(isNonEmptyStr))) bad('profile.focus', '应为字符串数组');

  // --- exercises ---
  const exIds = new Set();
  obj.exercises.forEach((e, i) => {
    const at = 'exercises[' + i + ']';
    if (!isObj(e)) { bad(at, '应为对象'); return; }
    if (!isNonEmptyStr(e.id)) bad(at + '.id', '应为非空字符串');
    else if (exIds.has(e.id)) bad(at + '.id', '重复 id ' + e.id);
    else exIds.add(e.id);
    if (!isNonEmptyStr(e.name)) bad(at + '.name', '应为非空字符串');
    if (!EXERCISE_TYPES.includes(e.type)) bad(at + '.type', '应为 ' + EXERCISE_TYPES.join('/'));
    if (!PR_MODES.includes(e.prMode)) bad(at + '.prMode', '应为 ' + PR_MODES.join('/'));
    if (e.type === 'hold' && e.prMode !== 'hold') bad(at + '.prMode', 'hold 类动作的 prMode 应为 hold');
  });

  // --- plan ---
  const dayIds = new Set();
  obj.plan.forEach((d, i) => {
    const at = 'plan[' + i + ']';
    if (!isObj(d)) { bad(at, '应为对象'); return; }
    if (!isNonEmptyStr(d.id)) bad(at + '.id', '应为非空字符串');
    else if (dayIds.has(d.id)) bad(at + '.id', '重复 id ' + d.id);
    else dayIds.add(d.id);
    if (!(Number.isInteger(d.weekday) && d.weekday >= 0 && d.weekday <= 6)) bad(at + '.weekday', '应为 0–6 的整数');
    if (!Array.isArray(d.items) || !d.items.length) { bad(at + '.items', '应为非空数组'); return; }
    d.items.forEach((it, j) => {
      const ia = at + '.items[' + j + ']';
      if (!isObj(it)) { bad(ia, '应为对象'); return; }
      if (!exIds.has(it.exerciseId)) bad(ia + '.exerciseId', '引用了不存在的动作 ' + JSON.stringify(it.exerciseId));
      if (!(Number.isInteger(it.sets) && it.sets > 0)) bad(ia + '.sets', '应为正整数');
      if (it.repMin !== undefined && it.repMax !== undefined && !(isFiniteNum(it.repMin) && isFiniteNum(it.repMax) && it.repMin <= it.repMax)) bad(ia, 'repMin 应 <= repMax');
    });
  });

  // --- logs ---
  const logIds = new Set();
  obj.logs.forEach((l, i) => {
    const at = 'logs[' + i + ']';
    if (!isObj(l)) { bad(at, '应为对象'); return; }
    if (!isNonEmptyStr(l.id)) bad(at + '.id', '应为非空字符串');
    else if (logIds.has(l.id)) bad(at + '.id', '重复 id ' + l.id);
    else logIds.add(l.id);
    if (!isValidDateStr(l.date)) bad(at + '.date', '应为合法 YYYY-MM-DD，实际 ' + JSON.stringify(l.date));
    if (l.dayId !== undefined && l.dayId !== null && l.dayId !== '' && !dayIds.has(l.dayId)) bad(at + '.dayId', '引用了不存在的计划日 ' + JSON.stringify(l.dayId));
    if (l.demo !== undefined && typeof l.demo !== 'boolean') bad(at + '.demo', '应为布尔值');
    if (!Array.isArray(l.exercises)) { bad(at + '.exercises', '应为数组'); return; }
    l.exercises.forEach((b, j) => {
      const ba = at + '.exercises[' + j + ']';
      if (!isObj(b)) { bad(ba, '应为对象'); return; }
      if (!exIds.has(b.exerciseId)) bad(ba + '.exerciseId', '引用了不存在的动作 ' + JSON.stringify(b.exerciseId));
      if (!Array.isArray(b.sets) || !b.sets.length) { bad(ba + '.sets', '应为非空数组'); return; }
      b.sets.forEach((s, k) => {
        const sa = ba + '.sets[' + k + ']';
        if (!isObj(s)) { bad(sa, '应为对象'); return; }
        for (const f of ['weight', 'reps', 'sec']) {
          if (s[f] !== undefined && !(isFiniteNum(s[f]) && s[f] >= 0)) bad(sa + '.' + f, '应为非负数字');
        }
        if (!(Number(s.reps) > 0 || Number(s.sec) > 0)) bad(sa, 'reps 与 sec 至少一个大于 0');
      });
    });
  });

  // --- measurements ---
  const mIds = new Set();
  obj.measurements.forEach((m, i) => {
    const at = 'measurements[' + i + ']';
    if (!isObj(m)) { bad(at, '应为对象'); return; }
    if (!isNonEmptyStr(m.id)) bad(at + '.id', '应为非空字符串');
    else if (mIds.has(m.id)) bad(at + '.id', '重复 id ' + m.id);
    else mIds.add(m.id);
    if (!isValidDateStr(m.date)) bad(at + '.date', '应为合法 YYYY-MM-DD，实际 ' + JSON.stringify(m.date));
    if (m.demo !== undefined && typeof m.demo !== 'boolean') bad(at + '.demo', '应为布尔值');
    if (m.weightKg !== undefined && m.weightKg !== null && !(isFiniteNum(m.weightKg) && m.weightKg >= 20 && m.weightKg <= 400)) bad(at + '.weightKg', '应为 20–400 的数字或 null');
    for (const f of ['bodyFatPct', 'chest', 'shoulder', 'arm', 'waist', 'thigh', 'calf']) {
      if (m[f] !== undefined && m[f] !== null && !(isFiniteNum(m[f]) && m[f] > 0)) bad(at + '.' + f, '应为正数或 null');
    }
  });

  // --- settings ---
  if (obj.settings !== undefined && !isObj(obj.settings)) bad('settings', '应为对象');
  return errs;
}

function readRepoRecords() {
  const text = fs.readFileSync(RECORDS_PATH, 'utf8');
  return { text, data: JSON.parse(text) };
}

test('repo data/records.json exists and is valid JSON', () => {
  assert.ok(fs.existsSync(RECORDS_PATH), 'data/records.json missing');
  assert.doesNotThrow(() => readRepoRecords(), 'data/records.json is not valid JSON');
});

test('repo data/records.json passes core.js validateRecords', () => {
  const { data } = readRepoRecords();
  const check = C.validateRecords(data);
  assert.equal(check.ok, true, 'validateRecords failed: ' + check.error);
});

test('repo data/records.json satisfies the full structure contract', () => {
  const { data } = readRepoRecords();
  const problems = collectProblems(data);
  assert.deepEqual(problems, [], 'data/records.json 结构问题：\n' + problems.join('\n'));
});

test('repo data/records.json is real data, not demo seed', () => {
  const { data } = readRepoRecords();
  assert.equal(C.hasDemoData(data), false, '仓库真实数据里不应残留演示记录');
});

test('repo data/records.json can be consumed by core.js analysis without NaN', () => {
  const { data } = readRepoRecords();
  const pr = C.analyzePRs(data);
  const weeks = C.weeklySummaries(data, pr);
  assert.ok(!/NaN|undefined/.test(JSON.stringify(weeks)), 'weekly summaries contain NaN/undefined');
  const bmi = C.calcBMI(data.profile.heightCm, C.effectiveProfile(data).weightKg);
  assert.ok(Number.isFinite(bmi) && bmi > 0, 'BMI not finite');
});

test('structure checker rejects bad samples (self-check of the gate)', () => {
  const { data } = readRepoRecords();
  const clone = () => JSON.parse(JSON.stringify(data));
  const mutants = {
    'root not object': [],
    'missing profile': (() => { const r = clone(); delete r.profile; return r; })(),
    'height out of range': (() => { const r = clone(); r.profile.heightCm = 72; return r; })(),
    'weight out of range': (() => { const r = clone(); r.profile.weightKg = 5; return r; })(),
    'empty exercises': (() => { const r = clone(); r.exercises = []; return r; })(),
    'missing plan': (() => { const r = clone(); delete r.plan; return r; })(),
    'logs not array': (() => { const r = clone(); r.logs = {}; return r; })(),
    'missing measurements': (() => { const r = clone(); delete r.measurements; return r; })(),
    'schema bump': (() => { const r = clone(); r.schema = 2; return r; })(),
    'duplicate exercise id': (() => { const r = clone(); r.exercises[1].id = r.exercises[0].id; return r; })(),
    'dangling plan exercise': (() => { const r = clone(); r.plan[0].items[0].exerciseId = 'ghost'; return r; })(),
    'dangling log exercise': (() => { const r = clone(); if (r.logs.length) r.logs[0].exercises[0].exerciseId = 'ghost'; else r.logs.push({ id: 'x', date: '2026-12-20', exercises: [{ exerciseId: 'ghost', sets: [{ weight: 0, reps: 1 }] }] }); return r; })(),
    'bad log date': (() => { const r = clone(); if (r.logs.length) r.logs[0].date = '2026-02-30'; else r.logs.push({ id: 'x', date: '2026-02-30', exercises: [] }); return r; })(),
    'negative weight': (() => { const r = clone(); if (r.logs.length && r.logs[0].exercises.length) r.logs[0].exercises[0].sets[0].weight = -1; else r.logs.push({ id: 'x', date: '2026-12-20', exercises: [{ exerciseId: r.exercises[0].id, sets: [{ weight: -1, reps: 1 }] }] }); return r; })(),
    'demo flag mismatch': (() => { const r = clone(); r.measurements.push({ id: 'demo-x', date: '2026-12-01', demo: true, weightKg: 57 }); r.meta.demo = false; return r; })()
  };
  for (const [name, sample] of Object.entries(mutants)) {
    assert.ok(collectProblems(sample).length > 0, 'checker failed to catch mutant: ' + name);
  }
});

module.exports = { collectProblems };
