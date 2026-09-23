'use strict';
// Computes the authz hash. default-api's vendored copy runs this same script.
// Line endings are normalised so a CRLF checkout does not fake a mismatch.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// EVERY .ts file in src, read from the directory rather than listed here.
// Audit defect D-PA2-4: the list named four of the six files, so index.ts and
// hash-manifest.ts were covered by nothing — the two copies agreed today and
// there was no reason they would keep agreeing. A file added to the package is
// now covered the moment it exists, in both copies, or the hashes differ and
// both drift tests go red.
function filesIn(srcDir) {
  return fs
    .readdirSync(srcDir)
    .filter((name) => name.endsWith('.ts'))
    .sort();
}

function computeAuthzHash(srcDir) {
  const h = crypto.createHash('sha256');
  for (const name of filesIn(srcDir)) {
    const body = fs.readFileSync(path.join(srcDir, name), 'utf8').replace(/\r\n/g, '\n');
    h.update(name, 'utf8');
    h.update('\0', 'utf8');
    h.update(body, 'utf8');
    h.update('\0', 'utf8');
  }
  return h.digest('hex');
}

function readRecordedHash(pkgDir) {
  return fs.readFileSync(path.join(pkgDir, 'HASH'), 'utf8').trim();
}

module.exports = { filesIn, computeAuthzHash, readRecordedHash };

if (require.main === module) {
  const pkgDir = __dirname;
  const computed = computeAuthzHash(path.join(pkgDir, 'src'));
  if (process.argv[2] === '--write') {
    fs.writeFileSync(path.join(pkgDir, 'HASH'), computed + '\n');
    process.stdout.write(computed + '\n');
  } else {
    process.stdout.write(computed + '\n');
  }
}
