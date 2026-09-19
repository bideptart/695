# Tests

Plain Node scripts, no framework. Each one proves a piece of logic that can be
checked without a backend or a browser.

    node tests/number-cache-test.cjs
    node tests/ivr-version-test.cjs
    npx esbuild src/lib/ivr-menu-checks.ts --format=cjs --outfile=tests/ivr-checks.build.cjs
    node tests/ivr-checks-test.cjs

The point of these is that the logic lives in `src/lib/` as a module rather than
inside a component, so it can be proven now and reused by whoever builds the
backend later.

    npx esbuild src/lib/acd-routing.ts --format=cjs --outfile=tests/acd.build.cjs
    node tests/acd-test.cjs

    npx esbuild src/lib/cost-centres.ts --format=cjs --outfile=tests/cost-centres.build.cjs
    node tests/cost-centres-test.cjs

    npx esbuild src/lib/admin-scope.ts --format=cjs --outfile=tests/admin-scope.build.cjs
    node tests/admin-scope-test.cjs

    npx esbuild src/lib/spend-breakdown.ts --format=cjs --outfile=tests/spend.build.cjs \
      --bundle --external:libphonenumber-js --platform=node
    node tests/spend-test.cjs

    npx esbuild src/lib/removal-impact.ts --format=cjs --outfile=tests/removal.build.cjs
    node tests/removal-test.cjs
    npx esbuild src/lib/contact-blocking.ts --format=cjs --outfile=tests/contact-blocking.build.cjs
    node tests/contact-blocking-test.cjs

    npx esbuild src/lib/contact-labels.ts --format=cjs --outfile=tests/contact-labels.build.cjs
    node tests/contact-labels-test.cjs

    npx esbuild src/lib/contact-sync.ts --format=cjs --outfile=tests/contact-sync.build.cjs \
      --bundle --platform=node
    node tests/contact-sync-test.cjs
Opening hours and holidays for a location — whether a holiday beats the weekly
hours, whether a location's own holiday beats a company one, and what "open"
means on a clock that is not yours.

    npx esbuild src/lib/location-hours.ts --format=cjs --outfile=tests/location-hours.build.cjs
    node tests/location-hours-test.cjs

Changing one setting for many people at once — that only the settings an admin
ticked are written, that everything else on a person's record survives the
write, and that somebody already set that way is left alone rather than saved
again.

    npx esbuild src/lib/bulk-user-settings.ts --format=cjs --outfile=tests/bulk-user-settings.build.cjs \
      --bundle --external:libphonenumber-js --platform=node --alias:@=./src
    node tests/bulk-user-settings-test.cjs

Which countries a company may call, and whether one person may call them — that
an extension is never mistaken for a call abroad, that a company which has
configured nothing goes on calling everywhere, and that a person can be refused
a country but never granted one the company forbids.

    npx esbuild src/lib/international-calling.ts --format=cjs \
      --outfile=tests/international-calling.build.cjs \
      --bundle --external:libphonenumber-js --platform=node
    node tests/international-calling-test.cjs

What a number is called and which shared line it belongs to — when a label may
safely be written, that writing one never disturbs the routing stored alongside
it, and reading a line's numbers back out of where each number forwards.

    npx esbuild src/lib/number-labels.ts --format=cjs --outfile=tests/number-labels.build.cjs \
      --bundle --platform=node --alias:@=./src
    node tests/number-labels-test.cjs

Which role somebody gets when you invite them — that the company's own answer
wins, that a deleted answer falls back rather than failing, and above all that
no arrangement of roles ever causes an administrator to be chosen for somebody
automatically.

    npx esbuild src/lib/invite-role.ts --format=cjs --outfile=tests/invite-role.build.cjs \
      --bundle --platform=node
    node tests/invite-role-test.cjs

Somebody you are inviting who is already here, or is in the list twice — the
two cases the platform cannot find, because neither unsaved row is "taken" yet
and its own check spans every company it hosts rather than just yours.

    npx esbuild src/lib/invite-duplicates.ts --format=cjs \
      --outfile=tests/invite-duplicates.build.cjs
    node tests/invite-duplicates-test.cjs

The people list as a spreadsheet — that a comma in a name does not shift every
following column, and that a cell beginning with an equals sign is text rather
than a formula.

    npx esbuild src/lib/user-roster-export.ts --format=cjs \
      --outfile=tests/user-roster-export.build.cjs
    node tests/user-roster-export-test.cjs

    npx esbuild src/lib/destination-rates.ts --format=cjs --outfile=tests/destination-rates.build.cjs
    node tests/destination-rates-test.cjs

    npx esbuild src/lib/addons.ts --format=cjs --outfile=tests/addons.build.cjs
    node tests/addons-test.cjs

    npx esbuild src/lib/plan-allowance.ts --format=cjs --outfile=tests/plan-allowance.build.cjs
    node tests/plan-allowance-test.cjs

