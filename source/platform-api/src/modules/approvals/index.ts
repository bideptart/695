import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { exec, rows } from '../../db/query';
import { expireStaleApprovals, findApproval } from '../../services/approvals';
import { heldKeys, loadGrants } from '../../services/grants';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });
const noteBody = Joi.object({ note: Joi.string().max(500).allow(null, '').default(null) });

export const approvalsModule: ModuleDef = {
  name: 'approvals',
  basePath: '/approvals',
  routes: [
    {
      method: 'get',
      path: '',
      summary: 'List approval requests',
      permission: 'approval.view',
      validate: {
        query: Joi.object({
          status: Joi.string().valid('pending', 'approved', 'rejected', 'consumed', 'expired').optional(),
          limit: Joi.number().integer().min(1).max(200).default(50),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        await expireStaleApprovals();
        const q = req.query as unknown as { status?: string; limit: number };
        const found = await rows(
          control(),
          `SELECT uuid, permission_key, method, route, target_type, target_id, company_uuid,
                  reason, requested_by, requested_at, status, decided_by, decided_at,
                  decision_note, consumed_at, expires_at
             FROM approval_request
            ${q.status ? 'WHERE status = ?' : ''}
            ORDER BY id DESC LIMIT ?`,
          q.status ? [q.status, q.limit] : [q.limit],
        );
        sendList(res, found);
      },
    },
    {
      method: 'post',
      path: '/:uuid/approve',
      summary: 'Approve somebody else\'s request for a two-person action',
      permission: 'approval.decide',
      validate: { params: uuidParam, body: noteBody },
      target: (req) => ({ type: 'approval_request', id: req.params['uuid'] ?? null }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const uuid = req.params['uuid'] as string;
        const approval = await findApproval(uuid);
        if (approval === null) throw ApiError.notFound('APPROVAL_NOT_FOUND', 'No such request.');
        if (approval.status !== 'pending') {
          throw ApiError.conflict('APPROVAL_NOT_PENDING', `That request is already ${approval.status}.`);
        }
        if (approval.expires_at.getTime() <= Date.now()) {
          await exec(control(), `UPDATE approval_request SET status = 'expired' WHERE uuid = ?`, [uuid]);
          throw ApiError.conflict('APPROVAL_EXPIRED', 'That request has expired.');
        }
        if (approval.requested_by === actor.uuid) {
          throw ApiError.forbidden('SELF_APPROVAL_REFUSED', 'You cannot approve your own request.');
        }
        // The approver must hold the very capability being approved.
        const held = heldKeys(await loadGrants(actor.uuid));
        if (!held.has(approval.permission_key)) {
          throw ApiError.forbidden(
            'APPROVER_LACKS_KEY',
            `You cannot approve ${approval.permission_key} because you do not hold it yourself.`,
          );
        }
        const updated = await exec(
          control(),
          `UPDATE approval_request SET status = 'approved', decided_by = ?, decided_at = NOW(), decision_note = ?
            WHERE uuid = ? AND status = 'pending'`,
          [actor.uuid, (req.body as { note: string | null }).note, uuid],
        );
        if (updated.affectedRows !== 1) {
          throw ApiError.conflict('APPROVAL_NOT_PENDING', 'Somebody else decided that request first.');
        }
        recordChanges(req, { approved: approval.permission_key, requested_by: approval.requested_by });
        sendItem(res, { uuid, status: 'approved' });
      },
    },
    {
      method: 'post',
      path: '/:uuid/reject',
      summary: 'Reject a request for a two-person action',
      permission: 'approval.decide',
      validate: { params: uuidParam, body: noteBody },
      target: (req) => ({ type: 'approval_request', id: req.params['uuid'] ?? null }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const uuid = req.params['uuid'] as string;
        const approval = await findApproval(uuid);
        if (approval === null) throw ApiError.notFound('APPROVAL_NOT_FOUND', 'No such request.');
        if (approval.status !== 'pending') {
          throw ApiError.conflict('APPROVAL_NOT_PENDING', `That request is already ${approval.status}.`);
        }
        if (approval.requested_by === actor.uuid) {
          throw ApiError.forbidden('SELF_DECISION_REFUSED', 'You cannot decide your own request.');
        }
        await exec(
          control(),
          `UPDATE approval_request SET status = 'rejected', decided_by = ?, decided_at = NOW(), decision_note = ?
            WHERE uuid = ? AND status = 'pending'`,
          [actor.uuid, (req.body as { note: string | null }).note, uuid],
        );
        recordChanges(req, { rejected: approval.permission_key });
        sendItem(res, { uuid, status: 'rejected' });
      },
    },
  ],
};
