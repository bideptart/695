'use strict';
// Compiles packages/authz to plain CJS in dist/ and refreshes HASH.

const { execFileSync } = require('node:child_process');
const path = require('node:path');

const pkgDir = __dirname;
const tsc = path.join(pkgDir, '..', '..', 'node_modules', '.bin', 'tsc');

execFileSync(tsc, ['-p', path.join(pkgDir, 'tsconfig.json')], { stdio: 'inherit' });
execFileSync(process.execPath, [path.join(pkgDir, 'hash.js'), '--write'], { stdio: 'inherit' });
