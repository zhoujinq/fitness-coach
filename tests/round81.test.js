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
  r.measurements = [];
  return r;
}

function editor(records, draft, editingLogId) {
  const listeners = {};
  const fields = {
    '#logDate': { value: draft.date || '' },
    '#logDay': { value: draft.dayId || 'dayA' },
    '#logNote': { value: draft.note || '' }
  };
  let cards = [];
  const ctx = {
    Core: C, records, logDraft: clone(draft), editingLogId: editingLogId || null,
    selectedWeek: '', errors: [],
    $: (sel, root) => root ? (root.fields[sel] || null) : (fields[sel] || elementFor(sel)),
    $$: (sel, root) => {
      if (sel === '#logExerciseEditor .log-ex-card') return cards;
      if (sel === '.log-set-row' && root) return root.rows;
      throw new Error('unexpected selector ' + sel);
    },
    esc: v => String(v == null ? '' : v),
    renderLogEditorFromDraft: () => render(),
    updateAddExerciseOptions() {}, updateDraftPreview() {},
    persistRecords() {}, scheduleAutoPush() {}, setView() {},
    showToast() {}, hideLogError() {},
    showLogError(msg) { ctx.errors.push(msg); }
  };
  const generic = {};
  function elementFor(sel) {
    if (!generic[sel]) {
      generic[sel] = {
        innerHTML: '', open: false, close() {},
        addEventListener(type, fn) { listeners[sel + ':' + type] = fn; }
      };
    }
    return generic[sel];
  }
  function render() {
    // Build the visible cards in the same order as the real editor, skipping unknown exercises.
    cards = [];
    ctx.logDraft.exercises.forEach(block => {
      const ex = C.getExercise(ctx.records, block.exerciseId);
      if (!ex) return;
      const card = {
        dataset: { ex: ex.id },
        rows: [], fields: {}
      };
      card.rows = (block.sets || []).map((s, i) => {
        const row = {
          dataset: { setIndex: String(i) },
          fields: {
            '.set-weight': { value: String(C.num(s.weight)) },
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
    extract('  function readDraftFromDom()', '  function updateDraftPreview()') +
    extract("    $('#logExerciseEditor').addEventListener('click'", "    $('#logAddExerciseBtn').addEventListener('click'"),
    ctx
  );
  render();
  return {
    ctx,
    click(button, cardIndex, rowIndex) {
      const card = cards[cardIndex];
      const row = rowIndex === undefined ? null : card.rows[rowIndex];
      const target = {
        closest(sel) {
          if (sel === button) return {};
          if (sel === '.log-ex-card') return card;
          if (sel === '.log-set-row') return row;
          return null;
        }
      };
      listeners['#logExerciseEditor:click']({ target });
    },
    draft() { return clone(ctx.logDraft); }
  };
}

function splitDraft() {
  return {
    date: '2026-12-21', dayId: 'dayA', note: '',
    exercises: [
      { exerciseId: 'unknown-custom', sets: [{ weight: 1, reps: 1, sec: 0 }] },
      { exerciseId: 'squat', sets: [{ weight: 10, reps: 10, sec: 0 }, { weight: 10, reps: 9, sec: 0 }] },
      { exerciseId: 'curl', sets: [{ weight: 8, reps: 8, sec: 0 }] },
      { exerciseId: 'squat', sets: [{ weight: 16, reps: 5, sec: 0 }, { weight: 16, reps: 4, sec: 0 }] }
    ]
  };
}

test('removing one exercise block keeps other blocks of the same exercise', () => {
  const e = editor(baseRecords(), splitDraft());
  e.click('.remove-ex-btn', 2);
  const blocks = e.draft().exercises;
  assert.deepEqual(blocks.map(b => b.exerciseId), ['squat', 'curl']);
  assert.deepEqual(blocks[0].sets, splitDraft().exercises[1].sets);
});

test('adding and removing sets changes only the clicked block of a repeated exercise', () => {
  const added = editor(baseRecords(), splitDraft());
  added.click('.add-set-btn', 2);
  let blocks = added.draft().exercises;
  assert.deepEqual(blocks.map(b => b.exerciseId), ['squat', 'curl', 'squat']);
  assert.deepEqual(blocks[0].sets, splitDraft().exercises[1].sets);
  assert.deepEqual(blocks[2].sets, [
    { weight: 16, reps: 5, sec: 0 },
    { weight: 16, reps: 4, sec: 0 },
    { weight: 16, reps: 4, sec: 0 }
  ]);

  const removed = editor(baseRecords(), splitDraft());
  removed.click('.remove-set-btn', 2, 0);
  blocks = removed.draft().exercises;
  assert.deepEqual(blocks[0].sets, splitDraft().exercises[1].sets);
  assert.deepEqual(blocks[2].sets, [{ weight: 16, reps: 4, sec: 0 }]);
});

test('next-session suggestion considers every block of the same exercise in the latest log', () => {
  const r = baseRecords();
  r.logs = [
    { id: 'old', date: '2026-12-20', exercises: [{ exerciseId: 'squat', sets: [{ weight: 10, reps: 8 }] }] },
    { id: 'new', date: '2026-12-21', exercises: [
      { exerciseId: 'squat', sets: [null, { weight: 8, reps: 8 }] },
      { exerciseId: 'curl', sets: [{ weight: 20, reps: 20 }] },
      { exerciseId: 'squat', sets: [{ weight: 16, reps: 12 }] }
    ] }
  ];
  const before = clone(r);
  const plan = { repMin: 8, repMax: 12, sets: 4 };
  const s = C.suggestNext(r, 'squat', plan);
  assert.equal(s.lastText, '上次 16 kg × 12 (12/21)');
  assert.equal(s.nextWeight, 18);
  assert.deepEqual(r, before);
});

test('next-session suggestion uses a later block when the first block of that exercise is empty or invalid', () => {
  for (const first of [[], [{ weight: 'unknown', reps: 10 }], null]) {
    const r = baseRecords();
    r.logs = [
      { id: 'old', date: '2026-12-20', exercises: [{ exerciseId: 'squat', sets: [{ weight: 10, reps: 8 }] }] },
      { id: 'new', date: '2026-12-21', exercises: [
        { exerciseId: 'squat', sets: first },
        { exerciseId: 'squat', sets: [{ weight: '14', reps: '9' }] }
      ] }
    ];
    const s = C.suggestNext(r, 'squat', { repMin: 8, repMax: 12 });
    assert.equal(s.lastText, '上次 14 kg × 9 (12/21)', JSON.stringify(first));
    assert.equal(s.nextWeight, 14);
  }
});

test('current weight and body fat use the latest measurement that recorded each value', () => {
  const r = baseRecords();
  r.profile.weightKg = 57;
  r.profile.bodyFatPct = 15;
  r.measurements = [
    { id: 'm3', date: '2026-12-27', waist: 74, weightKg: null, bodyFatPct: '' },
    { id: 'm1', date: '2026-12-20', weightKg: 58, bodyFatPct: 14.5 },
    { id: 'm2', date: '2026-12-25', weightKg: '59.5', bodyFatPct: null }
  ];
  r.measurements = C.normalizeRecords(r).records.measurements;
  const before = clone(r);
  const p = C.effectiveProfile(r);
  assert.equal(p.weightKg, 59.5);
  assert.equal(p.bodyFatPct, 14.5);
  assert.equal(p.bmi, C.round2(C.calcBMI(r.profile.heightCm, 59.5)));
  assert.deepEqual(r, before);
});