The money rules, the usage table's rows, and the one banner that says an account
is in trouble. All three bundle their imports, because they read the plan
catalogue and each other.

    npx esbuild src/lib/billing-money.ts --format=cjs --outfile=tests/billing-money.build.cjs \
      --bundle --platform=node
    node tests/billing-money-test.cjs

    npx esbuild src/lib/billing-usage.ts --format=cjs --outfile=tests/billing-usage.build.cjs \
      --bundle --platform=node
    node tests/billing-usage-test.cjs

    npx esbuild src/lib/billing-alerts.ts --format=cjs --outfile=tests/billing-alerts.build.cjs \
      --bundle --platform=node --alias:@=./src
    node tests/billing-alerts-test.cjs

The plans we sell — that the three prices and the two unlimited allowances match
the plan records the platform holds, that a plan we do not recognise gets no
rates rather than the nearest ones, and that unlimited never prints as a number.

    npx esbuild src/lib/plan-catalogue.ts --format=cjs --outfile=tests/plan-catalogue.build.cjs
    node tests/plan-catalogue-test.cjs

One allowance ready for a screen — that nothing is not zero, that the very large
number a plan record has to use for unlimited comes back as a word with no
percentage attached, and that an allowance of genuinely none reads differently
from one nobody told us about.

    npx esbuild src/lib/allowance-meter.ts --format=cjs --outfile=tests/allowance-meter.build.cjs \
      --bundle --platform=node
    node tests/allowance-meter-test.cjs

What an agent may do in the seconds after a call ends — that the five wrap-up
rules a queue can choose actually differ from one another, that a rule which
cannot be read behaves exactly as a plain timer always did, and above all that
no rule ever traps an agent in a wrap-up with no way out.

    npx esbuild src/lib/wrapup-rule.ts --format=cjs --outfile=tests/wrapup-rule.build.cjs
    node tests/wrapup-rule-test.cjs

Which queue a live call came through — the switch names the queue id twice, and
the agent's leg carries the name the app was not reading.

    npx esbuild src/lib/queue-session.ts --format=cjs --outfile=tests/queue-session.build.cjs
    node tests/queue-session-test.cjs

Putting people on a call queue — the screen could only ever hold one, because
each tick built the new list from a copy captured when that row last rendered.
The headline test is the plain one: tick three people, get three people. A
control reproduces the stale-list bug so the fix is not taken on trust.

    npx esbuild src/lib/queue-members.ts --format=cjs --outfile=tests/queue-members.build.cjs
    node tests/queue-members-test.cjs

What a company rule says about a person — whether they get the company value
and whether they may change it — including how a record that only carries the
old one-flag `override` is read: `true` applies and leaves it open, a stored
`false` locks, and a flag nobody ever set locks nothing. The same table is
implemented on the server (default-api `src/helpers/companyRuleFlags.ts`) and
must not drift from this one.

    npx esbuild src/lib/company-rule-flags.ts --bundle --platform=node --format=cjs \
      --outfile=tests/company-rule-flags.build.cjs \
      --alias:@/services/api=./tests/company-settings-stubs/api.cjs \
      --alias:@/lib/utils=./tests/company-settings-stubs/utils.cjs --alias:@=./src \
      --external:@tanstack/react-query
    node --test tests/company-rule-flags-test.cjs

Company settings, two stores behind one door — that the old {settings, greetings}
shape survives a round trip through the per-section store, that the first call
of a session decides which store speaks and decides it the safe way (a 404 is
"old store", a 500 is "tell me", never "old store"), that a save touches only
the sections it names with the version it last saw, and that a stale tab is
refused in plain words rather than allowed to overwrite. The network and the
toast are stood in for by tests/company-settings-stubs/.

    npx esbuild tests/company-settings.entry.cjs --bundle --platform=node \
      --format=cjs --outfile=tests/company-settings.build.cjs \
      --alias:@/services/api=./tests/company-settings-stubs/api.cjs \
      --alias:@/lib/utils=./tests/company-settings-stubs/utils.cjs --alias:@=./src
    node --test tests/company-settings-test.cjs

## Scheduled reports

