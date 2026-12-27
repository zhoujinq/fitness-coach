'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../core.js');

const repoData = require('../data/records.json');
const clone = o => JSON.parse(JSON.stringify(o));

function seedEmpty() {
  const r = C.buildSeedRecords();
  r.logs = [];
  r.measurements = [];
  return r;
}

test('exercise ids that match Object.prototype keys do not break PR analysis', () => {
  for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf']) {
    const r = seedEmpty();
    r.exercises.push({ id: id, name: '自定义动作', muscle: '其他', type: 'reps', prMode: 'reps' });
    r.logs.push({ id: 'c1', date: '2026-12-21', dayId: 'dayA', exercises: [{ exerciseId: id, sets: [{ weight: 0, reps: 10, sec: 0 }] }] });
    r.logs.push({ id: 'c2', date: '2026-12-23', dayId: 'dayB', exercises: [{ exerciseId: id, sets: [{ weight: 0, reps: 12, sec: 0 }] }] });
    const pr = C.analyzePRs(r);
    assert.ok(Object.prototype.hasOwnProperty.call(pr.bests, id), id + ' best stored as own property');
    assert.equal(pr.bests[id].value, 12);
    assert.equal(pr.bests[id].breakthroughs, 1);
    assert.equal(pr.sessionsByExercise[id].length, 2);
    const week = C.summarizeWeek(r, '2026-12-21', pr);
    assert.equal(week.byExercise[id].reps, 22);
    assert.equal(Object.getPrototypeOf({}), Object.prototype, 'Object.prototype untouched');
  }
});

test('normalizeRecords blanks a missing measurement date instead of leaving undefined', () => {
  const r = clone(repoData);
  delete r.measurements[0].date;
  r.measurements.push({ id: 'm-null-date', date: null, weightKg: 58 });
  const out = C.normalizeRecords(r).records;
  assert.equal(out.measurements[0].date, '');
  assert.equal(out.measurements[out.measurements.length - 1].date, '');
  assert.equal(C.formatDateFull(out.measurements[0].date), '—');
});

test('body chart labels tolerate measurements without a date string', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  assert.ok(!/pts\[i\]\.date\.slice/.test(app), 'chart x labels must not call slice on a possibly missing date');
});

test('duplicate log ids are made unique so PR flags and edits stay per record', () => {
  const r = C.buildSeedRecords();
  const before = C.analyzePRs(r);
  r.logs[1].id = r.logs[0].id;
  const out = C.normalizeRecords(r).records;
  const ids = out.logs.map(l => l.id);
  assert.equal(new Set(ids).size, ids.length, 'log ids unique after normalize');
  assert.equal(ids[0], 'demo-2026-12-07');
  const after = C.analyzePRs(out);
  const key = 'demo-2026-12-07|squat|0';
  assert.equal(after.flags[key].kind, before.flags[key].kind);
  assert.equal(after.totalBreakthroughs, before.totalBreakthroughs);
});

test('duplicate measurement ids are made unique', () => {
  const r = C.buildSeedRecords();
  r.measurements[1].id = r.measurements[0].id;
  const out = C.normalizeRecords(r).records;
  const ids = out.measurements.map(m => m.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('long unbroken imported text can wrap instead of widening the mobile layout', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const rule = html.match(/([^{}]+)\{[^{}]*overflow-wrap:\s*anywhere[^{}]*\}/g) || [];
  const joined = rule.join('\n');
  for (const sel of ['.pr-mini-name', '.log-title h3', '.plan-ex-name', '.plan-card h3']) {
    assert.ok(joined.includes(sel), sel + ' should allow wrapping long unbroken text');
  }
});
