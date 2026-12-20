'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

test('seed records: profile, plan and five primary exercises', () => {
  const r = C.buildSeedRecords();
  assert.equal(r.schema, 1);
  assert.equal(r.profile.heightCm, 172);
  assert.equal(r.profile.weightKg, 57);
  assert.equal(r.profile.bodyFatPct, 15);
  assert.equal(r.profile.sex, 'male');
  assert.equal(r.profile.age, 22);
  assert.equal(r.profile.weeklyGoal, 3);
  assert.equal(r.plan.length, 3);
  assert.deepEqual(r.plan.map(d => d.day), ['周一', '周三', '周六']);
  const primaryNames = r.exercises.filter(e => e.primary).map(e => e.name);
  for (const name of ['深蹲', '四匹马静态深蹲', '哑铃弯举', '侧平举', '捏握力器']) {
    assert.ok(primaryNames.includes(name), 'missing primary exercise: ' + name);
  }
  assert.ok(r.exercises.some(e => e.name === '仰卧起坐' && e.optional));
  assert.equal(r.logs.length, 6);
  assert.ok(r.logs.every(l => l.demo === true));
  assert.equal(r.meta.demo, true);
  assert.ok(r.measurements.length >= 1);
  assert.ok(r.measurements.some(m => !m.demo && m.weightKg === 57));
});

test('volume and PR metrics: weight × reps, Epley 1RM, hold seconds, bodyweight reps', () => {
  const r = C.buildSeedRecords();
  const squat = C.getExercise(r, 'squat');
  const pushup = C.getExercise(r, 'pushup');
  const horse = C.getExercise(r, 'horse_stance');
  const gripper = C.getExercise(r, 'gripper');
  assert.equal(C.setVolume(squat, { weight: 14, reps: 10 }), 140);
  assert.equal(C.setVolume(pushup, { weight: 0, reps: 12 }), 0);
  assert.equal(C.setVolume(horse, { weight: 0, reps: 0, sec: 55 }), 0);
  assert.equal(C.epley1RM(14, 10), 14 * (1 + 10 / 30));
  assert.equal(C.setMetric(squat, { weight: 14, reps: 10 }).value, 18.7);
  assert.equal(C.setMetric(squat, { weight: 14, reps: 10 }).kind, 'e1rm');
  assert.equal(C.setMetric(pushup, { weight: 0, reps: 12 }).value, 12);
  assert.equal(C.setMetric(pushup, { weight: 0, reps: 12 }).kind, 'reps');
  assert.equal(C.setMetric(horse, { weight: 0, reps: 0, sec: 55 }).value, 55);
  assert.equal(C.setMetric(horse, { weight: 0, reps: 0, sec: 55 }).kind, 'hold');
  // gripper uses reps PR even if the user types a weight for volume
  assert.equal(C.setMetric(gripper, { weight: 5, reps: 15 }).value, 15);
  assert.equal(C.fmtMetric(squat, { value: 18.7, kind: 'e1rm' }), '18.7 kg');
  assert.equal(C.fmtMetric(horse, { value: 55, kind: 'hold' }), '55 秒');
  assert.equal(C.fmtMetric(pushup, { value: 12, kind: 'reps' }), '12 次');
});

test('PR analysis: first set is baseline, higher later set is breakthrough, lower is normal', () => {
  const records = {
    exercises: C.EXERCISES,
    logs: [
      { id: 'l1', date: '2026-12-01', exercises: [{ exerciseId: 'curl', sets: [{ weight: 8, reps: 10 }, { weight: 8, reps: 11 }] }] },
      { id: 'l2', date: '2026-12-03', exercises: [{ exerciseId: 'curl', sets: [{ weight: 8, reps: 9 }, { weight: 10, reps: 8 }] }] }
    ]
  };
  const pr = C.analyzePRs(records);
  assert.equal(pr.flags['l1|curl|0'].kind, 'baseline');
  assert.equal(pr.flags['l1|curl|0'].isBreakthrough, false);
  assert.equal(pr.flags['l1|curl|1'].kind, 'breakthrough');
  assert.equal(pr.flags['l1|curl|1'].isBreakthrough, true);
  assert.equal(pr.flags['l2|curl|0'].kind, 'normal');
  assert.equal(pr.flags['l2|curl|0'].isBreakthrough, false);
  assert.equal(pr.flags['l2|curl|1'].kind, 'breakthrough');
  assert.equal(pr.breakthroughs.length, 2);
  assert.equal(pr.bests.curl.value, 12.7);
  assert.equal(pr.bests.curl.breakthroughs, 2);
  assert.equal(pr.bests.curl.date, '2026-12-03');
  assert.equal(pr.sessionsByExercise.curl.length, 2);
});