`report-schedule-test.cjs` proves the arithmetic behind scheduled reports, which
is the part nobody can check by reading it: that the send hour is the company's
own wall clock and survives a daylight-saving change (a 09:00 report used to
arrive at 08:00 the Monday after the clocks went back), that a monthly schedule
can always be met — hence the 28th being the last choosable day — that a service
that was down skips the missed run rather than sending three at once, and that
the CSV quotes commas, quotes and newlines properly. The source is in
default-api, deliberately kept free of imports so it can be built alone.

    npx esbuild /root/UCAAS/mcm-repos/default-api/src/helpers/reportSchedule.ts \
      --format=cjs --outfile=tests/report-schedule.build.cjs
    node tests/report-schedule-test.cjs

## Agent workday permissions

`workday-permissions-test.cjs` proves the role table behind the agent workday
(who may change their own duty, somebody else's, the break reasons, the
campaign timers, the agent reports), that a custom role's tick box wins over
the role's column except for the account owner, that the company lock refuses
only an agent's own duty and says so in the chip's sentence, and that the
Roles screen's "Agent workday" group carries one box per key. The same table
is carried by campaign-api and the gateway; this is the browser's copy.

    npx esbuild src/lib/workday-permissions.ts --bundle --platform=node \
      --format=cjs --outfile=tests/workday-permissions.build.cjs \
      --alias:@/context/user-context=./tests/workday-stubs/user-context.cjs --alias:@=./src
    node --test tests/workday-permissions-test.cjs

## Dialer and skill-routing web fixes, 10 Sep (T1, T2, T4, T9)

One runner bundles and runs the five files: the wizard's dates in the
campaign's zone (`src/lib/campaign-dates.test.ts`), the server's per-row
upload rejections (`src/lib/upload-row-errors.test.ts`), the lead sample and
the dialog's column copy (`tests/lead-upload.test.ts`), the Review step
rendered to static HTML (`tests/campaign-review.test.tsx`), and the Skill
coverage card plus the Skill match filter payload (`tests/skill-coverage.test.tsx`).
Components render through react-dom/server inside real react-hook-form and
react-query providers; `@/services/api`, `@/lib/utils` (it plays a ringtone on
import) and the activity list are the stubs in `tests/campaign-stubs/`.

    bash tests/run-web-t1-t9.sh


# Tests

Plain Node scripts, no framework. Each one proves a piece of logic that can be
checked without a backend or a browser.

    node tests/number-cache-test.cjs
    node tests/ivr-version-test.cjs
    npx esbuild src/lib/ivr-menu-checks.ts --format=cjs --outfile=tests/ivr-checks.build.cjs
    node tests/ivr-checks-test.cjs

The point of these is that the logic lives in `src/lib/` as a module rather than
inside a component, so it can be proven now and reused by whoever builds the
backend later.

    npx esbuild src/lib/acd-routing.ts --format=cjs --outfile=tests/acd.build.cjs
    node tests/acd-test.cjs

    npx esbuild src/lib/cost-centres.ts --format=cjs --outfile=tests/cost-centres.build.cjs
    node tests/cost-centres-test.cjs

    npx esbuild src/lib/admin-scope.ts --format=cjs --outfile=tests/admin-scope.build.cjs
    node tests/admin-scope-test.cjs

    npx esbuild src/lib/spend-breakdown.ts --format=cjs --outfile=tests/spend.build.cjs \
      --bundle --external:libphonenumber-js --platform=node
    node tests/spend-test.cjs

    npx esbuild src/lib/removal-impact.ts --format=cjs --outfile=tests/removal.build.cjs
    node tests/removal-test.cjs
    npx esbuild src/lib/contact-blocking.ts --format=cjs --outfile=tests/contact-blocking.build.cjs
    node tests/contact-blocking-test.cjs

    npx esbuild src/lib/contact-labels.ts --format=cjs --outfile=tests/contact-labels.build.cjs
    node tests/contact-labels-test.cjs

    npx esbuild src/lib/contact-sync.ts --format=cjs --outfile=tests/contact-sync.build.cjs \
      --bundle --platform=node
    node tests/contact-sync-test.cjs
Opening hours and holidays for a location — whether a holiday beats the weekly
hours, whether a location's own holiday beats a company one, and what "open"
means on a clock that is not yours.

    npx esbuild src/lib/location-hours.ts --format=cjs --outfile=tests/location-hours.build.cjs
    node tests/location-hours-test.cjs

Changing one setting for many people at once — that only the settings an admin
ticked are written, that everything else on a person's record survives the
write, and that somebody already set that way is left alone rather than saved
again.

    npx esbuild src/lib/bulk-user-settings.ts --format=cjs --outfile=tests/bulk-user-settings.build.cjs \
      --bundle --external:libphonenumber-js --platform=node --alias:@=./src
    node tests/bulk-user-settings-test.cjs

