'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../core.js');

const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const clone = o => JSON.parse(JSON.stringify(o));
const TODAY = '2026-12-20';

function extract(start, end) {
  const a = app.indexOf(start);
  const b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'app.js section exists: ' + start);
  return app.slice(a, b);
}

function harness(measurements) {
  const r = C.clearDemoData(C.buildSeedRecords());
  r.logs = [];
  r.measurements = clone(measurements);
  const elements = {};
  const $ = sel => {
    if (!elements[sel]) elements[sel] = {
      value: '', innerHTML: '', textContent: '', open: false, hidden: false,
      showModal() { this.open = true; }, close() { this.open = false; }
    };
    return elements[sel];
  };
  const state = { saved: null, pushes: 0, toasts: [] };
  const ctx = {
    Core: Object.assign({}, C, { todayStr: () => TODAY }),
    records: r, window: {}, editingMeasureId: null, $,
    persistRecords() { state.saved = clone(ctx.records); },
    scheduleAutoPush() { state.pushes += 1; },
    renderAll() {},
    showToast(msg) { state.toasts.push(msg); }
  };
  vm.createContext(ctx);
  vm.runInContext(
    extract('  function showMeasureError(', '  async function deleteMeasure(') +
    extract('  function writeWeightFromBMI(', '  function scheduleAutoPush('),
    ctx
  );
  return {
    ctx, state, $,
    list: () => clone(ctx.records.measurements),
    measure(fields, opts) {
      ctx.openMeasureDialog(opts || {});
      Object.keys(fields).forEach(k => { $('#' + k).value = String(fields[k]); });
      ctx.saveMeasureFromDialog();
      assert.equal($('#measureError').textContent, '');
    }
  };
}

test('BMI weight fills a missing weight in today measurement and keeps every other field', () => {
  const today = {
    id: 'today', date: TODAY, demo: false, weightKg: null, waist: 80,
    note: '', source: { kind: 'manual', tags: ['a'] }
  };
  const h = harness([today]);
  h.ctx.records.profile.bodyFatPct = 20;
  h.ctx.writeWeightFromBMI(70.24);
  assert.deepEqual(h.list(), [{ ...today, weightKg: 70.2, note: '来自 BMI 工具' }]);
  assert.deepEqual(h.state.saved.measurements, h.list());
  assert.equal(h.state.pushes, 1);
  assert.equal(h.ctx.records.profile.bodyFatPct, 20);
  assert.equal(C.effectiveProfile(h.ctx.records).bodyFatPct, 20);
});

test('BMI writing a different weight keeps the earlier measurement and saves another same-day entry', () => {
  const first = {
    id: 'first', date: TODAY, demo: false, weightKg: 70, bodyFatPct: 20,
    waist: 80, note: '早晨', device: { name: 'scale' }
  };
  const earlier = { id: 'earlier', date: '2026-12-18', demo: false, weightKg: 69, note: '' };
  const h = harness([earlier, first]);
  h.ctx.writeWeightFromBMI(71);
  const list = h.list();
  assert.equal(list.length, 3);
  assert.deepEqual(list[0], earlier);
  assert.deepEqual(list[1], first);
  assert.equal(list[2].date, TODAY);
  assert.equal(list[2].weightKg, 71);
  assert.equal(list[2].note, '来自 BMI 工具');
  assert.equal(list[2].bodyFatPct == null, true);
  assert.equal(new Set(list.map(m => m.id)).size, 3);
  assert.equal(C.effectiveProfile(h.ctx.records).weightKg, 71);
  assert.equal(C.effectiveProfile(h.ctx.records).bodyFatPct, 20);
  assert.deepEqual(h.state.saved.measurements, list);
});

test('BMI rewriting the same weight leaves the existing measurement unchanged', () => {
  const first = {
    id: 'first', date: TODAY, weightKg: '70.0', note: '  保留原备注  ',
    customFlag: false
  };
  const h = harness([first]);
  h.ctx.writeWeightFromBMI(70);
  h.ctx.writeWeightFromBMI(70.01);
  assert.deepEqual(h.list(), [first]);
});

