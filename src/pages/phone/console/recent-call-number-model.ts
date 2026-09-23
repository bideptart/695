import { normalizeCallNumber, pickCounterpartNumber } from '@/lib/call-number';
import { callTimeText } from '@/lib/call-log-outcome';
import { toMillis } from '@/lib/platform-clock';

export type RecentCallNumber = {
  number: string;
  name: string;
  time: string;
};

const dialable = (value: unknown) => {
  const number = normalizeCallNumber(value).replace(/[^0-9+*#]/g, '');
  return /^[+0-9*#]{3,20}$/.test(number) ? number : '';
};
const digits = (value: unknown) => String(value ?? '').replace(/\D/g, '');

/** Mirrors tenant-api's ownCallsOnly fields; never infer ownership from caller ID. */
export const belongsToAgent = (row: any, extension: string) => {
  if (!extension) return false;
  const members = String(row?.members || '').split(',').map((part) => part.trim());
  return members.includes(extension) || [row?.extension, row?.destination_number, row?.forward_value]
    .some((value) => normalizeCallNumber(value) === extension);
};

/** Select the latest owned leg of each call group, then order distinct destinations. */
export const pickRecentCallNumbers = (
  rows: any[], extension: string, query: string, excludeNumbers: string[], timeZone: string,
): RecentCallNumber[] => {
  if (!extension) return [];
  const excluded = new Set(excludeNumbers.map(digits).filter(Boolean));
  const q = query.trim().toLowerCase();
  const latestByNumber = new Map<string, RecentCallNumber & { stamp: number }>();
  for (const group of Array.isArray(rows) ? rows : []) {
    const logs = Array.isArray(group?.call_logs) && group.call_logs.length ? group.call_logs : [group];
    for (const log of logs) {
      if (!belongsToAgent(log, extension)) continue;
      const caller = normalizeCallNumber(log?.caller_id_number);
      const destination = normalizeCallNumber(log?.destination_number);
      const counterpart = caller === extension && destination ? destination
        : destination === extension && caller ? caller : pickCounterpartNumber(log);
      const number = dialable(counterpart);
      const key = digits(number);
      if (!number || !key || key === extension || excluded.has(key)) continue;
      const rawName = String(log?.contact_name || '').trim();
      const name = rawName && rawName.toLowerCase() !== 'unknown' ? rawName : number;
      if (q && !`${name} ${number}`.toLowerCase().includes(q)) continue;
      const stamp = toMillis(log?.start_stamp) || 0;
      if ((latestByNumber.get(key)?.stamp || 0) > stamp) continue;
      latestByNumber.set(key, {
        number, name, time: callTimeText(log?.start_stamp, timeZone), stamp,
      });
    }
  }
  return [...latestByNumber.values()]
    .sort((a, b) => b.stamp - a.stamp)
    .slice(0, 8)
    .map(({ number, name, time }) => ({ number, name, time }));
};
