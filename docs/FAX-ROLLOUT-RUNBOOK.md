# Putting the fax work live on 695

Where things stand (2 Oct 2026, 09:00 UTC):

* **Rounds 1 and 2 and the licence model are live**, since 2 Oct 2026 05:12 UTC
  (staging `cd26f403`). Their steps are kept at the end of this page as history
  ("Round 2"); nothing in them needs doing again. The first real fax was sent on
  2 Oct: the first attempt failed at the carrier (the handshake), **Send again**
  delivered it. No fax has been received yet.
* **The carrier's signature check is in enforce mode** (switched on 2 Oct,
  08:11 UTC, after eight genuine events had verified).
* **Round 3 is built and is NOT live.** What it is: `docs/FAX-ROUND-3.md`,
  sections A to F, and the later additions that are in the code but not in that
  page (G1 a failed fax says why in a plain sentence, G2 an open conversation
  refreshes itself, G3 the attached file's own name, G4 no preview is asked of the
  carrier, A6 a plan with no fax rate card, A8 permissions on add-ons and
  releasing, H1 the carrier webhook answers a bare success, F5 carrier events are
  kept only once matched, F7 the carrier's key leaves the request body). The order
  it goes live in is the next section.

What this release does not do: shared fax lines, and an automatic retry of a
failed fax (**Send again** is manual). Both are still not built.

Every script below is **report-only without `--apply`**: run it bare first and
read what it says it would do. Each one tests a copy before touching anything,
keeps a backup of every file it changes, checks the service came back, and puts
the old files back by itself if it did not. Each prints how to back out. A person
with a shell on 695 runs the server steps; the portal goes out through
`scripts/deploy-release.sh`.

Run them from the checkout that holds the release:

    cd /root/UCAAS/worktrees/695-fax-ui && git log -1 --oneline

---

# Round 3

## The order, and why

The services go first and the portal last, as in round 2: the old portal works
against the new services, but the new portal's History (Billing, Licences &
resources, Fax) asks `POST /api/fax/ledger`, which the old services do not have.

| # | Step | What it changes | Restart | How long the service is away |
|---|---|---|---|---|
| 1 | `install-sms-api-fax.sh --apply` | the SMS service's bundle `/var/www/prod/sms-api/dist/src/index.js`: the fax history route (`fax/ledger`), the answer that tells default-api a fax has just arrived, and reading the carrier's key from the `x-fax-carrier` header (the body is still accepted while the two services differ) | sms-api | a few seconds |
| 2 | `apply-numbers-round-3.sh --apply` | default-api's compiled `dist/`: 28 patched files and 6 helpers (3 new, 3 brought up to date, among them the fax licence helpers - so `apply-fax-licence.sh` does not need running again) | default-api, once | a few seconds |
| 3 | `install-log-rotation.sh --apply`, then `install-log-rotation.sh --scrub-old --apply` | `/etc/logrotate.d/mcm-pm2-logs`, `/etc/cron.daily/mcm-service-logs`, the owner and mode of the two services' `logs/` directories; the scrub rewrites old request logs with secrets masked | nothing | - |
| 4 | the portal, `scripts/deploy-release.sh staging --build`, then `--apply` | the site | none | - |

The three earlier apply scripts (purchase rules, settlement, licence) **do not
need re-running**: step 2 refuses unless they are in, and brings what it needs of
them up to date itself.

Step 4 follows once `feature/fax-round-3` has been merged to `develop` and
`develop` to `staging`. The portal carries the test run page
(`/admin-settings/fax-test-run`), so a tester sees round 3's cases only when step
4 is done; the groups that are live only after round 3 say so in their first line.

## 1. SMS service

    bash server/services-104/install-sms-api-fax.sh
    bash server/services-104/install-sms-api-fax.sh --apply

**It passes when** every test count shows 0 failed, the last section's probes
answer as expected (the `fax/ledger` ones included: no secret is a 401, 201 rows
at once is refused) and it ends `DONE - the fax routes answer and the SMS routes
still do`. If a probe fails it puts the old bundle back by itself and says so.

## 2. default-api: the third round

    bash server/services-104/apply-numbers-round-3.sh
    bash server/services-104/apply-numbers-round-3.sh --apply

