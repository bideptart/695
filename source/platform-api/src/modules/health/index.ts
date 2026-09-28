import type { Request, Response } from 'express';
import type { ModuleDef } from '../../core/registry';

export const healthModule: ModuleDef = {
  name: 'health',
  basePath: '/health',
  routes: [
    {
      method: 'get',
      path: '',
      summary: 'Liveness probe',
      public: true,
      skipAudit: true,
      handler: (_req: Request, res: Response): void => {
        res.status(200).json({ data: { status: 'ok', service: 'platform-api' } });
      },
    },
  ],
};
