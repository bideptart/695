#!/usr/bin/env node
// Emits docs/openapi.yaml from the route registry, so the document cannot drift
// from the routes. Run: npm run openapi

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type Joi from 'joi';
import { API_PREFIX } from '../src/app';
import { buildRouter, type RouteDef } from '../src/core/registry';
import { MODULES } from '../src/modules';
import { getPermission } from '../packages/authz/src';

interface Schema {
  type?: string;
  format?: string;
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  enum?: unknown[];
  pattern?: string;
  default?: unknown;
  nullable?: boolean;
  description?: string;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  minLength?: number;
}

interface JoiDescription {
  type: string;
  flags?: { presence?: string; default?: unknown; only?: boolean };
  keys?: Record<string, JoiDescription>;
  items?: JoiDescription[];
  allow?: unknown[];
  rules?: { name: string; args?: Record<string, unknown> }[];
  matches?: unknown[];
}

function fromJoi(description: JoiDescription): Schema {
  const schema: Schema = {};
  const rules = description.rules ?? [];
  const rule = (name: string): Record<string, unknown> | undefined =>
    rules.find((r) => r.name === name)?.args;

  switch (description.type) {
    case 'string': {
      schema.type = 'string';
      if (rule('guid')) schema.format = 'uuid';
      if (rule('email')) schema.format = 'email';
      const max = rule('max');
      if (max && typeof max['limit'] === 'number') schema.maxLength = max['limit'];
      const min = rule('min');
      if (min && typeof min['limit'] === 'number') schema.minLength = min['limit'];
      const pattern = rule('pattern');
      const regex = pattern?.['regex'];
      // Joi describes a pattern as "/.../flags"; OpenAPI wants the body only.
      if (regex instanceof RegExp) schema.pattern = regex.source;
      else if (typeof regex === 'string') schema.pattern = regex.replace(/^\/(.*)\/[a-z]*$/, '$1');
      break;
    }
    case 'number':
      schema.type = 'integer';
      if (rule('integer') === undefined) schema.type = 'number';
      { const min = rule('min'); if (min && typeof min['limit'] === 'number') schema.minimum = min['limit']; }
      { const max = rule('max'); if (max && typeof max['limit'] === 'number') schema.maximum = max['limit']; }
      break;
    case 'boolean':
      schema.type = 'boolean';
      break;
    case 'date':
      schema.type = 'string';
      schema.format = 'date-time';
      break;
    case 'array':
      schema.type = 'array';
      schema.items = description.items?.[0] ? fromJoi(description.items[0]) : { type: 'string' };
      break;
    case 'object': {
      schema.type = 'object';
      const keys = description.keys ?? {};
      schema.properties = {};
      const required: string[] = [];
      for (const [name, child] of Object.entries(keys)) {
        schema.properties[name] = fromJoi(child);
        if (child.flags?.presence === 'required') required.push(name);
      }
      if (required.length > 0) schema.required = required;
      break;
    }
    default:
      schema.type = 'object';
  }

  if (description.flags?.only === true && Array.isArray(description.allow)) {
    schema.enum = description.allow.filter((v) => v !== null);
  }
  if (Array.isArray(description.allow) && description.allow.includes(null)) schema.nullable = true;
  if (description.flags?.default !== undefined && typeof description.flags.default !== 'function') {
    schema.default = description.flags.default;
  }
  return schema;
}

