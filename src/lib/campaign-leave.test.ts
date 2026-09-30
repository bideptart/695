import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  AWAY_FALLBACK_REASON,
  LEAVE_CHOICES,
  awayReason,
  leaveBreakReasons,
  leaveDutyChange,
  leaveOutcomeSentence,
} from './campaign-leave';
import type { BreakReason } from './break-reasons';

const reason = (over: Partial<BreakReason>): BreakReason => ({
  id: 'break',
  name: 'Break',
  category: 'break',
  paid: true,
  counts_as_work: false,
  shrinkage: 'planned',
  agent_may_pick: true,
  limit_minutes: 15,
  max_per_day: null,
  built_in: true,
  ...over,
});

const DEFAULTS = [reason({}), reason({ id: 'lunch', name: 'Lunch', category: 'meal', built_in: true })];

test('moving to another campaign changes no duty at all', () => {
  assert.equal(leaveDutyChange({ choice: 'stay', reasons: DEFAULTS }), null);
  assert.equal(leaveOutcomeSentence(null), 'You stay on duty.');
});

test('ending the shift signs the person off duty', () => {
  const change = leaveDutyChange({ choice: 'off_duty', reasons: DEFAULTS });
  assert.deepEqual(change, { action: 'end' });
  assert.match(leaveOutcomeSentence(change), /signed off duty/);
});

test('a break sends the reason that was ticked', () => {
  const change = leaveDutyChange({ choice: 'break', reasonId: 'lunch', reasons: DEFAULTS });
  assert.deepEqual(change, { action: 'break', reason_id: 'lunch', reason: 'Lunch' });
  assert.match(leaveOutcomeSentence(change), /on a break — Lunch/);
});

test('a break with nothing ticked, or an unknown reason, falls back to the first the agent may pick', () => {
  assert.deepEqual(leaveDutyChange({ choice: 'break', reasons: DEFAULTS }), {
    action: 'break',
    reason_id: 'break',
    reason: 'Break',
  });
  assert.deepEqual(leaveDutyChange({ choice: 'break', reasonId: 'made-up', reasons: DEFAULTS }), {
    action: 'break',
    reason_id: 'break',
    reason: 'Break',
  });
});

test('a company whose reasons an agent may not pick still gets a usable break', () => {
  const locked = [reason({ agent_may_pick: false }), reason({ id: 'lunch', name: 'Lunch', agent_may_pick: false })];
  assert.deepEqual(leaveBreakReasons(locked), [{ id: 'break', name: 'Break' }]);
  assert.deepEqual(leaveBreakReasons([]), [{ id: 'break', name: 'Break' }]);
  assert.deepEqual(leaveDutyChange({ choice: 'break', reasons: locked }), {
    action: 'break',
    reason_id: 'break',
    reason: 'Break',
  });
});

test('away from the desk uses the company reason when there is one, and a plain label otherwise', () => {
  assert.deepEqual(awayReason(DEFAULTS), { ...AWAY_FALLBACK_REASON });
  const withOwn = [...DEFAULTS, reason({ id: 'awd', name: 'Away from desk', built_in: false })];
  assert.deepEqual(awayReason(withOwn), { id: 'awd', name: 'Away from desk' });
  assert.deepEqual(leaveDutyChange({ choice: 'away', reasons: withOwn }), {
    action: 'break',
    reason_id: 'awd',
    reason: 'Away from desk',
  });
  assert.deepEqual(leaveDutyChange({ choice: 'away', reasons: DEFAULTS }), {
    action: 'break',
    reason_id: 'away_from_desk',
    reason: 'Away from desk',
  });
});

test('a company that locks duty: leaving works, the duty is never written', () => {
  (['break', 'away', 'off_duty', 'stay'] as const).forEach((choice) => {
    assert.equal(leaveDutyChange({ choice, reasons: DEFAULTS, canChangeOwn: false }), null, choice);
  });
});

test('the four answers are offered in a deliberate order, break first and switching last', () => {
  assert.deepEqual(
    LEAVE_CHOICES.map((c) => c.choice),
    ['break', 'away', 'off_duty', 'stay'],
  );
  LEAVE_CHOICES.forEach((c) => {
    assert.ok(c.label.length > 0 && c.detail.length > 0, c.choice);
  });
});