test('seed demo PRs and weekly summary match hand-calculated values', () => {
  const r = C.buildSeedRecords();
  const pr = C.analyzePRs(r);
  assert.equal(pr.totalBreakthroughs, 21);
  assert.equal(pr.bests.squat.value, 18.7);
  assert.equal(pr.bests.pushup.value, 12);
  assert.equal(pr.bests.horse_stance.value, 55);
  assert.equal(pr.bests.gripper.value, 17);

  const week = C.startOfWeek('2026-12-20');
  assert.equal(week, '2026-12-14');
  assert.equal(C.weekRangeLabel(week), '12/14–12/20');
  const s = C.summarizeWeek(r, week, pr);
  assert.equal(s.sessions, 3);
  assert.equal(s.volume, 2613);
  assert.equal(s.sets, 54);
  assert.equal(s.holdSec, 248);
  assert.equal(s.breakthroughs, 15);
  // 862 (Mon) + 798 (Wed) + 953 (Sat)
  assert.equal(s.byExercise.squat.volume, 476 + 396 + 518);
  assert.equal(s.byExercise.curl.volume, 230 + 250 + 270);
  assert.equal(s.byExercise.lateral_raise.volume, 156 + 152 + 165);

  const all = C.weeklySummaries(r, pr);
  assert.equal(all.weeks.length, 2);
  assert.equal(all.byWeek['2026-12-07'].sessions, 3);
});

test('body measurements: latest baseline, BMI and healthy weight range', () => {
  const r = C.buildSeedRecords();
  const p = C.effectiveProfile(r);
  assert.equal(p.weightKg, 57);
  assert.equal(p.bodyFatPct, 15);
  assert.equal(p.bmi, 19.27);
  assert.equal(C.calcBMI(172, 57).toFixed(4), '19.2672');
  assert.equal(C.bmiCategory(19.27).key, 'normal');
  assert.equal(C.bmiCategory(18.49).key, 'under');
  assert.equal(C.bmiCategory(23.996).key, 'over'); // display 24.00 must not say 正常
  assert.equal(C.bmiCategory(24).key, 'over');
  assert.equal(C.bmiCategory(28).key, 'obese');
  const range = C.healthyWeightRange(172);
  assert.equal(range.low, 54.7);
  assert.equal(range.high, 70.7);
  const target = C.gainTargetRange(172, 20.5, 21.5);
  assert.equal(target.low, 60.6);
  assert.equal(target.high, 63.6);
  assert.equal(C.latestMeasurement(r).note.includes('初始档案'), true);
});

test('clearDemoData removes only demo entries and keeps profile/plan/baseline', () => {
  const r = C.buildSeedRecords();
  assert.equal(C.hasDemoData(r), true);
  const clean = C.clearDemoData(r);
  assert.equal(clean.logs.length, 0);
  assert.equal(clean.measurements.length, 1);
  assert.equal(clean.measurements[0].demo, false);
  assert.equal(clean.measurements[0].weightKg, 57);
  assert.equal(clean.meta.demo, false);
  assert.equal(clean.profile.heightCm, 172);
  assert.equal(clean.plan.length, 3);
  assert.equal(C.hasDemoData(clean), false);
  assert.equal(C.analyzePRs(clean).totalBreakthroughs, 0);
  assert.equal(C.summarizeWeek(clean, '2026-12-14').sessions, 0);
  // original is untouched
  assert.equal(r.logs.length, 6);
  assert.equal(r.meta.demo, true);
});

