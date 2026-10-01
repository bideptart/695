import {parsePhoneNumberFromString} from 'libphonenumber-js';

export function prettyNumber(raw?: string): string {
  const v = String(raw ?? '').trim();
  if (!v) {
    return 'Unknown';
  }
  /* An extension is 3 or 4 digits and is not a phone number; running it
     through the international parser turns "1010" into nonsense. */
  if (/^\d{2,5}$/.test(v)) {
    return v;
  }
  try {
    const parsed = parsePhoneNumberFromString(v.startsWith('+') ? v : `+${v}`);
    return parsed?.formatInternational() ?? v;
  } catch {
    return v;
  }
}

export function duration(seconds?: number): string {
  const s = Math.max(0, Math.floor(seconds ?? 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }
  return `${m}:${String(r).padStart(2, '0')}`;
}

export function shortWhen(value?: string): string {
  if (!value) {
    return '';
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    return '';
  }
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) {
    return d.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
  }
  return d.toLocaleDateString([], {day: 'numeric', month: 'short'});
}

export function initialsOf(name?: string, fallback?: string): string {
  const source = (name ?? '').trim() || (fallback ?? '').trim();
  if (!source) {
    return '?';
  }
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}