Which countries a company may call, and whether one person may call them — that
an extension is never mistaken for a call abroad, that a company which has
configured nothing goes on calling everywhere, and that a person can be refused
a country but never granted one the company forbids.

    npx esbuild src/lib/international-calling.ts --format=cjs \
      --outfile=tests/international-calling.build.cjs \
      --bundle --external:libphonenumber-js --platform=node
    node tests/international-calling-test.cjs

What a number is called and which shared line it belongs to — when a label may
safely be written, that writing one never disturbs the routing stored alongside
it, and reading a line's numbers back out of where each number forwards.

    npx esbuild src/lib/number-labels.ts --format=cjs --outfile=tests/number-labels.build.cjs \
      --bundle --platform=node --alias:@=./src
    node tests/number-labels-test.cjs

Which role somebody gets when you invite them — that the company's own answer
wins, that a deleted answer falls back rather than failing, and above all that
no arrangement of roles ever causes an administrator to be chosen for somebody
automatically.

    npx esbuild src/lib/invite-role.ts --format=cjs --outfile=tests/invite-role.build.cjs \
      --bundle --platform=node
    node tests/invite-role-test.cjs

Somebody you are inviting who is already here, or is in the list twice — the
two cases the platform cannot find, because neither unsaved row is "taken" yet
and its own check spans every company it hosts rather than just yours.

    npx esbuild src/lib/invite-duplicates.ts --format=cjs \
      --outfile=tests/invite-duplicates.build.cjs
    node tests/invite-duplicates-test.cjs

The people list as a spreadsheet — that a comma in a name does not shift every
following column, and that a cell beginning with an equals sign is text rather
than a formula.

    npx esbuild src/lib/user-roster-export.ts --format=cjs \
      --outfile=tests/user-roster-export.build.cjs
    node tests/user-roster-export-test.cjs

    npx esbuild src/lib/destination-rates.ts --format=cjs --outfile=tests/destination-rates.build.cjs
    node tests/destination-rates-test.cjs

    npx esbuild src/lib/addons.ts --format=cjs --outfile=tests/addons.build.cjs
    node tests/addons-test.cjs

    npx esbuild src/lib/plan-allowance.ts --format=cjs --outfile=tests/plan-allowance.build.cjs
    node tests/plan-allowance-test.cjs

The money rules, the usage table's rows, and the one banner that says an account
is in trouble. All three bundle their imports, because they read the plan
catalogue and each other.

    npx esbuild src/lib/billing-money.ts --format=cjs --outfile=tests/billing-money.build.cjs \
      --bundle --platform=node
    node tests/billing-money-test.cjs

    npx esbuild src/lib/billing-usage.ts --format=cjs --outfile=tests/billing-usage.build.cjs \
      --bundle --platform=node
    node tests/billing-usage-test.cjs

    npx esbuild src/lib/billing-alerts.ts --format=cjs --outfile=tests/billing-alerts.build.cjs \
      --bundle --platform=node --alias:@=./src
    node tests/billing-alerts-test.cjs

The plans we sell — that the three prices and the two unlimited allowances match
the plan records the platform holds, that a plan we do not recognise gets no
rates rather than the nearest ones, and that unlimited never prints as a number.

    npx esbuild src/lib/plan-catalogue.ts --format=cjs --outfile=tests/plan-catalogue.build.cjs
    node tests/plan-catalogue-test.cjs

One allowance ready for a screen — that nothing is not zero, that the very large
number a plan record has to use for unlimited comes back as a word with no
percentage attached, and that an allowance of genuinely none reads differently
from one nobody told us about.

    npx esbuild src/lib/allowance-meter.ts --format=cjs --outfile=tests/allowance-meter.build.cjs \
      --bundle --platform=node
    node tests/allowance-meter-test.cjs

What an agent may do in the seconds after a call ends — that the five wrap-up
rules a queue can choose actually differ from one another, that a rule which
cannot be read behaves exactly as a plain timer always did, and above all that
no rule ever traps an agent in a wrap-up with no way out.

    npx esbuild src/lib/wrapup-rule.ts --format=cjs --outfile=tests/wrapup-rule.build.cjs
    node tests/wrapup-rule-test.cjs

Which queue a live call came through — the switch names the queue id twice, and
the agent's leg carries the name the app was not reading.

    npx esbuild src/lib/queue-session.ts --format=cjs --outfile=tests/queue-session.build.cjs
    node tests/queue-session-test.cjs

