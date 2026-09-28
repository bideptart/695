// The rounding rule a usage line was billed under, printed on the invoice.
//
// Contract 3.7: "Rounding is a column on the card version and is printed on the
// invoice." Lane PA-6 put it on rate_card_version as first_block_sec,
// next_block_sec and rounding. A usage line can be traced to one only when the
// company is on a plan VERSION that binds that service to a card VERSION. Where
// it cannot be traced, the line says so in words rather than printing a default
// nobody chose — a 60/60/up that was assumed is how two systems stop agreeing.

import type { RowDataPacket } from 'mysql2/promise';
import { control } from '../../db/pool';
import { one, type Executor } from '../../db/query';

/** usage_meter.service to the plan_rate_binding service the card version is bound under. */
const BINDING_FOR: Readonly<Record<string, string>> = Object.freeze({
  CALL: 'CALL_OUT',
  SMS: 'SMS',
  MMS: 'MMS',
  FAX: 'FAX',
  DID: 'DID',
});

export interface RoundingRule {
  traced: boolean;
  /** Plain words for the invoice. Always present, traced or not. */
  statement: string;
  rate_card_version_uuid: string | null;
  card_uuid: string | null;
  first_block_sec: number | null;
  next_block_sec: number | null;
  rounding: 'up' | 'nearest' | null;
  reason: string | null;
}

function untraced(reason: string): RoundingRule {
  return {
    traced: false,
    statement:
      'The rounding rule for this line is not known: ' +
      `${reason}. The figure is the amount the meter recorded, not a re-rating.`,
    rate_card_version_uuid: null,
    card_uuid: null,
    first_block_sec: null,
    next_block_sec: null,
    rounding: null,
    reason,
  };
}

interface BindingRow extends RowDataPacket {
  rate_card_version_uuid: string | null;
  card_uuid: string | null;
  first_block_sec: number | null;
  next_block_sec: number | null;
  rounding: 'up' | 'nearest' | null;
  version_status: string | null;
}

/**
 * The rule in force for one company and one service. Returns an untraced answer
 * rather than throwing: an invoice line that cannot name its rounding rule is
 * still a correct line, and saying so is the honest thing to print.
 */
export async function roundingRuleFor(
  companyUuid: string,
  service: string,
  ex: Executor = control(),
): Promise<RoundingRule> {
  const bindingService = BINDING_FOR[service.toUpperCase()];
  if (bindingService === undefined) {
    return untraced(`no rate card is bound for ${service} usage`);
  }

  const row = await one<BindingRow>(
    ex,
    `SELECT b.rate_card_version_uuid, b.card_uuid,
            v.first_block_sec, v.next_block_sec, v.rounding, v.status AS version_status
       FROM subscription s
       JOIN plan_rate_binding b ON b.plan_version_uuid = s.plan_version_uuid
       LEFT JOIN rate_card_version v ON v.uuid = b.rate_card_version_uuid
      WHERE s.company_uuid = ? AND b.service = ?`,
    [companyUuid, bindingService],
  );

  if (row === null) {
    return untraced(
      'this customer is not on a plan version that binds a rate card version for ' +
        `${bindingService}`,
    );
  }
  if (row.rate_card_version_uuid === null || row.first_block_sec === null) {
    return untraced(`the ${bindingService} binding names no rate card version`);
  }

  const first = Number(row.first_block_sec);
  const next = Number(row.next_block_sec);
  const mode = row.rounding ?? 'up';
  return {
    traced: true,
    statement:
      `Billed in ${String(first)}-second first blocks and ${String(next)}-second blocks ` +
      `thereafter, rounded ${mode}.`,
    rate_card_version_uuid: row.rate_card_version_uuid,
    card_uuid: row.card_uuid,
    first_block_sec: first,
    next_block_sec: next,
    rounding: mode,
    reason: null,
  };
}
