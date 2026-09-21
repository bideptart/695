/* The extension namespace: pool, office prefix, person — and the refusals.
 *
 * The test the spec asks for is the duplicate ACROSS TWO OFFICES, because that
 * is the one a per-office check would pass. The control beside it is a free
 * extension being accepted, so a refusal here means the rule fired and not that
 * everything is refused.
 */

const {
  checkExtension,
  nextFreeExtension,
  findPrefixOverlaps,
  officeRange,
  isReservedExtension,
  duplicateExtensions,
  reservedInUse,
  hasExtensionShape,
  EMERGENCY_CODES,
  FEATURE_CODES,
} = require('./extension-pool.build.cjs');

let passed = 0;
let failed = 0;

const is = (name, actual, expected) => {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a === b) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}\n  expected ${b}\n  actual   ${a}`);
  }
};

const ok = (name, condition) => {
  if (condition) passed += 1;
  else {
    failed += 1;
    console.error(`FAIL ${name}`);
  }
};

const POOL = { start: '2000', end: '2999' };
const OFFICES = [
  { site_uuid: 'mumbai', name: 'Mumbai', prefix: '20' },
  { site_uuid: 'delhi', name: 'Delhi', prefix: '21' },
];

/* ---- THE TEST: a duplicate across two offices is refused ----------------- */

const mumbaiPerson = {
  kind: 'person', uuid: 'u-1', name: 'Asha Rao', extension: '2001', site_uuid: 'mumbai',
};

{
  // Delhi tries to hand out 2001, which Mumbai already gave to Asha.
  const result = checkExtension({
    extension: '2001',
    site_uuid: 'delhi',
    pool: POOL,
    offices: OFFICES,
    holders: [mumbaiPerson],
  });
  // Delhi's own range refuses it first, which is the stronger refusal.
  ok('a Mumbai extension is refused to Delhi', result.ok === false);
  ok('the refusal has a reason', typeof result.message === 'string' && result.message.length > 0);
}

{
  // The same duplicate with NO office ranges configured — the case that proves
  // uniqueness is company-wide and not an artefact of the ranges.
  const result = checkExtension({
    extension: '2001',
    site_uuid: 'delhi',
    pool: POOL,
    offices: [],
    holders: [mumbaiPerson],
  });
  is('duplicate across offices, no ranges: refused as IN_USE', result.code, 'IN_USE');
  ok('the refusal names who holds it', result.message.includes('Asha Rao'));
  is('the holder comes back with the refusal', result.holder.uuid, 'u-1');
}

/* ---- THE CONTROL: a free extension is accepted --------------------------- */

{
  const result = checkExtension({
    extension: '2002',
    site_uuid: 'mumbai',
    pool: POOL,
    offices: OFFICES,
    holders: [mumbaiPerson],
  });
  is('CONTROL: a free extension in range is accepted', result, { ok: true });
}

{
  // Editing the person who already holds 2001 does not refuse their own number.
  const result = checkExtension({
    extension: '2001',
    site_uuid: 'mumbai',
    pool: POOL,
    offices: OFFICES,
    holders: [mumbaiPerson],
    ignore_uuid: 'u-1',
  });
  is('CONTROL: a person keeps their own extension on edit', result, { ok: true });
}

/* ---- The whole namespace, not just people -------------------------------- */

{
  const holders = [
    { kind: 'room', uuid: 'd-9', name: 'Reception handset', extension: '2050', site_uuid: 'mumbai' },
  ];
  const result = checkExtension({
    extension: '2050', site_uuid: 'mumbai', pool: POOL, offices: OFFICES, holders,
  });
  is('a room phone holds the number against a person', result.code, 'IN_USE');
  ok('the refusal says it is a room', result.message.includes('room phone'));
}

{
  const holders = [
    { kind: 'department', uuid: 'g-1', name: 'Sales', extension: '2100' },
  ];
  const result = checkExtension({ extension: '2100', pool: POOL, holders });
  ok('a department holds the number too', result.code === 'IN_USE' && result.message.includes('Sales'));
}

{
  const holders = [
    { kind: 'contact_centre', uuid: 'q-1', name: 'Support', extension: '2200' },
  ];
  const result = checkExtension({ extension: '2200', pool: POOL, holders });
  ok('a contact centre holds the number too', result.code === 'IN_USE' && result.message.includes('Support'));
}

/* ---- Emergency and feature codes ----------------------------------------- */

EMERGENCY_CODES.forEach((code) => {
  ok(`${code} reads as reserved`, isReservedExtension(code) === true);
});
FEATURE_CODES.forEach((code) => {
  ok(`${code} reads as reserved`, isReservedExtension(code) === true);
});

ok('an extension beginning with an emergency code is reserved', isReservedExtension('9110') === true);
ok('CONTROL: 2001 is not reserved', isReservedExtension('2001') === false);
ok('CONTROL: 1911 is not reserved — it does not begin with 911', isReservedExtension('1911') === false);

{
  const result = checkExtension({ extension: '911', holders: [] });
  is('911 is refused before anything else is checked', result.code, 'RESERVED');
}

{
  const result = checkExtension({ extension: '988', pool: { start: '100', end: '999' }, holders: [] });
  is('a reserved code inside the pool is still refused', result.code, 'RESERVED');
}

/* ---- Shape ---------------------------------------------------------------- */

ok('three digits is a shape', hasExtensionShape('100') === true);
ok('six digits is a shape', hasExtensionShape('100000') === true);
ok('two digits is not', hasExtensionShape('10') === false);
ok('seven digits is not', hasExtensionShape('1000000') === false);
ok('letters are not', hasExtensionShape('10a') === false);
is('a bad shape is refused with SHAPE', checkExtension({ extension: '1x', holders: [] }).code, 'SHAPE');

/* ---- The pool and the office slice --------------------------------------- */

is('a prefix derives a range from the pool width',
  officeRange({ site_uuid: 'mumbai', name: 'Mumbai', prefix: '20' }, POOL),
  { start: '2000', end: '2099' });

is('an explicit range wins over the prefix',
  officeRange({ site_uuid: 'a', name: 'A', prefix: '20', range_start: '2500', range_end: '2599' }, POOL),
  { start: '2500', end: '2599' });

is('no prefix and no range is no slice',
  officeRange({ site_uuid: 'a', name: 'A' }, POOL), null);

is('outside the company pool is refused',
  checkExtension({ extension: '3000', pool: POOL, holders: [] }).code, 'OUTSIDE_POOL');

is('outside the office slice is refused',
  checkExtension({
    extension: '2150', site_uuid: 'mumbai', pool: POOL, offices: OFFICES, holders: [],
  }).code, 'OUTSIDE_OFFICE_RANGE');

is('CONTROL: with no pool set, nothing is outside it',
  checkExtension({ extension: '3000', holders: [] }), { ok: true });

/* ---- Office prefix overlap ----------------------------------------------- */

is('CONTROL: 20 and 21 do not overlap', findPrefixOverlaps(OFFICES, POOL).length, 0);

{
  const overlapping = [
    { site_uuid: 'a', name: 'Mumbai', range_start: '2000', range_end: '2099' },
    { site_uuid: 'b', name: 'Delhi', range_start: '2050', range_end: '2149' },
  ];
  const found = findPrefixOverlaps(overlapping, POOL);
  is('an overlap is found', found.length, 1);
  ok('the overlap names both ends',
    found[0].message.includes('Mumbai') && found[0].message.includes('Delhi')
    && found[0].message.includes('2050'));
}

{
  const nested = [
    { site_uuid: 'a', name: 'Wide', prefix: '2' },
    { site_uuid: 'b', name: 'Narrow', prefix: '20' },
  ];
  is('a prefix inside another prefix overlaps', findPrefixOverlaps(nested, POOL).length, 1);
}

is('an office with no slice is skipped, not treated as zero',
  findPrefixOverlaps([
    { site_uuid: 'a', name: 'A', prefix: '20' },
    { site_uuid: 'b', name: 'B' },
  ], POOL).length, 0);

/* ---- Next free ------------------------------------------------------------ */

is('the next free number in an office slice',
  nextFreeExtension({
    site_uuid: 'mumbai', pool: POOL, offices: OFFICES,
    holders: [
      { kind: 'person', uuid: '1', name: 'A', extension: '2000' },
      { kind: 'person', uuid: '2', name: 'B', extension: '2001' },
    ],
  }), '2002');

is('with no office it falls back to the company pool',
  nextFreeExtension({ pool: POOL, holders: [] }), '2000');

is('a full slice suggests nothing',
  nextFreeExtension({
    site_uuid: 'tiny', pool: POOL,
    offices: [{ site_uuid: 'tiny', name: 'Tiny', range_start: '2000', range_end: '2001' }],
    holders: [
      { kind: 'person', uuid: '1', name: 'A', extension: '2000' },
      { kind: 'person', uuid: '2', name: 'B', extension: '2001' },
    ],
  }), null);

is('no pool and no office means no suggestion',
  nextFreeExtension({ holders: [] }), null);

{
  // The suggestion must itself survive the check, or it is worse than nothing.
  const suggestion = nextFreeExtension({
    site_uuid: 'x', pool: { start: '100', end: '999' },
    offices: [{ site_uuid: 'x', name: 'X', range_start: '110', range_end: '130' }],
    holders: [],
  });
  const verdict = checkExtension({
    extension: suggestion, site_uuid: 'x', pool: { start: '100', end: '999' },
    offices: [{ site_uuid: 'x', name: 'X', range_start: '110', range_end: '130' }],
    holders: [],
  });
  is('a suggestion is always one the save accepts', verdict, { ok: true });
}

{
  const suggestion = nextFreeExtension({
    site_uuid: 'x', pool: { start: '900', end: '999' },
    offices: [{ site_uuid: 'x', name: 'X', range_start: '910', range_end: '915' }],
    holders: [{ kind: 'person', uuid: '1', name: 'A', extension: '910' }],
  });
  is('a reserved code is skipped by the suggestion', suggestion, '912');
}

/* ---- The dry-run report --------------------------------------------------- */

{
  const holders = [
    { kind: 'person', uuid: '1', name: 'Asha', extension: '2001', site_uuid: 'mumbai' },
    { kind: 'person', uuid: '2', name: 'Ben', extension: '2001', site_uuid: 'delhi' },
    { kind: 'room', uuid: '3', name: 'Reception', extension: '2002' },
  ];
  const groups = duplicateExtensions(holders);
  is('one duplicate group', groups.length, 1);
  is('the duplicate is 2001', groups[0].extension, '2001');
  is('both sides are reported', groups[0].holders.length, 2);
  ok('the report proposes no winner', groups[0].keep === undefined);
}

is('CONTROL: no duplicates reports nothing',
  duplicateExtensions([
    { kind: 'person', uuid: '1', name: 'A', extension: '2001' },
    { kind: 'person', uuid: '2', name: 'B', extension: '2002' },
  ]).length, 0);

is('somebody sitting on a reserved code is reported',
  reservedInUse([
    { kind: 'person', uuid: '1', name: 'A', extension: '911' },
    { kind: 'person', uuid: '2', name: 'B', extension: '2002' },
  ]).length, 1);

console.log(`extension-pool: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