Putting people on a call queue — the screen could only ever hold one, because
each tick built the new list from a copy captured when that row last rendered.
The headline test is the plain one: tick three people, get three people. A
control reproduces the stale-list bug so the fix is not taken on trust.

    npx esbuild src/lib/queue-members.ts --format=cjs --outfile=tests/queue-members.build.cjs
    node tests/queue-members-test.cjs

What a company rule says about a person — whether they get the company value
and whether they may change it — including how a record that only carries the
old one-flag `override` is read: `true` applies and leaves it open, a stored
`false` locks, and a flag nobody ever set locks nothing. The same table is
implemented on the server (default-api `src/helpers/companyRuleFlags.ts`) and
must not drift from this one.

    npx esbuild src/lib/company-rule-flags.ts --bundle --platform=node --format=cjs \
      --outfile=tests/company-rule-flags.build.cjs \
      --alias:@/services/api=./tests/company-settings-stubs/api.cjs \
      --alias:@/lib/utils=./tests/company-settings-stubs/utils.cjs --alias:@=./src \
      --external:@tanstack/react-query
    node --test tests/company-rule-flags-test.cjs

Company settings, two stores behind one door — that the old {settings, greetings}
shape survives a round trip through the per-section store, that the first call
of a session decides which store speaks and decides it the safe way (a 404 is
"old store", a 500 is "tell me", never "old store"), that a save touches only
the sections it names with the version it last saw, and that a stale tab is
refused in plain words rather than allowed to overwrite. The network and the
toast are stood in for by tests/company-settings-stubs/.

    npx esbuild tests/company-settings.entry.cjs --bundle --platform=node \
      --format=cjs --outfile=tests/company-settings.build.cjs \
      --alias:@/services/api=./tests/company-settings-stubs/api.cjs \
      --alias:@/lib/utils=./tests/company-settings-stubs/utils.cjs --alias:@=./src
    node --test tests/company-settings-test.cjs

## Scheduled reports

`report-schedule-test.cjs` proves the arithmetic behind scheduled reports, which
is the part nobody can check by reading it: that the send hour is the company's
own wall clock and survives a daylight-saving change (a 09:00 report used to
arrive at 08:00 the Monday after the clocks went back), that a monthly schedule
can always be met — hence the 28th being the last choosable day — that a service
that was down skips the missed run rather than sending three at once, and that
the CSV quotes commas, quotes and newlines properly. The source is in
default-api, deliberately kept free of imports so it can be built alone.

    npx esbuild /root/UCAAS/mcm-repos/default-api/src/helpers/reportSchedule.ts \
      --format=cjs --outfile=tests/report-schedule.build.cjs
    node tests/report-schedule-test.cjs

## Agent workday permissions

`workday-permissions-test.cjs` proves the role table behind the agent workday
(who may change their own duty, somebody else's, the break reasons, the
campaign timers, the agent reports), that a custom role's tick box wins over
the role's column except for the account owner, that the company lock refuses
only an agent's own duty and says so in the chip's sentence, and that the
Roles screen's "Agent workday" group carries one box per key. The same table
is carried by campaign-api and the gateway; this is the browser's copy.

    npx esbuild src/lib/workday-permissions.ts --bundle --platform=node \
      --format=cjs --outfile=tests/workday-permissions.build.cjs \
      --alias:@/context/user-context=./tests/workday-stubs/user-context.cjs --alias:@=./src
    node --test tests/workday-permissions-test.cjs

`workday-permissions-roles-test.cjs` is Stage C (roles) in full: the nine keys
against every role string the site can meet (AGENT, MANAGER, SUB-ADMIN,
SUPERVISOR, ADMIN, SUPER-ADMIN, a custom role's name, a uuid, an empty string,
no user at all), the company lock, the supervisor switch, the custom-role
object exactly as /api/user/info hands it to useUser() (the parent's key in
`role`, the tree in `custom_role_data.permission`, often as a JSON string),
every stored shape of the duty_policy section - and a key-by-key diff of the
site's table against the two servers' tables, built from THEIR source files,
so the three copies cannot drift without this test saying so. CAMPAIGN_API
and DEFAULT_API name the checkouts to read (defaults below).

    npx esbuild src/lib/workday-permissions.ts --bundle --platform=node \
      --format=cjs --outfile=tests/workday-permissions.build.cjs \
      --alias:@/context/user-context=./tests/workday-stubs/user-context.cjs --alias:@=./src
    npx esbuild ${CAMPAIGN_API:-/root/mcm-wt/campaign-api-preview-blockers}/src/constants/workdayPermissions.ts \
      --format=cjs --outfile=tests/workday-server-campaign.build.cjs
    npx esbuild ${DEFAULT_API:-/root/UCAAS/mcm-repos/default-api}/src/constants/workdayPermissions.ts \
      --format=cjs --outfile=tests/workday-server-gateway.build.cjs
    node --test tests/workday-permissions-roles-test.cjs


