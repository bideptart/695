/* Reports › Adherence asks campaign-api for real figures: every published day
   (no-shows included) and each activity code's category. Built from
   src/lib/workforce.ts by scripts/test-core-regressions.mjs. */
const assert = require('node:assert/strict');
const w = require('./workforce.build.cjs');

const reasons = [
  { id: 'lunch', name: 'Lunch', category: 'meal' },
  { id: 'Vacation', name: 'Vacation', category: 'time_off' },
  { id: 'bad id!', name: 'Bad', category: 'break' },
  { id: 'train', name: 'Training', category: 'training' },
];
assert.deepEqual(w.activityCategoriesOf(reasons), { lunch: 'meal', vacation: 'time_off', train: 'training' });
assert.deepEqual(w.activityCategoriesOf([]), {});

const req = w.adherenceRequest('2026-10-10', '2026-10-16', reasons);
assert.equal(req.date_from, '2026-10-10');
assert.equal(req.date_to, '2026-10-16');
assert.equal(req.include_scheduled, true);
assert.equal(req.activity_categories.vacation, 'time_off');

assert.equal(w.adherenceText({ adherence: 95.8 }), '95.8%');
assert.equal(w.adherenceText({ adherence: 0 }), '0%');
assert.equal(w.adherenceText({ adherence: null, adherence_reason: 'needs schedules' }), 'Needs schedules');
assert.equal(w.adherenceText({ adherence: null }), 'Needs schedules');
assert.equal(w.adherenceText({ adherence: null, adherence_reason: 'not started yet' }), 'Not started yet');
assert.equal(w.adherenceText({ adherence: null, adherence_reason: 'nothing scheduled' }), 'Nothing scheduled');
console.log('workforce adherence request: ok');