function yaml(value: unknown, indent = 0): string {
  const pad = ' '.repeat(indent);
  if (value === null) return 'null';
  if (typeof value === 'string') {
    return /^[\w./-]+$/.test(value) && value.length < 80 ? value : JSON.stringify(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return value.map((item) => `\n${pad}- ${yaml(item, indent + 2).replace(/^\s+/, '')}`).join('');
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    if (entries.length === 0) return '{}';
    return entries
      .map(([key, v]) => {
        const rendered = yaml(v, indent + 2);
        const scalar = typeof v !== 'object' || v === null;
        const emptyish = rendered === '{}' || rendered === '[]';
        const quotedKey = /^[\w./-]+$/.test(key) ? key : JSON.stringify(key);
        if (scalar || emptyish) return `\n${pad}${quotedKey}: ${rendered}`;
        if (Array.isArray(v)) return `\n${pad}${quotedKey}:${rendered}`;
        return `\n${pad}${quotedKey}:${rendered}`;
      })
      .join('');
  }
  return JSON.stringify(value);
}

function expressToOpenApi(path: string): string {
  return path.replace(/:([A-Za-z_][A-Za-z0-9_]*)\??/g, '{$1}');
}

function pathParams(path: string): { name: string; in: string; required: boolean; schema: Schema }[] {
  const names = [...path.matchAll(/:([A-Za-z_][A-Za-z0-9_]*)\??/g)].map((m) => m[1] as string);
  return names.map((name) => ({
    name,
    in: 'path',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  }));
}

function queryParams(schema: Joi.Schema | undefined): unknown[] {
  if (!schema) return [];
  const described = schema.describe() as unknown as JoiDescription;
  const keys = described.keys ?? {};
  return Object.entries(keys).map(([name, child]) => ({
    name,
    in: 'query',
    required: child.flags?.presence === 'required',
    schema: fromJoi(child),
  }));
}

function describeRoute(route: RouteDef, module: string, fullPath: string): Record<string, unknown> {
  const def = route.permission ? getPermission(route.permission) : null;
  const notes: string[] = [];
  if (route.permission) notes.push(`**Permission key:** \`${route.permission}\``);
  if (route.public) notes.push('**No token needed.** Audited like every other request.');
  if (route.selfService) {
    notes.push('**Self-service.** Needs a finished sign-in and acts only on the caller\'s own account.');
  }
  if (def?.reauth) notes.push('Needs a re-authentication less than 10 minutes old, or 403 `REAUTH_REQUIRED`.');
  if (def?.twoPerson === true) {
    notes.push('Two-person. The first call answers **202** with an `approval_request_uuid`.');
  }
  if (def?.twoPerson === 'conditional') {
    notes.push('Two-person in some cases; when it applies the answer is **202**.');
  }
  if (def?.topLevelOnly) notes.push('Not available on a grant limited to named brands or customers.');
  if (def?.auditAsRead) notes.push('Recorded in the audit log **as a read**.');

  const responses: Record<string, unknown> = {
    '200': { description: 'Done', content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } } },
  };
  if (route.method === 'post' && !route.public) {
    responses['201'] = { description: 'Created', content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } } };
  }
  if (def?.twoPerson) {
    responses['202'] = {
      description: 'A second approver is needed. Nothing has happened yet.',
      content: { 'application/json': { schema: { $ref: '#/components/schemas/Pending' } } },
    };
  }
  responses['400'] = { description: 'The request was not valid', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  if (!route.public) {
    responses['401'] = { description: 'No usable token. **This one signs the user out.**', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
    responses['403'] = { description: 'Refused. **This does not sign the user out** (D-2).', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  }
  responses['404'] = { description: 'Not found', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };

  const operation: Record<string, unknown> = {
    tags: [module],
    summary: route.summary,
    description: notes.join('\n\n'),
    operationId: `${route.method}${fullPath.replace(/[^A-Za-z0-9]+(.)/g, (_m, c: string) => c.toUpperCase())}`,
    security: route.public ? [] : [{ platformToken: [] }],
    responses,
  };

  const params = [...pathParams(fullPath), ...queryParams(route.validate?.query)];
  if (params.length > 0) operation['parameters'] = params;

  if (route.validate?.body) {
    operation['requestBody'] = {
      required: true,
      content: {
        'application/json': {
          schema: fromJoi(route.validate.body.describe() as unknown as JoiDescription),
        },
      },
    };
  }
  return operation;
}

function build(): string {
  const { routes } = buildRouter(MODULES, () => []);
  const byPath = new Map<string, Record<string, unknown>>();

  for (const mod of MODULES) {
    for (const route of mod.routes) {
      const fullPath = `${mod.basePath}${route.path}`.replace(/\/+$/, '') || '/';
      const openApiPath = expressToOpenApi(fullPath);
      const entry = byPath.get(openApiPath) ?? {};
      entry[route.method] = describeRoute(route, mod.name, fullPath);
      byPath.set(openApiPath, entry);
    }
  }

  const document = {
    openapi: '3.0.3',
    info: {
      title: 'MyCountryMobile platform-api',
      version: '0.1.0',
      description: [
        'The platform account service: identity, audit, approvals, governed',
        'impersonation and company service state.',
        '',
        'Every route declares exactly one permission key, or is marked public, or',
        'is self-service. The service refuses to start otherwise.',
        '',
        'A **403 never signs the administrator out**; only a 401 does (defect D-2).',
        '',
        'This file is generated from the route registry by scripts/gen-openapi.ts.',
        'Do not hand-edit it; change the routes and run `npm run openapi`.',
      ].join('\n'),
    },
    servers: [{ url: API_PREFIX, description: 'Path prefix on whichever host runs the service' }],
    tags: MODULES.map((m) => ({ name: m.name })),
    components: {
      securitySchemes: {
        platformToken: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            'A platform token, HS256 over ADMIN_JWT_SECRET, aud mcm-platform, iss platform-api, 8 hours. A customer token fails signature verification here.',
        },
      },
      schemas: {
        Item: {
          type: 'object',
          properties: {
            data: { type: 'object' },
            data_as_of: { type: 'string', format: 'date-time' },
          },
        },
        List: {
          type: 'object',
          description: 'Every list carries row_count and data_as_of (pack G6).',
          properties: {
            data: { type: 'array', items: { type: 'object' } },
            row_count: { type: 'integer' },
            data_as_of: { type: 'string', format: 'date-time' },
            next_cursor: { type: 'string', nullable: true },
          },
        },
        Pending: {
          type: 'object',
          description: 'A two-person action waiting for a second approver. Nothing has happened yet.',
          properties: {
            data: {
              type: 'object',
              properties: {
                approval_request_uuid: { type: 'string', format: 'uuid' },
                permission_key: { type: 'string' },
                status: { type: 'string', enum: ['pending'] },
                expires_at: { type: 'string', format: 'date-time' },
                reason: { type: 'string' },
              },
            },
          },
        },
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              required: ['code', 'message'],
              properties: {
                code: { type: 'string', description: 'A stable machine-readable reason.' },
                message: { type: 'string', description: 'Plain English, safe to show a person.' },
              },
            },
          },
        },
      },
    },
    paths: Object.fromEntries([...byPath.entries()].sort(([a], [b]) => a.localeCompare(b))),
  };

  const header = [
    '# GENERATED FILE - do not hand-edit.',
    '# Source: scripts/gen-openapi.ts reading src/modules.',
    `# Routes: ${routes.length} (${routes.filter((r) => r.permission !== null).length} behind a permission key,`,
    `#   ${routes.filter((r) => r.isPublic).length} public, ${routes.filter((r) => r.isSelfService).length} self-service)`,
    '',
  ].join('\n');

  return `${header}${yaml(document).replace(/^\n/, '')}\n`;
}

const out = join(__dirname, '..', 'docs', 'openapi.yaml');
writeFileSync(out, build());
process.stdout.write(`${out}\n`);