# Tests

Plain Node scripts, no framework. Each one proves a piece of logic that can be
checked without a backend or a browser.

    node tests/number-cache-test.cjs
    node tests/ivr-version-test.cjs
    npx esbuild src/lib/ivr-menu-checks.ts --format=cjs --outfile=tests/ivr-checks.build.cjs
    node tests/ivr-checks-test.cjs

The point of these is that the logic lives in `src/lib/` as a module rather than
inside a component, so it can be proven now and reused by whoever builds the
backend later.

    npx esbuild src/lib/acd-routing.ts --format=cjs --outfile=tests/acd.build.cjs
    node tests/acd-test.cjs

    npx esbuild src/lib/cost-centres.ts --format=cjs --outfile=tests/cost-centres.build.cjs
    node tests/cost-centres-test.cjs

    npx esbuild src/lib/admin-scope.ts --format=cjs --outfile=tests/admin-scope.build.cjs
    node tests/admin-scope-test.cjs

    npx esbuild src/lib/spend-breakdown.ts --format=cjs --outfile=tests/spend.build.cjs \
      --bundle --external:libphonenumber-js --platform=node
    node tests/spend-test.cjs

    npx esbuild src/lib/removal-impact.ts --format=cjs --outfile=tests/removal.build.cjs
    node tests/removal-test.cjs
    npx esbuild src/lib/contact-blocking.ts --format=cjs --outfile=tests/contact-blocking.build.cjs
    node tests/contact-blocking-test.cjs

    npx esbuild src/lib/contact-labels.ts --format=cjs --outfile=tests/contact-labels.build.cjs
    node tests/contact-labels-test.cjs

    npx esbuild src/lib/contact-sync.ts --format=cjs --outfile=tests/contact-sync.build.cjs \
      --bundle --platform=node
    node tests/contact-sync-test.cjs
Opening hours and holidays for a location — whether a holiday beats the weekly
hours, whether a location's own holiday beats a company one, and what "open"
means on a clock that is not yours.

    npx esbuild src/lib/location-hours.ts --format=cjs --outfile=tests/location-hours.build.cjs
    node tests/location-hours-test.cjs

Changing one setting for many people at once — that only the settings an admin
ticked are written, that everything else on a person's record survives the
write, and that somebody already set that way is left alone rather than saved
again.

    npx esbuild src/lib/bulk-user-settings.ts --format=cjs --outfile=tests/bulk-user-settings.build.cjs \
      --bundle --external:libphonenumber-js --platform=node --alias:@=./src
    node tests/bulk-user-settings-test.cjs

Which countries a company may call, and whether one person may call them — that
an extension is never mistaken for a call abroad, that a company which has
configured nothing goes on calling everywhere, and that a person can be refused
a country but never granted one the company forbids.

    npx esbuild src/lib/international-calling.ts --format=cjs \
      --outfile=tests/international-calling.build.cjs \
      --bundle --external:libphonenumber-js --platform=node
    node tests/international-calling-test.cjs

What a number is called and which shared line it belongs to — when a label may
safely be written, that writing one never disturbs the routing stored alongside
it, and reading a line's numbers back out of where each number forwards.

    npx esbuild src/lib/number-labels.ts --format=cjs --outfile=tests/number-labels.build.cjs \
      --bundle --platform=node --alias:@=./src
    node tests/number-labels-test.cjs

Which role somebody gets when you invite them — that the company's own answer
wins, that a deleted answer falls back rather than failing, and above all that
no arrangement of roles ever causes an administrator to be chosen for somebody
automatically.

    npx esbuild src/lib/invite-role.ts --format=cjs --outfile=tests/invite-role.build.cjs \
      --bundle --platform=node
    node tests/invite-role-test.cjs

Somebody you are inviting who is already here, or is in the list twice — the
two cases the platform cannot find, because neither unsaved row is "taken" yet
and its own check spans every company it hosts rather than just yours.

    npx esbuild src/lib/invite-duplicates.ts --format=cjs \
      --outfile=tests/invite-duplicates.build.cjs
    node tests/invite-duplicates-test.cjs

