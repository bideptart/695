import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { buildRouter, type ModuleDef, type RegisteredRoute } from './core/registry';
import { requestContext } from './middleware/context';
import { auditWriter } from './middleware/audit-writer';
import { errorHandler, notFoundHandler } from './middleware/errors';
import { gateFor } from './middleware/gate';
import { ipAllowlist } from './middleware/ip-allowlist';
import { MODULES } from './modules';

export const API_PREFIX = '/api/platform/v1';

/** The JSON body limit. The rate import reads a raw stream and has its own. */
export const BODY_LIMIT = process.env['BODY_LIMIT'] ?? '1mb';

export interface BuiltApp {
  app: Express;
  routes: RegisteredRoute[];
}

export function createApp(modules: readonly ModuleDef[] = MODULES): BuiltApp {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: false }));
  // The context comes BEFORE the body parser: a body that is too large or is
  // not JSON is a request like any other and needs a request id and an audit
  // row. With the parser first, that error reached the handler with no context
  // and every oversized body was answered 500.
  app.use(requestContext);
  app.use(express.json({ limit: BODY_LIMIT }));
  app.use(auditWriter);
  app.use(ipAllowlist);

  // Throws if any route fails to declare a capability, so the process never comes up.
  const { router, routes } = buildRouter(modules, gateFor);
  app.use(API_PREFIX, router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return { app, routes };
}
