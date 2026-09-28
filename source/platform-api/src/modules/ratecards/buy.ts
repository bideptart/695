// Buy-side cards (pack D1) and the dangling carrier references (defect D-3).
//
// Measured on 104.194.8.181 on 21 September 2026, read-only: all four
// `ratecards` rows are type='Sell', and all three live carriers carry a
// ratecard_uuid that matches no row. Control: the Call card
// de4e5055-2611-43e4-8f31-ad3480d1bc18 joins to 92,622 call_rates rows, so
// the join itself works and the three nulls are real.
//
// This creates the Buy card and the way to bind a carrier to it. It does NOT
// invent buy rates. Until somebody loads real ones, margin says "not
// available" and says why.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { createDraft, findCard, type CardType, type RateCardVersionRow } from './service';

export interface ProviderRow extends RowDataPacket {
  providerID: number;
  uuid: string;
  name: string | null;
  ratecard_uuid: string | null;
  type: string | null;
  status: string;
  deleted_at: Date | null;
}

export interface ProviderBinding {
  provider_uuid: string;
  provider_name: string | null;
  provider_type: string | null;
  status: string;
  ratecard_uuid: string | null;
  card_exists: boolean;
  card_name: string | null;
  card_type: CardType | null;
  buy_version_uuid: string | null;
  buy_version_no: number | null;
  buy_rate_count: number;
  cost_available: boolean;
  problem: string | null;
}

export async function findProvider(uuid: string): Promise<ProviderRow | null> {
  return one<ProviderRow>(
    main(),
    `SELECT providerID, uuid, name, ratecard_uuid, type, status, deleted_at
       FROM providers WHERE uuid = ? AND deleted_at IS NULL`,
    [uuid],
  );
}

export async function providerBindings(includeInactive: boolean): Promise<ProviderBinding[]> {
  const where = includeInactive ? 'deleted_at IS NULL' : `deleted_at IS NULL AND status = 'A'`;
  const providers = await rows<ProviderRow>(
    main(),
    `SELECT providerID, uuid, name, ratecard_uuid, type, status, deleted_at
       FROM providers WHERE ${where} ORDER BY providerID ASC`,
  );

  const out: ProviderBinding[] = [];
  for (const p of providers) {
    const card = p.ratecard_uuid === null ? null : await findCard(p.ratecard_uuid);
    let version: RateCardVersionRow | null = null;
    if (card !== null && card.type === 'Buy') {
      version = await one<RateCardVersionRow>(
        control(),
        `SELECT * FROM rate_card_version
          WHERE card_uuid = ? AND status = 'published'
          ORDER BY effective_from DESC, version_no DESC LIMIT 1`,
        [card.uuid],
      );
    }
    const rateCount = version?.rate_count ?? 0;
    let problem: string | null = null;
    if (p.ratecard_uuid === null) problem = 'this carrier names no rate card at all';
    else if (card === null) problem = `rate card ${p.ratecard_uuid} does not exist (defect D-3)`;
    else if (card.type !== 'Buy') problem = `rate card "${card.name ?? card.uuid}" is a ${card.type} card, so it is not what this carrier charges us`;
    else if (version === null) problem = 'the Buy card has no published version yet';
    else if (rateCount === 0) problem = 'the Buy card is published but empty, so no cost can be worked out';

    out.push({
      provider_uuid: p.uuid,
      provider_name: p.name,
      provider_type: p.type,
      status: p.status,
      ratecard_uuid: p.ratecard_uuid,
      card_exists: card !== null,
      card_name: card?.name ?? null,
      card_type: card?.type ?? null,
      buy_version_uuid: version?.uuid ?? null,
      buy_version_no: version?.version_no ?? null,
      buy_rate_count: rateCount,
      cost_available: problem === null,
      problem,
    });
  }
  return out;
}

export interface BindingReport {
  providers: number;
  dangling: number;
  bound_to_sell_card: number;
  cost_available: number;
  control: { card_uuid: string; join_returns_a_row: boolean; note: string };
  bindings: ProviderBinding[];
  note: string;
}

