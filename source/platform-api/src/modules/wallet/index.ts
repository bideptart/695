// PA-7 wallet (pack E6). Two questions: what has moved, and does the balance
// agree with the movements.
//
// The reconciliation endpoint REPORTS drift. It does not fix it. A wallet that
// disagrees with its own ledger is a finding for a person, not something to be
// quietly corrected by a job.

import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { main } from '../../db/pool';
import { one, rows, type Row } from '../../db/query';
import { MICROS_PER_UNIT, decimalToMicros, microsToDecimalString, toMicros } from '../invoices/money';
import { companyForInvoice } from '../invoices/service';

const companyParam = Joi.object({ company_uuid: Joi.string().guid().required() });

interface WalletRow extends Row {
  id: number;
  kind: string;
  amount_micros: number | string;
  currency: string;
  idempotency_key: string;
  ref: string | null;
  reason: string | null;
  created_by: string | null;
  created_at: Date;
}

async function walletTableExists(): Promise<boolean> {
  const found = await one<Row & { c: number }>(
    main(),
    `SELECT COUNT(*) AS c FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'wallet_transaction'`,
  );
  return Number(found?.c ?? 0) > 0;
}

export const walletModule: ModuleDef = {
  name: 'wallet',
  basePath: '/wallet',
  routes: [
    {
      method: 'get',
      path: '/:company_uuid/ledger',
      summary: 'Every movement on a customer wallet',
      permission: 'billing.view',
      validate: {
        params: companyParam,
        query: Joi.object({ limit: Joi.number().integer().min(1).max(500).default(100) }),
      },
      target: (req) => ({
        type: 'company',
        id: String(req.params['company_uuid'] ?? ''),
        companyUuid: String(req.params['company_uuid'] ?? ''),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const companyUuid = req.params['company_uuid'] as string;
        const { limit } = req.query as unknown as { limit: number };

        if (!(await walletTableExists())) {
          throw ApiError.notFound(
            'WALLET_LEDGER_ABSENT',
            'wallet_transaction does not exist here. Lane PA-4 owns that table and its migration has not been run.',
          );
        }

        const found = await rows<WalletRow>(
          main(),
          `SELECT id, kind, amount_micros, currency, idempotency_key, ref, reason, created_by, created_at
             FROM wallet_transaction
            WHERE company_uuid = ?
            ORDER BY id DESC
            LIMIT ?`,
          [companyUuid, limit],
        );
        sendList(res, found);
      },
    },
    {
      method: 'get',
      path: '/:company_uuid/reconcile',
      summary: 'Compare the wallet balance with the sum of its movements and report any drift',
      permission: 'billing.view',
      validate: { params: companyParam },
      target: (req) => ({
        type: 'company',
        id: String(req.params['company_uuid'] ?? ''),
        companyUuid: String(req.params['company_uuid'] ?? ''),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const companyUuid = req.params['company_uuid'] as string;
        const company = await companyForInvoice(companyUuid);
        if (company === null) throw ApiError.notFound('COMPANY_NOT_FOUND', 'No such customer.');

        const balanceRow = await one<Row & { credits: string | number | null }>(
          main(),
          'SELECT credits FROM companies WHERE uuid = ?',
          [companyUuid],
        );
        const balanceMicros = decimalToMicros(balanceRow?.credits ?? 0);

        if (!(await walletTableExists())) {
          sendItem(res, {
            company_uuid: companyUuid,
            balance_micros: balanceMicros,
            balance: microsToDecimalString(balanceMicros, 4),
            ledger_micros: null,
            drift_micros: null,
            agrees: null,
            micros_per_unit: MICROS_PER_UNIT,
            note: 'wallet_transaction does not exist here, so there is nothing to compare the balance with. That is a finding, not a pass.',
          });
          return;
        }

        const summed = await one<Row & { total: string | number | null; rows_counted: number }>(
          main(),
          `SELECT SUM(amount_micros) AS total, COUNT(*) AS rows_counted
             FROM wallet_transaction WHERE company_uuid = ?`,
          [companyUuid],
        );
        const ledgerMicros = toMicros(summed?.total ?? 0);
        const drift = balanceMicros - ledgerMicros;

        sendItem(res, {
          company_uuid: companyUuid,
          company_name: company.name,
          balance_micros: balanceMicros,
          balance: microsToDecimalString(balanceMicros, 4),
          ledger_micros: ledgerMicros,
          ledger: microsToDecimalString(ledgerMicros, 4),
          rows_counted: Number(summed?.rows_counted ?? 0),
          drift_micros: drift,
          drift: microsToDecimalString(drift, 4),
          agrees: drift === 0,
          micros_per_unit: MICROS_PER_UNIT,
          note:
            drift === 0
              ? 'The balance and the sum of the movements agree.'
              : 'The balance and the ledger disagree. Nothing here changes either of them: this is reported so a person can decide what happened.',
        });
      },
    },
  ],
};
