import type { RowDataPacket } from 'mysql2/promise';
import { control } from '../db/pool';
import { rows } from '../db/query';

export interface AllowlistEntry extends RowDataPacket {
  uuid: string;
  cidr: string;
  label: string | null;
  active: number;
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    out = (out << 8) | n;
  }
  return out >>> 0;
}

function expandIpv6(ip: string): bigint | null {
  const bare = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (bare.includes('.') && !bare.includes(':')) {
    const v4 = ipv4ToInt(bare);
    return v4 === null ? null : BigInt(v4);
  }
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':').filter((s) => s !== '') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':').filter((s) => s !== '') : [];
  const missing = 8 - head.length - tail.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  let out = 0n;
  for (const g of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    out = (out << 16n) | BigInt(parseInt(g, 16));
  }
  return out;
}

/** True when `ip` falls inside `cidr`. Handles IPv4, IPv6 and ::ffff: mapped addresses. */
export function ipInCidr(ip: string, cidr: string): boolean {
  const [network, bitsText] = cidr.split('/');
  if (!network) return false;
  const isV4 = network.includes('.') && !network.includes(':');

  if (isV4) {
    const candidate = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
    const a = ipv4ToInt(candidate);
    const b = ipv4ToInt(network);
    if (a === null || b === null) return false;
    const bits = bitsText === undefined ? 32 : Number(bitsText);
    if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false;
    if (bits === 0) return true;
    const mask = bits === 32 ? 0xffffffff : (0xffffffff << (32 - bits)) >>> 0;
    return (a & mask) >>> 0 === (b & mask) >>> 0;
  }

  const a = expandIpv6(ip);
  const b = expandIpv6(network);
  if (a === null || b === null) return false;
  const bits = bitsText === undefined ? 128 : Number(bitsText);
  if (!Number.isInteger(bits) || bits < 0 || bits > 128) return false;
  if (bits === 0) return true;
  const mask = ((1n << BigInt(bits)) - 1n) << BigInt(128 - bits);
  return (a & mask) === (b & mask);
}

export interface AllowlistDecision {
  allowed: boolean;
  reason: 'ALLOWLIST_EMPTY' | 'ALLOWLIST_MATCH' | 'IP_NOT_ALLOWED';
  matched: string | null;
}

/** An empty or all-inactive list means allow. Documented in the README. */
export function decideAllowlist(ip: string, entries: readonly AllowlistEntry[]): AllowlistDecision {
  const active = entries.filter((e) => e.active === 1);
  if (active.length === 0) return { allowed: true, reason: 'ALLOWLIST_EMPTY', matched: null };
  for (const entry of active) {
    if (ipInCidr(ip, entry.cidr)) {
      return { allowed: true, reason: 'ALLOWLIST_MATCH', matched: entry.cidr };
    }
  }
  return { allowed: false, reason: 'IP_NOT_ALLOWED', matched: null };
}

export async function loadAllowlist(): Promise<AllowlistEntry[]> {
  return rows<AllowlistEntry>(
    control(),
    'SELECT uuid, cidr, label, active FROM admin_ip_allowlist ORDER BY id ASC',
  );
}