/** The D-3 report, with the control the pack's rule about zeros demands. */
export async function bindingReport(includeInactive: boolean): Promise<BindingReport> {
  const bindings = await providerBindings(includeInactive);
  const dangling = bindings.filter((b) => !b.card_exists).length;

  // Control: a card uuid we know exists must resolve through the same lookup.
  const anyCard = await one<RowDataPacket>(main(), 'SELECT uuid FROM ratecards ORDER BY id ASC LIMIT 1');
  const controlUuid = anyCard === null ? null : String(anyCard['uuid']);
  const controlCard = controlUuid === null ? null : await findCard(controlUuid);

  return {
    providers: bindings.length,
    dangling,
    bound_to_sell_card: bindings.filter((b) => b.card_exists && b.card_type !== 'Buy').length,
    cost_available: bindings.filter((b) => b.cost_available).length,
    control: {
      card_uuid: controlUuid ?? '',
      join_returns_a_row: controlCard !== null,
      note:
        controlCard === null
          ? 'There are no rate cards at all, so the zero above proves nothing yet.'
          : 'A rate card that does exist resolves through the same lookup, so the missing ones above are really missing.',
    },
    bindings,
    note:
      dangling === 0
        ? 'Every carrier points at a rate card that exists.'
        : `${String(dangling)} of ${String(bindings.length)} carriers point at a rate card that does not exist. That is defect D-3.`,
  };
}

export interface CreateBuyCardInput {
  name: string;
  service: string;
  providerUuid?: string | null;
  currency?: string;
  actorUuid: string | null;
  bindProvider?: boolean;
}

/** An empty Buy card and its first draft version. No rates: we do not know them. */
export async function createBuyCard(input: CreateBuyCardInput): Promise<{
  card_uuid: string;
  name: string;
  service: string;
  type: CardType;
  version: RateCardVersionRow;
  bound_provider_uuid: string | null;
  note: string;
}> {
  if (input.providerUuid) {
    const provider = await findProvider(input.providerUuid);
    if (provider === null) throw ApiError.notFound('PROVIDER_NOT_FOUND', 'No such carrier.');
  }
  const cardUuid = randomUUID();
  await exec(
    main(),
    `INSERT INTO ratecards (uuid, name, service, type, total_rates, created_by) VALUES (?,?,?, 'Buy', 0, ?)`,
    [cardUuid, input.name.slice(0, 40), input.service, input.actorUuid],
  );

  const version = await createDraft({
    cardUuid,
    providerUuid: input.providerUuid ?? null,
    currency: input.currency ?? 'USD',
    note: 'Empty Buy card template. Load real carrier rates before trusting any margin figure.',
    source: 'manual',
    createdBy: input.actorUuid,
  });

  let bound: string | null = null;
  if (input.providerUuid && input.bindProvider === true) {
    await exec(main(), 'UPDATE providers SET ratecard_uuid = ? WHERE uuid = ? AND deleted_at IS NULL', [
      cardUuid,
      input.providerUuid,
    ]);
    bound = input.providerUuid;
  }

  return {
    card_uuid: cardUuid,
    name: input.name.slice(0, 40),
    service: input.service,
    type: 'Buy',
    version,
    bound_provider_uuid: bound,
    note:
      'The card is empty on purpose. Buy rates are a commercial fact we do not hold, and inventing them would put a false margin on a screen.',
  };
}

export async function bindProviderToCard(
  providerUuid: string,
  cardUuid: string,
): Promise<{ provider_uuid: string; from: string | null; to: string; card_name: string | null }> {
  const provider = await findProvider(providerUuid);
  if (provider === null) throw ApiError.notFound('PROVIDER_NOT_FOUND', 'No such carrier.');
  const card = await findCard(cardUuid);
  if (card === null) throw ApiError.notFound('RATE_CARD_NOT_FOUND', 'No such rate card.');
  if (card.type !== 'Buy') {
    throw ApiError.badRequest(
      'NOT_A_BUY_CARD',
      `"${card.name ?? card.uuid}" is a ${card.type} card. A carrier is bound to what it charges us, which is a Buy card.`,
    );
  }
  await exec(main(), 'UPDATE providers SET ratecard_uuid = ? WHERE uuid = ? AND deleted_at IS NULL', [
    cardUuid,
    providerUuid,
  ]);
  return { provider_uuid: providerUuid, from: provider.ratecard_uuid, to: cardUuid, card_name: card.name };
}
