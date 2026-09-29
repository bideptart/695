"use strict";
// The files whose content the HASH covers. A vendored copy must match.
//
// Audit defect D-PA2-4: this named four of the six files in src, so `index.ts`
// and `hash-manifest.ts` were covered by neither the hash nor any test. The two
// copies agreed, and nothing made them keep agreeing. `hash.js` now reads the
// DIRECTORY — every .ts file in src — and this list records which files that
// is, so a file added on one side and not the other is caught. A test asserts
// the two agree, and that an edit to either of the two that used to be
// uncovered now moves the hash.
Object.defineProperty(exports, "__esModule", { value: true });
exports.AUTHZ_HASH_FILES = exports.AUTHZ_HASH_ALGORITHM = void 0;
exports.AUTHZ_HASH_ALGORITHM = 'sha256';
exports.AUTHZ_HASH_FILES = Object.freeze([
    'decide.ts',
    'hash-manifest.ts',
    'index.ts',
    'permissions.ts',
    'roles.ts',
    'types.ts',
]);
