import { describe, expect, it } from 'vitest';
import { toCallRow } from './call-list-column';

const row = (destination: string) => ({
  uuid: 'u1',
  direction: 'outbound',
  caller_id_number: '1000',
  destination_number: destination,
  start_stamp: '2026-09-21 11:20:14',
  count: 1,
});

describe('call list rows that are not a person', () => {
  it('a merge logged against the conference name reads as a conference call', () => {
    const r = toCallRow(
      row('9d50c574-d00a-447f-ad92-e5f049c6a3ec_98f56532-bd7e-413b-be37-acbaf6c4c9a0'),
      {},
    );
    expect(r.name).toBe('Conference call');
    expect(r.detail).toBe('Merged call');
    expect(r.isDirectoryMatch).toBe(true);
  });

  it('*99<ext> reads as that person’s voicemail', () => {
    const r = toCallRow(row('*998706'), {}, (n) => (n === '8706' ? 'Neel Sahani' : n));
    expect(r.name).toBe('Voicemail · Neel Sahani');
    expect(r.detail).toBe('Ext 8706');
  });

  it('the other leg of a merge is tagged Merged call under its own number', () => {
    const r = toCallRow({ ...row('919004583988'), forward_type: 'CONFERENCE', forward_value: '9d50c574-d00a-447f-ad92-e5f049c6a3ec_98f' }, {});
    expect(r.topic).toBe('Merged call');
    expect(r.detail).toBeUndefined();
  });

  it('an ordinary number is unchanged', () => {
    const r = toCallRow(row('+919004583988'), {});
    expect(r.name).toBe('Unknown Contact');
    expect(r.detail).toBeUndefined();
    expect(r.isDirectoryMatch).toBe(false);
  });
});
