import { mkdtempSync, mkdirSync, copyFileSync, symlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Never trust checked-in generated test bundles. Compile the current source
// into an isolated fixture so concurrent builds cannot overwrite each other.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'unified-core-regressions-'));
const tests = join(scratch, 'tests');
mkdirSync(tests);
symlinkSync(join(root, 'src'), join(scratch, 'src'), 'dir');
const run = (program, args) => {
  const result = spawnSync(program, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${program} failed (${result.status ?? result.signal})`);
};

try {
  for (const name of ['product-plans', 'product-plans-live', 'plan-catalogue', 'plan-compare', 'plan-parity', 'pricing-cards', 'save-confirmed-dnd', 'incoming-alert-visibility', 'person-profile-fields', 'recording-policy', 'conference-association', 'console-wrapup-sessions', 'console-live-session-groups', 'office-contacts']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  for (const name of ['plans-fixture.json', 'product-plans-live-fixture.json', 'product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'recording-policy-test.cjs', 'conference-association-test.cjs', 'console-wrapup-sessions-test.cjs', 'console-live-session-groups-test.cjs', 'office-contacts-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
  }
  for (const name of ['product-plans-live-test.cjs', 'plan-catalogue-test.cjs', 'plan-compare-test.cjs', 'plan-parity-test.cjs', 'pricing-cards-test.cjs', 'sell-line-test.cjs', 'connect-plans-test.cjs', 'dnd-regression.test.cjs', 'person-profile-fields-test.cjs', 'recording-policy-test.cjs', 'conference-association-test.cjs', 'console-wrapup-sessions-test.cjs', 'console-live-session-groups-test.cjs', 'office-contacts-test.cjs']) {
    run(process.execPath, [join(tests, name)]);
  }
  // CA-B6: the five supervision/recording/transfer-scope policy fields and
  // their enforcement gate. This one has @/lib imports (settings-resolver,
  // company-rule-flags), unlike its neighbours in the loop above, so it is
  // bundled on its own with the alias those need.
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/supervision-recording-policy.ts', '--bundle', '--platform=node', '--format=cjs',
    '--alias:@=./src', `--outfile=${join(tests, 'supervision-recording-policy.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'supervision-recording-policy-test.cjs'), join(tests, 'supervision-recording-policy-test.cjs'));
  run(process.execPath, [join(tests, 'supervision-recording-policy-test.cjs')]);

  /* Fax in the Inbox: the key that stops one fax being sent and charged twice,
     and the words and request bodies of a conversation (filters, the settled
     bill, "Send again", unread). Kept as a block of its own rather than added
     to the lists above, so it merges cleanly beside other people's additions. */
  for (const name of ['fax-idempotency', 'fax-thread']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
    copyFileSync(join(root, 'tests', `${name}-test.cjs`), join(tests, `${name}-test.cjs`));
    run(process.execPath, [join(tests, `${name}-test.cjs`)]);
  }

  /* The conference roster's names: directory, saved contacts, the browser-phone
     leg it was before the merge, never the switch's "Unknown Contact". A block
     of its own, like the fax one above, so it merges cleanly. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/conference-member-identity.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'conference-member-identity.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'conference-member-identity-test.cjs'), join(tests, 'conference-member-identity-test.cjs'));
  run(process.execPath, [join(tests, 'conference-member-identity-test.cjs')]);

  /* My Phone, round 2: the Do Not Disturb schedule and priority callers -
     masking, validation, safe reading of a stored value, what the save adds,
     and that the immediate DND switch keeps both keys. A block of its own so
     it merges cleanly; it reuses the save-confirmed-dnd bundle made above. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/phone-dnd-extras.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'phone-dnd-extras.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'phone-dnd-extras-test.cjs'), join(tests, 'phone-dnd-extras-test.cjs'));
  run(process.execPath, [join(tests, 'phone-dnd-extras-test.cjs')]);

  /* Do Not Disturb on your avatar: the status, the My Phone switch or the
     schedule in force - the schedule judged exactly as the switch judges it.
     A block of its own so it merges cleanly. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/my-dnd-state.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'my-dnd-state.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'my-dnd-state-test.cjs'), join(tests, 'my-dnd-state-test.cjs'));
  run(process.execPath, [join(tests, 'my-dnd-state-test.cjs')]);

  /* The pricing page rendered, not just the libraries under it. Its own runner
     compiles the component tree fresh, so it is spawned from the repo rather
     than copied into the scratch fixture. Added 19 Sep, after a merge left the
     comparison table calling a row builder that had never received the
     quoted-plan fix: every library test passed and the page was still wrong. */
  run(process.execPath, [join(root, 'tests/pricing-page-test.cjs')]);
  /* Opening Transfer or Add must not replace/disable the live call controls;
     a failed transfer start also leaves its panel open with no success toast. */
  run(process.execPath, [join(root, 'tests/phone-panel-nonblocking-test.cjs')]);
  run(process.execPath, [join(root, 'tests/phone-wrapup-notes-route-test.cjs')]);
  run(process.execPath, [join(root, 'tests/phone-socket-control-confirmation-test.cjs')]);
  run(process.execPath, [join(root, 'tests/dialpad-control-failures-test.cjs')]);
  run(process.execPath, [join(root, 'tests/intl-credit-message-test.cjs')]);
  /* What the "setting up" strip on Numbers says about a purchase the browser
     cannot see the end of. Compiled fresh like everything above: the bundle
     checked in beside the test predates the wording it now checks. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/pending-number-purchases.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'pending-number-purchases.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'pending-number-purchases-test.cjs'), join(tests, 'pending-number-purchases-test.cjs'));
  run(process.execPath, [join(tests, 'pending-number-purchases-test.cjs')]);
  /* Sign-out tells the server first, and no answer from it - slow, failing or
     none - can keep somebody signed in. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/sign-out.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'sign-out.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'sign-out-test.cjs'), join(tests, 'sign-out-test.cjs'));
  run(process.execPath, [join(tests, 'sign-out-test.cjs')]);
  /* What each add-on card may claim: that every figure on it is the server's
     catalogue's, that an add-on the server does not list has no card, and
     that a catalogue price of 0 is an unset price and is never printed as
     one. It also reads src/lib/addons.ts itself, through the `src` link in
     this fixture, to prove the library no longer imports the portal's own
     price list. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/addons.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'addons.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'addons-test.cjs'), join(tests, 'addons-test.cjs'));
  run(process.execPath, [join(tests, 'addons-test.cjs')]);
  /* What Billing says about the add-ons a company HOLDS: a charged one prints
     its amount and one the company's plan includes prints "Included"; an
     add-on switched off in the back office is still held and can still be
     stopped; the Summary says what is held and that its estimate is the
     seats; and what a purchase refreshes is what the screens actually read
     (the test reads the sources through the `src` link in this fixture). It
     reuses the addons bundle made just above. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/addon-purchase.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'addon-purchase.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'addon-purchase-test.cjs'), join(tests, 'addon-purchase-test.cjs'));
  run(process.execPath, [join(tests, 'addon-purchase-test.cjs')]);
  /* The fax licence: what "Add a fax line" does for each answer the server
     can give, the three counts and their sentence, and what Billing and the
     composer say about a line's monthly pages. All three are fed with the
     server's figures and must never turn "not set" into 0. Written long
     before they had a screen and never run by this gate until now. */
  for (const name of ['fax-line-capacity', 'fax-licence', 'fax-billing']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
    copyFileSync(join(root, 'tests', `${name}-test.cjs`), join(tests, `${name}-test.cjs`));
    run(process.execPath, [join(tests, `${name}-test.cjs`)]);
  }
  /* The third round of fax (docs/FAX-ROUND-3.md), B: a fax that has arrived
     is announced once, whichever of three routes the page hears of it by. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/fax-arrival.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'fax-arrival.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'fax-arrival-test.cjs'), join(tests, 'fax-arrival-test.cjs'));
  run(process.execPath, [join(tests, 'fax-arrival-test.cjs')]);
  /* C: the fax history prints the server's figures as they came, says a
     missing one in words, and writes a file no spreadsheet will run. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/fax-ledger.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'fax-ledger.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'fax-ledger-test.cjs'), join(tests, 'fax-ledger-test.cjs'));
  run(process.execPath, [join(tests, 'fax-ledger-test.cjs')]);
  /* D: the fax cover page - what it says, that it is counted as a page, and - by
     really making one - that the uploaded document is the attached PDF with
     one page in front and nothing else. The test reads the finished PDF back
     with the PDF library, so it is run from the repository, where node_modules
     is, and told where the fresh bundles are. */
  for (const name of ['fax-cover-page', 'fax-cover-pdf']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs', '--log-level=warning',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  run(process.execPath, [join(root, 'tests/fax-cover-page-test.cjs'), tests]);
  /* No add-on price is typed into the portal (docs/FAX-ROUND-3.md, E): the
     test reads src/lib/product-plans.ts and src/lib/plan-catalogue.ts through
     the `src` link in this fixture and fails if either lists an add-on or
     gives one a price again; and it checks that the pricing page, the plan
     comparison and the example statement print the server's catalogue, or a
     sentence with no figure in it where there is none. It reuses the
     product-plans, plan-catalogue and addons bundles made above. */
  for (const name of ['addon-offer', 'statement']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  copyFileSync(join(root, 'tests', 'no-typed-addon-prices-test.cjs'), join(tests, 'no-typed-addon-prices-test.cjs'));
  run(process.execPath, [join(tests, 'no-typed-addon-prices-test.cjs')]);
  /* What a call number costs today is the server's quote, a missing quote is
     not a price of 0, and a refusal that carries the right amount is read
     wherever the server put it (docs/FAX-ROUND-3.md, A3 and A5). */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/number-order-amount.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'number-order-amount.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'number-order-amount-test.cjs'), join(tests, 'number-order-amount-test.cjs'));
  run(process.execPath, [join(tests, 'number-order-amount-test.cjs')]);
  /* What the numbers table says about a number and which actions its row
     offers - a fax line above all, which is not a voice number with something
     missing. These three have @/ imports, so they are bundled with the alias. */
  for (const name of ['number-labels', 'number-row-actions', 'number-export']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      '--alias:@=./src', `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  for (const name of ['number-labels-test.cjs', 'number-row-actions-test.cjs']) {
    copyFileSync(join(root, 'tests', name), join(tests, name));
    run(process.execPath, [join(tests, name)]);
  }
  /* The fax test run the portal shows to an administrator on the staging
     site: the committed page is what its sources build, it names nobody and
     carries no key, and it is not shown on production. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/fax-test-run.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'fax-test-run.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'fax-test-run-test.cjs'), join(tests, 'fax-test-run-test.cjs'));
  run(process.execPath, [join(tests, 'fax-test-run-test.cjs')]);
  /* What each plan sells as an add-on, as the pricing comparison and Billing's
     plan comparison print it: from the `addons` list each plan row carries, in
     the three states the provider can set, with a sentence and no list of the
     portal's own where the server sends none. The test also reads the
     comparison's sources through the `src` link in this fixture and fails if
     an add-on name, key or price is typed into them again. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/plan-addons.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'plan-addons.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'plan-addons-test.cjs'), join(tests, 'plan-addons-test.cjs'));
  run(process.execPath, [join(tests, 'plan-addons-test.cjs')]);
  /* The next bill is the server's own - the plan at the company's terms, each
     held add-on and the total, before tax - printed part by part with nothing
     added up in the portal, a part the server could not work out said in
     words, and the old display kept where the answer carries no `next_bill`. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/next-bill.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'next-bill.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'next-bill-test.cjs'), join(tests, 'next-bill-test.cjs'));
  run(process.execPath, [join(tests, 'next-bill-test.cjs')]);
  /* No plan price list is kept in the portal: the Sell and Support ladder the
     pricing page fell back on, the four-plan list in plan-catalogue.ts and the
     prices beside the product writing are gone, and the test reads the sources
     to keep them gone. It reuses the product-plans, product-plans-live,
     plan-catalogue and pricing-cards bundles made at the top. */
  copyFileSync(join(root, 'tests', 'no-typed-plan-prices-test.cjs'), join(tests, 'no-typed-plan-prices-test.cjs'));
  run(process.execPath, [join(tests, 'no-typed-plan-prices-test.cjs')]);
  /* What the Roles screens say the server does about the billing permissions:
     the September census is left as measured, and the four billing routes that
     have begun to refuse since - add-on buy and stop, plan change and its
     withdrawal - are a dated amendment the labels are derived from. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/server-enforcement-truth.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'server-enforcement-truth.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'server-enforcement-amendments-test.cjs'), join(tests, 'server-enforcement-amendments-test.cjs'));
  run(process.execPath, [join(tests, 'server-enforcement-amendments-test.cjs')]);
  /* My Account › Notifications, round 2: the per-browser pop-up and sound
     choices (defaults are today's behaviour) and the shape of the personal
     `settings.voicemail_notify`. A block of its own so it merges cleanly. */
  for (const name of ['notification-prefs', 'personal-voicemail-notify']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  copyFileSync(join(root, 'tests', 'notification-prefs-test.cjs'), join(tests, 'notification-prefs-test.cjs'));
  run(process.execPath, [join(tests, 'notification-prefs-test.cjs')]);
  /* Company Rules › Holidays: the countries added from the owner's prototype
     (Australia, Germany, France, Singapore, UAE). A block of its own so it
     merges cleanly. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/holiday-presets-world.ts', '--bundle', '--platform=node', '--format=cjs',
    `--outfile=${join(tests, 'holiday-presets-world.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'holiday-presets-world-test.cjs'), join(tests, 'holiday-presets-world-test.cjs'));
  run(process.execPath, [join(tests, 'holiday-presets-world-test.cjs')]);
  /* Question scripts: stored inside `script`, answers keyed for the save,
     the outcome suggestion, and the save that survives a server refusing
     `script_answers`. A block of its own so it merges cleanly. */
  for (const name of ['question-script', 'script-answers-save']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs',
      '--alias:@=./src', `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
  }
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/pages/auto-dialer/call-scripts/answers-model.ts', '--bundle', '--platform=node', '--format=cjs',
    '--alias:@=./src', `--outfile=${join(tests, 'answers-model.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'question-script-test.cjs'), join(tests, 'question-script-test.cjs'));
  run(process.execPath, [join(tests, 'question-script-test.cjs')]);
  /* ---- portal security (feature/portal-security) ---------------------------
     One block of its own, so it merges beside other people's additions. Each
     rule is bundled fresh from src/ and run against its test:
       request-error-redaction  a failed request is handed on without the
                                session token or the body that was sent
       sign-out-storage         what a browser keeps when somebody signs out,
                                and that everything else is forgotten
       included-number          giving a person a number from People: whether
                                the seat has its included number, and what is
                                said to each person when the server refuses
       session-end              the clean-up that runs when a session ends:
                                every step, whatever the one before it did
       chat-drafts              an unsent chat message is kept under the
                                person as well as the conversation
       payment-gate             a stale payment flag does not hold a paid
                                account, and nothing lets an unpaid one through */
  for (const name of ['request-error-redaction', 'sign-out-storage', 'included-number', 'session-end', 'chat-drafts', 'payment-gate']) {
    run(join(root, 'node_modules/.bin/esbuild'), [
      `src/lib/${name}.ts`, '--bundle', '--platform=node', '--format=cjs', '--log-level=warning',
      '--alias:@=./src', `--outfile=${join(tests, `${name}.build.cjs`)}`,
    ]);
    copyFileSync(join(root, 'tests', `${name}-test.cjs`), join(tests, `${name}-test.cjs`));
    run(process.execPath, [join(tests, `${name}-test.cjs`)]);
  }
  /* Every CSV the portal writes goes through the spreadsheet guard: the rule,
     and a walk over src/ for a writer that does not use it. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/csv-download.ts', '--bundle', '--platform=node', '--format=cjs', '--log-level=warning',
    `--outfile=${join(tests, 'csv-download.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'csv-guard-test.cjs'), join(tests, 'csv-guard-test.cjs'));
  run(process.execPath, [join(tests, 'csv-guard-test.cjs')]);
  /* No console line under src/ is handed a whole API response or error: each
     carries the request it came from, and with it the session token. */
  run(process.execPath, [join(root, 'tests/console-safety-test.cjs')]);
  /* The routes the third-round server retired are called from nowhere, and
     the sign-out route is only ever sent the caller's own id. Reads src/ from
     the repository, like the pricing-page runner above. */
  run(process.execPath, [join(root, 'tests/retired-routes-test.cjs')]);
  /* ---- end of portal security ---------------------------------------------- */
  /* Reports › Adherence: what the page asks campaign-api for (published days,
     no-shows, activity-code categories) and how a reason reads. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/workforce.ts', '--bundle', '--platform=node', '--format=cjs', '--log-level=warning',
    '--alias:@=./src', `--outfile=${join(tests, 'workforce.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'workforce-adherence-test.cjs'), join(tests, 'workforce-adherence-test.cjs'));
  run(process.execPath, [join(tests, 'workforce-adherence-test.cjs')]);
  /* Analytics › Workforce: the live judgement (campaign-api expectedBucket),
     totals from minutes, time-off days left out, breaks, coverage, time off. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/lib/workforce-analytics.ts', '--bundle', '--platform=node', '--format=cjs', '--log-level=warning',
    '--alias:@=./src', `--outfile=${join(tests, 'workforce-analytics.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'workforce-analytics-test.cjs'), join(tests, 'workforce-analytics-test.cjs'));
  run(process.execPath, [join(tests, 'workforce-analytics-test.cjs')]);
  /* Analytics kit: the shared formats (phone numbers, tile sub-lines, chart
     axis steps, ranges). A block of its own so it merges cleanly. */
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/pages/analytics/kit/format.ts', '--bundle', '--platform=node', '--format=cjs', '--log-level=warning',
    '--alias:@=./src', `--outfile=${join(tests, 'analytics-kit-format.build.cjs')}`,
  ]);
  run(join(root, 'node_modules/.bin/esbuild'), [
    'src/pages/analytics/kit/scale.ts', '--bundle', '--platform=node', '--format=cjs', '--log-level=warning',
    `--outfile=${join(tests, 'analytics-kit-scale.build.cjs')}`,
  ]);
  copyFileSync(join(root, 'tests', 'analytics-kit-test.cjs'), join(tests, 'analytics-kit-test.cjs'));
  run(process.execPath, [join(tests, 'analytics-kit-test.cjs')]);
  console.log('Core regression gate passed against freshly compiled source.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  // This exact directory was created by mkdtemp above and holds only our outputs.
  rmSync(scratch, { recursive: true, force: true });
}
