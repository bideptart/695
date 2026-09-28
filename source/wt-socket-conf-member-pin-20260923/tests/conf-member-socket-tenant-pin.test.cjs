#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const source = fs.readFileSync(
  path.join(__dirname, '..', 'src', 'controllers', 'SocketController.ts'),
  'utf8',
);

assert.match(source, /"conf-member-control"/, 'conference member event must be registered');
assert.match(
  source,
  /if \(event === "conf-member-control" \|\| event === "remove-call-conf"\)/,
  'participant controls must use the trusted identity path',
);
assert.match(
  source,
  /data\.domain = String\(trustedUser\.domain \|\| ""\)\.trim\(\)/,
  'tenant domain must be overwritten from socket.user',
);
assert.match(
  source,
  /data\.requested_extension = String\(trustedUser\.extension \|\| ""\)\.trim\(\)/,
  'requester extension must be overwritten from socket.user',
);
assert.match(
  source,
  /if \(!data\.domain \|\| !data\.requested_extension\)/,
  'requests without a verified tenant and extension must fail closed',
);

console.log('conference member socket tenant pin tests passed');
