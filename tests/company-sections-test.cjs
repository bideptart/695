#!/usr/bin/env node
/* Proves the company settings routes and COMPANY_SECTIONS are the same list, both ways. */
const { routedCompanySections, menuCompanySections } = require('./router-routes.cjs');

let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(`FAIL ${message}`);
};

const routed = routedCompanySections();
const menu = menuCompanySections();

/* Positive control: a parser that found nothing would pass every check below. */
if (routed.length < 10) fail(`router returned only ${routed.length} company sections`);
if (menu.length < 10) fail(`COMPANY_SECTIONS returned only ${menu.length} rows`);

for (const path of routed) {
  if (!menu.includes(path)) {
    fail(`/admin-settings/company/${path} is routed but has no row in COMPANY_SECTIONS - nothing links to it`);
  }
}

for (const path of menu) {
  if (!routed.includes(path)) {
    fail(`COMPANY_SECTIONS offers "${path}" but the router does not mount it - the tab leads nowhere`);
  }
}

/* The two that were hidden, named outright, so a removal fails here with its reason. */
for (const path of ['voicemail', 'calling']) {
  if (!menu.includes(path)) {
    fail(`"${path}" is missing from COMPANY_SECTIONS - it was put back by owner decision on 21 Sep 2026`);
  }
}

if (failed) {
  console.error(`${failed} company-section check(s) failed`);
  process.exit(1);
}
console.log(`Company sections: ${routed.length} routes and ${menu.length} menu rows agree.`);