test('BMI and the body dialog compare against the latest weight recorded that day', () => {
  const first = { id: 'a', date: TODAY, demo: false, weightKg: 70, note: 'A' };
  const second = { id: 'b', date: TODAY, demo: false, weightKg: null, waist: 80, note: 'B' };
  const future = { id: 'c', date: '2026-12-22', demo: false, weightKg: 72, note: 'C' };
  const h = harness([first, second, future]);
  h.ctx.writeWeightFromBMI(71);
  let today = C.sortedMeasurements(h.ctx.records).filter(m => m.date === TODAY);
  assert.deepEqual(clone(today.map(m => m.weightKg)), [70, null, 71]);
  assert.deepEqual(h.list().slice(0, 3), [first, second, future]);

  h.measure({ mDate: TODAY, mArm: 32 });
  h.ctx.writeWeightFromBMI(71);
  today = C.sortedMeasurements(h.ctx.records).filter(m => m.date === TODAY);
  assert.equal(today.length, 3);
  assert.equal(today[2].arm, 32);

  h.ctx.writeWeightFromBMI(70);
  today = C.sortedMeasurements(h.ctx.records).filter(m => m.date === TODAY);
  assert.deepEqual(clone(today.map(m => m.weightKg)), [70, null, 71, 70]);

  h.measure({ mDate: TODAY, mWeight: 73 });
  today = C.sortedMeasurements(h.ctx.records).filter(m => m.date === TODAY);
  assert.deepEqual(clone(today.map(m => m.weightKg)), [70, null, 71, 70, 73]);
  assert.deepEqual(h.list().find(m => m.id === 'c'), future);
});

test('BMI preserves a non-text note by storing the new weight separately', () => {
  const first = { id: 'a', date: TODAY, demo: false, bodyFatPct: 20, note: { text: '结构化备注' } };
  const h = harness([first]);
  h.ctx.writeWeightFromBMI(70);
  const list = h.list();
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], first);
  assert.equal(list[1].weightKg, 70);
  assert.equal(list[1].date, TODAY);
});

test('BMI clears demo measurements but preserves real measurements from the same day', () => {
  const real = { id: 'real', date: TODAY, demo: false, weightKg: 70, waist: 80, note: '正式记录' };
  const demo = { id: 'demo', date: TODAY, demo: true, weightKg: 90, note: '' };
  const h = harness([real, demo]);
  h.ctx.writeWeightFromBMI(71);
  const list = h.list();
  assert.equal(list.length, 2);
  assert.deepEqual(list[0], real);
  assert.equal(list[1].weightKg, 71);
  assert.equal(C.hasDemoData(h.ctx.records), false);
});

test('BMI creates the first weight of a new day without copying earlier body measurements', () => {
  const previous = { id: 'prev', date: '2026-12-19', demo: false, weightKg: 70, bodyFatPct: 20, note: '' };
  const h = harness([previous]);
  h.ctx.writeWeightFromBMI(71);
  const list = h.list();
  assert.deepEqual(list[0], previous);
  assert.equal(list.length, 2);
  assert.equal(list[1].date, TODAY);
  assert.equal(list[1].weightKg, 71);
  assert.equal(list[1].bodyFatPct, null);
  assert.equal(list[1].note, '来自 BMI 工具');
  assert.equal(C.effectiveProfile(h.ctx.records).weightKg, 71);
  assert.equal(C.effectiveProfile(h.ctx.records).bodyFatPct, 20);
});

test('editing a body measurement keeps the precision of unchanged values', () => {
  const first = {
    id: 'a', date: TODAY, demo: false, weightKg: 70.25, bodyFatPct: 20.35,
    chest: null, shoulder: null, arm: null, waist: 80.75, thigh: null, calf: null, note: '原备注'
  };
  const h = harness([first]);
  h.ctx.openMeasureDialog({ id: 'a' });
  assert.equal(h.$('#mWeight').value, '70.25');
  assert.equal(h.$('#mBodyFat').value, '20.35');

  h.measure({ mNote: '只改备注' }, { id: 'a' });
  assert.deepEqual(h.list(), [{ ...first, note: '只改备注' }]);

  h.measure({ mWeight: 70.3, mWaist: '' }, { id: 'a' });
  assert.deepEqual(h.list(), [{ ...first, weightKg: 70.3, waist: null, note: '只改备注' }]);
});
