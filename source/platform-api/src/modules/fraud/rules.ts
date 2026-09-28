// The fraud rules, as pure functions (pack I1, C8).
//
// Nothing here reads a database or looks at the clock. Everything arrives in
// the context, including `now`, so a test can drive the whole engine with a
// fake clock and synthetic ledger rows.

export interface LedgerCall {
  id: number;
  companyUuid: string;
  startStamp: Date;
  direction: string;
  destination: string;
  klass: string;
  iso2: string | null;
  minutes: number;
  billsec: number;
  wouldChargeMicros: number;
}

export interface HighCostEntry {
  prefix: string;
  risk: 'high' | 'blocked';
  label: string;
}

export interface SpendCap {
  capMicros: number;
  window: 'day' | 'month';
  alertAtPct: number;
  action: 'alert' | 'restrict';
  enabled: boolean;
}

export interface RuleConfig {
  ruleKey: string;
  enabled: boolean;
  severity: 'low' | 'medium' | 'high' | 'critical';
  dedupeMinutes: number;
  autoRestrict: boolean;
  params: Record<string, number>;
}

export interface RuleContext {
  now: Date;
  windowFrom: Date;
  windowTo: Date;
  calls: readonly LedgerCall[];
  highCost: readonly HighCostEntry[];
  /** The company's own mean daily spend before this window, in micros. */
  baselineDailySpendMicros: ReadonlyMap<string, number>;
  companyCreatedAt: ReadonlyMap<string, Date>;
  spendInCapWindowMicros: ReadonlyMap<string, number>;
  spendCaps: ReadonlyMap<string, SpendCap>;
  rules: ReadonlyMap<string, RuleConfig>;
}

export interface RuleHit {
  ruleKey: string;
  companyUuid: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  detail: Record<string, unknown>;
  /** What makes two firings the same alert rather than two. */
  dedupeKey: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  autoRestrict: boolean;
}

export const DEFAULT_RULES: readonly RuleConfig[] = Object.freeze<RuleConfig[]>([
  {
    ruleKey: 'burst_high_cost',
    enabled: true,
    severity: 'critical',
    dedupeMinutes: 60,
    autoRestrict: false,
    params: { min_calls: 10, window_minutes: 5 },
  },
  {
    ruleKey: 'spend_velocity',
    enabled: true,
    severity: 'high',
    dedupeMinutes: 180,
    autoRestrict: false,
    params: { multiplier: 5, minimum_spend_micros: 1_000_000 },
  },
  {
    ruleKey: 'off_hours_international',
    enabled: true,
    severity: 'high',
    dedupeMinutes: 240,
    autoRestrict: false,
    params: { min_calls: 10, start_hour_utc: 0, end_hour_utc: 5 },
  },
  {
    ruleKey: 'many_short_calls',
    enabled: true,
    severity: 'medium',
    dedupeMinutes: 120,
    autoRestrict: false,
    params: { min_calls: 30, max_billsec: 6 },
  },
  {
    ruleKey: 'new_account_international',
    enabled: true,
    severity: 'high',
    dedupeMinutes: 1440,
    autoRestrict: false,
    params: { account_age_days: 7, min_calls: 5 },
  },
  {
    ruleKey: 'spend_cap',
    enabled: true,
    severity: 'high',
    dedupeMinutes: 360,
    autoRestrict: false,
    params: {},
  },
]);

function config(ctx: RuleContext, key: string): RuleConfig | null {
  const found = ctx.rules.get(key);
  if (found === undefined || !found.enabled) return null;
  return found;
}

function byCompany(calls: readonly LedgerCall[]): Map<string, LedgerCall[]> {
  const out = new Map<string, LedgerCall[]>();
  for (const call of calls) {
    const list = out.get(call.companyUuid);
    if (list === undefined) out.set(call.companyUuid, [call]);
    else list.push(call);
  }
  return out;
}

/** Longest prefix wins, so a more specific entry beats a broader one. */
export function matchHighCost(
  destination: string,
  entries: readonly HighCostEntry[],
): HighCostEntry | null {
  const digits = destination.replace(/^\+/, '');
  let best: HighCostEntry | null = null;
  for (const entry of entries) {
    if (digits.startsWith(entry.prefix) && (best === null || entry.prefix.length > best.prefix.length)) {
      best = entry;
    }
  }
  return best;
}

function dayKey(when: Date): string {
  return when.toISOString().slice(0, 10);
}

function span(calls: readonly LedgerCall[]): { first: Date; last: Date } {
  let first = calls[0]?.startStamp ?? new Date(0);
  let last = first;
  for (const call of calls) {
    if (call.startStamp < first) first = call.startStamp;
    if (call.startStamp > last) last = call.startStamp;
  }
  return { first, last };
}

/**
 * A burst of calls to a high-cost destination. The pack's proof: 50 calls to a
 * high-cost destination raises an alert within five minutes. The control is the
 * same volume to a domestic destination, which must raise nothing.
 */
