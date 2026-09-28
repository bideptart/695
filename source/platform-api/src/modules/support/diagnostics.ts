// Three scripted diagnostics (pack H4), written as PURE functions.
//
// They take everything they need as an argument and touch nothing. That is why
// they can be tested exhaustively, and why a support person gets the same
// answer as the test does.

export type Severity = 'info' | 'warning' | 'blocking';

export interface Finding {
  severity: Severity;
  statement: string;
  evidence: string;
  source: string;
}

export interface DiagnosticAnswer {
  scenario: string;
  question: string;
  findings: Finding[];
  likely_cause: string | null;
  next_step: string;
  confident: boolean;
}

export interface DiagnosticCompany {
  uuid: string;
  name: string;
  serviceStatus: string | null;
  serviceStatusReason: string | null;
  deleted: boolean;
  dbName: string | null;
  creditsMicros: number | null;
  planStatus: string | null;
  planExpiresOn: string | null;
}

export interface DiagnosticDatabase {
  exists: boolean;
  readable: boolean;
  tableCount: number;
  missingTables: string[];
  note: string | null;
}

export interface DiagnosticCall {
  uuid: string | null;
  startStamp: string | null;
  direction: string | null;
  destination: string | null;
  billsec: number | null;
  hangupCause: string | null;
}

export interface DiagnosticCharge {
  klass: string | null;
  minutes: number | null;
  rate: number | null;
  coveredMinutes: number | null;
  wouldChargeMicros: number | null;
  billingMode: 'report' | 'charge' | 'unknown';
  snapshotHash: string | null;
  snapshotFound: boolean;
}

export interface DiagnosticInput {
  company: DiagnosticCompany | null;
  database: DiagnosticDatabase | null;
  userCount: number | null;
  siteCount: number | null;
  numberCount: number | null;
  recentCalls: DiagnosticCall[];
  callsReadable: boolean;
  openAlerts: { rule_key: string; severity: string; title: string }[];
  spendCap: { capMicros: number; window: string; action: string; enabled: boolean } | null;
  blockedPrefixes: string[];
  charge: DiagnosticCharge | null;
  now: string;
}

const NO_COMPANY: Finding = {
  severity: 'blocking',
  statement: 'There is no company with that identifier.',
  evidence: 'No row in the companies table.',
  source: 'mycountrymobile_db.companies',
};

function companyStateFindings(c: DiagnosticCompany): Finding[] {
  const out: Finding[] = [];
  if (c.deleted) {
    out.push({
      severity: 'blocking',
      statement: 'This company has been deleted.',
      evidence: 'companies.deleted_at is set.',
      source: 'mycountrymobile_db.companies',
    });
  }
  const state = c.serviceStatus ?? 'ACTIVE';
  if (state === 'SUSPENDED' || state === 'CANCELLED') {
    out.push({
      severity: 'blocking',
      statement: `The company is ${state}. Everything except emergency calling is refused.`,
      evidence: `service_status = ${state}${c.serviceStatusReason ? `, reason "${c.serviceStatusReason}"` : ''}.`,
      source: 'mycountrymobile_db.companies.service_status',
    });
  }
  if (state === 'RESTRICTED') {
    out.push({
      severity: 'blocking',
      statement: 'The company is RESTRICTED. Chargeable outbound calls are refused.',
      evidence: `service_status = RESTRICTED${c.serviceStatusReason ? `, reason "${c.serviceStatusReason}"` : ''}.`,
      source: 'mycountrymobile_db.companies.service_status',
    });
  }
  return out;
}

export function diagnoseCannotSignIn(input: DiagnosticInput): DiagnosticAnswer {
  const findings: Finding[] = [];
  const c = input.company;
  if (c === null) {
    return {
      scenario: 'cannot_sign_in',
      question: 'I cannot sign in',
      findings: [NO_COMPANY],
      likely_cause: 'The company identifier is wrong.',
      next_step: 'Confirm the company with the caller and look it up by name.',
      confident: true,
    };
  }

  findings.push(...companyStateFindings(c));

  if (c.planStatus === 'EXPIRED') {
    findings.push({
      severity: 'blocking',
      statement: 'The plan has expired.',
      evidence: `plan_status = EXPIRED${c.planExpiresOn ? `, expired ${c.planExpiresOn}` : ''}.`,
      source: 'mycountrymobile_db.companies.plan_status',
    });
  }

  const db = input.database;
  if (db !== null && !db.exists) {
    findings.push({
      severity: 'blocking',
      statement: 'This company has no database. Sign-up never finished.',
      evidence: `db_name "${c.dbName ?? 'not set'}" does not exist as a schema.`,
      source: 'information_schema.SCHEMATA',
    });
  } else if (db !== null && db.missingTables.length > 0) {
    findings.push({
      severity: 'blocking',
      statement: 'The company database is half-built. Some of its tables were never created.',
      evidence: `missing: ${db.missingTables.join(', ')} (${db.tableCount} tables present).`,
      source: 'information_schema.TABLES',
    });
  } else if (db !== null && !db.readable) {
    findings.push({
      severity: 'warning',
      statement: 'The company database could not be read from here.',
      evidence: db.note ?? 'no reason given',
      source: 'tenant database',
    });
  }

  if (input.userCount === 0) {
    findings.push({
      severity: 'blocking',
      statement: 'The company has no users at all, so nobody can sign in.',
      evidence: 'Zero rows in users for this company.',
      source: 'mycountrymobile_db.users',
    });
  } else if (input.userCount === null) {
    findings.push({
      severity: 'info',
      statement: 'The number of users could not be counted from here.',
      evidence: 'The users table was not readable.',
      source: 'mycountrymobile_db.users',
    });
  }

  const blocking = findings.filter((f) => f.severity === 'blocking');
  return {
    scenario: 'cannot_sign_in',
    question: 'I cannot sign in',
    findings,
    likely_cause: blocking.length > 0 ? (blocking[0] as Finding).statement : null,
    next_step:
      blocking.length > 0
        ? nextStepFor(blocking[0] as Finding)
        : 'Nothing on the platform side is stopping this sign-in. Check the one-time passcode step and the customer email address with them, then take a browser console recording.',
    confident: blocking.length > 0,
  };
}

