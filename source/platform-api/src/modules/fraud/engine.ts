// The fraud tick: load the window from the ledgers, run the pure rules, write
// deduplicated alerts, and optionally ask PA-1 to restrict the company.
//
// Automatic restriction is per rule and ships OFF. When it is on, it goes
// through PA-1's company state service, so the change is audited exactly like a
// human one.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { config } from '../../config/env';
import { control, main } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { placeHold } from '../company/service';
import { canonicalJson, collate, parseJson, tableExists, toMicros } from '../rollups/pa8-common';
import {
  DEFAULT_RULES,
  evaluate,
  type HighCostEntry,
  type LedgerCall,
  type RuleConfig,
  type RuleContext,
  type RuleHit,
  type SpendCap,
} from './rules';

export interface TickOptions {
  now?: Date;
  /** How far back the window reaches. Default 60 minutes. */
  windowMinutes?: number;
  /** Baseline is this company's mean daily spend over the preceding days. */
  baselineDays?: number;
}

export interface TickResult {
  runUuid: string;
  windowFrom: string;
  windowTo: string;
  rowsExamined: number;
  alertsRaised: number;
  alertsRepeated: number;
  autoRestricted: string[];
  source: string;
  available: boolean;
  reason: string | null;
}

export async function seedDefaultRules(): Promise<void> {
  for (const rule of DEFAULT_RULES) {
    await exec(
      control(),
      `INSERT INTO fraud_rule (rule_key, name, description, enabled, severity, params,
         dedupe_minutes, auto_restrict)
       VALUES (?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description)`,
      [
        rule.ruleKey,
        rule.ruleKey.replace(/_/g, ' '),
        `Default thresholds for ${rule.ruleKey.replace(/_/g, ' ')}.`,
        rule.enabled ? 1 : 0,
        rule.severity,
        canonicalJson(rule.params),
        rule.dedupeMinutes,
        rule.autoRestrict ? 1 : 0,
      ],
    );
  }
}

async function loadRules(): Promise<Map<string, RuleConfig>> {
  const found = await rows<RowDataPacket>(control(), 'SELECT * FROM fraud_rule');
  const out = new Map<string, RuleConfig>();
  for (const r of found) {
    out.set(String(r['rule_key']), {
      ruleKey: String(r['rule_key']),
      enabled: Number(r['enabled']) === 1,
      severity: String(r['severity']) as RuleConfig['severity'],
      dedupeMinutes: Number(r['dedupe_minutes']),
      autoRestrict: Number(r['auto_restrict']) === 1,
      params: parseJson<Record<string, number>>(r['params'] as string | null, {}),
    });
  }
  return out;
}

export async function loadHighCost(now: Date): Promise<HighCostEntry[]> {
  const found = await rows<RowDataPacket>(
    control(),
    `SELECT prefix, risk, label FROM fraud_destination_list
      WHERE effective_from <= ? AND (effective_to IS NULL OR effective_to >= ?)`,
    [now, now],
  );
  return found.map((r) => ({
    prefix: String(r['prefix']),
    risk: String(r['risk']) as 'high' | 'blocked',
    label: String(r['label'] ?? ''),
  }));
}

async function loadSpendCaps(): Promise<Map<string, SpendCap>> {
  const found = await rows<RowDataPacket>(control(), 'SELECT * FROM company_spend_cap');
  const out = new Map<string, SpendCap>();
  for (const r of found) {
    out.set(String(r['company_uuid']), {
      capMicros: Number(r['cap_micros']),
      window: String(r['cap_window']) as 'day' | 'month',
      alertAtPct: Number(r['alert_at_pct']),
      action: String(r['action']) as 'alert' | 'restrict',
      enabled: Number(r['enabled']) === 1,
    });
  }
  return out;
}

