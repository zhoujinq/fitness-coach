'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const C = require('../core.js');

const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8');
const clone = o => JSON.parse(JSON.stringify(o));

function extract(start, end) {
  const a = app.indexOf(start);
  const b = app.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, 'app.js section exists: ' + start);
  return app.slice(a, b);
}

function baseRecords() {
  const r = C.clearDemoData(C.buildSeedRecords());
  r.logs = [];
  r.measurements = [];
  return r;
}

function harness(records) {
  const elements = {};
  const listeners = {};
  let cards = [];
  const $ = (sel, root) => {
    if (root) return root.fields[sel] || null;
    if (!elements[sel]) {
      elements[sel] = {
        value: '', innerHTML: '', textContent: '', open: false, hidden: false,
        showModal() { this.open = true; },
        close() { this.open = false; },
        addEventListener(type, fn) { listeners[sel + ':' + type] = fn; }
      };
    }
    return elements[sel];
  };
  const $$ = (sel, root) => {
    if (sel === '#logExerciseEditor .log-ex-card') return cards;
    if (sel === '.log-set-row' && root) return root.rows;
    throw new Error('unexpected selector ' + sel);
  };
  const ctx = {
    Core: C, records, window: {},
    editingLogId: null, editingMeasureId: null, logDraft: null, selectedWeek: '',
    $, $$, esc: v => String(v == null ? '' : v),
    persistRecords() {}, scheduleAutoPush() {}, setView() {}, renderAll() {},
    showToast() {}, updateAddExerciseOptions() {}, updateDraftPreview() {},
    populateDaySelect(id) { $('#logDay').value = id; },
    renderLogEditorFromDraft() { render(); }
  };
  function render() {
    cards = [];
    (ctx.logDraft.exercises || []).forEach(block => {
      const ex = C.getExercise(ctx.records, block.exerciseId);
      if (!ex) return;
      const card = { dataset: { ex: ex.id }, rows: [], fields: {} };
      card.rows = (block.sets || []).map((s, i) => {
        const row = {
          dataset: { setIndex: String(i) },
          fields: {
            '.set-weight': { value: String(typeof s.weight === 'object' || typeof s.weight === 'boolean' ? 0 : C.num(s.weight)) },
            '.set-value': { value: String(C.num(ex.type === 'hold' ? s.sec : s.reps)) }
          }
        };
        row.closest = sel => sel === '.log-set-row' ? row : (sel === '.log-ex-card' ? card : null);
        return row;
      });
      card.closest = sel => sel === '.log-ex-card' ? card : null;
      cards.push(card);
    });
  }
  vm.createContext(ctx);
  vm.runInContext(
    extract('  function loadInitialState()', '  function commitChange()') +
    extract('  function copyDraftSet(', '  function renderLogEditorFromDraft()') +
    extract('  function readDraftFromDom()', '  function updateDraftPreview(') +
    extract('  function showLogError(', '  async function deleteLog(') +
    extract('  function showMeasureError(', '  async function deleteMeasure(') +
    extract('  function writeWeightFromBMI(', '  function scheduleAutoPush(') +
    extract("    $('#logDay').addEventListener('change'", '    // measurement dialog'),
    ctx
  );
  return {
    ctx, $, 
    cards: () => cards,
    click(button, cardIndex, rowIndex) {
      const card = cards[cardIndex];
      const row = rowIndex === undefined ? null : card.rows[rowIndex];
      listeners['#logExerciseEditor:click']({
        target: {
          closest(sel) {
            if (sel === button) return {};
            if (sel === '.log-ex-card') return card;
            if (sel === '.log-set-row') return row;
            return null;
          }
        }
      });
    },
    event(sel, type) { listeners[sel + ':' + type]({ target: $(sel) }); },
    measure(fields, opts) {
      ctx.openMeasureDialog(opts || {});
      Object.keys(fields).forEach(k => { $('#' + k).value = String(fields[k]); });
      ctx.saveMeasureFromDialog();
      assert.equal($('#measureError').textContent, '');
    },
    local(data) {
      ctx.localStorage = {
        getItem(key) { return key === C.STORAGE_KEYS.records ? JSON.stringify(data) : null; }
      };
      ctx.loadInitialState();
    }
  };
}

