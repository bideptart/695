/* How a queue routed one call, as the CDR writer stored it in `call_flow`.
 *
 * Written by /opt/cdr-ingest.py from the cc_route_* stamps the queue script
 * sets on every answer from the agent picker; the values are those of the
 * last answer - the one that produced the agent who picked up, or the last
 * before the queue gave up. Older calls, and calls outside a queue, have
 * nothing here. */
export interface CallRoutingRecord {
  round: number | null;
  rounds: number | null;
  skills: string[];
  caller: string[];
  bar: number | null;
  dropped: boolean;
  waived: boolean;
  held: number;
  polls: number;
  priority: number | null;
  reason: string;
}

export const parseCallRoutingRecord = (raw: unknown): CallRoutingRecord | null => {
  if (!raw) return null;
  let value: any = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || !('polls' in value)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String).filter(Boolean) : []);
  return {
    round: num(value.round),
    rounds: num(value.rounds),
    skills: list(value.skills),
    caller: list(value.caller),
    bar: num(value.bar),
    dropped: Boolean(value.dropped),
    waived: Boolean(value.waived),
    held: num(value.held) ?? 0,
    polls: num(value.polls) ?? 0,
    priority: num(value.priority),
    reason: String(value.reason || ''),
  };
};

/* One line, for a table cell: "Round 2 of 3 · Accounting at 3+ stars · Spanish (caller)". */
export const describeCallRouting = (record: CallRoutingRecord | null): string => {
  if (!record) return '';
  const parts: string[] = [];
  if (record.round && record.rounds) parts.push(`Round ${record.round} of ${record.rounds}`);
  if (record.skills.length) {
    const bar = record.bar && record.bar > 1 ? ` at ${record.bar}+ stars` : '';
    parts.push(`${record.skills.join(', ')}${bar}`);
  }
  if (record.caller.length) parts.push(`${record.caller.join(', ')} (caller's choice)`);
  if (record.dropped) parts.push('skill requirement dropped');
  else if (record.waived) parts.push('nobody held the skill');
  if (record.held > 0) parts.push(`held for another caller ${record.held}×`);
  return parts.join(' · ');
};

export const PRIORITY_WORD: Record<number, string> = { 1: 'Low', 5: 'Normal', 8: 'High', 10: 'Urgent' };