async function loadCalls(from: Date, to: Date): Promise<LedgerCall[]> {
  const found = await rows<RowDataPacket>(
    main(),
    `SELECT id, company_uuid, start_stamp, COALESCE(direction,'') AS direction,
            COALESCE(destination,'') AS destination, klass, iso2, minutes, billsec,
            COALESCE(would_charge, 0) AS would_charge
       FROM usage_meter
      WHERE start_stamp >= ? AND start_stamp <= ?
      ORDER BY start_stamp ASC`,
    [from, to],
  );
  return found
    .filter((r) => r['company_uuid'] !== null && r['company_uuid'] !== '')
    .map((r) => ({
      id: Number(r['id']),
      companyUuid: String(r['company_uuid']),
      startStamp: new Date(r['start_stamp'] as Date),
      direction: String(r['direction']),
      destination: String(r['destination']),
      klass: String(r['klass']),
      iso2: (r['iso2'] as string | null) ?? null,
      minutes: Number(r['minutes']),
      billsec: Number(r['billsec']),
      wouldChargeMicros: toMicros(r['would_charge'] as string | number | null),
    }));
}

async function loadBaselines(before: Date, days: number): Promise<Map<string, number>> {
  const since = new Date(before.getTime() - days * 86_400_000);
  const found = await rows<RowDataPacket>(
    main(),
    `SELECT company_uuid, SUM(COALESCE(would_charge,0)) AS total
       FROM usage_meter WHERE start_stamp >= ? AND start_stamp < ?
      GROUP BY company_uuid`,
    [since, before],
  );
  const out = new Map<string, number>();
  for (const r of found) {
    if (r['company_uuid'] === null) continue;
    out.set(String(r['company_uuid']), toMicros(r['total'] as string | number | null) / days);
  }
  return out;
}

