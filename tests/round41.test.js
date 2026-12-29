'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../core.js');

function recordsWith(logs, weeklyGoal) {
  const r = C.buildSeedRecords();
  r.logs = logs;
  r.meta = Object.assign({}, r.meta, { demo: false });
  if (weeklyGoal !== undefined) r.profile = Object.assign({}, r.profile, { weeklyGoal });
  return r;
}

test('same exercise in two blocks of one log keeps each set PR flag', () => {
  const r = recordsWith([
    { id: 'L1', date: '2026-12-01', exercises: [{ exerciseId: 'squat', sets: [{ weight: 50, reps: 5 }] }] },
    { id: 'L2', date: '2026-12-02', exercises: [
      { exerciseId: 'squat', sets: [{ weight: 60, reps: 5 }] },
      { exerciseId: 'curl', sets: [{ weight: 8, reps: 10 }] },
      { exerciseId: 'squat', sets: [{ weight: 40, reps: 5 }] }
    ] }
  ]);
  const pr = C.analyzePRs(r);
  const key = C.prFlagKey;
  assert.equal(typeof key, 'function');
  assert.equal(pr.flags[key('L2', 'squat', 0, 0)].kind, 'breakthrough');
  assert.equal(pr.flags[key('L2', 'squat', 2, 0)].kind, 'normal');
  const week = C.summarizeWeek(r, C.startOfWeek('2026-12-02'), pr);
  assert.equal(week.breakthroughs, 1);
});

test('weekly goal that is not a positive integer falls back to 3 in coach insights', () => {
  for (const bad of ['abc', '2.5', 2.5, -1, true, [4], {}, ' ']) {
    const r = recordsWith([{ id: 'L1', date: '2026-12-02', exercises: [{ exerciseId: 'squat', sets: [{ weight: 50, reps: 5 }] }] }], bad);
    const title = C.buildCoachInsights(r, C.startOfWeek('2026-12-02'))[0].title;
    assert.match(title, /\/3 次/, JSON.stringify(bad) + ' -> ' + title);
    assert.equal(C.weeklyGoalOf(r), 3);
  }
  const ok = recordsWith([], '4');
  assert.equal(C.weeklyGoalOf(ok), 4);
  assert.equal(C.weeklyGoalOf(recordsWith([], 2)), 2);
});

test('overview KPI uses the same weekly goal rule as coach insights', () => {
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
  assert.match(app, /Core\.weeklyGoalOf\(records\)/);
  assert.doesNotMatch(app, /Number\(profile\.weeklyGoal\) \|\| 3/);
});