test('coach engine: completion, next session, progression suggestions, body advice', () => {
  const r = C.buildSeedRecords();
  const pr = C.analyzePRs(r);
  const insights = C.buildCoachInsights(r, '2026-12-14', pr);
  assert.ok(insights.length >= 4);
  assert.ok(insights.some(i => i.title.includes('3/3')));
  assert.ok(insights.some(i => i.tag === 'PR 突破' && i.title.includes('15')));
  assert.ok(insights.some(i => i.tag === '下次怎么练' && i.text.includes('深蹲')));
  assert.ok(insights.some(i => i.tag === '周容量' && i.title.includes('2613')));
  assert.ok(insights.some(i => i.tag === '体重趋势' && i.text.includes('蛋白')));

  const clean = C.clearDemoData(r);
  const emptyInsights = C.buildCoachInsights(clean, '2026-12-14', C.analyzePRs(clean));
  assert.ok(emptyInsights.some(i => i.tag === '本周节奏' && i.title.includes('0/3')));
  assert.ok(emptyInsights.some(i => i.tag === '下次怎么练'));
  assert.ok(emptyInsights.some(i => i.tag === '饮食底座'));
});

test('suggestNext: double progression and hold progression', () => {
  const r = C.buildSeedRecords();
  const dayA = C.planItemFor(r, 'dayA', 'squat');
  const sg = C.suggestNext(r, 'squat', dayA);
  assert.equal(sg.hasHistory, true);
  assert.ok(sg.lastText.includes('14 kg × 10'));
  assert.ok(sg.text.includes('14 kg') && sg.text.includes('11–12'));

  // if top set hits the rep ceiling, add 2 kg and reset to repMin
  const custom = C.buildSeedRecords();
  custom.logs = [{
    id: 'x', date: '2026-12-18', exercises: [{ exerciseId: 'squat', sets: [{ weight: 14, reps: 12 }] }]
  }];
  const up = C.suggestNext(custom, 'squat', dayA);
  assert.ok(up.text.includes('16 kg'));
  assert.equal(up.nextWeight, 16);
  assert.equal(up.nextReps, 8);

  const holdCustom = C.buildSeedRecords();
  holdCustom.logs = [{
    id: 'h', date: '2026-12-18', exercises: [{ exerciseId: 'horse_stance', sets: [{ weight: 0, reps: 0, sec: 60 }] }]
  }];
  const holdPlan = C.planItemFor(holdCustom, 'dayB', 'horse_stance');
  const hs = C.suggestNext(holdCustom, 'horse_stance', holdPlan);
  assert.ok(hs.text.includes('65 秒'));

  const first = C.suggestNext(C.clearDemoData(r), 'squat', dayA);
  assert.equal(first.hasHistory, false);
  assert.ok(first.text.startsWith('首次'));
});

test('dates and week enumeration', () => {
  assert.equal(C.startOfWeek('2026-12-20'), '2026-12-14'); // Sunday -> Monday
  assert.equal(C.startOfWeek('2026-12-14'), '2026-12-14');
  assert.equal(C.weekdayName('2026-12-19'), '周六');
  assert.equal(C.addDaysStr('2026-12-31', 1), '2027-01-01');
  const weeks = C.enumerateWeeks(C.buildSeedRecords(), '2026-12-20');
  assert.ok(weeks.includes('2026-12-14'));
  assert.ok(weeks.includes('2026-12-07'));
  assert.equal(weeks[0] >= weeks[weeks.length - 1], true);
});

