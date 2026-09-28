// Running and stopping the collector. Kept apart from the serving module on
// purpose: this is the only module file allowed to import the collector.

import type { Request, Response } from 'express';
import Joi from 'joi';
import type { ModuleDef } from '../../core/registry';
import { withJobLockOr409 } from '../../core/single-instance';
import { sendItem } from '../../core/responses';
import { adminOf, recordChanges } from '../../core/types';
import { collect, setKillSwitch } from './collector';
import { collectorControl } from './facts';

function isoDay(value: unknown): string {
  return new Date(value as string).toISOString().slice(0, 10);
}

export const rollupRunModule: ModuleDef = {
  name: 'rollup-run',
  basePath: '/rollups',
  routes: [
    {
      method: 'post',
      path: '/collect',
      summary: 'Run one collection over a day range',
      permission: 'rollup.run',
      validate: {
        body: Joi.object({
          from: Joi.date().iso().required(),
          to: Joi.date().iso().required(),
          kind: Joi.string().valid('daily', 'backfill', 'carrier_quality').default('daily'),
          rebuild: Joi.boolean().default(false),
          include_tenants: Joi.boolean().default(true),
          exclude_suspended: Joi.boolean().default(false),
        }),
      },
      handler: async (req: Request, res: Response): Promise<void> => {
        const body = req.body as {
          from: Date;
          to: Date;
          kind: 'daily' | 'backfill' | 'carrier_quality';
          rebuild: boolean;
          include_tenants: boolean;
          exclude_suspended: boolean;
        };
        const actor = adminOf(req);
        const result = await withJobLockOr409('rollup.collect', () =>
          collect({
            dayFrom: isoDay(body.from),
            dayTo: isoDay(body.to),
            kind: body.kind,
            rebuild: body.rebuild,
            includeTenants: body.include_tenants,
            excludeSuspended: body.exclude_suspended,
            requestedBy: actor.uuid,
          }),
        );
        recordChanges(req, {
          rollup_run: result.runUuid,
          status: result.status,
          rows_written: result.rowsWritten,
        });
        sendItem(res, result, result.status === 'failed' ? 500 : 200);
      },
    },
    {
      method: 'post',
      path: '/control/kill-switch',
      summary: 'Stop the collector before its next tenant, or let it run again',
      permission: 'rollup.run',
      validate: { body: Joi.object({ on: Joi.boolean().required() }) },
      handler: async (req: Request, res: Response): Promise<void> => {
        const { on } = req.body as { on: boolean };
        const actor = adminOf(req);
        await setKillSwitch(on, actor.uuid);
        recordChanges(req, { kill_switch: on });
        sendItem(res, await collectorControl());
      },
    },
  ],
};