export function ruleBurstHighCost(ctx: RuleContext): RuleHit[] {
  const rule = config(ctx, 'burst_high_cost');
  if (rule === null) return [];
  const minCalls = rule.params['min_calls'] ?? 10;
  const windowMinutes = rule.params['window_minutes'] ?? 5;
  const hits: RuleHit[] = [];

  for (const [companyUuid, calls] of byCompany(ctx.calls)) {
    const matched = calls
      .map((call) => ({ call, entry: matchHighCost(call.destination, ctx.highCost) }))
      .filter((m): m is { call: LedgerCall; entry: HighCostEntry } => m.entry !== null)
      .sort((a, b) => a.call.startStamp.getTime() - b.call.startStamp.getTime());
    if (matched.length < minCalls) continue;

    // A sliding window: the burst must happen inside window_minutes, not across a day.
    const widthMs = windowMinutes * 60 * 1000;
    let start = 0;
    let bestCount = 0;
    let bestFrom: Date | null = null;
    let bestTo: Date | null = null;
    for (let end = 0; end < matched.length; end += 1) {
      const endAt = (matched[end] as { call: LedgerCall }).call.startStamp.getTime();
      while (endAt - (matched[start] as { call: LedgerCall }).call.startStamp.getTime() > widthMs) {
        start += 1;
      }
      const count = end - start + 1;
      if (count > bestCount) {
        bestCount = count;
        bestFrom = (matched[start] as { call: LedgerCall }).call.startStamp;
        bestTo = (matched[end] as { call: LedgerCall }).call.startStamp;
      }
    }
    if (bestCount < minCalls || bestFrom === null || bestTo === null) continue;

    const prefixes = [...new Set(matched.map((m) => m.entry.prefix))];
    const spend = matched.reduce((sum, m) => sum + m.call.wouldChargeMicros, 0);
    hits.push({
      ruleKey: rule.ruleKey,
      companyUuid,
      severity: rule.severity,
      title: `${bestCount} calls to a high-cost destination in ${windowMinutes} minutes`,
      detail: {
        calls_in_window: bestCount,
        window_minutes: windowMinutes,
        prefixes,
        total_calls_matched: matched.length,
        would_charge_micros: spend,
        source: 'usage_meter joined to fraud_destination_list',
      },
      dedupeKey: `burst_high_cost:${companyUuid}:${prefixes.join('|')}:${dayKey(bestTo)}`,
      firstSeenAt: bestFrom,
      lastSeenAt: bestTo,
      autoRestrict: rule.autoRestrict,
    });
  }
  return hits;
}

/** Spend far above what this company itself normally spends. */
export function ruleSpendVelocity(ctx: RuleContext): RuleHit[] {
  const rule = config(ctx, 'spend_velocity');
  if (rule === null) return [];
  const multiplier = rule.params['multiplier'] ?? 5;
  const minimum = rule.params['minimum_spend_micros'] ?? 1_000_000;
  const hits: RuleHit[] = [];

  for (const [companyUuid, calls] of byCompany(ctx.calls)) {
    const spend = calls.reduce((sum, c) => sum + c.wouldChargeMicros, 0);
    if (spend < minimum) continue;
    const baseline = ctx.baselineDailySpendMicros.get(companyUuid);
    if (baseline === undefined || baseline <= 0) continue;
    if (spend < baseline * multiplier) continue;
    const { first, last } = span(calls);
    hits.push({
      ruleKey: rule.ruleKey,
      companyUuid,
      severity: rule.severity,
      title: `Spend is ${(spend / baseline).toFixed(1)} times this customer's own normal daily figure`,
      detail: {
        spend_micros: spend,
        baseline_daily_micros: baseline,
        multiplier_threshold: multiplier,
        calls: calls.length,
        source: 'usage_meter would_charge against this company own history',
      },
      dedupeKey: `spend_velocity:${companyUuid}:${dayKey(last)}`,
      firstSeenAt: first,
      lastSeenAt: last,
      autoRestrict: rule.autoRestrict,
    });
  }
  return hits;
}

export function ruleOffHoursInternational(ctx: RuleContext): RuleHit[] {
  const rule = config(ctx, 'off_hours_international');
  if (rule === null) return [];
  const minCalls = rule.params['min_calls'] ?? 10;
  const startHour = rule.params['start_hour_utc'] ?? 0;
  const endHour = rule.params['end_hour_utc'] ?? 5;
  const hits: RuleHit[] = [];

  for (const [companyUuid, calls] of byCompany(ctx.calls)) {
    const offHours = calls.filter((c) => {
      const hour = c.startStamp.getUTCHours();
      return c.klass === 'INTERNATIONAL' && hour >= startHour && hour < endHour;
    });
    if (offHours.length < minCalls) continue;
    const { first, last } = span(offHours);
    hits.push({
      ruleKey: rule.ruleKey,
      companyUuid,
      severity: rule.severity,
      title: `${offHours.length} international calls between ${startHour}:00 and ${endHour}:00 UTC`,
      detail: {
        calls: offHours.length,
        window_utc: `${startHour}:00-${endHour}:00`,
        would_charge_micros: offHours.reduce((s, c) => s + c.wouldChargeMicros, 0),
        source: 'usage_meter klass and start_stamp',
      },
      dedupeKey: `off_hours_international:${companyUuid}:${dayKey(last)}`,
      firstSeenAt: first,
      lastSeenAt: last,
      autoRestrict: rule.autoRestrict,
    });
  }
  return hits;
}

