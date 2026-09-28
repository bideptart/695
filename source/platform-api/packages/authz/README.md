# packages/authz

The one decision function from contract 3.2, the permission catalogue from
contract 3.3, and the system role bundles. **Zero runtime dependencies.**

## Why it is its own package

`default-api` must make the same decision this service makes. It cannot import
from a service it does not depend on, so it vendors a copy of `src/` instead.

## Proving the two copies are the same

`HASH` holds a SHA-256 over the four decision files, in the fixed order named in
`hash.js`, with CRLF normalised to LF.

```
node packages/authz/hash.js           # print the computed hash
node packages/authz/hash.js --write   # rewrite HASH after an intended change
```

`tests/unit/authz-hash.test.ts` fails if `HASH` and the source disagree. The
vendored copy in `default-api` carries the same test, so a drift in either repo
turns a test red rather than quietly splitting the model in two.

## Building the CJS copy

```
npm run build:authz     # -> packages/authz/dist/*.js + *.d.ts, plain CommonJS
```

## Changing a permission key

1. Edit `src/permissions.ts` (and `src/roles.ts` if a bundle changes).
2. `node packages/authz/hash.js --write`.
3. Re-vendor into `default-api` and run its hash test.

A key added here but not granted to any system role is reachable only through a
custom role. That is deliberate.
