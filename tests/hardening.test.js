'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

const repoData = require('../data/records.json');
const clone = o => JSON.parse(JSON.stringify(o));

function recordsWith(logs, extra) {
  const r = clone(repoData);
  r.logs = logs;
  return Object.assign(r, extra || {});
}

test('setVolume ignores negative, non-numeric and non-finite inputs', () => {
  const squat = C.getExercise(repoData, 'squat');
  assert.equal(C.setVolume(squat, { weight: 10, reps: 10 }), 100);
  assert.equal(C.setVolume(squat, { weight: -10, reps: 5 }), 0);
  assert.equal(C.setVolume(squat, { weight: 10, reps: -5 }), 0);
  assert.equal(C.setVolume(squat, { weight: -10, reps: -5 }), 0);
  assert.equal(C.setVolume(squat, { weight: 'abc', reps: 5 }), 0);
  assert.equal(C.setVolume(squat, { weight: Infinity, reps: 5 }), 0);
  assert.equal(C.setVolume(squat, { weight: 1e308, reps: 1e308 }), 0);
  assert.equal(C.setVolume(squat, null), 0);
  assert.equal(C.setVolume(squat, { weight: '12', reps: '10' }), 120);
  assert.equal(C.setVolume(squat, { weight: 0, reps: 10 }), 0);
});

test('setMetric never returns a negative PR value', () => {
  assert.equal(C.setMetric({ prMode: 'hold' }, { sec: -30 }).value, 0);
  assert.equal(C.setMetric({ prMode: 'reps' }, { reps: -8 }).value, 0);
  assert.equal(C.setMetric({ prMode: 'reps' }, { reps: 'x' }).value, 0);
  assert.equal(C.setMetric({ prMode: 'e1rm' }, { weight: -20, reps: 5 }).value, 0);
  assert.equal(C.setMetric({ prMode: 'hold' }, null).value, 0);
  const huge = C.setMetric({ prMode: 'e1rm' }, { weight: 1e308, reps: 1e308 }).value;
  assert.ok(Number.isFinite(huge) && huge >= 0);
  assert.equal(C.setMetric({ prMode: 'hold' }, { sec: 55 }).value, 55);
});

test('weekly volume, reps and hold seconds stay non-negative with corrupt sets', () => {
  const r = recordsWith([
    { id: 'n1', date: '2026-12-21', exercises: [{ exerciseId: 'squat', sets: [
      { weight: -10, reps: 5 }, { weight: 10, reps: -5 }, { weight: 'abc', reps: 'zz' }, { weight: 10, reps: 10 }
    ] }, { exerciseId: 'horse_stance', sets: [{ sec: -40 }, { sec: 50 }] }] }
  ]);
  const wk = C.summarizeWeek(r, '2026-12-21');
  assert.equal(wk.volume, 100);
  assert.ok(wk.reps >= 0);
  assert.equal(wk.holdSec, 50);
  assert.equal(wk.sets, 6);
});

test('extreme set values do not produce Infinity or null volume', () => {
  const r = recordsWith([
    { id: 'e1', date: '2026-12-21', exercises: [{ exerciseId: 'squat', sets: [{ weight: 1e308, reps: 1e308 }] }] }
  ]);
  const wk = C.summarizeWeek(r, '2026-12-21');
  assert.ok(Number.isFinite(wk.volume));
  const pr = C.analyzePRs(r);
  Object.values(pr.bests).forEach(b => assert.ok(Number.isFinite(b.value)));
  const norm = C.normalizeRecords(r).records;
  const set = norm.logs[0].exercises[0].sets[0];
  assert.equal(set.weight, 1000);
  assert.equal(set.reps, 10000);
  assert.ok(Number.isFinite(C.summarizeWeek(norm, '2026-12-21').volume));
});

