// Compliance: recording access, retention, legal hold, registries, data-subject
// requests (pack I4, I5, I6, S7).

import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf, recordChanges, recordRefusal } from '../../core/types';
import { control } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { canonicalJson, parseJson } from '../rollups/pa8-common';
import { createDsrRequest, readDsrRequest } from './dsr';
import { legalHoldBlocking } from './legal-hold';
import { checkRecordingAccess } from './recording-access';

const uuidParam = Joi.object({ uuid: Joi.string().guid().required() });

/** A body or query field read as a string, without stringifying an object by accident. */
function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}


export const complianceModule: ModuleDef = {
  name: 'compliance',
  basePath: '/compliance',
  routes: [
    // Recording access
    {
      method: 'post',
      path: '/recordings/access-check',
      summary: 'Decide whether this recording may be played, and record the decision',
      permission: 'recording.play',
      validate: {
        body: Joi.object({
          recording_ref: Joi.string().max(190).required(),
          company_uuid: Joi.string().guid().required(),
          owning_company_uuid: Joi.string().guid().required(),
          purpose: Joi.string().max(120).allow(null, '').default(null),
        }),
      },
      target: (req) => ({
        type: 'recording',
        id: asText((req.body as Record<string, unknown>)['recording_ref']),
        companyUuid: asText((req.body as Record<string, unknown>)['company_uuid']),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          recording_ref: string;
          company_uuid: string;
          owning_company_uuid: string;
          purpose: string | null;
        };
        const actor = adminOf(req);
        const ctx = ctxOf(req);
        const decision = await checkRecordingAccess({
          adminUuid: actor.uuid,
          adminEmail: actor.email,
          requestedCompanyUuid: body.company_uuid,
          owningCompanyUuid: body.owning_company_uuid,
          recordingRef: body.recording_ref,
          purpose: body.purpose === '' ? null : body.purpose,
          ip: ctx.ip,
          requestId: ctx.requestId,
        });
        recordChanges(req, {
          recording_access: decision.decision,
          reason: decision.reason,
          log_uuid: decision.log_uuid,
        });
        if (decision.decision === 'deny') {
          // The gate allowed this; the handler is refusing it. Say so, or the
          // audit row keeps the gate's word for it (audit defect D-PA8-1).
          recordRefusal(req, decision.reason);
          res.status(403).json({
            error: { code: decision.reason, message: decision.message },
            log_uuid: decision.log_uuid,
            audited_as: 'read',
          });
          return;
        }
        sendItem(res, decision);
      },
    },
    {
      method: 'get',
      path: '/recordings/access-log',
      summary: 'Who played, or tried to play, which recording',
      permission: 'audit.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          decision: Joi.string().valid('allow', 'deny').optional(),
          limit: Joi.number().integer().min(1).max(500).default(100),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { company_uuid?: string; decision?: string; limit: number };
        const where: string[] = [];
        const params: unknown[] = [];
        if (q.company_uuid) {
          where.push('company_uuid = ?');
          params.push(q.company_uuid);
        }
        if (q.decision) {
          where.push('decision = ?');
          params.push(q.decision);
        }
        sendList(
          res,
          await rows(
            control(),
            `SELECT * FROM recording_access_log ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
              ORDER BY id DESC LIMIT ?`,
            [...params, q.limit],
          ),
        );
      },
    },

    // Retention
    {
      method: 'get',
      path: '/retention-policies',
      summary: 'Retention policies, platform-wide and per company',
      permission: 'retention.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        sendList(res, await rows(control(), 'SELECT * FROM retention_policy ORDER BY scope, data_kind LIMIT 500'));
      },
    },
    {
      method: 'put',
      path: '/retention-policies',
      summary: 'Set a retention policy',
      permission: 'retention.edit',
      validate: {
        body: Joi.object({
          scope: Joi.string().valid('platform', 'company').default('platform'),
          company_uuid: Joi.string().guid().allow(null).default(null),
          data_kind: Joi.string().valid('recording', 'call_record', 'message', 'audit', 'voicemail').required(),
          retain_days: Joi.number().integer().min(1).max(3650).required(),
          action: Joi.string().valid('delete', 'anonymise').default('delete'),
          enabled: Joi.boolean().default(true),
          note: Joi.string().max(255).allow(null, '').default(null),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as Record<string, unknown>;
        if (body['scope'] === 'company' && body['company_uuid'] === null) {
          throw ApiError.badRequest('COMPANY_REQUIRED', 'A company-scoped policy needs a company.');
        }
        if (body['data_kind'] === 'audit' && Number(body['retain_days']) < 2555) {
          throw ApiError.badRequest(
            'AUDIT_RETENTION_TOO_SHORT',
            'The platform audit log is kept for seven years. A shorter retention is refused.',
          );
        }
        const actor = adminOf(req);
        const uuid = randomUUID();
        await exec(
          control(),
          `INSERT INTO retention_policy (uuid, scope, company_uuid, data_kind, retain_days,
             action, enabled, note, updated_by)
           VALUES (?,?,?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE retain_days = VALUES(retain_days), action = VALUES(action),
             enabled = VALUES(enabled), note = VALUES(note), updated_by = VALUES(updated_by)`,
          [
            uuid,
            body['scope'],
            body['company_uuid'],
            body['data_kind'],
            body['retain_days'],
            body['action'],
            body['enabled'] === true ? 1 : 0,
            body['note'] === '' ? null : body['note'],
            actor.uuid,
          ],
        );
        recordChanges(req, { retention: body['data_kind'], days: body['retain_days'] });
        sendItem(
          res,
          {
            ...(await one(
              control(),
              'SELECT * FROM retention_policy WHERE scope = ? AND (company_uuid <=> ?) AND data_kind = ?',
              [body['scope'], body['company_uuid'], body['data_kind']],
            )),
            enforcement:
              'This policy is recorded. Nothing in platform-api deletes data: the job that would apply it does not exist yet, and when it does it must ask legalHoldBlocking() first.',
          },
          201,
        );
      },
    },

    // Legal hold
    {
      method: 'get',
      path: '/legal-holds',
      summary: 'Legal holds, in force and lifted',
      permission: 'retention.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          in_force: Joi.boolean().default(true),
          limit: Joi.number().integer().min(1).max(500).default(200),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { company_uuid?: string; in_force: boolean; limit: number };
        const where: string[] = [];
        const params: unknown[] = [];
        if (q.company_uuid) {
          where.push('company_uuid = ?');
          params.push(q.company_uuid);
        }
        if (q.in_force) where.push('lifted_at IS NULL');
        sendList(
          res,
          await rows(
            control(),
            `SELECT * FROM legal_hold ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
              ORDER BY placed_at DESC LIMIT ?`,
            [...params, q.limit],
          ),
        );
      },
    },
    {
      method: 'post',
      path: '/legal-holds',
      summary: 'Place a legal hold. Nothing may be deleted or aged out while it stands',
      permission: 'legalhold.edit',
      validate: {
        body: Joi.object({
          company_uuid: Joi.string().guid().required(),
          subject_ref: Joi.string().max(190).allow(null, '').default(null),
          matter_ref: Joi.string().max(80).required(),
          reason: Joi.string().max(500).required(),
        }),
      },
      target: (req) => ({
        type: 'company',
        id: asText((req.body as Record<string, unknown>)['company_uuid']),
        companyUuid: asText((req.body as Record<string, unknown>)['company_uuid']),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as Record<string, unknown>;
        const actor = adminOf(req);
        const uuid = randomUUID();
        await exec(
          control(),
          `INSERT INTO legal_hold (uuid, company_uuid, subject_ref, matter_ref, reason, placed_by)
           VALUES (?,?,?,?,?,?)`,
          [
            uuid,
            body['company_uuid'],
            body['subject_ref'] === '' ? null : body['subject_ref'],
            body['matter_ref'],
            body['reason'],
            actor.uuid,
          ],
        );
        recordChanges(req, { legal_hold: uuid, matter: body['matter_ref'] });
        sendItem(res, { uuid, in_force: true }, 201);
      },
    },
    {
      method: 'post',
      path: '/legal-holds/:uuid/lift',
      summary: 'Lift a legal hold, with a reason',
      permission: 'legalhold.edit',
      validate: { params: uuidParam, body: Joi.object({ reason: Joi.string().max(500).required() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const result = await exec(
          control(),
          'UPDATE legal_hold SET lifted_by = ?, lifted_at = NOW(), lift_reason = ? WHERE uuid = ? AND lifted_at IS NULL',
          [actor.uuid, (req.body as { reason: string }).reason, req.params['uuid']],
        );
        if (result.affectedRows === 0) {
          throw ApiError.conflict('NOT_IN_FORCE', 'That hold does not exist or is already lifted.');
        }
        recordChanges(req, { lifted_hold: req.params['uuid'] });
        sendItem(res, { uuid: req.params['uuid'], in_force: false });
      },
    },
    {
      method: 'get',
      path: '/legal-holds/check/:uuid',
      summary: 'Whether a hold stops data for this company being destroyed',
      permission: 'retention.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        sendItem(res, await legalHoldBlocking(req.params['uuid'] as string));
      },
    },

    // 10DLC and STIR/SHAKEN registry
    {
      method: 'get',
      path: '/registry',
      summary: 'Brand, campaign and attestation records',
      permission: 'registry.view',
      validate: {
        query: Joi.object({
          kind: Joi.string().valid('10dlc_brand', '10dlc_campaign', 'stir_shaken', 'number').optional(),
          company_uuid: Joi.string().guid().optional(),
          limit: Joi.number().integer().min(1).max(500).default(200),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { kind?: string; company_uuid?: string; limit: number };
        const where: string[] = [];
        const params: unknown[] = [];
        if (q.kind) {
          where.push('kind = ?');
          params.push(q.kind);
        }
        if (q.company_uuid) {
          where.push('company_uuid = ?');
          params.push(q.company_uuid);
        }
        const found = await rows<RowDataPacket>(
          control(),
          `SELECT * FROM registry_record ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
            ORDER BY created_at DESC LIMIT ?`,
          [...params, q.limit],
        );
        res.status(200).json({
          data: found.map((r) => ({ ...r, detail: parseJson<Record<string, unknown>>(r['detail'] as string | null, {}) })),
          row_count: found.length,
          data_as_of: new Date().toISOString(),
          note: 'A record of what was registered. This service submits nothing to any registry.',
        });
      },
    },
    {
      method: 'post',
      path: '/registry',
      summary: 'Record a registration. Submits nothing anywhere',
      permission: 'registry.edit',
      validate: {
        body: Joi.object({
          kind: Joi.string().valid('10dlc_brand', '10dlc_campaign', 'stir_shaken', 'number').required(),
          company_uuid: Joi.string().guid().required(),
          external_ref: Joi.string().max(120).required(),
          parent_ref: Joi.string().max(120).allow(null, '').default(null),
          status: Joi.string()
            .valid('recorded', 'submitted', 'approved', 'rejected', 'expired')
            .default('recorded'),
          attestation: Joi.string().valid('A', 'B', 'C').allow(null).default(null),
          detail: Joi.object().unknown(true).default({}),
          source: Joi.string().valid('manual', 'import').default('manual'),
        }),
      },
      target: (req) => ({
        type: 'company',
        id: asText((req.body as Record<string, unknown>)['company_uuid']),
        companyUuid: asText((req.body as Record<string, unknown>)['company_uuid']),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as Record<string, unknown>;
        const actor = adminOf(req);
        const uuid = randomUUID();
        await exec(
          control(),
          `INSERT INTO registry_record (uuid, kind, company_uuid, external_ref, parent_ref,
             status, attestation, detail, source, created_by)
           VALUES (?,?,?,?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE status = VALUES(status), attestation = VALUES(attestation),
             detail = VALUES(detail), parent_ref = VALUES(parent_ref), updated_at = NOW()`,
          [
            uuid,
            body['kind'],
            body['company_uuid'],
            body['external_ref'],
            body['parent_ref'] === '' ? null : body['parent_ref'],
            body['status'],
            body['attestation'],
            canonicalJson(body['detail']),
            body['source'],
            actor.uuid,
          ],
        );
        recordChanges(req, { registry: body['kind'], ref: body['external_ref'] });
        sendItem(res, { uuid, submitted_externally: false }, 201);
      },
    },
    {
      method: 'post',
      path: '/registry/import',
      summary: 'Import registry records in bulk. Submits nothing anywhere',
      permission: 'registry.edit',
      validate: {
        body: Joi.object({
          records: Joi.array()
            .items(
              Joi.object({
                kind: Joi.string().valid('10dlc_brand', '10dlc_campaign', 'stir_shaken', 'number').required(),
                company_uuid: Joi.string().guid().required(),
                external_ref: Joi.string().max(120).required(),
                status: Joi.string().max(20).default('recorded'),
                detail: Joi.object().unknown(true).default({}),
              }),
            )
            .min(1)
            .max(1000)
            .required(),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { records } = req.body as {
          records: {
            kind: string;
            company_uuid: string;
            external_ref: string;
            status: string;
            detail: Record<string, unknown>;
          }[];
        };
        const actor = adminOf(req);
        let imported = 0;
        for (const record of records) {
          await exec(
            control(),
            `INSERT INTO registry_record (uuid, kind, company_uuid, external_ref, status, detail,
               source, created_by)
             VALUES (?,?,?,?,?,?, 'import', ?)
             ON DUPLICATE KEY UPDATE status = VALUES(status), detail = VALUES(detail), updated_at = NOW()`,
            [
              randomUUID(),
              record.kind,
              record.company_uuid,
              record.external_ref,
              record.status,
              canonicalJson(record.detail),
              actor.uuid,
            ],
          );
          imported += 1;
        }
        recordChanges(req, { registry_imported: imported });
        sendItem(res, { imported, submitted_externally: false }, 201);
      },
    },

    // Data-subject requests
    {
      method: 'post',
      path: '/dsr/export',
      summary: 'Build a manifest of where a subject data lives. Copies nothing out',
      permission: 'dsr.export',
      validate: {
        body: Joi.object({
          company_uuid: Joi.string().guid().required(),
          subject_kind: Joi.string().valid('person', 'number', 'email').default('person'),
          subject_ref: Joi.string().max(190).required(),
          note: Joi.string().max(500).allow(null, '').default(null),
        }),
      },
      target: (req) => ({
        type: 'company',
        id: asText((req.body as Record<string, unknown>)['company_uuid']),
        companyUuid: asText((req.body as Record<string, unknown>)['company_uuid']),
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as Record<string, unknown>;
        const actor = adminOf(req);
        const result = await createDsrRequest({
          kind: 'export',
          companyUuid: String(body['company_uuid']),
          subjectKind: String(body['subject_kind']),
          subjectRef: String(body['subject_ref']),
          requestedBy: actor.uuid,
          approvalUuid: null,
          note: body['note'] === '' ? null : ((body['note'] as string | null) ?? null),
        });
        recordChanges(req, { dsr_export: result.request_uuid, entries: result.entries.length });
        sendItem(res, result, 201);
      },
    },
    {
      method: 'post',
      path: '/dsr/erase',
      summary: 'Record an erasure request. Two-person, and a DRY RUN only',
      permission: 'dsr.erase',
      validate: {
        body: Joi.object({
          company_uuid: Joi.string().guid().required(),
          subject_kind: Joi.string().valid('person', 'number', 'email').default('person'),
          subject_ref: Joi.string().max(190).required(),
          note: Joi.string().max(500).allow(null, '').default(null),
          approval_reason: Joi.string().max(500).allow(null, '').default(null),
        }),
      },
      target: (req) => ({
        type: 'company',
        id: asText((req.body as Record<string, unknown>)['company_uuid']),
        companyUuid: asText((req.body as Record<string, unknown>)['company_uuid']),
      }),
      approvalPayload: (req) => ({
        company_uuid: (req.body as Record<string, unknown>)['company_uuid'],
        subject_ref: (req.body as Record<string, unknown>)['subject_ref'],
      }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as Record<string, unknown>;
        const actor = adminOf(req);
        const ctx = ctxOf(req);
        const result = await createDsrRequest({
          kind: 'erasure',
          companyUuid: String(body['company_uuid']),
          subjectKind: String(body['subject_kind']),
          subjectRef: String(body['subject_ref']),
          requestedBy: actor.uuid,
          approvalUuid: ctx.approvalUuid,
          note: body['note'] === '' ? null : ((body['note'] as string | null) ?? null),
        });
        recordChanges(req, { dsr_erasure: result.request_uuid, executed: false, dry_run: true });
        sendItem(res, result, 201);
      },
    },
    {
      method: 'get',
      path: '/dsr/:uuid',
      summary: 'Read one data-subject request and its manifest',
      permission: 'retention.view',
      validate: { params: uuidParam },
      handler: async (req: Request, res: Response): Promise<void> => {
        const found = await readDsrRequest(req.params['uuid'] as string);
        if (found === null) throw ApiError.notFound('NOT_FOUND', 'No such request.');
        sendItem(res, found);
      },
    },
    {
      method: 'get',
      path: '/dsr',
      summary: 'Data-subject requests',
      permission: 'retention.view',
      validate: {
        query: Joi.object({
          company_uuid: Joi.string().guid().optional(),
          kind: Joi.string().valid('export', 'erasure').optional(),
          limit: Joi.number().integer().min(1).max(200).default(50),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const q = req.query as unknown as { company_uuid?: string; kind?: string; limit: number };
        const where: string[] = [];
        const params: unknown[] = [];
        if (q.company_uuid) {
          where.push('company_uuid = ?');
          params.push(q.company_uuid);
        }
        if (q.kind) {
          where.push('kind = ?');
          params.push(q.kind);
        }
        sendList(
          res,
          await rows(
            control(),
            `SELECT * FROM dsr_request ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
              ORDER BY requested_at DESC LIMIT ?`,
            [...params, q.limit],
          ),
        );
      },
    },
  ],
};
