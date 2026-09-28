import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { describe, it } from 'node:test';
import { RouteRegistrationError } from '../../src/core/errors';
import { buildRouter, type ModuleDef, type RouteDef } from '../../src/core/registry';
import { MODULES } from '../../src/modules';

const noGate = (): [] => [];
const ok = (_req: Request, res: Response): void => {
  res.status(200).json({ data: true });
};

function moduleWith(route: Partial<RouteDef>): ModuleDef {
  return {
    name: 'test',
    basePath: '/test',
    routes: [{ method: 'get', path: '/thing', summary: 'a thing', handler: ok, ...route } as RouteDef],
  };
}

describe('the service refuses to start when a route declares no capability', () => {
  it('throws when a route has neither a permission key nor public nor selfService', () => {
    assert.throws(
      () => buildRouter([moduleWith({})], noGate),
      (err: unknown) => {
        assert.ok(err instanceof RouteRegistrationError);
        assert.match(err.message, /declares no permission key/);
        assert.match(err.message, /refuses to start/);
        return true;
      },
    );
  });

  it('throws when a route declares two kinds at once', () => {
    assert.throws(
      () => buildRouter([moduleWith({ permission: 'company.view', public: true })], noGate),
      RouteRegistrationError,
    );
    assert.throws(
      () => buildRouter([moduleWith({ permission: 'company.view', selfService: true })], noGate),
      RouteRegistrationError,
    );
  });

  it('throws when the key is not in the catalogue', () => {
    assert.throws(
      () => buildRouter([moduleWith({ permission: 'company.teleport' })], noGate),
      (err: unknown) => {
        assert.match((err as Error).message, /not in the permission catalogue/);
        return true;
      },
    );
  });

  it('throws when the same route is registered twice', () => {
    const twice: ModuleDef = {
      name: 'test',
      basePath: '/test',
      routes: [
        { method: 'get', path: '/thing', summary: 'a', permission: 'company.view', handler: ok },
        { method: 'get', path: '/thing', summary: 'b', permission: 'company.view', handler: ok },
      ],
    };
    assert.throws(() => buildRouter([twice], noGate), /registered twice/);
  });

  it('throws when a module base path is neither absolute nor empty', () => {
    assert.throws(
      () => buildRouter([{ name: 'bad', basePath: 'nope', routes: [] }], noGate),
      /basePath must start/,
    );
    assert.doesNotThrow(() => buildRouter([{ name: 'root', basePath: '', routes: [] }], noGate));
  });

  // Control: the same builder accepts a properly declared route.
  it('accepts a route with exactly one permission key', () => {
    const { routes } = buildRouter([moduleWith({ permission: 'company.view' })], noGate);
    assert.equal(routes.length, 1);
    assert.equal(routes[0]?.permission, 'company.view');
  });

  it('accepts public and selfService routes', () => {
    assert.equal(buildRouter([moduleWith({ public: true })], noGate).routes[0]?.isPublic, true);
    assert.equal(buildRouter([moduleWith({ selfService: true })], noGate).routes[0]?.isSelfService, true);
  });
});

describe('the real module set', () => {
  it('builds, and every route declares exactly one kind', () => {
    const { routes } = buildRouter(MODULES, noGate);
    assert.ok(routes.length > 25, `expected a real surface, found ${routes.length}`);
    for (const r of routes) {
      const kinds = [r.permission !== null, r.isPublic, r.isSelfService].filter(Boolean).length;
      assert.equal(kinds, 1, `${r.method} ${r.fullPath} declares ${kinds} kinds`);
    }
  });

  it('keeps the public surface to the routes that cannot carry a token yet', () => {
    const { routes } = buildRouter(MODULES, noGate);
    const publicPaths = routes.filter((r) => r.isPublic).map((r) => `${r.method.toUpperCase()} ${r.fullPath}`).sort();
    assert.deepEqual(publicPaths, [
      'GET /health',
      'POST /auth/login',
      'POST /auth/mfa/verify',
      'POST /identity/admins/accept-invite',
      'POST /impersonation/redeem',
    ]);
  });

  it('refuses to build when one bad route is added to the real set', () => {
    assert.throws(() => buildRouter([...MODULES, moduleWith({})], noGate), RouteRegistrationError);
  });

  it('puts the remaining lane placeholders behind real finance keys', () => {
    const { routes } = buildRouter(MODULES, noGate);
    const byPath = new Map(routes.map((r) => [r.fullPath, r]));
    assert.equal(byPath.get('/plan/upsert')?.permission, 'plan.edit');
    assert.equal(byPath.get('/rate/insert')?.permission, 'rate.edit');
  });

  it('lane PA-7 replaced the invoice.void placeholder with the real route', () => {
    const { routes } = buildRouter(MODULES, noGate);
    const byPath = new Map(routes.map((r) => [r.fullPath, r]));
    assert.equal(byPath.has('/invoice/void'), false, 'the stub is gone');
    assert.equal(byPath.get('/invoices/:uuid/void')?.permission, 'invoice.void');
  });
});