function nextStepFor(finding: Finding): string {
  if (finding.source.endsWith('service_status')) {
    return 'The service state is the cause. Find out why it was set, and whether finance meant it to be, before changing anything.';
  }
  if (finding.source === 'information_schema.SCHEMATA') {
    return 'Raise this with provisioning: the company row exists and its database does not. Do not create it by hand.';
  }
  if (finding.source === 'information_schema.TABLES') {
    return 'Raise this with provisioning and quote the missing tables. This is the half-built case the provisioning observer lists.';
  }
  if (finding.source.endsWith('plan_status')) {
    return 'Pass to finance: the plan has expired and needs renewing or extending.';
  }
  return 'Escalate with this finding and its evidence attached.';
}

export function diagnoseCallDidNotConnect(input: DiagnosticInput): DiagnosticAnswer {
  const findings: Finding[] = [];
  const c = input.company;
  if (c === null) {
    return {
      scenario: 'call_did_not_connect',
      question: 'My call did not connect',
      findings: [NO_COMPANY],
      likely_cause: 'The company identifier is wrong.',
      next_step: 'Confirm the company with the caller.',
      confident: true,
    };
  }

  findings.push(...companyStateFindings(c));

  if (c.creditsMicros !== null && c.creditsMicros <= 0) {
    findings.push({
      severity: 'blocking',
      statement: 'The wallet is empty, so chargeable calls are refused.',
      evidence: `credits = ${(c.creditsMicros / 1_000_000).toFixed(4)}.`,
      source: 'mycountrymobile_db.companies.credits',
    });
  }

  if (!input.callsReadable) {
    findings.push({
      severity: 'info',
      statement: 'Recent calls could not be read from the company database.',
      evidence: 'The tenant read did not come back.',
      source: 'tenant call_history',
    });
  } else if (input.recentCalls.length === 0) {
    findings.push({
      severity: 'warning',
      statement: 'No call reached the switch at all, so the problem is before it.',
      evidence: 'No rows in call_history for this company.',
      source: 'tenant call_history',
    });
  } else {
    const failed = input.recentCalls.filter((call) => (call.billsec ?? 0) === 0);
    const busy = failed.filter((call) => (call.hangupCause ?? '').toUpperCase().includes('USER_BUSY'));
    const congestion = failed.filter((call) =>
      ['NORMAL_CIRCUIT_CONGESTION', 'SWITCH_CONGESTION', 'REQUESTED_CHAN_UNAVAIL'].includes(
        (call.hangupCause ?? '').toUpperCase(),
      ),
    );
    if (failed.length > 0) {
      const causes = [...new Set(failed.map((f) => f.hangupCause ?? 'not recorded'))];
      findings.push({
        severity: 'warning',
        statement: `${failed.length} of the last ${input.recentCalls.length} calls did not connect.`,
        evidence: `hangup causes seen: ${causes.join(', ')}.`,
        source: 'tenant call_history',
      });
    }
    if (congestion.length > 0) {
      findings.push({
        severity: 'blocking',
        statement: 'Calls were refused for lack of a channel, which is the carrier capacity cap.',
        evidence: `${congestion.length} calls with a congestion hangup cause. This is the cap that has produced 486 responses before.`,
        source: 'tenant call_history hangup_cause',
      });
    }
    if (busy.length > 0 && congestion.length === 0) {
      findings.push({
        severity: 'info',
        statement: 'The calls were answered by a busy signal at the far end.',
        evidence: `${busy.length} calls with USER_BUSY.`,
        source: 'tenant call_history hangup_cause',
      });
    }
    const blockedHits = input.recentCalls.filter((call) =>
      input.blockedPrefixes.some((prefix) => (call.destination ?? '').startsWith(prefix)),
    );
    if (blockedHits.length > 0) {
      findings.push({
        severity: 'blocking',
        statement: 'The dialled number is on the high-cost destination list, which new companies are blocked from by default.',
        evidence: `${blockedHits.length} calls to a prefix on the list.`,
        source: 'fraud_destination_list',
      });
    }
  }

  for (const alert of input.openAlerts) {
    findings.push({
      severity: alert.severity === 'critical' || alert.severity === 'high' ? 'blocking' : 'warning',
      statement: `An open fraud alert may have restricted this company: ${alert.title}`,
      evidence: `rule ${alert.rule_key}, severity ${alert.severity}.`,
      source: 'fraud_alert',
    });
  }

  const blocking = findings.filter((f) => f.severity === 'blocking');
  return {
    scenario: 'call_did_not_connect',
    question: 'My call did not connect',
    findings,
    likely_cause: blocking.length > 0 ? (blocking[0] as Finding).statement : null,
    next_step:
      blocking.length > 0
        ? nextStepFor(blocking[0] as Finding)
        : 'Nothing on the platform side refused this call. Get one call identifier from the customer and run the call trace, which shows every source that holds part of it.',
    confident: blocking.length > 0,
  };
}