function workout(extra) {
  return Object.assign({
    id: 'w1', date: '2026-12-21', dayId: 'dayA', title: '自定义训练', demo: false, note: '原备注',
    source: { kind: 'manual', tags: ['a', 'b'] },
    exercises: [
      { exerciseId: 'squat', blockNote: '第一块', sets: [
        { weight: 10, reps: 10, sec: 0, rpe: 6 },
        { weight: 12, reps: 8, sec: 0, rpe: 8 }
      ] },
      { exerciseId: 'horse_stance', sets: [{ weight: 0, reps: 0, sec: 45, rpe: 7 }] },
      { exerciseId: 'squat', blockNote: '第二块', sets: [{ weight: 14, reps: 6, sec: 0, rpe: 9 }] }
    ]
  }, extra || {});
}

test('editing a workout preserves its custom title and extra fields at every level', () => {
  const r = baseRecords();
  r.logs = [workout()];
  const before = clone(r.logs[0]);
  const h = harness(r);
  h.ctx.openLogDialog({ logId: 'w1' });
  h.$('#logNote').value = '修改备注';
  h.cards()[0].rows[1].fields['.set-weight'].value = '13';
  h.ctx.saveLogFromDialog();
  const expected = clone(before);
  expected.note = '修改备注';
  expected.exercises[0].sets[1].weight = 13;
  assert.deepEqual(clone(h.ctx.records.logs), [expected]);
});

test('workout extras stay attached to their own blocks and sets after deleting items', () => {
  const r = baseRecords();
  r.logs = [workout({
    exercises: [
      { exerciseId: 'retired-exercise', label: '旧动作', sets: [{ weight: 5, reps: 5, sec: 0 }] },
      ...workout().exercises
    ]
  })];
  const h = harness(r);
  h.ctx.openLogDialog({ logId: 'w1' });
  h.click('.remove-set-btn', 0, 0);
  h.click('.remove-ex-btn', 1);
  h.ctx.saveLogFromDialog();
  const saved = clone(h.ctx.records.logs[0]);
  assert.deepEqual(saved.exercises, [
    { exerciseId: 'retired-exercise', label: '旧动作', sets: [{ weight: 5, reps: 5, sec: 0 }] },
    { exerciseId: 'squat', blockNote: '第一块', sets: [{ weight: 12, reps: 8, sec: 0, rpe: 8 }] },
    { exerciseId: 'squat', blockNote: '第二块', sets: [{ weight: 14, reps: 6, sec: 0, rpe: 9 }] }
  ]);
});

test('changing the plan day keeps a custom workout title and fills in a missing title', () => {
  const r = baseRecords();
  r.logs = [workout()];
  const h = harness(r);
  h.ctx.openLogDialog({ logId: 'w1' });
  h.$('#logDay').value = 'dayB';
  h.event('#logDay', 'change');
  h.ctx.saveLogFromDialog();
  const saved = h.ctx.records.logs[0];
  assert.equal(saved.dayId, 'dayB');
  assert.equal(saved.title, '自定义训练');
  assert.deepEqual(clone(saved.source), { kind: 'manual', tags: ['a', 'b'] });

  const u = baseRecords();
  u.logs = [workout({ title: '' })];
  const h2 = harness(u);
  h2.ctx.openLogDialog({ logId: 'w1' });
  h2.ctx.saveLogFromDialog();
  assert.equal(h2.ctx.records.logs[0].title, u.plan[0].title);

  h2.ctx.openLogDialog({ date: '2026-12-23', dayId: 'dayB' });
  h2.ctx.saveLogFromDialog();
  const created = h2.ctx.records.logs.find(l => l.id !== 'w1');
  assert.equal(created.title, u.plan[1].title);
  assert.equal(created.source, undefined);
  assert.ok(created.exercises.every(b => b.sets.every(s => !Object.prototype.hasOwnProperty.call(s, 'rpe'))));
});

