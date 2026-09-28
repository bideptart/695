// The three scripted diagnostics. They are pure, so every branch is reachable
// from a test and a support person gets exactly what the test gets.

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DIAGNOSTIC_KEYS,
  diagnoseCallDidNotConnect,
  diagnoseCannotSignIn,
  diagnoseWhatIsThisCharge,
  type DiagnosticInput,
} from '../../src/modules/support/diagnostics';

const NOW = '2026-09-20T12:00:00.000Z';

function input(overrides: Partial<DiagnosticInput> = {}): DiagnosticInput {
  return {
    company: {
      uuid: '11111111-1111-4111-8111-111111111111',
      name: 'Synthetic Company',
      serviceStatus: 'ACTIVE',
      serviceStatusReason: null,
      deleted: false,
      dbName: 'pa8t_demo',
      creditsMicros: 100_000_000,
      planStatus: 'ACTIVE',
      planExpiresOn: '2027-01-01',
    },
    database: { exists: true, readable: true, tableCount: 14, missingTables: [], note: null },
    userCount: 5,
    siteCount: 1,
    numberCount: 2,
    recentCalls: [],
    callsReadable: true,
    openAlerts: [],
    spendCap: null,
    blockedPrefixes: [],
    charge: null,
    now: NOW,
    ...overrides,
  };
}

describe('the catalogue', () => {
  it('names exactly the three scenarios the pack asks for', () => {
    assert.deepEqual([...DIAGNOSTIC_KEYS].sort(), [
      'call_did_not_connect',
      'cannot_sign_in',
      'what_is_this_charge',
    ]);
  });
});

describe('I cannot sign in', () => {
  it('CONTROL: a healthy company gets no blocking finding and an honest next step', () => {
    const answer = diagnoseCannotSignIn(input());
    assert.equal(answer.findings.filter((f) => f.severity === 'blocking').length, 0);
    assert.equal(answer.confident, false);
    assert.match(answer.next_step, /one-time passcode/);
  });

  it('names a suspended company as the cause', () => {
    const answer = diagnoseCannotSignIn(
      input({ company: { ...(input().company as NonNullable<DiagnosticInput['company']>), serviceStatus: 'SUSPENDED' } }),
    );
    assert.equal(answer.confident, true);
    assert.match(answer.likely_cause ?? '', /SUSPENDED/);
    assert.match(answer.next_step, /service state/);
  });

  it('names a half-built database and lists the missing tables', () => {
    const answer = diagnoseCannotSignIn(
      input({
        database: {
          exists: true,
          readable: true,
          tableCount: 12,
          missingTables: ['company_settings', 'company_settings_history'],
          note: null,
        },
      }),
    );
    assert.match(answer.likely_cause ?? '', /half-built/);
    const finding = answer.findings.find((f) => f.source === 'information_schema.TABLES');
    assert.match(finding?.evidence ?? '', /company_settings/);
    assert.match(answer.next_step, /provisioning/);
  });

  it('names a database that was never made', () => {
    const answer = diagnoseCannotSignIn(
      input({ database: { exists: false, readable: true, tableCount: 0, missingTables: [], note: null } }),
    );
    assert.match(answer.likely_cause ?? '', /no database/);
    assert.match(answer.next_step, /Do not create it by hand/);
  });

  it('names an expired plan', () => {
    const answer = diagnoseCannotSignIn(
      input({ company: { ...(input().company as NonNullable<DiagnosticInput['company']>), planStatus: 'EXPIRED' } }),
    );
    assert.ok(answer.findings.some((f) => f.statement.includes('plan has expired')));
  });

  it('names a company with no users', () => {
    const answer = diagnoseCannotSignIn(input({ userCount: 0 }));
    assert.ok(answer.findings.some((f) => f.statement.includes('no users at all')));
  });

  it('says so when the user count could not be read, rather than calling it zero', () => {
    const answer = diagnoseCannotSignIn(input({ userCount: null }));
    const finding = answer.findings.find((f) => f.source.endsWith('users'));
    assert.equal(finding?.severity, 'info');
    assert.match(finding?.statement ?? '', /could not be counted/);
  });

  it('handles a company that is not there', () => {
    const answer = diagnoseCannotSignIn(input({ company: null }));
    assert.equal(answer.confident, true);
    assert.equal(answer.findings.length, 1);
  });
});