test('BMI returns 0 for zero, negative, non-numeric and overflowing inputs', () => {
  assert.equal(C.calcBMI(0, 60), 0);
  assert.equal(C.calcBMI(172, 0), 0);
  assert.equal(C.calcBMI(-172, 60), 0);
  assert.equal(C.calcBMI(172, -60), 0);
  assert.equal(C.calcBMI('abc', 60), 0);
  assert.equal(C.calcBMI(null, undefined), 0);
  assert.equal(C.calcBMI(1e-300, 1e300), 0);
  assert.equal(Math.round(C.calcBMI(172, 57) * 100) / 100, 19.27);
  assert.equal(C.bmiCategory(NaN).key, 'under');
  assert.equal(C.bmiCategory(Infinity).key, 'under');
});

test('calendar date check rejects impossible dates', () => {
  assert.equal(C.isValidDateStr('2026-12-21'), true);
  assert.equal(C.isValidDateStr('2024-02-29'), true);
  assert.equal(C.isValidDateStr('2026-02-29'), false);
  assert.equal(C.isValidDateStr('2026-13-45'), false);
  assert.equal(C.isValidDateStr('2026-00-10'), false);
  assert.equal(C.isValidDateStr('not-a-date'), false);
  assert.equal(C.isValidDateStr(''), false);
  assert.equal(C.isValidDateStr(20261221), false);
});

test('impossible log dates do not create NaN weeks or NaN comparisons', () => {
  const r = recordsWith([
    { id: 'd1', date: '2026-13-45', exercises: [{ exerciseId: 'squat', sets: [{ weight: 10, reps: 10 }] }] },
    { id: 'd2', date: 'not-a-date', exercises: [{ exerciseId: 'squat', sets: [{ weight: 10, reps: 10 }] }] },
    { id: 'd3', date: '2026-12-21', exercises: [{ exerciseId: 'squat', sets: [{ weight: 10, reps: 10 }] }] }
  ]);
  const weeks = C.enumerateWeeks(r, '2026-12-21');
  weeks.forEach(w => assert.ok(C.isValidDateStr(w), 'bad week ' + w));
  const all = C.weeklySummaries(r);
  all.weeks.forEach(w => assert.ok(C.isValidDateStr(w), 'bad summary week ' + w));
  assert.equal(C.summarizeWeek(r, '2026-12-21').volume, 100);
});

test('null and non-object entries inside logs do not throw during analysis', () => {
  const r = recordsWith([
    null,
    'text',
    { id: 'a', date: '2026-12-21', exercises: null },
    { id: 'b', date: '2026-12-21', exercises: 'bad' },
    { id: 'c', date: '2026-12-21', exercises: [null, { exerciseId: 'squat', sets: null }, { exerciseId: 'squat', sets: [null, { weight: 10, reps: 10 }] }] }
  ]);
  r.measurements = [null, ...(r.measurements || [])];
  const pr = C.analyzePRs(r);
  assert.equal(pr.bests.squat.value, 13.3);
  const wk = C.summarizeWeek(r, '2026-12-21', pr);
  assert.equal(wk.volume, 100);
  assert.doesNotThrow(() => C.weeklySummaries(r, pr));
  assert.doesNotThrow(() => C.buildCoachInsights(r, '2026-12-21', pr));
  assert.doesNotThrow(() => C.suggestNext(r, 'squat', null));
  assert.doesNotThrow(() => C.sortedMeasurements(r));
  assert.doesNotThrow(() => C.effectiveProfile(r));
});