test('adding complementary body data on the same day merges into the existing measurement', () => {
  const r = baseRecords();
  r.measurements = [{
    id: 'm-2026-12-20-baseline', date: '2026-12-20', demo: false,
    weightKg: 57, bodyFatPct: 15, waist: null, note: '早晨', device: 'scale'
  }];
  const h = harness(r);
  h.measure({ mDate: '2026-12-20', mWaist: 74, mArm: 30, mNote: '晚上量围度' });
  assert.equal(h.ctx.records.measurements.length, 1);
  const m = clone(h.ctx.records.measurements[0]);
  assert.equal(m.id, 'm-2026-12-20-baseline');
  assert.equal(m.weightKg, 57);
  assert.equal(m.bodyFatPct, 15);
  assert.equal(m.waist, 74);
  assert.equal(m.arm, 30);
  assert.equal(m.device, 'scale');
  assert.ok(m.note.includes('早晨') && m.note.includes('晚上量围度'));

  h.measure({ mDate: '2026-12-20', mWeight: 57 });
  assert.deepEqual(clone(h.ctx.records.measurements), [m]);
});

test('a different body value entered later on the same day is saved separately and becomes current', () => {
  const r = baseRecords();
  const first = { id: 'm-2026-12-20-baseline', date: '2026-12-20', demo: false, weightKg: 57, waist: 74, note: '早晨' };
  r.measurements = [clone(first)];
  const h = harness(r);
  h.measure({ mDate: '2026-12-20', mWeight: 58, mNote: '晚上' });
  assert.equal(h.ctx.records.measurements.length, 2);
  assert.deepEqual(clone(h.ctx.records.measurements.find(m => m.id === first.id)), first);
  assert.equal(new Set(h.ctx.records.measurements.map(m => m.id)).size, 2);
  assert.equal(C.effectiveProfile(h.ctx.records).weightKg, 58);

  h.measure({ mDate: '2026-12-20', mArm: 31 });
  assert.equal(h.ctx.records.measurements.length, 2);
  assert.equal(C.effectiveProfile(h.ctx.records).weightKg, 58);

  h.measure({ mDate: '2026-12-20', mWeight: 57 });
  assert.equal(C.effectiveProfile(h.ctx.records).weightKg, 57);
  const weights = h.ctx.records.measurements.map(m => m.weightKg);
  assert.ok(weights.includes(57) && weights.includes(58));
});

test('explicit body edits keep extra fields, allow clearing, and never overwrite another day', () => {
  const r = baseRecords();
  const other = { id: 'm2', date: '2026-12-21', demo: false, weightKg: 59, note: '另一天', extra: 2 };
  r.measurements = [
    { id: 'm1', date: '2026-12-20', demo: false, weightKg: 57, waist: 74, note: '备注', extra: 1 },
    clone(other)
  ];
  const h = harness(r);
  h.measure({ mWeight: 57.5, mWaist: '', mNote: '' }, { id: 'm1' });
  let m1 = clone(h.ctx.records.measurements.find(m => m.id === 'm1'));
  assert.equal(m1.extra, 1);
  assert.equal(m1.weightKg, 57.5);
  assert.equal(m1.waist, null);
  assert.equal(m1.note, '');

  h.measure({ mDate: '2026-12-21' }, { id: 'm1' });
  assert.deepEqual(clone(h.ctx.records.measurements.find(m => m.id === 'm2')), other);
  m1 = clone(h.ctx.records.measurements.find(m => m.id === 'm1'));
  assert.equal(m1.date, '2026-12-21');
  assert.equal(m1.extra, 1);
});

test('default week ignores workouts without a valid date on initial load and later reloads', () => {
  const core = Object.assign({}, C, { todayStr: () => '2026-12-29' });
  for (const [dates, expected] of [
    [['', '2026-12-10', null], '2026-12-07'],
    [['', undefined], '2026-12-28'],
    [['2026-02-30', '2026-12-21'], '2026-12-21'],
    [['', '2026-12-28'], '2026-12-28']
  ]) {
    const r = baseRecords();
    r.logs = dates.map((date, i) => ({ id: 'l' + i, date, exercises: [] }));
    const h = harness(clone(r));
    h.ctx.Core = core;
    assert.equal(h.ctx.pickDefaultWeek(), expected);
    h.local(r);
    assert.equal(h.ctx.selectedWeek, expected);
  }
});