async function loadCompanyAges(companyUuids: readonly string[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  for (const uuid of new Set(companyUuids)) {
    const row = await one<RowDataPacket>(
      main(),
      `SELECT created_at FROM companies WHERE ${collate('uuid')} = ${collate('?')}`,
      [uuid],
    );
    if (row !== null && row['created_at'] !== null) out.set(uuid, new Date(row['created_at'] as Date));
  }
  return out;
}

async function loadCapWindowSpend(
  caps: ReadonlyMap<string, SpendCap>,
  now: Date,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (const [uuid, cap] of caps) {
    const from =
      cap.window === 'day'
        ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
        : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const row = await one<RowDataPacket>(
      main(),
      `SELECT SUM(COALESCE(would_charge,0)) AS total FROM usage_meter
        WHERE ${collate('company_uuid')} = ${collate('?')} AND start_stamp >= ? AND start_stamp <= ?`,
      [uuid, from, now],
    );
    out.set(uuid, toMicros(row?.['total'] as string | number | null));
  }
  return out;
}

/** Writes one hit, folding it into an existing alert if it is inside the dedupe window. */
async function recordHit(hit: RuleHit, dedupeMinutes: number, now: Date): Promise<'raised' | 'repeated'> {
  const existing = await one<RowDataPacket>(
    control(),
    'SELECT uuid, last_seen_at, status FROM fraud_alert WHERE dedupe_key = ?',
    [hit.dedupeKey],
  );

  if (existing !== null) {
    const lastSeen = new Date(existing['last_seen_at'] as Date);
    const insideWindow = now.getTime() - lastSeen.getTime() <= dedupeMinutes * 60_000;
    await exec(
      control(),
      `UPDATE fraud_alert SET occurrences = occurrences + 1, last_seen_at = ?, detail = ?,
         status = CASE WHEN status = 'resolved' AND ? = 0 THEN 'open' ELSE status END
       WHERE uuid = ?`,
      [hit.lastSeenAt, canonicalJson(hit.detail), insideWindow ? 1 : 0, existing['uuid']],
    );
    await exec(
      control(),
      'INSERT INTO fraud_alert_event (alert_uuid, occurred_at, kind, detail) VALUES (?,?,?,?)',
      [existing['uuid'], now, 'repeated', canonicalJson(hit.detail)],
    );
    return 'repeated';
  }

  const uuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO fraud_alert (uuid, rule_key, company_uuid, severity, status, title, detail,
       dedupe_key, occurrences, first_seen_at, last_seen_at)
     VALUES (?,?,?,?, 'open', ?,?,?,1,?,?)`,
    [
      uuid,
      hit.ruleKey,
      hit.companyUuid,
      hit.severity,
      hit.title,
      canonicalJson(hit.detail),
      hit.dedupeKey,
      hit.firstSeenAt,
      hit.lastSeenAt,
    ],
  );
  await exec(
    control(),
    'INSERT INTO fraud_alert_event (alert_uuid, occurred_at, kind, detail) VALUES (?,?,?,?)',
    [uuid, now, 'raised', canonicalJson(hit.detail)],
  );
  return 'raised';
}

export async function runFraudTick(options: TickOptions = {}): Promise<TickResult> {
  const now = options.now ?? new Date();
  const windowMinutes = options.windowMinutes ?? 60;
  const baselineDays = options.baselineDays ?? 14;
  const windowFrom = new Date(now.getTime() - windowMinutes * 60_000);
  const runUuid = randomUUID();

  if (!(await tableExists(config().db.mainDatabase, 'usage_meter'))) {
    return {
      runUuid,
      windowFrom: windowFrom.toISOString(),
      windowTo: now.toISOString(),
      rowsExamined: 0,
      alertsRaised: 0,
      alertsRepeated: 0,
      autoRestricted: [],
      source: 'none',
      available: false,
      reason: 'usage_meter does not exist here, so there is nothing to detect fraud in.',
    };
  }

  await exec(
    control(),
    `INSERT INTO fraud_run (uuid, started_at, window_from, window_to, status)
     VALUES (?,?,?,?, 'running')`,
    [runUuid, now, windowFrom, now],
  );

  const calls = await loadCalls(windowFrom, now);
  const rules = await loadRules();
  const caps = await loadSpendCaps();
  const ctx: RuleContext = {
    now,
    windowFrom,
    windowTo: now,
    calls,
    highCost: await loadHighCost(now),
    baselineDailySpendMicros: await loadBaselines(windowFrom, baselineDays),
    companyCreatedAt: await loadCompanyAges(calls.map((c) => c.companyUuid)),
    spendInCapWindowMicros: await loadCapWindowSpend(caps, now),
    spendCaps: caps,
    rules: rules.size > 0 ? rules : new Map(DEFAULT_RULES.map((r) => [r.ruleKey, r])),
  };

  const hits = evaluate(ctx);
  let raised = 0;
  let repeated = 0;
  const autoRestricted: string[] = [];

  for (const hit of hits) {
    const rule = ctx.rules.get(hit.ruleKey);
    const outcome = await recordHit(hit, rule?.dedupeMinutes ?? 60, now);
    if (outcome === 'raised') raised += 1;
    else repeated += 1;

    if (outcome === 'raised' && hit.autoRestrict) {
      // The fraud engine holds its own reason. A dunning reversal lifts the
      // dunning hold and leaves this one standing, which is the point.
      const changed = await placeHold({
        companyUuid: hit.companyUuid,
        source: 'fraud',
        status: 'RESTRICTED',
        reason: hit.ruleKey,
        refType: 'fraud_alert',
        refId: hit.dedupeKey,
      })
        .then((state) => state.status === 'RESTRICTED' || state.status === 'SUSPENDED' || state.status === 'CANCELLED')
        .catch(() => false);
      await exec(
        control(),
        `UPDATE fraud_alert SET auto_action = ? WHERE dedupe_key = ?`,
        [changed ? 'restricted' : 'restrict_failed', hit.dedupeKey],
      );
      if (changed) autoRestricted.push(hit.companyUuid);
    }
  }

  await exec(
    control(),
    `UPDATE fraud_run SET finished_at = NOW(3), rows_examined = ?, alerts_raised = ?,
       alerts_repeated = ?, status = 'complete' WHERE uuid = ?`,
    [calls.length, raised, repeated, runUuid],
  );

  return {
    runUuid,
    windowFrom: windowFrom.toISOString(),
    windowTo: now.toISOString(),
    rowsExamined: calls.length,
    alertsRaised: raised,
    alertsRepeated: repeated,
    autoRestricted,
    source: 'mycountrymobile_db.usage_meter with fraud_destination_list',
    available: true,
    reason: null,
  };
}
