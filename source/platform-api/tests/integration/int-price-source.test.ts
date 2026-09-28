// The adapter slot lane PA-7 left open, filled with lane PA-6's tables.
//
// A company with a subscription is priced from the frozen plan version it
// names. A company without one is priced the way the running platform prices it
// today. Both are proved here, and each is the other's control.
//
// Also contract 3.7: the rounding rule on the rate card version is printed on
// the invoice, where a usage line can be traced to one — and says so plainly
// where it cannot.
//
// Evidence host: 134.119.214.215 ("215"), throwaway container pa-test-int on
// 127.0.0.1:33620. Never 104.194.8.181, never ucaas-mysql, never c12-rehearsal.

import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import {
  control,
  exec,
  main,
  resetForPa7,
  seedCompanyOnPlan,
  shutdown,
} from './pa7-support';
import { monthPeriod } from '../../src/modules/invoices/period';
import { planDraft } from '../../src/modules/invoices/service';
import { priceSource } from '../../src/modules/invoices/price-source';
import { roundingRuleFor } from '../../src/modules/invoices/rounding';

const PERIOD = monthPeriod('2026-08');

interface SeededVersion {
  planUuid: string;
  versionUuid: string;
  cardVersionUuid: string;
}

/** A published plan version bound to a published rate card version. */
async function seedPlanVersion(input: {
  name: string;
  priceMicros: number;
  firstBlockSec: number;
  nextBlockSec: number;
  rounding: 'up' | 'nearest';
  bindCard: boolean;
}): Promise<SeededVersion> {
  const planUuid = randomUUID();
  const versionUuid = randomUUID();
  const cardUuid = randomUUID();
  const cardVersionUuid = randomUUID();

  await exec(
    control(),
    `INSERT INTO rate_card_version
       (uuid, card_uuid, card_type, service, version_no, status, effective_from,
        first_block_sec, next_block_sec, rounding, currency, published_at)
     VALUES (?,?, 'Sell', 'CALL', 1, 'published', '2026-01-01 00:00:00', ?,?,?, 'USD', NOW(3))`,
    [cardVersionUuid, cardUuid, input.firstBlockSec, input.nextBlockSec, input.rounding],
  );
  // Draft first: PA-6's immutability triggers refuse a binding added to a
  // published version, which is the rule working.
  await exec(
    control(),
    `INSERT INTO plan_version
       (uuid, plan_uuid, version_no, status, name, effective_from, price_micros,
        currency, billing_model, min_seats)
     VALUES (?,?, 1, 'draft', ?, '2026-01-01 00:00:00', ?, 'USD', 'PER_SEAT', 1)`,
    [versionUuid, planUuid, input.name, input.priceMicros],
  );
  if (input.bindCard) {
    await exec(
      control(),
      `INSERT INTO plan_rate_binding (uuid, plan_version_uuid, service, rate_card_version_uuid, card_uuid)
       VALUES (?,?, 'CALL_OUT', ?, ?)`,
      [randomUUID(), versionUuid, cardVersionUuid, cardUuid],
    );
  }
  await exec(
    control(),
    `UPDATE plan_version SET status = 'published', published_at = NOW(3) WHERE uuid = ?`,
    [versionUuid],
  );
  return { planUuid, versionUuid, cardVersionUuid };
}

async function subscribe(companyUuid: string, versionUuid: string, seats: number): Promise<void> {
  await exec(
    control(),
    `INSERT INTO subscription (uuid, company_uuid, plan_version_uuid, status, seats, started_at)
     VALUES (?,?,?, 'active', ?, '2026-01-01 00:00:00')`,
    [randomUUID(), companyUuid, versionUuid, seats],
  );
}

/** One charged international call, so there is a usage line to carry the rule. */
async function seedChargedCall(companyUuid: string): Promise<void> {
  await exec(
    main(),
    `INSERT INTO usage_meter
       (db_name, service, call_history_id, company_uuid, start_stamp, direction, destination,
        klass, minutes, units, rate, would_charge, mode)
     VALUES ('mcm_t', 'CALL', ?, ?, '2026-08-10 10:00:00', 'outbound', '441234',
             'INTERNATIONAL', 2.00, 2.00, 0.0500, 0.1000, 'charged')`,
    [Math.floor(Math.random() * 1_000_000), companyUuid],
  );
}