test('validation and owner/repo parsing', () => {
  const r = C.buildSeedRecords();
  assert.equal(C.validateRecords(r).ok, true);
  assert.equal(C.validateRecords(null).ok, false);
  assert.equal(C.validateRecords({ profile: { heightCm: 172, weightKg: 57 } }).ok, false);
  assert.deepEqual(C.parseOwnerRepo('zhoujinq/fitness-coach'), { owner: 'zhoujinq', repo: 'fitness-coach' });
  assert.deepEqual(C.parseOwnerRepo('https://github.com/zhoujinq/fitness-coach.git'), { owner: 'zhoujinq', repo: 'fitness-coach' });
  assert.equal(C.parseOwnerRepo('bad'), null);
  assert.equal(C.normalizeCloudConfig({}).path, 'data/records.json');
  assert.equal(C.buildContentsUrl(C.DEFAULT_CLOUD), 'https://api.github.com/repos/zhoujinq/fitness-coach/contents/data/records.json');
});

test('base64 roundtrip with Chinese and emoji', () => {
  const text = JSON.stringify({ title: '深蹲 PR 突破 🏋️', value: 18.7 });
  const b64 = C.utf8ToBase64(text);
  assert.equal(C.base64ToUtf8(b64), text);
  assert.equal(C.base64ToUtf8(b64 + '\n'), text);
});

test('GitHub cloud helpers: fetch, push, auth, 404, conflict', async () => {
  const records = C.buildSeedRecords();
  const json = JSON.stringify(records);
  const b64 = C.utf8ToBase64(json);
  const config = Object.assign({}, C.DEFAULT_CLOUD, { token: 'test-token' });

  let getCall = null;
  const fetchGet = async (url, init) => {
    getCall = { url, init };
    return {
      ok: true, status: 200,
      json: async () => ({ content: b64 + '\n', encoding: 'base64', sha: 'abc123', size: json.length, html_url: 'https://github.com/x/y/blob/main/data/records.json' })
    };
  };
  const got = await C.fetchCloudRecords(config, fetchGet, { cacheBust: false });
  assert.equal(got.sha, 'abc123');
  assert.equal(got.records.profile.heightCm, 172);
  assert.equal(getCall.init.method, 'GET');
  assert.ok(getCall.url.startsWith('https://api.github.com/repos/zhoujinq/fitness-coach/contents/data/records.json?ref=main'));
  assert.equal(getCall.init.headers.Authorization, 'Bearer test-token');

  const fetch404 = async () => ({ ok: false, status: 404, json: async () => ({ message: 'Not Found' }) });
  await assert.rejects(() => C.fetchCloudRecords(config, fetch404), err => err.code === 'NOT_FOUND');

  const fetch401 = async () => ({ ok: false, status: 401, json: async () => ({ message: 'Bad credentials' }) });
  await assert.rejects(() => C.fetchCloudRecords(config, fetch401), err => err.code === 'AUTH');

  let putCall = null;
  const fetchPut = async (url, init) => {
    putCall = { url, init };
    return { ok: true, status: 200, json: async () => ({ content: { sha: 'newsha' }, commit: { sha: 'commitsha' } }) };
  };
  const pushed = await C.pushCloudRecords(config, records, 'abc123', fetchPut, { message: 'test update' });
  assert.equal(pushed.sha, 'newsha');
  assert.equal(pushed.commitSha, 'commitsha');
  assert.equal(putCall.init.method, 'PUT');
  assert.equal(putCall.init.headers.Authorization, 'Bearer test-token');
  const body = JSON.parse(putCall.init.body);
  assert.equal(body.sha, 'abc123');
  assert.equal(body.branch, 'main');
  assert.equal(body.message, 'test update');
  assert.equal(JSON.parse(C.base64ToUtf8(body.content)).profile.name, 'Gavin');

  await assert.rejects(() => C.pushCloudRecords(Object.assign({}, config, { token: '' }), records, 'abc', fetchPut), err => err.code === 'AUTH');

  const fetchConflict = async () => ({ ok: false, status: 409, json: async () => ({ message: 'sha does not match' }) });
  await assert.rejects(() => C.pushCloudRecords(config, records, 'stale', fetchConflict), err => err.code === 'CONFLICT');
});