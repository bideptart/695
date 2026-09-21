#!/usr/bin/env node
/* The company settings menu and the company settings routes must be the same
 * list.
 *
 * Ringing & voicemail and Calling were routed, built and left out of
 * COMPANY_SECTIONS for eighteen days. Both pages opened if the URL was typed
 * and nothing linked to either, so company ring time could not be changed from
 * the product at all, and Calling is the only screen that writes the key the
 * switch reads on every outbound call. This test is what stops that happening
 * again in either direction: a route with no menu row is unreachable, and a
 * menu row with no route is a tab that leads nowhere.
 *
 *     node tests/company-sections-test.cjs
 */
const { routedCompanySections, menuCompanySections } = require('./router-routes.cjs');

let failed = 0;
const fail = (message) => {
  failed += 1;
  console.error(`FAIL ${message}`);
};

const routed = routedCompanySections();
const menu = menuCompanySections();

/* Positive control: the list must not be empty, or every assertion below would
   pass against a parser that found nothing. */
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

/* The two that were hidden, named outright, so a future removal fails here with
   the reason rather than as an anonymous set difference. */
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