describe('My call did not connect', () => {
  it('CONTROL: a healthy company with successful calls gets no blocking finding', () => {
    const answer = diagnoseCallDidNotConnect(
      input({
        recentCalls: [
          { uuid: 'a', startStamp: NOW, direction: 'Outbound', destination: '15550002222', billsec: 60, hangupCause: 'NORMAL_CLEARING' },
        ],
      }),
    );
    assert.equal(answer.findings.filter((f) => f.severity === 'blocking').length, 0);
    assert.match(answer.next_step, /call trace/);
  });

  it('names a RESTRICTED company', () => {
    const answer = diagnoseCallDidNotConnect(
      input({ company: { ...(input().company as NonNullable<DiagnosticInput['company']>), serviceStatus: 'RESTRICTED' } }),
    );
    assert.match(answer.likely_cause ?? '', /RESTRICTED/);
  });

  it('names an empty wallet', () => {
    const answer = diagnoseCallDidNotConnect(
      input({ company: { ...(input().company as NonNullable<DiagnosticInput['company']>), creditsMicros: 0 } }),
    );
    assert.ok(answer.findings.some((f) => f.statement.includes('wallet is empty')));
  });

  it('names the carrier capacity cap when the hangup cause is congestion', () => {
    const answer = diagnoseCallDidNotConnect(
      input({
        recentCalls: Array.from({ length: 3 }, (_unused, i) => ({
          uuid: `c${i}`,
          startStamp: NOW,
          direction: 'Outbound',
          destination: '15550002222',
          billsec: 0,
          hangupCause: 'NORMAL_CIRCUIT_CONGESTION',
        })),
      }),
    );
    assert.ok(answer.findings.some((f) => f.statement.includes('lack of a channel')));
    assert.ok(answer.findings.some((f) => f.evidence.includes('486')));
  });

  it('distinguishes a busy far end from a capacity problem', () => {
    const answer = diagnoseCallDidNotConnect(
      input({
        recentCalls: [
          { uuid: 'b', startStamp: NOW, direction: 'Outbound', destination: '15550002222', billsec: 0, hangupCause: 'USER_BUSY' },
        ],
      }),
    );
    assert.ok(answer.findings.some((f) => f.statement.includes('busy signal')));
    assert.equal(answer.findings.filter((f) => f.statement.includes('lack of a channel')).length, 0);
  });

  it('names a blocked high-cost destination', () => {
    const answer = diagnoseCallDidNotConnect(
      input({
        blockedPrefixes: ['882'],
        recentCalls: [
          { uuid: 'h', startStamp: NOW, direction: 'Outbound', destination: '882135550000', billsec: 0, hangupCause: 'CALL_REJECTED' },
        ],
      }),
    );
    assert.ok(answer.findings.some((f) => f.source === 'fraud_destination_list'));
  });

  it('says the problem is before the switch when no call arrived at all', () => {
    const answer = diagnoseCallDidNotConnect(input({ recentCalls: [] }));
    assert.ok(answer.findings.some((f) => f.statement.includes('before it')));
  });

  it('says so when the tenant could not be read, rather than claiming no calls', () => {
    const answer = diagnoseCallDidNotConnect(input({ callsReadable: false }));
    assert.ok(answer.findings.some((f) => f.statement.includes('could not be read')));
    assert.equal(answer.findings.filter((f) => f.statement.includes('before it')).length, 0);
  });

  it('surfaces an open fraud alert as a possible restriction', () => {
    const answer = diagnoseCallDidNotConnect(
      input({ openAlerts: [{ rule_key: 'burst_high_cost', severity: 'critical', title: 'A spike' }] }),
    );
    assert.ok(answer.findings.some((f) => f.source === 'fraud_alert'));
  });
});

describe('What is this charge', () => {
  const charge = {
    klass: 'INTERNATIONAL',
    minutes: 3.5,
    rate: 0.12,
    coveredMinutes: 1,
    wouldChargeMicros: 300_000,
    billingMode: 'report' as const,
    snapshotHash: 'abc123',
    snapshotFound: true,
  };

  it('explains a charge in report mode, and says no money moved', () => {
    const answer = diagnoseWhatIsThisCharge(input({ charge }));
    assert.ok(answer.findings.some((f) => f.statement.includes('no money moved')));
    assert.match(answer.next_step, /nothing was taken/);
  });

  it('says the wallet was debited when the company is really charged', () => {
    const answer = diagnoseWhatIsThisCharge(input({ charge: { ...charge, billingMode: 'charge' } }));
    assert.ok(answer.findings.some((f) => f.statement.includes('wallet was debited')));
  });

  it('mentions the allowance that absorbed part of the call', () => {
    const answer = diagnoseWhatIsThisCharge(input({ charge }));
    assert.ok(answer.findings.some((f) => f.statement.includes('covered by the plan allowance')));
  });

  it('warns when there is no rating snapshot behind the price', () => {
    const answer = diagnoseWhatIsThisCharge(
      input({ charge: { ...charge, snapshotFound: false, snapshotHash: null } }),
    );
    const finding = answer.findings.find((f) => f.source === 'usage_meter_rating_snapshots');
    assert.equal(finding?.severity, 'warning');
    assert.match(finding?.statement ?? '', /cannot be proved/);
  });

  it('says whether charging is on when it cannot tell, instead of guessing', () => {
    const answer = diagnoseWhatIsThisCharge(input({ charge: { ...charge, billingMode: 'unknown' } }));
    assert.ok(answer.findings.some((f) => f.statement.includes('could not be read')));
  });

  it('CONTROL: with no priced row at all it says nothing was charged, and calls it a defect', () => {
    const answer = diagnoseWhatIsThisCharge(input({ charge: null }));
    assert.match(answer.likely_cause ?? '', /never rated/);
    assert.match(answer.next_step, /defect/);
  });
});
