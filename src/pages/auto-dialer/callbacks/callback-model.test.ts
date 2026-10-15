import { describe, expect, it } from 'vitest';
import {
  attemptWords,
  changeRefusal,
  lastChangeWords,
  mergeCallbacks,
  phoneKey,
  type CallbackList,
  type LeadCallback,
} from './callback-model';

const NOW = new Date('2026-10-12T10:00:00Z');
const ME = { uuid: 'u-ka', extension: '1001' };

const lead = (over: Partial<LeadCallback> = {}): LeadCallback => ({
  id: 'l1',
  campaignId: 'c1',
  contactName: 'Priya Sharma',
  contactNumber: '+91 98200 12345',
  at: '2026-10-12T10:20:00Z',
  ownerExtension: '1001',
  ownerName: 'Kamran Ansari',
  ownerUuid: 'u-ka',
  bookedBy: 'u-ka',
  bookedByName: 'Kamran Ansari',
  passedBy: null,
  passedByName: null,
  attempts: 2,
  attemptsLeft: 1,
  note: 'Call me after lunch',
  heldBy: null,
  lastChange: null,
  ...over,
});

const list = (rows: LeadCallback[]): CallbackList => ({
  scope: 'mine',
  reach: 'own',
  me: { user_uuid: 'u-ka', extension: '1001' },
  rows,
  campaigns: [
    {
      id: 'c1',
      name: 'Renewals Q4',
      dialMethod: 'PREVIEW',
      timezone: 'Asia/Kolkata',
      agentOwnedRecords: false,
      members: [
        { user_uuid: 'u-ka', name: 'Kamran Ansari', extension: '1001' },
        { user_uuid: 'u-vg', name: 'Vivek Gupta', extension: '1002' },
      ],
    },
  ],
});

const task = (over: any = {}) => ({
  _id: 't1',
  category: 'TASK',
  mode: 'CALL',
  source: 'LEAD',
  status: 'PENDING',
  startTime: '2026-10-12T10:20:00Z',
  details: { contactName: 'Priya Sharma', contactPhone: '09820012345' },
  ...over,
});

describe('My callbacks rows', () => {
  it('matches a phone however it was written', () => {
    expect(phoneKey('+91 98200 12345')).toBe(phoneKey('09820012345'));
    expect(phoneKey('')).toBe('');
  });

  it('without the server list, shows the reminders alone (and nothing for Team)', () => {
    const rows = mergeCallbacks([task()], null, ME, NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('task');
    expect(rows[0].stale).toBe(false);
    expect(mergeCallbacks([task()], null, ME, NOW, 'team')).toEqual([]);
  });

  it('reads a campaign callback from its lead and carries the matching reminder', () => {
    const rows = mergeCallbacks([task()], list([lead()]), ME, NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0].kind).toBe('lead');
    expect(rows[0].taskId).toBe('t1');
    expect(rows[0].owner).toBe('me');
    expect(rows[0].onTeam).toBe(true);
    expect(rows[0].state).toBe('due');
    expect(rows[0].zone).toBe('Asia/Kolkata');
    expect(attemptWords(rows[0].lead)).toBe('attempt 2 of 3');
  });

  it('marks a campaign reminder whose lead is gone as reminder-only, and keeps queue reminders', () => {
    const rows = mergeCallbacks(
      [task(), task({ _id: 't2', source: 'QUEUE', details: { contactPhone: '5550100' } })],
      list([]),
      ME,
      NOW,
    );
    expect(rows.find((r) => r.id === 't1')?.stale).toBe(true);
    expect(rows.find((r) => r.id === 't2')?.stale).toBe(false);
  });

  it('names the team pool and someone else as owners', () => {
    const rows = mergeCallbacks(
      [],
      list([
        lead({ id: 'a', ownerExtension: null, ownerName: null, bookedBy: 'u-ka' }),
        lead({ id: 'b', ownerExtension: '1002', ownerName: 'Vivek Gupta', passedBy: 'u-ka' }),
        lead({ id: 'c', ownerExtension: '1002', ownerName: 'Vivek Gupta', bookedBy: 'u-vg' }),
      ]),
      ME,
      NOW,
    );
    const [a, b, c] = ['a', 'b', 'c'].map((id) => rows.find((r) => r.id === id)!);
    expect(a.owner).toBe('team');
    expect(b.owner).toBe('other');
    expect(b.ownerName).toBe('Vivek Gupta');
    // an agent: their pool booking and their hand-on are theirs; a teammate's is not
    expect(changeRefusal(a, 'own')).toBe('');
    expect(changeRefusal(b, 'own')).toBe('');
    expect(changeRefusal(c, 'own')).not.toBe('');
    // a supervisor: everything in the company
    expect(changeRefusal(c, 'company')).toBe('');
  });

  it('words the last change', () => {
    const rows = mergeCallbacks(
      [],
      list([
        lead({
          ownerExtension: '1002',
          ownerName: 'Vivek Gupta',
          lastChange: { at: null, by: 'u-ka', byName: 'Kamran Ansari', action: 'given', text: null },
        }),
      ]),
      ME,
      NOW,
    );
    expect(lastChangeWords(rows[0], NOW)).toBe('Given to Vivek Gupta by Kamran Ansari');
  });
});

describe('re-booking words', () => {
  it('names where a lead stands and the re-book change', async () => {
    const { leadStatusWords, campaignNotRunningWords } = await import('./callback-model');
    expect(leadStatusWords('ATTEMPT_LIMIT_EXHAUSTED')).toBe('Out of attempts');
    expect(leadStatusWords('COMPLETED')).toBe('Finished');
    expect(campaignNotRunningWords({ ...list([]).campaigns[0], campaignStatus: 'COMPLETED' })).toBe(
      'Renewals Q4 has finished: the dialler offers it only once a supervisor starts the campaign again.',
    );
    expect(campaignNotRunningWords({ ...list([]).campaigns[0], campaignStatus: 'PROCESSING' })).toBe('');
    const rows = mergeCallbacks(
      [],
      list([lead({ lastChange: { at: null, by: 'u-ka', byName: 'Kamran Ansari', action: 'rebooked', text: null } })]),
      ME,
      NOW,
    );
    expect(lastChangeWords(rows[0], NOW)).toBe('Booked back into the dialler by Kamran Ansari');
  });
});
