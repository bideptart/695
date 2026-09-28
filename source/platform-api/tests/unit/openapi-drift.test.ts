// docs/openapi.yaml is the only description of this API that lane PA-9 and any
// outside developer will read. If it drifts from the route registry, they build
// against something that is not there, or miss something that is.
//
// So the document's path+method set must EQUAL the registry's. Not a subset,
// not a superset: equal. A route added without regenerating the document fails
// here, and so does a path left in the document after its route was removed.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createApp } from '../../src/app';
import { MODULES } from '../../src/modules';

const DOC = join(__dirname, '..', '..', 'docs', 'openapi.yaml');
const METHODS = new Set(['get', 'post', 'put', 'patch', 'delete']);

/**
 * Reads the path+method pairs out of the document. A tiny reader rather than a
 * YAML dependency: the generator writes two-space indentation and nothing else,
 * and a parser that accepts more than the generator writes would hide a fault.
 */
function operationsInDocument(): Set<string> {
  const out = new Set<string>();
  let inPaths = false;
  let currentPath: string | null = null;

  for (const raw of readFileSync(DOC, 'utf8').split('\n')) {
    if (raw.startsWith('paths:')) {
      inPaths = true;
      continue;
    }
    if (!inPaths) continue;
    // A top-level key ends the paths block.
    if (/^[A-Za-z]/.test(raw)) break;

    // The emitter quotes a key that contains a brace, so both forms appear.
    const path = /^ {2}"?(\/[^"]*?)"?:\s*$/.exec(raw);
    if (path) {
      currentPath = path[1] as string;
      continue;
    }
    const method = /^ {4}([a-z]+):\s*$/.exec(raw);
    if (method && currentPath !== null && METHODS.has(method[1] as string)) {
      out.add(`${(method[1] as string).toUpperCase()} ${currentPath}`);
    }
  }
  return out;
}

/** The registry's operations, in the document's own path style. */
function operationsInRegistry(): Set<string> {
  const { routes } = createApp(MODULES);
  return new Set(
    routes.map((r) => {
      // The document writes {uuid}; express writes :uuid.
      const path = r.fullPath.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, '{$1}');
      // The document's paths are relative to the server prefix, which it
      // declares once under `servers`.
      return `${r.method.toUpperCase()} ${path}`;
    }),
  );
}

describe('docs/openapi.yaml cannot drift from the route registry', () => {
  const inDoc = operationsInDocument();
  const inCode = operationsInRegistry();

  it('the reader finds operations at all, which is the control on the two tests below', () => {
    assert.ok(inDoc.size > 100, `only ${String(inDoc.size)} operations were read from the document`);
    assert.ok(inCode.size > 100, `only ${String(inCode.size)} routes were found in the registry`);
  });

  it('every route in the service is in the document', () => {
    const missing = [...inCode].filter((op) => !inDoc.has(op)).sort();
    assert.deepEqual(
      missing,
      [],
      `${String(missing.length)} route(s) are not in docs/openapi.yaml. Run: npm run openapi`,
    );
  });

  it('every operation in the document is a route in the service', () => {
    const extra = [...inDoc].filter((op) => !inCode.has(op)).sort();
    assert.deepEqual(
      extra,
      [],
      `${String(extra.length)} operation(s) in docs/openapi.yaml no longer exist. Run: npm run openapi`,
    );
  });

  it('the two sets are the same size, so neither test passed by being empty', () => {
    assert.equal(inDoc.size, inCode.size);
  });

  it('the document names the permission key each route needs', () => {
    const body = readFileSync(DOC, 'utf8');
    // A spot check with a control: a key that exists is named, one that does
    // not is absent, so a match means the generator really writes them.
    assert.ok(body.includes('rollup.run'), 'a real permission key is missing from the document');
    assert.ok(body.includes('invoice.void'), 'a real permission key is missing from the document');
    assert.ok(!body.includes('rollup.nonsense'), 'the control matched something it should not');
  });
});