test('normalizeRecords repairs corrupt nested data and keeps valid data unchanged', () => {
  const r = recordsWith([
    null,
    { id: 'x', date: '2026-13-45', exercises: 'bad' },
    { date: '2026-12-21', exercises: [null, { exerciseId: 'squat', sets: [null, { weight: -10, reps: 5 }, { weight: '12', reps: 10 }, { weight: 1e308, reps: 3 }] }] }
  ]);
  r.plan.push(null);
  r.plan[0].items.push(null);
  r.exercises.push(null);
  r.measurements.push(null, { id: 'm-bad', date: '2026-02-30', weightKg: -3, waist: 'abc' });
  const before = JSON.stringify(r);
  const out = C.normalizeRecords(r);
  assert.equal(JSON.stringify(r), before, 'input must not be mutated');
  const n = out.records;
  assert.ok(out.repaired > 0);
  assert.equal(C.validateRecords(n).ok, true);
  assert.ok(n.logs.every(l => l && typeof l === 'object' && Array.isArray(l.exercises)));
  assert.ok(n.logs.every(l => l.id !== undefined && l.id !== null));
  assert.equal(n.logs[0].date, '');
  assert.ok(n.plan.every(d => d && Array.isArray(d.items) && d.items.every(it => it && typeof it === 'object')));
  assert.ok(n.exercises.every(e => e && typeof e.id === 'string'));
  assert.ok(n.measurements.every(m => m && typeof m === 'object'));
  const bad = n.measurements.find(m => m.id === 'm-bad');
  assert.equal(bad.date, '');
  assert.equal(bad.weightKg, null);
  assert.equal(bad.waist, null);
  const sets = n.logs[1].exercises[0].sets;
  assert.equal(sets.length, 3);
  assert.equal(sets[0].weight, 0);
  assert.equal(sets[1].weight, 12);
  assert.equal(sets[2].weight, 1000);
  assert.doesNotThrow(() => C.analyzePRs(n));
  assert.doesNotThrow(() => C.buildCoachInsights(n, '2026-12-21'));

  const clean = C.normalizeRecords(repoData);
  assert.equal(clean.repaired, 0);
  assert.deepEqual(clean.records, repoData);
  const seed = C.buildSeedRecords();
  const cleanSeed = C.normalizeRecords(seed);
  assert.equal(cleanSeed.repaired, 0);
  assert.deepEqual(cleanSeed.records, seed);
});

test('normalizeRecords restores default exercises and plan when every entry is corrupt', () => {
  const r = clone(repoData);
  r.exercises = [null, 3];
  r.plan = [null];
  const n = C.normalizeRecords(r).records;
  assert.ok(n.exercises.length > 0 && n.exercises.every(e => e && e.id));
  assert.ok(n.plan.length > 0 && n.plan.every(d => d && Array.isArray(d.items)));
  assert.equal(C.validateRecords(n).ok, true);
});

test('normalizeSyncConfig drops non-object and non-string settings', () => {
  assert.equal(C.normalizeSyncConfig(null), null);
  assert.equal(C.normalizeSyncConfig('x'), null);
  assert.equal(C.normalizeSyncConfig([1, 2]), null);
  assert.deepEqual(C.normalizeSyncConfig({ owner: 'a', repo: 5, token: { x: 1 }, autoSync: 'yes', branch: 'main' }), { owner: 'a', branch: 'main' });
  assert.deepEqual(C.normalizeSyncConfig({ autoSync: false }), { autoSync: false });
});

function b64(obj) {
  return Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8').toString('base64');
}
function fakeResponse(status, body) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test('cloud fetch repairs corrupt nested records instead of returning crashing data', async () => {
  const r = recordsWith([null, { id: 'x', date: '2026-12-21', exercises: 'bad' }]);
  const fetchImpl = async () => fakeResponse(200, { content: b64(r), encoding: 'base64', sha: 'abc' });
  const out = await C.fetchCloudRecords({}, fetchImpl);
  assert.equal(out.sha, 'abc');
  assert.equal(out.records.logs.length, 1);
  assert.deepEqual(out.records.logs[0].exercises, []);
  assert.doesNotThrow(() => C.analyzePRs(out.records));
});

test('cloud fetch failures map to stable error codes for offline fallback', async () => {
  const cases = [
    [async () => { throw new TypeError('Failed to fetch'); }, 'NETWORK'],
    [async () => fakeResponse(404, {}), 'NOT_FOUND'],
    [async () => fakeResponse(403, {}), 'AUTH'],
    [async () => fakeResponse(500, {}), 'HTTP'],
    [async () => ({ ok: true, status: 200, json: async () => { throw new Error('bad json'); } }), 'PARSE'],
    [async () => fakeResponse(200, { content: b64('{broken'), encoding: 'base64', sha: 's' }), 'PARSE'],
    [async () => fakeResponse(200, { content: b64({ hello: 1 }), encoding: 'base64', sha: 's' }), 'PARSE']
  ];
  for (const [impl, code] of cases) {
    await assert.rejects(() => C.fetchCloudRecords({}, impl), err => err.code === code, 'expected ' + code);
  }
});