function splitHistory() {
  const r = baseRecords();
  r.logs = [
    { id: 'old', date: '2026-12-19', exercises: [{ exerciseId: 'squat', sets: [{ weight: 5, reps: 5, sec: 0 }] }] },
    { id: 'last', date: '2026-12-21', exercises: [
      { exerciseId: 'squat', sets: [] },
      { exerciseId: 'squat', sets: [{ weight: 10, reps: 10, sec: 0 }] },
      { exerciseId: 'curl', sets: [{ weight: 8, reps: 8, sec: 0 }] },
      { exerciseId: 'squat', sets: [{ weight: 16, reps: 6, sec: 0 }] }
    ] }
  ];
  return r;
}

test('latest exercise history combines all blocks from the most recent workout', () => {
  const r = splitHistory();
  const before = clone(r);
  const last = C.findLatestExerciseBlock(r, 'squat');
  assert.equal(last.log.id, 'last');
  assert.deepEqual(clone(last.block.sets), [
    { weight: 10, reps: 10, sec: 0 },
    { weight: 16, reps: 6, sec: 0 }
  ]);
  assert.deepEqual(r, before);
});

test('use previous workout copies every block without duplicating sets across repeated blocks', () => {
  const r = splitHistory();
  r.logs.push({ id: 'current', date: '2026-12-22', exercises: [
    { exerciseId: 'squat', sets: [{ weight: 0, reps: 8, sec: 0, rpe: 5 }] }
  ] });
  const h = harness(r);
  h.ctx.openLogDialog({ logId: 'current' });
  h.event('#logUseLastBtn', 'click');
  assert.deepEqual(clone(h.ctx.logDraft.exercises[0].sets), [
    { weight: 10, reps: 10, sec: 0, rpe: 5 },
    { weight: 16, reps: 6, sec: 0 }
  ]);

  const r2 = splitHistory();
  r2.logs.push({ id: 'current', date: '2026-12-22', exercises: [
    { exerciseId: 'squat', sets: [{ weight: 1, reps: 1, sec: 0 }] },
    { exerciseId: 'curl', sets: [{ weight: 1, reps: 1, sec: 0 }] },
    { exerciseId: 'squat', sets: [{ weight: 2, reps: 2, sec: 0 }] }
  ] });
  const h2 = harness(r2);
  h2.ctx.openLogDialog({ logId: 'current' });
  h2.event('#logUseLastBtn', 'click');
  assert.deepEqual(clone(h2.ctx.logDraft.exercises.map(b => b.sets.map(s => s.weight))), [[10], [8], [16]]);
});

test('boolean, array and object workout values are not converted into weights or repetitions', () => {
  const invalid = [true, false, [20], [], {}, { valueOf: null }];
  for (const bad of invalid) {
    const r = baseRecords();
    r.logs = [{ id: 'w', date: '2026-12-21', exercises: [
      { exerciseId: 'squat', sets: [{ weight: bad, reps: 10, sec: 0 }] }
    ] }];
    const squat = C.getExercise(r, 'squat');
    const set = r.logs[0].exercises[0].sets[0];
    assert.equal(C.setVolume(squat, set), 0, JSON.stringify(bad));
    assert.equal(C.setMetric(squat, set).value, 0, JSON.stringify(bad));
    const n = C.normalizeRecords(r);
    assert.equal(n.records.logs[0].exercises[0].sets[0].weight, 0, JSON.stringify(bad));
    assert.ok(n.repaired > 0);
    const h = harness(clone(r));
    h.ctx.openLogDialog({ logId: 'w' });
    assert.equal(h.ctx.logDraft.exercises[0].sets[0].weight, 0);
  }
  const r = baseRecords();
  r.logs = [{ id: 'w', date: '2026-12-21', exercises: [
    { exerciseId: 'squat', sets: [
      { weight: '12.5', reps: '8', sec: 0 },
      { weight: 20, reps: 5, sec: 0 },
      { weight: 20, reps: true, sec: [3] }
    ] }
  ] }];
  const n = C.normalizeRecords(r).records;
  assert.deepEqual(n.logs[0].exercises[0].sets, [
    { weight: 12.5, reps: 8, sec: 0 },
    { weight: 20, reps: 5, sec: 0 },
    { weight: 20, reps: 0, sec: 0 }
  ]);
});
