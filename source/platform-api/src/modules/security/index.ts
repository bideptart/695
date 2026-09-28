import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import Joi from 'joi';
import { ApiError } from '../../core/errors';
import type { ModuleDef } from '../../core/registry';
import { sendItem, sendList } from '../../core/responses';
import { adminOf, ctxOf, recordChanges } from '../../core/types';
import { control } from '../../db/pool';
import { exec } from '../../db/query';
import { ipInCidr, loadAllowlist } from '../../services/ip-allowlist';

export const securityModule: ModuleDef = {
  name: 'security',
  basePath: '/security',
  routes: [
    {
      method: 'get',
      path: '/ip-allowlist',
      summary: 'The staff IP allow list. An empty list means every address is allowed.',
      permission: 'security.allowlist.view',
      handler: async (_req: Request, res: Response): Promise<void> => {
        sendList(res, await loadAllowlist());
      },
    },
    {
      method: 'post',
      path: '/ip-allowlist',
      summary: 'Add an address range to the staff allow list',
      permission: 'security.allowlist.edit',
      validate: {
        body: Joi.object({
          cidr: Joi.string().max(64).required(),
          label: Joi.string().max(190).allow(null, '').default(null),
          force: Joi.boolean().default(false),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const actor = adminOf(req);
        const ctx = ctxOf(req);
        const body = req.body as { cidr: string; label: string | null; force: boolean };
        if (!/^[0-9a-fA-F.:]+\/\d{1,3}$/.test(body.cidr)) {
          throw ApiError.badRequest('CIDR_NOT_VALID', 'Write the range as an address and a prefix, for example 203.0.113.0/24.');
        }
        if (!ipInCidr('127.0.0.1', body.cidr) && !ipInCidr('::1', body.cidr)) {
          // The first entry switches the list on. If it does not contain the
          // author's own address, everybody is locked out the moment it lands.
          const existing = (await loadAllowlist()).filter((e) => e.active === 1);
          const coveredAlready = existing.some((e) => ipInCidr(ctx.ip, e.cidr));
          const coveredByThis = ipInCidr(ctx.ip, body.cidr);
          if (!coveredByThis && !coveredAlready && !body.force) {
            throw ApiError.badRequest(
              'WOULD_LOCK_YOU_OUT',
              `Your own address (${ctx.ip}) is not inside ${body.cidr}, and no existing entry covers it. ` +
                'Add a range covering yourself first, or send force: true if you mean it.',
            );
          }
        }
        const uuid = randomUUID();
        await exec(
          control(),
          'INSERT INTO admin_ip_allowlist (uuid, cidr, label, created_by) VALUES (?,?,?,?)',
          [uuid, body.cidr, body.label, actor.uuid],
        );
        recordChanges(req, { allowlist_added: body.cidr });
        sendItem(res, { uuid, cidr: body.cidr, label: body.label }, 201);
      },
    },
    {
      method: 'delete',
      path: '/ip-allowlist/:uuid',
      summary: 'Remove an address range from the staff allow list',
      permission: 'security.allowlist.edit',
      validate: { params: Joi.object({ uuid: Joi.string().guid().required() }) },
      target: (req) => ({ type: 'ip_allowlist', id: req.params['uuid'] ?? null }),
      handler: async (req: Request, res: Response): Promise<void> => {
        const uuid = req.params['uuid'] as string;
        const result = await exec(control(), 'DELETE FROM admin_ip_allowlist WHERE uuid = ?', [uuid]);
        if (result.affectedRows !== 1) throw ApiError.notFound('NOT_FOUND', 'No such entry.');
        recordChanges(req, { allowlist_removed: uuid });
        sendItem(res, { deleted: true });
      },
    },
    {
      method: 'post',
      path: '/ip-allowlist/check',
      summary: 'Ask whether an address would be allowed right now',
      permission: 'security.allowlist.view',
      validate: { body: Joi.object({ ip: Joi.string().max(45).required() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const ip = (req.body as { ip: string }).ip;
        const entries = (await loadAllowlist()).filter((e) => e.active === 1);
        const matched = entries.find((e) => ipInCidr(ip, e.cidr)) ?? null;
        sendItem(res, {
          ip,
          allowed: entries.length === 0 || matched !== null,
          list_is_empty: entries.length === 0,
          matched: matched?.cidr ?? null,
        });
      },
    },
  ],
};