The people list as a spreadsheet — that a comma in a name does not shift every
following column, and that a cell beginning with an equals sign is text rather
than a formula.

    npx esbuild src/lib/user-roster-export.ts --format=cjs \
      --outfile=tests/user-roster-export.build.cjs
    node tests/user-roster-export-test.cjs

    npx esbuild src/lib/destination-rates.ts --format=cjs --outfile=tests/destination-rates.build.cjs
    node tests/destination-rates-test.cjs

    npx esbuild src/lib/addons.ts --format=cjs --outfile=tests/addons.build.cjs
    node tests/addons-test.cjs

    npx esbuild src/lib/plan-allowance.ts --format=cjs --outfile=tests/plan-allowance.build.cjs
    node tests/plan-allowance-test.cjs

The money rules, the usage table's rows, and the one banner that says an account
is in trouble. All three bundle their imports, because they read the plan
catalogue and each other.

    npx esbuild src/lib/billing-money.ts --format=cjs --outfile=tests/billing-money.build.cjs \
      --bundle --platform=node
    node tests/billing-money-test.cjs

    npx esbuild src/lib/billing-usage.ts --format=cjs --outfile=tests/billing-usage.build.cjs \
      --bundle --platform=node
    node tests/billing-usage-test.cjs

    npx esbuild src/lib/billing-alerts.ts --format=cjs --outfile=tests/billing-alerts.build.cjs \
      --bundle --platform=node --alias:@=./src
    node tests/billing-alerts-test.cjs

The plans we sell — that the three prices and the two unlimited allowances match
the plan records the platform holds, that a plan we do not recognise gets no
rates rather than the nearest ones, and that unlimited never prints as a number.

    npx esbuild src/lib/plan-catalogue.ts --format=cjs --outfile=tests/plan-catalogue.build.cjs
    node tests/plan-catalogue-test.cjs

One allowance ready for a screen — that nothing is not zero, that the very large
number a plan record has to use for unlimited comes back as a word with no
percentage attached, and that an allowance of genuinely none reads differently
from one nobody told us about.

    npx esbuild src/lib/allowance-meter.ts --format=cjs --outfile=tests/allowance-meter.build.cjs \
      --bundle --platform=node
    node tests/allowance-meter-test.cjs

What an agent may do in the seconds after a call ends — that the five wrap-up
rules a queue can choose actually differ from one another, that a rule which
cannot be read behaves exactly as a plain timer always did, and above all that
no rule ever traps an agent in a wrap-up with no way out.

    npx esbuild src/lib/wrapup-rule.ts --format=cjs --outfile=tests/wrapup-rule.build.cjs
    node tests/wrapup-rule-test.cjs

Which queue a live call came through — the switch names the queue id twice, and
the agent's leg carries the name the app was not reading.

    npx esbuild src/lib/queue-session.ts --format=cjs --outfile=tests/queue-session.build.cjs
    node tests/queue-session-test.cjs

Putting people on a call queue — the screen could only ever hold one, because
each tick built the new list from a copy captured when that row last rendered.
The headline test is the plain one: tick three people, get three people. A
control reproduces the stale-list bug so the fix is not taken on trust.

    npx esbuild src/lib/queue-members.ts --format=cjs --outfile=tests/queue-members.build.cjs
    node tests/queue-members-test.cjs

What a company rule says about a person — whether they get the company value
and whether they may change it — including how a record that only carries the
old one-flag `override` is read: `true` applies and leaves it open, a stored
`false` locks, and a flag nobody ever set locks nothing. The same table is
implemented on the server (default-api `src/helpers/companyRuleFlags.ts`) and
must not drift from this one.

    npx esbuild src/lib/company-rule-flags.ts --bundle --platform=node --format=cjs \
      --outfile=tests/company-rule-flags.build.cjs \
      --alias:@/services/api=./tests/company-settings-stubs/api.cjs \
      --alias:@/lib/utils=./tests/company-settings-stubs/utils.cjs --alias:@=./src \
      --external:@tanstack/react-query
    node --test tests/company-rule-flags-test.cjs

Company settings, two stores behind one door — that the old {settings, greetings}
shape survives a round trip through the per-section store, that the first call
of a session decides which store speaks and decides it the safe way (a 404 is
"old store", a 500 is "tell me", never "old store"), that a save touches only
the sections it names with the version it last saw, and that a stale tab is
refused in plain words rather than allowed to overwrite. The network and the
toast are stood in for by tests/company-settings-stubs/.

    npx esbuild tests/company-settings.entry.cjs --bundle --platform=node \
      --format=cjs --outfile=tests/company-settings.build.cjs \
      --alias:@/services/api=./tests/company-settings-stubs/api.cjs \
      --alias:@/lib/utils=./tests/company-settings-stubs/utils.cjs --alias:@=./src
    node --test tests/company-settings-test.cjs

## Scheduled reports