It refuses to patch the live files unless step 1 is in (it looks for the
`x-fax-carrier` header and the `fax/ledger` route in the running SMS bundle):
default-api stops sending the carrier's key in the body of a fax send, and an SMS
service that still looked for it there would refuse every send ("Fax is not
configured"). It also refuses on a tree that lacks the three earlier fax patches.

**It passes when** the copy passes every test, the live files parse, default-api
is back, every route it checks answers 401 without a session, the carrier webhook
answers an empty event with `{"success":true}` and nothing else (or 401, now that
the signature is enforced) and the access log shows the probe's request but not
its secret. It ends `DONE - the third round is live in default-api`. If any of
that is not so it restores the originals and restarts again by itself.

What it changes, in the words of its header:

* A1 every number route acts only on the caller's own company;
* A2 releasing a call number ends in one state (out of service at once, kept 30
  days, restorable from Numbers, Released; **Bring back** asks the carrier first);
* A3 a call number is charged the amount the server works out;
* A4 and A6 a line needs a licence that is staying, and a plan with no fax rate
  card is not sold a licence (`docs/FAX-LICENCE-MODEL.md`);
* A8 buying or stopping an add-on needs the billing permission, releasing a
  number or bringing one back needs the release permission (below);
* B1, C, F5, H1 the person whose line a fax arrives on is told (browser and
  e-mail, no document), the fax history, carrier events kept only once matched,
  the carrier answered with a bare success;
* F1, F2, F3, F7 and the rest of `docs/FAX-ROUND-3.md`.

### THE TWO MUST BE RUN BACK TO BACK

Until step 2, default-api sends the carrier's API key to the SMS service **in
the body of every fax send**, and the SMS service's request log writes every
body. The two real sends of 2 Oct are in that log with the key in clear; any fax
sent between step 1 and step 2 adds another copy. So run step 2 **immediately**
after step 1 (the time it takes to type the next command), tell nobody to send a
fax meanwhile, and do not do step 1 and leave step 2 for later. Step 2 moves the
key into a header that the log does not write. Step 3's scrub masks the copies
already there.

## 3. Log rotation, and the old secrets

    bash server/services-104/install-log-rotation.sh                    # report, changes nothing
    bash server/services-104/install-log-rotation.sh --apply
    bash server/services-104/install-log-rotation.sh --scrub-old        # report: counts only
    bash server/services-104/install-log-rotation.sh --scrub-old --apply

`--apply` restarts nothing and changes no application file. It writes the two
rotation files, and sets the services' log directories to 700 and the files in
them to 600. **It passes when** it ends `DONE - rotation is set up. Nothing was
restarted.` pm2's logs are first rotated within a week; the daily job first runs
the next morning.

`--scrub-old` rewrites every `requests-<date>.log` already on disk (plain, `.1`
and `.gz`, both services) through the same redaction the live logger uses. It
prints counts and never a value, and there is **no way back from it, on
purpose** (a copy of the old file would be a copy of the secrets). **It passes
when** it ends `DONE - N files rewritten (...)`.

**When to run it, and again.** Today's file is being appended to by a running
service, so the scrub reads and counts it but never rewrites it, with or without
`--apply`. So: run the scrub, and **run it once more after 00:00 UTC** for the
day's file that was still open (the 2 Oct file, if step 3 is done on 2 Oct). A
final `--scrub-old` without `--apply` should then report no file to rewrite.

## 4. Portal

    bash scripts/deploy-release.sh staging --build
    bash scripts/deploy-release.sh staging --apply

after `feature/fax-round-3` has been merged to `develop` and `develop` to
`staging`. `main` stays frozen. The tests to run afterwards are the cases on the
test run page and `docs/TESTING-695.md`.

## Two escape hatches

A8 makes the server refuse people whose role does not hold the permission, and
`PERMISSION_ENFORCE=enforce` is on, so it takes effect at once. The account owner
always passes. If an administrator who should be able to is refused, put the
role right; while that is being done either check can be turned back into a log
line, alone, in `/var/www/prod/default-api/.env`, followed by a restart of
default-api:

    ADDON_PERMISSION_MODE=report              # buying or stopping an add-on (billing.action.change_plan, "Change Plan" under Billing)
    NUMBER_RELEASE_PERMISSION_MODE=report     # releasing a number, and Bring back (virtual_numbers.action.release, "Release" under Virtual Number)

Take the line out again, and restart, once the role is right.

## The nightly release of call numbers: off, and opt-in

After 30 days a released **fax** number is given back to its carrier by the
nightly job (02:30 UTC), as in round 2. For a released **call** number the job
does **not** tell the voice carrier anything until
`VOICE_NUMBER_RELEASE_MODE=release` is set in default-api's `.env` and default-api
is restarted. Until then, for a call number whose 30 days are up and which the
carrier still lists, it writes a `VOICE_NUMBER_RELEASE_REPORT` line (what it WOULD
have terminated) and keeps the row. Everything that touches no carrier (archiving
a row whose number the carrier no longer lists, or that is in use again) happens
in either mode.

It is off for three reasons, and each wants a person to look first:

* the termination request has never been tried against the real carrier (reading
  its list was; telling it to let a number go cannot be tried without giving a
  real number up);
* the carrier account is shared with another deployment, and this database began
  as a copy of that deployment's: a number released here may be one the other
  deployment still serves;
* a termination cannot be taken back once the number's period ends.

**Before switching it on:**

1. **Three numbers, listed in the release notes**, were released on 7 Sep and the
   carrier still lists them. They are past their 30 days, so the first night with
   the mode on would terminate them. Check each with the other deployment (is it
   one of its numbers?) before the switch. Do not copy them into any page.
2. Look at what the job would meet (read-only):

       SELECT did_number, company_uuid, deleted_at FROM did_numbers
        WHERE is_fax_enabled = 0 AND deleted_at IS NOT NULL ORDER BY deleted_at;

   and read a night or two of `VOICE_NUMBER_RELEASE_REPORT` lines.
3. Prove the request on **one** number you are content to lose: release it in the
   portal, set its `deleted_at` back 31 days, set the mode to `release`, wait for
   02:30 UTC, and look for `VOICE_NUMBER_RELEASED` in the log, a row in
   `wholesale_api_logs` (action `releaseNumber`, `terminated` true) and the number
   marked terminated in the carrier's own portal.

The release sentence does not depend on this switch. For a call number the
server says "Number released. It is kept for 30 days in case you need it back.
After that it cannot be brought back." - true in both modes; only a fax line's
sentence says it is given back to the carrier, and that is done by the nightly
job whatever this switch says. While the switch is off, each nightly run that
finds call numbers past their 30 days writes one `VOICE_NUMBER_RELEASE_PENDING
count=<n>` line to the error log: that count is numbers still rented from the
carrier with nobody using them.

## After

* **Confirm the signature check is enforcing** (it was switched on 2 Oct, 08:11
  UTC; this only confirms it is still on after the restarts above):

      grep '^TELNYX_WEBHOOK_MODE=' /var/www/prod/default-api/.env
      curl -s -o /dev/null -w '%{http_code}\n' -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'

  The first prints `TELNYX_WEBHOOK_MODE=enforce`; the second prints `401` (an
  unsigned request is refused). Then receive a fax, send one, and look for
  `verified mode=enforce` in `~/.pm2/logs/default-api-out.log`.
* **Rotate the carrier's API key at the carrier.** The key was written, in clear,
  to the SMS service's request log by the two real sends of 2 Oct; the scrub masks
  those copies, but the key was readable in a file for a time, so it should be
  treated as seen. Rotate it after step 3's scrubs are done, store the new one
  where the old one was kept (the website settings row's `telnyx_details`), and
  check first whether another deployment uses the same key.
* `docs/TESTING-695.md` is the manual test plan, and the test run page in the
  portal (`/admin-settings/fax-test-run`) is the same plan with somewhere to
  record each result.

## Still accepted, not solved by round 3

* Stripe sends its events to another deployment (`api2…`), not to 695. A payment
  that needs 3-D Secure, and every renewal, are not recorded here. 695 needs its
  own Stripe keys or account.
* The backend changes are patches to compiled files. A rebuild of default-api or
  the SMS service from older source loses them; re-run the install and apply
  scripts after one, in this order: the SMS install, purchase rules, settlement,
  licence, then step 2 above.

---

# Round 2 (history): the fax licence work

Written 1 Oct 2026 for the release built on branch `feature/fax-round-2`. **Live
since 2 Oct 2026 05:12 UTC.** Kept as it was written, apart from the notes marked
"now". What the work is: `docs/FAX-V2-CONTRACT.md` and `docs/FAX-LICENCE-MODEL.md`.

## The order, and why

The services go first and the portal last. The new services understand the old
portal; the new portal does not work against the old services (it asks
`/api/fax/licence`, which they do not have).

| # | Step | What it changes | Restart | How long the service is away |
|---|---|---|---|---|
| 1 | SMS service: fax module | `/var/www/prod/sms-api/dist/src/index.js` | sms-api | a few seconds |
| 2 | default-api: settlement and release | 5 compiled files + 3 helpers | default-api | a few seconds |
| 3 | default-api: fax licences | 6 compiled files + 2 helpers | default-api | a few seconds |
| 4 | Existing fax lines get a licence | rows in `company_addons` | none | - |
| 5 | The licence's figures | the `fax` row of `addon_catalogue` | none | - |
| 6 | Portal | the site, through `scripts/deploy-release.sh staging` | none | - |

Between step 3 and step 6 the old portal's "buy a fax number" answers 409 (it is
retired). Nothing else in the old portal is affected. Do steps 3 to 6 in one
sitting.

## 1. SMS service

    bash server/services-104/install-sms-api-fax.sh
    bash server/services-104/install-sms-api-fax.sh --apply

Passes when: every test count shows 0 failed, and the last section's probes all
answer as expected (it says `DONE`).

## 2. default-api: settlement, release, request log

    bash server/services-104/apply-fax-settlement.sh
    bash server/services-104/apply-fax-settlement.sh --apply

## 3. default-api: fax licences

    bash server/services-104/apply-fax-licence.sh
    bash server/services-104/apply-fax-licence.sh --apply

It refuses unless step 2 is live.

## 4. Give the existing fax line a licence

    bash server/services-104/backfill-fax-licences.sh
    bash server/services-104/backfill-fax-licences.sh --apply

On 695 this wrote one licence, for +16146359495, at 0.00 a month (that number was
recorded at no monthly cost because another deployment took its payment). Change
that licence's price afterwards if it should be charged here.

That number's row was also written without its owner columns. Once step 6 was
done, **Numbers -> the fax row -> Reassign -> the same person** fills them in (or
run `adopt-fax-number.sh` with the same arguments as before and `--apply`).

## 5. Set what a fax licence is

These figures are the provider's to choose. Nothing in the code supplies them;
until they are set, fax licences are "not on sale" and no line can be added.

    bash server/services-104/set-fax-licence-config.sh

shows the row as it is. Then name the settings you want, for example the values
below - $10 a line a month and a $0.79 one-off fee are what a fax number costs
on 695 today; 1,000 pages a line a month, 100 pages a fax and 10 lines a company
are Dialpad's published figures:

    bash server/services-104/set-fax-licence-config.sh --price 10 --setup-fee 0.79 --included-pages 1000 --max-pages-per-fax 100 --max-lines 10 --on-sale yes
    bash server/services-104/set-fax-licence-config.sh --price 10 --setup-fee 0.79 --included-pages 1000 --max-pages-per-fax 100 --max-lines 10 --on-sale yes --apply

The same row, and the per-plan overrides (not sold on a plan, a different price
on a plan, free on a plan), are edited in the back office: Add-ons, row `fax`.
Its name ("Internet fax") and the sentence shown when it is not on sale are
edited there too. default-api reads the row on the next request; the Add-ons
cards follow within a minute.

Set `--included-pages` only after step 1 is live: the count of included pages is
kept by the SMS service.

Per-page price beyond the allowance: the plan's FAX rate card (Rate Cards in the
back office). It is $0.007 a page on every destination today, which is the
carrier's own price. (Since round 3 a plan with **no** fax rate card is not sold
a licence at all and cannot send: see `docs/FAX-LICENCE-MODEL.md`.)

## 6. Portal

    bash scripts/deploy-release.sh staging --build
    bash scripts/deploy-release.sh staging --apply

after `feature/fax-round-2` had been merged to `develop` and `develop` to
`staging`.

## After (as written then)

* Send one fax to a number outside the company and receive one. When
  default-api's log shows the carrier's events as `verified`, set
  `TELNYX_WEBHOOK_MODE=enforce` in `/var/www/prod/default-api/.env` and restart
  default-api. Until then a forged carrier event could refund or charge a fax.
  *Now: done on 2 Oct, 08:11 UTC, after eight genuine events had verified. It is
  not a step to do again; round 3's "After" confirms it is still on.*
* `docs/TESTING-695.md` is the manual test plan.

## Still not solved by that release

* Stripe sends its events to another deployment (`api2…`), not to 695. A paid
  licence whose card succeeds at once is now recorded in the same request, so
  buying a licence works; anything that completes later (3-D Secure) and every
  renewal still depend on those events. 695 needs its own Stripe keys or account.
* The backend changes are patches to compiled files. A rebuild of default-api or
  the SMS service from older source loses them; re-run steps 1 to 3 after one.
