import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type Joi from 'joi';
import { rateLimitFor } from '../middleware/rate-limit';
import { isKnownPermission, type PermissionKey, type TargetInput } from '../../packages/authz/src';
import { ApiError, RouteRegistrationError } from './errors';

export type HttpMethod = 'get' | 'post' | 'put' | 'patch' | 'delete';

/** Handlers may be async; buildRouter wraps them so a rejection reaches the error handler. */
export type PlatformHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => void | Promise<void>;

export interface RouteValidation {
  params?: Joi.Schema;
  query?: Joi.Schema;
  body?: Joi.Schema;
}

export interface RouteDef {
  method: HttpMethod;
  path: string;
  summary: string;
  /** Exactly one of: permission, public, selfService. Never two, never none. */
  permission?: PermissionKey;
  /** Login, the one-time passcode step and health only. A public route is still audited. */
  public?: boolean;
  /** Health only: skips the audit table entirely, so a liveness probe never depends on it. */
  skipAudit?: boolean;
  /** Needs a finished sign-in but acts only on the caller's own account. */
  selfService?: boolean;
  validate?: RouteValidation;
  /** Resolves what this request acts on, for the scope test and the audit row. */
  target?: (req: Request) => TargetInput | null | Promise<TargetInput | null>;
  /** What a two-person approval is bound to, so an approval cannot be reused for another payload. */
  approvalPayload?: (req: Request) => unknown;
  handler: PlatformHandler;
}

export interface ModuleDef {
  name: string;
  basePath: string;
  routes: readonly RouteDef[];
}

export interface RegisteredRoute {
  module: string;
  method: HttpMethod;
  fullPath: string;
  permission: PermissionKey | null;
  isPublic: boolean;
  isSelfService: boolean;
  summary: string;
  /** Which parts of the request carry a schema. A test asserts every route that needs one has one. */
  validates: { body: boolean; query: boolean; params: boolean };
  /** True when the path has a ":name" segment, which therefore needs a params schema. */
  hasPathParams: boolean;
}

export interface GateFactory {
  (route: RouteDef, label: string): RequestHandler[];
}

function validationMiddleware(validate: RouteValidation): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const check = (schema: Joi.Schema | undefined, value: unknown, where: string): unknown => {
      if (!schema) return value;
      const { error, value: cleaned } = schema.validate(value, {
        abortEarly: false,
        stripUnknown: true,
      });
      if (error) {
        throw ApiError.badRequest(
          'VALIDATION_FAILED',
          `${where}: ${error.details.map((d) => d.message).join('; ')}`,
        );
      }
      return cleaned;
    };
    try {
      if (validate.params) req.params = check(validate.params, req.params, 'params') as typeof req.params;
      if (validate.query) {
        const cleanedQuery = check(validate.query, req.query, 'query');
        Object.defineProperty(req, 'query', { value: cleanedQuery, writable: true, configurable: true });
      }
      if (validate.body) req.body = check(validate.body, req.body, 'body');
      next();
    } catch (err) {
      next(err);
    }
  };
}

function asyncWrap(handler: PlatformHandler): RequestHandler {
  return (req, res, next) => {
    void Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/**
 * Registers every module's routes. Throws — so the process never comes up —
 * if any route fails to declare exactly one permission key or `public: true`.
 * Contract 3.2, pack S3.
 */
export function buildRouter(
  modules: readonly ModuleDef[],
  gate: GateFactory,
): { router: Router; routes: RegisteredRoute[] } {
  const router = Router();
  const registered: RegisteredRoute[] = [];
  const seen = new Set<string>();

  for (const mod of modules) {
    // '' is allowed for a module that sits at the root of the API prefix.
    if (mod.basePath !== '' && !mod.basePath.startsWith('/')) {
      throw new RouteRegistrationError(`module "${mod.name}": basePath must start with "/" or be empty`);
    }
    for (const route of mod.routes) {
      const fullPath = `${mod.basePath}${route.path}`.replace(/\/+$/, '') || '/';
      const label = `${route.method.toUpperCase()} ${fullPath}`;

      const hasKey = typeof route.permission === 'string' && route.permission.length > 0;
      const isPublic = route.public === true;
      const isSelfService = route.selfService === true;
      const declarations = [hasKey, isPublic, isSelfService].filter(Boolean).length;

      if (declarations === 0) {
        throw new RouteRegistrationError(
          `${label} (module "${mod.name}") declares no permission key. ` +
            'Every route declares exactly one permission key, or public: true, or selfService: true. ' +
            'platform-api refuses to start.',
        );
      }
      if (declarations > 1) {
        throw new RouteRegistrationError(
          `${label} (module "${mod.name}") declares more than one of permission, public and selfService. Choose one.`,
        );
      }
      if (hasKey && !isKnownPermission(route.permission as string)) {
        throw new RouteRegistrationError(
          `${label} (module "${mod.name}") declares "${route.permission}", which is not in the permission catalogue.`,
        );
      }
      if (seen.has(label)) {
        throw new RouteRegistrationError(`${label} is registered twice.`);
      }
      if (route.skipAudit === true && !isPublic) {
        throw new RouteRegistrationError(`${label} (module "${mod.name}") declares skipAudit without public: true.`);
      }
      seen.add(label);

      const chain: RequestHandler[] = [...gate(route, label)];
      // After the gate, so a refused caller is not also counted against a limit
      // they never reached, and so a signed-in caller is keyed by who they are.
      const limiter = rateLimitFor(label);
      if (limiter !== null) chain.push(limiter);
      if (route.validate) chain.push(validationMiddleware(route.validate));
      chain.push(asyncWrap(route.handler));

      router[route.method](fullPath, ...chain);

      registered.push({
        module: mod.name,
        method: route.method,
        fullPath,
        permission: hasKey ? (route.permission as PermissionKey) : null,
        isPublic,
        isSelfService,
        summary: route.summary,
        validates: {
          body: route.validate?.body !== undefined,
          query: route.validate?.query !== undefined,
          params: route.validate?.params !== undefined,
        },
        hasPathParams: /:[A-Za-z_][A-Za-z0-9_]*/.test(fullPath),
      });
    }
  }

  return { router, routes: registered };
}