`report-schedule-test.cjs` proves the arithmetic behind scheduled reports, which
is the part nobody can check by reading it: that the send hour is the company's
own wall clock and survives a daylight-saving change (a 09:00 report used to
arrive at 08:00 the Monday after the clocks went back), that a monthly schedule
can always be met — hence the 28th being the last choosable day — that a service
that was down skips the missed run rather than sending three at once, and that
the CSV quotes commas, quotes and newlines properly. The source is in
default-api, deliberately kept free of imports so it can be built alone.

    npx esbuild /root/UCAAS/mcm-repos/default-api/src/helpers/reportSchedule.ts \
      --format=cjs --outfile=tests/report-schedule.build.cjs
    node tests/report-schedule-test.cjs

## Agent workday permissions

`workday-permissions-test.cjs` proves the role table behind the agent workday
(who may change their own duty, somebody else's, the break reasons, the
campaign timers, the agent reports), that a custom role's tick box wins over
the role's column except for the account owner, that the company lock refuses
only an agent's own duty and says so in the chip's sentence, and that the
Roles screen's "Agent workday" group carries one box per key. The same table
is carried by campaign-api and the gateway; this is the browser's copy.

    npx esbuild src/lib/workday-permissions.ts --bundle --platform=node \
      --format=cjs --outfile=tests/workday-permissions.build.cjs \
      --alias:@/context/user-context=./tests/workday-stubs/user-context.cjs --alias:@=./src
    node --test tests/workday-permissions-test.cjs

## Agent-day reports (Stage D), 10 Sep

`run-stage-d.sh` bundles and runs five files: the pure arithmetic of a
person's day (`src/lib/agent-day.test.ts`: chained history rows, day windows
in a zone, half-hour buckets that sum to the day, the 12:30 bucket splitting a
lunch, occupancy and productive with no division by zero, breaks against an
allowance, preview figures); the rows the Day/Breaks tabs and the Agent Status
Summary put on the table and export (`agent-day-rows.test.ts`: the name a
person gets when their queue rows carry none, times written in the company's
zone, the CSV with plain-English headings, quoting, ≈ and × kept, numbers
bare, the BOM); the one CSV writer (`csv-download.test.ts`); which zone a
report is in and how the screen says so (`company-time-zone.test.ts`); and who
sees the Export button (`report-export-rules.test.ts`: an AGENT never exports
an agent report).

    bash tests/run-stage-d.sh

## The public pricing page, rendered — 19 Sep

The only test here that renders a page rather than a library. It mounts
`src/pages/pricing/index.tsx` — with the real PlanCards and CompareTable under
it — to static HTML with `react-dom/server`, stubbing nothing but the plan-list
hook and the organisation hook (`tests/pricing-stubs/`), and then reads the
plans, the tabs and the comparison cells back out of the markup.

It exists because on 19 Sep a library test could not have caught what broke.
One branch moved the comparison table onto a new row builder
(`src/lib/plan-parity.ts`) while another wrote the quoted-plan fix into the old
one (`buildCompare` in `src/lib/plan-compare.ts`). Both merged without a
conflict, every library test kept passing — they call `buildCompare` directly —
and the page rendered from a function that had never received the fix. What
broke was *which function the component calls*, and only a rendered page can
see that.

It proves: the business-phone tab shows the plans the records carry; every
product line with a plan gets a tab that shows its own; a `?planId=` deep link
opens the tab that plan lives in; a hidden plan is on no tab; a quoted column
carries its own "Talk to sales", inherits the ticks of the priced plans below
it instead of printing a column of dashes, never invents a capability no priced
plan sells, and says "As agreed" where its record carries no seat minimum; and
the priced columns come out identical whether or not a quoted plan is beside
them. It does not test layout, CSS or clicking — a tab is opened by driving
`?product=`, the way the component reads it.

    node tests/pricing-page-test.cjs

It is also the last step of `node scripts/test-core-regressions.mjs`.

## The public comparison table's rows, 19 Sep

`src/lib/plan-parity.ts` decides which rows each product tab compares its plans
on, and it is what the page actually renders — `compare-table.tsx` calls
`buildParity`, not `buildCompare`. It had no test of its own until now. This one
covers the AI agent rows (the tab used to answer with the business-phone ones,
so two AI agents were compared on internet fax and maximum meeting length), the
allowance and rate cells read off the record, what a quoted column prints when
nobody has configured its record, and that a gap stays a dash in every column.

    npx esbuild src/lib/plan-parity.ts --bundle --platform=node \
      --format=cjs --outfile=tests/plan-parity.build.cjs
    node tests/plan-parity-test.cjs