export function diagnoseWhatIsThisCharge(input: DiagnosticInput): DiagnosticAnswer {
  const findings: Finding[] = [];
  const charge = input.charge;
  if (charge === null) {
    return {
      scenario: 'what_is_this_charge',
      question: 'What is this charge',
      findings: [
        {
          severity: 'info',
          statement: 'There is no priced row for that call, so nothing was charged for it.',
          evidence: 'No usage_meter row matches.',
          source: 'mycountrymobile_db.usage_meter',
        },
      ],
      likely_cause: 'The call was never rated.',
      next_step:
        'Check the call actually happened with the call trace. If it did and there is no meter row, the rating run missed it and that is a defect.',
      confident: true,
    };
  }

  findings.push({
    severity: 'info',
    statement: `The call was priced as ${charge.klass ?? 'an unclassified destination'}.`,
    evidence: `${charge.minutes ?? 0} minutes at a rate of ${charge.rate ?? 'none recorded'}.`,
    source: 'mycountrymobile_db.usage_meter',
  });

  if ((charge.coveredMinutes ?? 0) > 0) {
    findings.push({
      severity: 'info',
      statement: `${charge.coveredMinutes} of those minutes were covered by the plan allowance and cost nothing.`,
      evidence: `covered_min = ${charge.coveredMinutes}.`,
      source: 'mycountrymobile_db.usage_meter',
    });
  }

  if (charge.billingMode === 'report') {
    findings.push({
      severity: 'info',
      statement: 'This company is in report mode, so no money moved. The figure is what it would have been.',
      evidence: 'No charge row in company_billing_mode, or mode = report.',
      source: 'company_billing_mode',
    });
  } else if (charge.billingMode === 'charge') {
    findings.push({
      severity: 'warning',
      statement: 'This company is charged for real, so the wallet was debited.',
      evidence: 'company_billing_mode.mode = charge.',
      source: 'company_billing_mode',
    });
  } else {
    findings.push({
      severity: 'info',
      statement: 'Whether this company is charged for real could not be read from here.',
      evidence: 'company_billing_mode does not exist in this database.',
      source: 'company_billing_mode',
    });
  }

  if (charge.snapshotFound) {
    findings.push({
      severity: 'info',
      statement: 'The rate used is recorded in a tamper-evident snapshot, so the price can be proved.',
      evidence: `snapshot hash ${charge.snapshotHash ?? 'recorded'}.`,
      source: 'usage_meter_rating_snapshots',
    });
  } else {
    findings.push({
      severity: 'warning',
      statement: 'There is no rating snapshot behind this charge, so the rate used cannot be proved after the fact.',
      evidence: 'No matching row in usage_meter_rating_snapshots.',
      source: 'usage_meter_rating_snapshots',
    });
  }

  return {
    scenario: 'what_is_this_charge',
    question: 'What is this charge',
    findings,
    likely_cause: null,
    next_step:
      charge.billingMode === 'report'
        ? 'Tell the customer nothing was taken: the platform is recording what a call would cost, not charging for it.'
        : 'Read the figures above to the customer. If they dispute the rate, quote the snapshot hash to finance.',
    confident: true,
  };
}

export const DIAGNOSTICS = {
  cannot_sign_in: diagnoseCannotSignIn,
  call_did_not_connect: diagnoseCallDidNotConnect,
  what_is_this_charge: diagnoseWhatIsThisCharge,
} as const;

export type DiagnosticKey = keyof typeof DIAGNOSTICS;

export const DIAGNOSTIC_KEYS: readonly DiagnosticKey[] = Object.freeze(
  Object.keys(DIAGNOSTICS) as DiagnosticKey[],
);