describe('the price source picks the subscription when there is one (host: 215)', () => {
  before(async () => {
    await resetForPa7();
  });
  after(async () => {
    await shutdown();
  });

  it('prices a subscribed company from its frozen plan version, not the legacy row', async () => {
    const company = await seedCompanyOnPlan({
      name: 'Subscribed Co',
      monthlyPrice: 25,
      licenses: 3,
    });
    const version = await seedPlanVersion({
      name: 'Growth v1',
      priceMicros: 18_000_000,
      firstBlockSec: 60,
      nextBlockSec: 60,
      rounding: 'up',
      bindCard: true,
    });
    await subscribe(company.companyUuid, version.versionUuid, 2);

    const price = await priceSource().subscriptionFor(company.companyUuid, PERIOD);
    assert.ok(price !== null);
    assert.equal(price.sourceKind, 'plan_version', 'it came from the version, not the legacy plan');
    assert.equal(price.sourceRef, version.versionUuid);
    assert.equal(price.unitPriceMicros, 18_000_000, 'the version price, not the legacy 25.00');
    assert.equal(price.quantity, 2, 'the subscription seats, not companies.licenses');
    assert.equal(price.amountMicros, 36_000_000);
    assert.equal(price.sourceDetail['plan_version_no'], 1);
  });

  // CONTROL. The same reader, a company with no subscription row: it must fall
  // through to the legacy plan tables and say so.
  it('CONTROL: prices an unsubscribed company from the legacy plan row', async () => {
    const company = await seedCompanyOnPlan({
      name: 'Legacy Only Co',
      monthlyPrice: 25,
      licenses: 3,
    });

    const price = await priceSource().subscriptionFor(company.companyUuid, PERIOD);
    assert.ok(price !== null);
    assert.equal(price.sourceKind, 'plan', 'it fell through to the legacy reader');
    assert.equal(price.unitPriceMicros, 25_000_000);
    assert.equal(price.quantity, 3, 'companies.licenses, which is what the platform reads today');
    assert.equal(price.amountMicros, 75_000_000);
  });

  it('a cancelled subscription is not billed, and falls through to the legacy row', async () => {
    const company = await seedCompanyOnPlan({ name: 'Cancelled Sub Co', monthlyPrice: 9, licenses: 1 });
    const version = await seedPlanVersion({
      name: 'Gone v1',
      priceMicros: 99_000_000,
      firstBlockSec: 60,
      nextBlockSec: 60,
      rounding: 'up',
      bindCard: false,
    });
    await subscribe(company.companyUuid, version.versionUuid, 1);
    await exec(control(), `UPDATE subscription SET status = 'cancelled' WHERE company_uuid = ?`, [
      company.companyUuid,
    ]);

    const price = await priceSource().subscriptionFor(company.companyUuid, PERIOD);
    assert.ok(price !== null);
    assert.equal(price.sourceKind, 'plan', 'a cancelled subscription is not a price');
    assert.equal(price.unitPriceMicros, 9_000_000);
  });

  it('the invoice draft carries whichever source priced it', async () => {
    const company = await seedCompanyOnPlan({ name: 'Draft Source Co', monthlyPrice: 40, licenses: 1 });
    const version = await seedPlanVersion({
      name: 'Draft v1',
      priceMicros: 12_500_000,
      firstBlockSec: 30,
      nextBlockSec: 6,
      rounding: 'nearest',
      bindCard: true,
    });
    await subscribe(company.companyUuid, version.versionUuid, 1);

    const draft = await planDraft(company.companyUuid, company.organisationUuid, PERIOD, {});
    const subscription = draft.lines.find((l) => l.kind === 'subscription');
    assert.ok(subscription, 'no subscription line was built');
    assert.equal(subscription.sourceKind, 'plan_version');
    assert.equal(subscription.amountMicros, 12_500_000);
  });
});

describe('the rounding rule is printed on the invoice (contract 3.7)', () => {
  before(async () => {
    await resetForPa7();
  });
  after(async () => {
    await shutdown();
  });

  it('prints the card version’s rule on a usage line that traces to one', async () => {
    const company = await seedCompanyOnPlan({ name: 'Rounded Co', monthlyPrice: 10, licenses: 1 });
    const version = await seedPlanVersion({
      name: 'Rounded v1',
      priceMicros: 10_000_000,
      firstBlockSec: 30,
      nextBlockSec: 6,
      rounding: 'nearest',
      bindCard: true,
    });
    await subscribe(company.companyUuid, version.versionUuid, 1);
    await seedChargedCall(company.companyUuid);

    const rule = await roundingRuleFor(company.companyUuid, 'CALL');
    assert.equal(rule.traced, true, rule.reason ?? 'it should have traced');
    assert.equal(rule.first_block_sec, 30);
    assert.equal(rule.next_block_sec, 6);
    assert.equal(rule.rounding, 'nearest');
    assert.equal(rule.rate_card_version_uuid, version.cardVersionUuid);
    assert.match(rule.statement, /30-second first blocks/);
    assert.match(rule.statement, /rounded nearest/);

    const draft = await planDraft(company.companyUuid, company.organisationUuid, PERIOD, {});
    const usage = draft.lines.find((l) => l.kind === 'usage');
    assert.ok(usage, 'no usage line was built');
    const printed = usage.sourceDetail['rounding_rule'] as { traced: boolean; statement: string };
    assert.equal(printed.traced, true);
    assert.match(printed.statement, /rounded nearest/);
  });

  // CONTROL. A company that is not on a plan version cannot trace a rule, and
  // the invoice must say so rather than print a 60/60/up nobody chose.
  it('CONTROL: says plainly when a line cannot be traced to a card version', async () => {
    const company = await seedCompanyOnPlan({ name: 'Untraced Co', monthlyPrice: 10, licenses: 1 });
    await seedChargedCall(company.companyUuid);

    const rule = await roundingRuleFor(company.companyUuid, 'CALL');
    assert.equal(rule.traced, false);
    assert.equal(rule.first_block_sec, null, 'no default is invented');
    assert.equal(rule.rounding, null);
    assert.match(rule.statement, /not known/);
    assert.match(String(rule.reason), /not on a plan version/);

    const draft = await planDraft(company.companyUuid, company.organisationUuid, PERIOD, {});
    const usage = draft.lines.find((l) => l.kind === 'usage');
    assert.ok(usage);
    const printed = usage.sourceDetail['rounding_rule'] as { traced: boolean; statement: string };
    assert.equal(printed.traced, false);
    assert.match(printed.statement, /not known/);
  });

  it('a plan version with no rate binding for the service says which binding is missing', async () => {
    const company = await seedCompanyOnPlan({ name: 'No Binding Co', monthlyPrice: 10, licenses: 1 });
    const version = await seedPlanVersion({
      name: 'No Binding v1',
      priceMicros: 10_000_000,
      firstBlockSec: 60,
      nextBlockSec: 60,
      rounding: 'up',
      bindCard: false,
    });
    await subscribe(company.companyUuid, version.versionUuid, 1);

    const rule = await roundingRuleFor(company.companyUuid, 'CALL');
    assert.equal(rule.traced, false);
    assert.match(String(rule.reason), /CALL_OUT/);
  });
});