export function ruleManyShortCalls(ctx: RuleContext): RuleHit[] {
  const rule = config(ctx, 'many_short_calls');
  if (rule === null) return [];
  const minCalls = rule.params['min_calls'] ?? 30;
  const maxBillsec = rule.params['max_billsec'] ?? 6;
  const hits: RuleHit[] = [];

  for (const [companyUuid, calls] of byCompany(ctx.calls)) {
    const short = calls.filter((c) => c.billsec > 0 && c.billsec <= maxBillsec);
    if (short.length < minCalls) continue;
    const { first, last } = span(short);
    hits.push({
      ruleKey: rule.ruleKey,
      companyUuid,
      severity: rule.severity,
      title: `${short.length} calls of ${maxBillsec} seconds or less`,
      detail: {
        calls: short.length,
        max_billsec: maxBillsec,
        distinct_destinations: new Set(short.map((c) => c.destination)).size,
        source: 'usage_meter billsec',
      },
      dedupeKey: `many_short_calls:${companyUuid}:${dayKey(last)}`,
      firstSeenAt: first,
      lastSeenAt: last,
      autoRestrict: rule.autoRestrict,
    });
  }
  return hits;
}

export function ruleNewAccountInternational(ctx: RuleContext): RuleHit[] {
  const rule = config(ctx, 'new_account_international');
  if (rule === null) return [];
  const ageDays = rule.params['account_age_days'] ?? 7;
  const minCalls = rule.params['min_calls'] ?? 5;
  const hits: RuleHit[] = [];

  for (const [companyUuid, calls] of byCompany(ctx.calls)) {
    const createdAt = ctx.companyCreatedAt.get(companyUuid);
    if (createdAt === undefined) continue;
    const ageMs = ctx.now.getTime() - createdAt.getTime();
    if (ageMs > ageDays * 86_400_000) continue;
    const international = calls.filter((c) => c.klass === 'INTERNATIONAL');
    if (international.length < minCalls) continue;
    const { first, last } = span(international);
    hits.push({
      ruleKey: rule.ruleKey,
      companyUuid,
      severity: rule.severity,
      title: `A ${Math.floor(ageMs / 86_400_000)}-day-old account has made ${international.length} international calls`,
      detail: {
        account_age_days: Math.floor(ageMs / 86_400_000),
        international_calls: international.length,
        would_charge_micros: international.reduce((s, c) => s + c.wouldChargeMicros, 0),
        source: 'usage_meter klass with companies.created_at',
      },
      dedupeKey: `new_account_international:${companyUuid}:${dayKey(last)}`,
      firstSeenAt: first,
      lastSeenAt: last,
      autoRestrict: rule.autoRestrict,
    });
  }
  return hits;
}

/** Spend caps and spend alerts (pack C8), on the same engine. */
export function ruleSpendCap(ctx: RuleContext): RuleHit[] {
  const rule = config(ctx, 'spend_cap');
  if (rule === null) return [];
  const hits: RuleHit[] = [];

  for (const [companyUuid, cap] of ctx.spendCaps) {
    if (!cap.enabled || cap.capMicros <= 0) continue;
    const spent = ctx.spendInCapWindowMicros.get(companyUuid) ?? 0;
    const pct = (spent / cap.capMicros) * 100;
    if (pct < cap.alertAtPct) continue;
    const over = spent >= cap.capMicros;
    hits.push({
      ruleKey: rule.ruleKey,
      companyUuid,
      severity: over ? 'critical' : 'medium',
      title: over
        ? `Spend has reached the cap for this ${cap.window}`
        : `Spend has reached ${pct.toFixed(0)}% of the cap for this ${cap.window}`,
      detail: {
        spent_micros: spent,
        cap_micros: cap.capMicros,
        percent_of_cap: Number(pct.toFixed(1)),
        cap_window: cap.window,
        action: cap.action,
        source: 'usage_meter would_charge against company_spend_cap',
      },
      dedupeKey: `spend_cap:${companyUuid}:${cap.window}:${dayKey(ctx.now)}:${over ? 'over' : 'near'}`,
      firstSeenAt: ctx.windowFrom,
      lastSeenAt: ctx.now,
      autoRestrict: over && cap.action === 'restrict',
    });
  }
  return hits;
}

export const ALL_RULES = [
  ruleBurstHighCost,
  ruleSpendVelocity,
  ruleOffHoursInternational,
  ruleManyShortCalls,
  ruleNewAccountInternational,
  ruleSpendCap,
] as const;

export function evaluate(ctx: RuleContext): RuleHit[] {
  const out: RuleHit[] = [];
  for (const rule of ALL_RULES) out.push(...rule(ctx));
  return out;
}
