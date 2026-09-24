/* The campaign form's dialling-mode rule - the same one the API enforces.
 *   npx esbuild src/lib/campaign-dial-tiers.ts --bundle --platform=node --format=cjs --outfile=tests/campaign-dial-tiers.build.cjs
 *   node tests/campaign-dial-tiers-test.cjs */
const f = require('./campaign-dial-tiers.build.cjs');
let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) { pass++; console.log('    PASS ', name); } else { fail++; console.log('    FAIL ', name); } };
const camp = (access) => ({ IS_SHOW: true, access });
const ESS = camp({ POWER_DIALER: true, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false });
const ADV = camp({ POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: false });
const PRE = camp({ POWER_DIALER: true, PROGRESSIVE_DIALER: true, PREDICTIVE_DIALER: true });
const modes = ['PREVIEW', 'PROGRESSIVE', 'PREDICTIVE', 'INBOUND'];
const offered = (a) => modes.filter((m) => a.allowed(m)).join(',');

console.log('  --- the Sell ladder');
t('Essentials: Preview and Inbound', offered(f.dialModeAccess({ planLine: 'SELL', campaignFeature: ESS })) === 'PREVIEW,INBOUND');
t('Advanced: adds Progressive', offered(f.dialModeAccess({ planLine: 'SELL', campaignFeature: ADV })) === 'PREVIEW,PROGRESSIVE,INBOUND');
t('Premium: every mode', offered(f.dialModeAccess({ planLine: 'SELL', campaignFeature: PRE })) === modes.join(','));
const ess = f.dialModeAccess({ planLine: 'SELL', campaignFeature: ESS });
t('a locked mode names the plan that has it', ess.lockedReason('PREDICTIVE') === 'On Sell Premium' && ess.lockedReason('PROGRESSIVE') === 'On Sell Advanced and Premium');
t('an allowed mode has no reason', ess.lockedReason('PREVIEW') === null);

console.log('  --- every other plan is offered every mode, as before');
t('business phone', offered(f.dialModeAccess({ planLine: 'BUSINESS', campaignFeature: camp({ POWER_DIALER: false, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false }) })) === modes.join(','));
t('Contact centre', f.dialModeAccess({ planLine: 'SUPPORT', campaignFeature: ESS }).tiered === false);
t('plan not in the catalogue', offered(f.dialModeAccess({ planLine: null, campaignFeature: ESS })) === modes.join(','));
t('older Sell plan with no flags', offered(f.dialModeAccess({ planLine: 'SELL', campaignFeature: {} })) === modes.join(','));
t('older Sell plan with every flag false', f.dialModeAccess({ planLine: 'SELL', campaignFeature: camp({ POWER_DIALER: false, PROGRESSIVE_DIALER: false, PREDICTIVE_DIALER: false }) }).tiered === false);

console.log('  --- reading the plan line');
const plans = [{ uuid: 'a', product_line: 'SELL' }, { uuid: 'b', product_line: 'BUSINESS' }];
t('found by uuid', f.planLineOf(plans, 'a') === 'SELL');
t('not found', f.planLineOf(plans, 'zzz') === null && f.planLineOf(undefined, 'a') === null && f.planLineOf(plans, null) === null);

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
