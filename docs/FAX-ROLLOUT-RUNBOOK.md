# Putting the fax work live on 695

Where things stand (2 Oct 2026, 09:00 UTC):

* **Rounds 1 and 2 and the licence model are live**, since 2 Oct 2026 05:12 UTC
  (staging `cd26f403`). Their steps are kept at the end of this page as history
  ("Round 2"); nothing in them needs doing again. The first real fax was sent on
  2 Oct: the first attempt failed at the carrier (the handshake), **Send again**
  delivered it. No fax has been received yet.
* **The carrier's signature check is in enforce mode** (switched on 2 Oct,
  08:11 UTC, after eight genuine events had verified).
* **Round 3 is built and is NOT live** (looked at again on 2 Oct, 13:50 UTC:
  the live default-api files carry none of it, and the running SMS bundle does
  not read the `x-fax-carrier` header yet). What it is: `docs/FAX-ROUND-3.md`,
  which now describes the round as built - sections A to H of the fax and
  numbers work, the life of a number (N), the plans and add-ons wiring (W), the
  security pass on default-api (S), the last four items (Z) and what their
  review added (R). The order it goes live in is the next section.

What this release does not do: shared fax lines, and an automatic retry of a
failed fax (**Send again** is manual). Both are still not built.

Every script below is **report-only without `--apply`**: run it bare first and
read what it says it would do. Each one tests a copy before touching anything,
keeps a backup of every file it changes, checks the service came back, and puts
the old files back by itself if it did not. Each prints how to back out. (The one
exception is the scrub of old logs in round 3's step 3: it keeps no copy, on
purpose.) A person with a shell on 695 runs the server steps; the portal goes out
through `scripts/deploy-release.sh`.

Run them from the checkout that holds the release. For round 3 that is the one
named at hand-off, written `<checkout>` below and defined once, at the top of the
Round 3 section.

---

# Round 3

What it is: `docs/FAX-ROUND-3.md`, which describes the round as built - the
safety of a number through its whole life (A, N), a fax arriving and the fax
history (B, C), the plans and add-ons wiring (W), the security pass on
default-api (S, SR), the last four items and the included-number rule (Z), and
what their review added (R). This section is how it goes live: four steps the owner runs on 695, in order, a fifth
that follows separately, and one step of its own that can run before or after
(the stock that is already there).

**`<checkout>`** is the checkout the owner is given at hand-off:

    <checkout> = ____________________    (filled in at hand-off)

Every command below is run from it.

**The cut to install is the FINAL one, named at hand-off.** The default-api
patch stamps every file it writes with its cut - a short name for the exact
contents of `numbers-round-3/patch_dist.py`. At the commit this page was written
against (`65af1b9d`) the cut is `ddf3913f18a2`; the last change set is still
under independent review and may change slightly, and any change to the patcher
is a new cut. So: install the cut named at hand-off, and no earlier one. **A
tree that has been patched with an earlier cut must be restored first** - step 2
refuses it, loudly, and changes nothing until its originals are put back
("Putting it back", step 2). To see the cut of a checkout, and of the live tree
once it is patched:

    sha256sum server/services-104/numbers-round-3/patch_dist.py | cut -c1-12
    tail -1 /var/www/prod/default-api/dist/controllers/CronController.js

## Before you start

What must be true:

1. **Rounds 1 and 2 and the licence model are live.** Step 2 stands on the three
   earlier fax patches (purchase rules, settlement, licence) and refuses a tree
   that does not carry them. It also refuses a tree that carries an earlier cut
   of itself (above).
2. **The SMS service's source rebuilds to exactly the bundle that is running**
   (`/root/UCAAS/mcm-repos/sms-api` against
   `/var/www/prod/sms-api/dist/src/index.js`). Step 1 checks it and refuses
   otherwise: installing from a source that differs would ship whatever else
   differs along with the fax module.
3. **The host has what the scripts use**: `node`, `python3`, `pm2`, `mongod`
   (the SMS service's fax tests start a throwaway one and never connect to the
   service's own databases) and `logrotate`.
4. **You have read "What users will notice" below and decided the switches.**
   Three things take effect the moment step 2 restarts default-api and are worth
   looking at first: who holds the two permissions, the seats with no included
   number left, and whether anything of yours calls a retired route or
   `/api-docs`.
5. **Nobody is about to send a fax.** Steps 1 and 2 each restart a service, and
   go back to back.

How to see it, changing nothing - each script is report-only without `--apply`:

    cd <checkout> && git log -1 --oneline
    sha256sum server/services-104/numbers-round-3/patch_dist.py | cut -c1-12
    bash server/services-104/install-sms-api-fax.sh
    bash server/services-104/apply-numbers-round-3.sh
    bash server/services-104/install-log-rotation.sh
    bash server/services-104/install-log-rotation.sh --scrub-old
    bash server/services-104/retire-released-stock.sh

What the last lines of each look like when all is well.

`install-sms-api-fax.sh` - its first section must say `yes: ... rebuilds to
exactly the running bundle`, every test count must show 0 failed and end
`ALL FAX TESTS PASSED`, and it ends:

    == report only - nothing was changed. Re-run with --apply to install this bundle and restart sms-api.

`apply-numbers-round-3.sh`, run before step 1 has been applied:

    == 1. what would change in the live files
       would patch: controllers/DID/DidController.js
       ...                                  (45 lines "would patch", then 10 "would install")
       the running SMS service does NOT yet read the x-fax-carrier header (or has no fax history route):
       run install-sms-api-fax.sh --apply first. --apply here will refuse until it has been.

    == 2. patch a copy and test the copy
       all 55 files parse
       a second run finds nothing left to do
       the three earlier patches find nothing to do on it either
       the rules:                                    # tests <n> # pass <n> # fail 0 ...
       ...                                  (29 such lines, one for each group of tests)

    == report only - the live files were not touched. Re-run with --apply to patch them and restart default-api.
       (--apply will refuse until install-sms-api-fax.sh --apply has been run.)

Every one of the 29 lines must show `# fail 0`. The only tests skipped are three
older ones in "releasing a number, same copy", superseded by this round. If
section 1 instead stops with `the live files do not carry the three fax patches`,
`the live files carry ANOTHER cut of this patch` (an earlier cut was installed:
restore it first), or `the live files are not what this patch was cut for`
(default-api has changed underneath; it names the anchor), nothing was changed
and step 2 cannot go on until that is put right.

`install-log-rotation.sh` ends:

    == report only - nothing was changed. Re-run with --apply to write the two files and set the owners and modes. It restarts nothing.

`install-log-rotation.sh --scrub-old` prints counts for each log, never a value,
and ends:

    == report only - no file was changed. <n> files would be rewritten (<n> lines, <n> masks). Re-run with --scrub-old --apply to do it. There is no way back from it, on purpose.

`retire-released-stock.sh` shows the stock rows it would take off sale and ends:

    == report only - nothing was changed. Re-run with --apply to take the <n> row(s) above off sale.

(or `nothing to do - no stock row is on sale for a number a company has had.`)

Look at the seats before step 2 (read-only). Counted twice on 2 Oct 2026: 105
seats with one included number left (total 1, used 0), 5 that have used theirs
(1, 1) and 42 that never had one (0, 0) - 47 seats, in 11 companies, that would
be refused a number that is not paid for. The 0 is deliberate: the migration
that added the two columns (`migrations/20260907140000-add-did-entitlement-to-users.js`
in default-api) set every seat that had never had a number to 0, by the owner's
ruling of 7 Sep 2026 - no giveaway; such a seat can still buy a number - and new
seats get 1.

    SELECT did_entitlement_total, did_entitlement_used, COUNT(*) FROM users
     WHERE deleted_at IS NULL GROUP BY 1, 2;

## The order, and why

The services go first and the portal last: the new portal's History (Billing,
Licences & resources, Fax) asks `POST /api/fax/ledger`, and its Plan screen and
pricing page read `next_bill` and each plan's `addons`, which the old services
do not have. The SMS service goes before default-api: step 2 refuses until the
running SMS service reads the `x-fax-carrier` header.

| # | Step | What it changes | Restart | How long the service is away |
|---|---|---|---|---|
| 1 | `install-sms-api-fax.sh --apply` | the SMS service's bundle `/var/www/prod/sms-api/dist/src/index.js`, and its source: the fax module, the routes file, and three of the service's own files | sms-api, once | until it answers again; the script asks up to 30 times, a second apart |
| 2 | `apply-numbers-round-3.sh --apply` | default-api's compiled `dist/`: 45 patched files and 10 helpers (7 new, 3 brought up to date - among them the fax licence helpers, so `apply-fax-licence.sh` does not need running again) | default-api, once | a few seconds; the script asks up to 40 times, a second apart, before it calls it a failure |
| 3 | `install-log-rotation.sh --apply`, then `install-log-rotation.sh --scrub-old --apply`; after 00:00 UTC, one restart of each service and the scrub again | `/etc/logrotate.d/mcm-pm2-logs`, `/etc/cron.daily/mcm-service-logs`, the owner and mode of the two services' `logs/` directories; the scrub rewrites old logs with secrets masked | nothing on the day; both services once, after 00:00 UTC, at a quiet moment | as in steps 1 and 2 |
| 4 | the portal, `scripts/deploy-release.sh staging --build`, then `--apply` | the site | none | - |
| 5 | later, separately: the back-office API patch and the back-office portal | not part of this document | - | - |
| on its own, before or after | `retire-released-stock.sh --apply` | rows of the stock table `did_inventory` that are on sale for a number a company has already had | nothing | - |

The three earlier apply scripts (purchase rules, settlement, licence) **do not
need re-running**: step 2 refuses unless they are in, and brings what it needs of
them up to date itself.

How each step is put back is in "Putting it back", after the steps.

## 1. SMS service

    bash server/services-104/install-sms-api-fax.sh
    bash server/services-104/install-sms-api-fax.sh --apply

**What it changes.** The source at `/root/UCAAS/mcm-repos/sms-api` and the one
bundle the service runs.

* the fax module (`sms-api-fax/`): the fax history route `fax/ledger`; the
  webhook answer that tells default-api a fax has just arrived
  (`first_received`); the carrier's credentials read from the `x-fax-carrier`
  header (the body is still accepted while the two services differ); the
  carrier's own account of a failed fax, the attached file's name, and a preview
  kept only when the send asked for one;
* `src/routes/api.ts`: the `fax/ledger` route is added;
* three of the service's own files, each by exact text, all three or none:
  `src/middleware/Logger.ts` (the request log goes through the redaction),
  `src/base/BaseController.ts` (an error answer no longer says where in the code
  it happened) and `src/middleware/SecurityAlertBarrier.ts` (the internal code
  is no longer read from an address).

It keeps what it replaces: the running bundle as `index.js.bak-fax-<stamp>`,
and the routes file and the three files of the service's own as
`<file>.bak-fax-<stamp>`. The module's own files are written over the ones
already in the source; they are in the repository.

**What it restarts.** `sms-api`, once, after the new bundle is in place. If a
probe then fails it puts the previous bundle back by itself and restarts again.

**What you should see.** The same report as before, then:

    == 4. installing
       source updated: /root/UCAAS/mcm-repos/sms-api
       bundle installed (previous kept as index.js.bak-fax-<stamp>)
       sms-api restarted

    == 5. is the running service right?
       fax/list, as default-api calls it:        200 rows=0
       fax/list, without the internal secret:    401 Unauthorized internal request
       fax/list, with a status that is not one:  422 Status must be delivered, received, failed or pending
       fax/to-number-list with nothing in it:    422 ...
       fax/usage, for a line nobody has:         200 lines=1 used=0
       fax/allowance/claim with no line:         422 Line must be a fax number
       fax/allowance/release with no month:      422 Period must be a month, as YYYY-MM
       fax/allowance/claim, without the secret:  401 Unauthorized internal request
       fax/ledger, for no line at all:           200 rows=0
       fax/ledger, for 201 rows at once:         422 Limit must be a whole number from 1 to 200
       fax/ledger, without the internal secret:  401 Unauthorized internal request
       sms/did-list, as before:                  200 ...

    == DONE - the fax routes answer and the SMS routes still do

It then prints its back-out line. Keep the stamp it names.

**How to check it worked.** It ended `DONE`, and

    pm2 status sms-api
    grep -c 'x-fax-carrier' /var/www/prod/sms-api/dist/src/index.js

show the process online and a count above 0. Running the script again with
`--apply` says `nothing to do - the running bundle is already this build`.

### Go straight on to step 2

Until step 2, default-api still sends the carrier's API key to the SMS service
**in the body of every fax send**. The SMS service installed by step 1 accepts
it there, and its request log now masks it - but the key keeps travelling in
request bodies until step 2 moves it into a header. There is nothing to wait
for between the two: run step 2 as soon as step 1 says `DONE`, and tell nobody
to send a fax meanwhile.

## 2. default-api: the third round

    bash server/services-104/apply-numbers-round-3.sh
    bash server/services-104/apply-numbers-round-3.sh --apply

**It refuses, and changes nothing,** unless step 1 is in (it looks for the
`x-fax-carrier` header and the `fax/ledger` route in the running SMS bundle):
with this patch default-api stops sending the carrier's key in the body, and an
SMS service that still looked for it there would refuse every send. It also
refuses a tree that lacks the three earlier fax patches, and one that carries
another cut of this same patch: put that cut's originals back first ("Putting it
back", step 2), then run this again.

**What it changes.** 45 files of `/var/www/prod/default-api/dist`, each kept
first as `<file>.bak-numbers3-<stamp>`, and 10 helpers in `dist/helpers/`:
`numbersRound3.js`, `numbersRound3Store.js`, `voiceCarrier.js`, `exposure.js`,
`exposureStore.js`, `planWiring.js`, `planWiringStore.js` (new), and
`faxLicence.js`, `faxLicenceStore.js`, `requestLogRedaction.js` (brought up to
date; the old ones are kept the same way). Every patched file carries the marker
`MCM_NUMBERS_ROUND3_V1` and ends with a line naming the cut that wrote it
(`MCM_NUMBERS_ROUND3_CUT`). It patches and tests a copy first; the live files are touched only if every test
passes on the copy. If the patcher does not finish on the live tree, every file
it had changed is put back before the script stops, and nothing is restarted.

What the change is, rule by rule, is `docs/FAX-ROUND-3.md`.

**What it restarts.** `default-api`, once. Sessions are in the database, so the
restart signs nobody out. If default-api does not come back, or any probe below
is not as expected, the script restores the originals and restarts again by
itself, and ends `the patch was rolled back and default-api restarted on the
original files`.

**What you should see.** The report as before, then:

    == 3. applying to the live files
       patched and parsing (originals kept as *.bak-numbers3-<stamp>)
       default-api restarted

    == 4. is default-api up, are the routes behind sign-in, and is the access log clean?
       POST /api/fax/list with no session: 401   process: online <n> s
       POST /api/fax/ledger with no session: 401
       ...                                  (39 routes, each "with no session: 401")
       GET /api/did/list (retired): 410
       GET /api/did/owned-list (retired): 410
       POST /api/didw/list (retired): 410
       GET /api/didw/owned-list (retired): 410
       POST /api/didw/order (retired): 410
       POST /api/plan/calculate-tax naming a company, with no session: 401
       POST /api/didw/callback with an empty body: 200
       GET /api-docs/: 404
       POST /api/fax/webhook/inbound with an empty event: 401 (the signature is enforced)
       GET /api/plan/list with no session: status 200, each plan's add-ons are in it, with nothing internal
       the probe request is in the access log: yes   its secret value is in the access log: no

    == DONE - the third round is live in default-api

After `DONE` it prints the switches and its back-out line. Keep the stamp.

**How to check it worked.** It ended `DONE`. Then, changing nothing:

    python3 server/services-104/numbers-round-3/patch_dist.py /var/www/prod/default-api/dist --check
    curl -s -o /dev/null -w '%{http_code}\n' https://695api.mycountrymobile.com/api/did/list
    curl -s https://695api.mycountrymobile.com/api/plan/list | grep -c '"addons":'

The first prints 45 lines `already patched:` and nothing that says `would`; the
second prints `410`; the third prints a count above 0. The cut on the live tree
(`tail -1` of a patched file, above) is the one named at hand-off.

## 3. Log rotation, and the old secrets

    bash server/services-104/install-log-rotation.sh                    # report, changes nothing
    bash server/services-104/install-log-rotation.sh --apply
    bash server/services-104/install-log-rotation.sh --scrub-old        # report: counts only
    bash server/services-104/install-log-rotation.sh --scrub-old --apply

**What `--apply` changes.** It writes `/etc/logrotate.d/mcm-pm2-logs` and
`/etc/cron.daily/mcm-service-logs`, and sets the two services' `logs/`
directories to mode 700 and the files in them to 600, owned by the user the
service runs as. A file it replaces is copied to `/var/backups/mcm-log-rotation`
first, and what the owners and modes were is recorded there
(`modes-before-<stamp>.txt`). It changes no application file and no `.env`.

**What it restarts.** Nothing. No application is restarted or reloaded; the only
thing ever sent to pm2 is a signal to reopen its logs, by logrotate, when it
rotates them.

**What you should see.** It ends

    == DONE - rotation is set up. Nothing was restarted.

and says when the first rotation comes: pm2's logs within a week (or the night
one passes 100M); the daily job the next morning.

**How to check it worked.** Both are dry runs:

    bash /etc/cron.daily/mcm-service-logs --dry-run
    logrotate -d /etc/logrotate.d/mcm-pm2-logs

**What `--scrub-old --apply` changes.** It rewrites the logs the services'
own loggers have already written - `requests-<date>.log`, `combined-<date>.log`,
`errors-<date>.log` and the rotated copies of `api.log`, plain, `.1` and `.gz`,
in both services - through the same redaction the live logger uses. It prints
counts and never a value. **There is no way back from it, on purpose**: a copy
of the old file would be a copy of the secrets. It ends

    == DONE - <n> files rewritten (<n> lines, <n> masks). No copy of the old files was kept, on purpose.

**When to run it, and again.** Run it after step 2: it says whether the
redaction it uses is byte for byte the copy default-api's logger is running,
and after step 2 it is. The file a service is appending to today (and `api.log`
itself) is read and counted but never rewritten, with or without `--apply`; the
script says how many lines in today's files are still to mask. And a file a
process still has open is skipped, whatever its date; the script says so
(`skipped - a process has it open`).

### After 00:00 UTC: restart both services once, then scrub again

    pm2 restart sms-api
    pm2 restart default-api
    bash server/services-104/install-log-rotation.sh --scrub-old
    bash server/services-104/install-log-rotation.sh --scrub-old --apply

Do it at a quiet moment after 00:00 UTC. **Why the restart**: the request logs
are opened and closed for every line, so yesterday's are finished with at
midnight and the scrub can rewrite them. But a service opens its
`errors-<date>.log` and `combined-<date>.log` once, when it starts, under that
day's date, and holds them until it stops. Steps 1 and 2 restarted both services
on the day of the install, so that day's pair stays open under the running
process past midnight, and the scrub skips it - and if a service had already
been restarted earlier that same day, that pair also holds what was written
before the redaction was in. One restart on a later day makes each service open
a new pair under the new date and let the old pair go; the scrub can then
rewrite it. The restarts are the ones steps 1 and 2 make: default-api's signs
nobody out (sessions are in the database), and each service is away for the time
it takes to start.

**How to check.** A final `--scrub-old` without `--apply` reports 0 files to
rewrite and names no file as skipped.

## 4. Portal

    bash scripts/deploy-release.sh staging --build
    bash scripts/deploy-release.sh staging --apply

after `feature/fax-round-3` has been merged to `develop` and `develop` to
`staging` (`docs/DEPLOYMENT.md`). `main` stays frozen. It restarts nothing.
`--apply` publishes the build `--build` verified and stops with `DONE` only if
the public site's `/version.json` names the commit. The portal carries the test
run page (`/admin-settings/fax-test-run`); the tests to run afterwards are its
cases and `docs/TESTING-695.md`.

Do it soon after step 2. Until the new portal is out, the old one is talking to
the new services: one rule it meets is that a call-number purchase is refused
when the amount the browser sends is more than a cent from the server's own sum
(`docs/FAX-ROUND-3.md` A3).

## 5. Later, separately: the back office

The back-office API patch and the back-office portal follow as their own steps;
they are documented in `docs/BACK-OFFICE-PLANS.md`, not here.

## On its own, before or after: the stock that is already there

    bash server/services-104/retire-released-stock.sh
    bash server/services-104/retire-released-stock.sh --apply

Round 3 keeps a number a company has had from going back on sale from now on.
This one-off is for the stock rows that were put back on sale before it. It is
independent of steps 1 to 5: it does not need the round-3 patch, it can run
before or after it, and it is run once.

**What it changes.** Rows of the stock table `did_inventory`, in default-api's
database, and nothing else: a row that says `free` (on sale) for a number that is
on an account now becomes `sold`, to that company; a `free` row for a number
that was on an account and has been released becomes `released`. A `free` row
for a number no company has had is stock, and is left on sale. It also lists -
and never changes - `sold` rows whose number has no number row at all; what each
of those should say is for a person to decide. On 2 Oct 2026 the report found 10
rows it would take off sale and 2 such `sold` rows.

**What it restarts.** Nothing, and nothing needs to be.

**What you should see.** The report prints each row it would change (its number,
`status: free -> sold` or `free -> released`, the company, the note) and how it
would be put back. With `--apply` it then prints

    == kept, before anything is written
       /var/backups/mcm-retire-released-stock/before-<stamp>.json
       /var/backups/mcm-retire-released-stock/put-back-<stamp>.sql

    == writing

    == read again, after the change
       ...                                  (each row, as it now reads)

    == DONE - <n> stock row(s) taken off sale. Nothing was restarted.

It writes in one transaction. If a row was sold, held or changed between the
report and the write, it stops with `the stock or the number rows changed while
this was running. Run it again` and changes nothing. If the stock's status column
cannot hold the words, it refuses and changes nothing.

**How to check it worked.** Run it again without `--apply`: it ends `nothing to
do - no stock row is on sale for a number a company has had.` The `sold` rows
with no number row are still listed; they are not this script's to change.

## Putting it back

Each script prints its own back-out line when it ends `DONE`; this is what those
lines do, and the order they must be used in. None of them is needed if the
script rolled itself back.

**The order matters: default-api first, then the SMS service - never the SMS
service alone.** With step 2 in, default-api sends the carrier's key only in the
`x-fax-carrier` header. The SMS bundle from before this round does not read it,
so with that bundle back and step 2 still on, every fax send is refused "Fax is
not configured".

*One refusal is not a reason to back out.* If an administrator is refused
something they should be able to do, or a seat is refused its number, use the
switch for that one check (below) while the role or the decision is put right.

*Step 2, default-api.* Run
`python3 server/services-104/numbers-round-3/patch_dist.py /var/www/prod/default-api/dist --restore <stamp>`
and then `pm2 restart default-api`, where `<stamp>` is the one in the names of
the `*.bak-numbers3-<stamp>` files that apply left. It puts every original back
over its file - the three older helpers included - and removes the helpers that
apply created. It prints `restored: <n> files put back, <n> new helpers removed`.
Check with the `--check` line of step 2: it should list 45 `would patch` again.
The eight retired routes and every earlier answer come back with it.

*Step 1, the SMS service - only after step 2 has been put back.* Run
`cp -a /var/www/prod/sms-api/dist/src/index.js.bak-fax-<stamp> /var/www/prod/sms-api/dist/src/index.js`
and then `pm2 restart sms-api`. The source at `/root/UCAAS/mcm-repos/sms-api`
keeps the module; the source files it replaced are beside it as
`*.bak-fax-<stamp>`.

*Step 3, rotation.* Remove the two files with
`rm /etc/logrotate.d/mcm-pm2-logs /etc/cron.daily/mcm-service-logs` (or copy the
`*.before-<stamp>` files in `/var/backups/mcm-log-rotation` back over them). The
owners and modes go back with the line the script printed, which reads
`/var/backups/mcm-log-rotation/modes-before-<stamp>.txt` and applies each line
with `chown` and `chmod`. Rotated and compressed files stay where they are and
can be read with `zcat`. **The scrub cannot be put back.**

*Step 4, the portal.* `sudo bash scripts/deploy-release.sh staging --rollback`
publishes the release before this one; it does not move the `staging` branch, so
follow it with a revert pull request (`docs/DEPLOYMENT.md`).

*The stock step.* It kept, before it wrote anything, the statements that put
every row it changed back exactly as it was:
`/var/backups/mcm-retire-released-stock/put-back-<stamp>.sql`, to be run in
`mysql` on default-api's database (the script prints the file's name when it
ends `DONE`). Each statement names its row and the state the script left it in,
so a row somebody has changed since is not written over. `before-<stamp>.json`
beside it is what the rows said. Putting a row back puts a number a company has
had back on sale: do it only if the script should not have been run.

## What users will notice

All of it from the moment step 2 restarts default-api, except the last row.

| Who | What changes | What they are told |
|---|---|---|
| Anybody releasing a call number | It is no longer terminated at the carrier at once: it is out of service, kept 30 days and can be brought back from Numbers > Released | "Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back." |
| Somebody bringing a number back | The carrier is asked first; a number it no longer has, or one in use again, does not come back | "The carrier no longer has this number, so it cannot be brought back." / "This number has been given out again, or returned to stock, since it was released, so it cannot be brought back." / "This number could not be checked with the carrier just now, so it was not brought back. Nothing was changed. Please try again in a moment." |
| A member whose role lacks `virtual_numbers.action.release` | Cannot release a number, bring one back, or use release-forwarding. The account owner always can | 403 |
| A member whose role lacks `billing.action.change_plan` | Cannot buy or stop an add-on, ask for a plan change or a cancellation at the next billing date, withdraw one, or pay to change the plan now (`POST /api/payment/charge`). The account owner always can | 403 |
| An administrator adding a user with "give them a number" | A seat with no included number left is refused a number that is not paid for | "This seat has no included number left. Buy a number for it instead." |
| Somebody buying a call number | Charged the server's own sum; the number then renews at its package's monthly price, not at its first charge | on a mismatch: "The amount due for this number is $X, not $Y. Nothing was charged - please refresh the page and try again." |
| The person a fax line belongs to | Told when a fax arrives, by e-mail (no document attached or linked) unless they switched message e-mails off - and at once in the browser, which the new portal of step 4 shows as a toast | the e-mail's subject: "New fax from <number> on <line>"; the toast: "New fax from <number>" |
| Somebody on a plan with no fax rate card | Cannot buy a fax licence, add a line or send; a line they have still receives | "Fax is not available on your plan yet." / "Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected." |
| Anybody on Billing > Plan | The next billing amount is the plan's part of what the renewal will charge - at the price the company bought at, while it is on that plan and cycle - not the plan's price today times the seats. The add-ons and the total come with step 4 | - |
| A request naming another company or another person | Signing somebody else out through `POST /api/logout`, uploading into another company's storage, paying for another company's plan: refused | "You can only sign out your own sessions." / "You can only upload to your own company's storage." / "That company is not yours." |
| Somebody whose order names a stock number that was sold to another company a moment before | The number row is not written | "That number has just been taken. Please choose another." |
| Anything that calls a retired route | Eight routes answer 410; nothing in the portal calls them | "This route has been retired." |
| Anybody opening `/api-docs` | It is not there (404) unless `SWAGGER_PUBLIC=true` | - |
| After step 4 only | The portal's own half: the fax History on Billing, the cover page, the Released tab's days left, the whole next bill, and what each plan sells as an add-on on the pricing page and the plan comparison | - |

## The first hour

Both services are up, and nothing new is being written to the error log:

    pm2 status
    grep -a -c 'MCM_NUMBERS_ROUND3_V1' /var/www/prod/default-api/dist/controllers/CronController.js
    grep -a -E 'INCLUDED_NUMBER_REPORT|NUMBER_CALLBACK_IGNORED|IDENTITY_CALLBACK_IGNORED|FAX_WEBHOOK_NOT_SETTLED|FAX_RECEIVED_NOTIFY_FAILED|ADDON_SWITCHES_NOT_KEPT|NEXT_BILL_UNKNOWN|PLAN_LIST_ADDONS_UNREAD|NUMBER_SHELF_NOT_PUT_BACK|NUMBER_STOCK_NOT_CHECKED|NUMBER_UNDO_UNCHECKED|permissionGuard' ~/.pm2/logs/default-api-error.log | tail -40

What each line means, if it is there:

| Line | Meaning | What to do |
|---|---|---|
| `permissionGuard: check failed` | a role could not be checked, so the request was refused (enforce is never quietly open) | look at the error beside it |
| `permissionGuard: report mode, would have refused` | one of the three permission switches is set to `report`; the JSON names the key and the route | put the role right, then take the switch out |
| `INCLUDED_NUMBER_REPORT` | `INCLUDED_NUMBER_MODE=report` is set, and a seat with no included number left was given an unpaid number | decide what such a seat is offered |
| `NUMBER_CALLBACK_IGNORED` | something posted to the carrier's order callback that names no order of ours; nothing was changed or kept | nothing, unless a real order is waiting for its number |
| `IDENTITY_CALLBACK_IGNORED verification=<id> status=<status> reason=...` | something posted to the identity callback that names no verification this platform started; nothing was changed or kept. The status the callback carried is on the line, and nothing else of it | if it is a genuine answer that arrived before the verification was recorded, put that status in by hand |
| `FAX_WEBHOOK_NOT_SETTLED` | a carrier event could not be settled and the carrier was answered 503, so it sends it again | look at the reason; the SMS service may be down |
| `FAX_RECEIVED_NOTIFY_FAILED` | the arrival notice could not be sent; the carrier was still answered and the Inbox shows the fax on its next refresh | look at the reason |
| `ADDON_SWITCHES_NOT_KEPT` | a plan was written and the switches of the add-ons the company holds could not be put back on it | the next renewal, or the next purchase of the add-on, puts them back |
| `NEXT_BILL_UNKNOWN`, `PLAN_LIST_ADDONS_UNREAD` | a part of the next bill, or the plan list's add-ons, could not be worked out; the answer says `null`, never 0 | look at the reason |
| `NUMBER_SHELF_NOT_PUT_BACK` | a stock number an order named was left where it is, not put back on sale; the reason is in the line | nothing: that is the rule working |
| `NUMBER_STOCK_NOT_CHECKED` | the stock table could not be read or written when a number row was being written; the number row was written as it always was, without making sure its stock row says sold | look at the reason: the stock table needs attention |
| `NUMBER_UNDO_UNCHECKED` | a carrier could not be asked about a number somebody wanted back; it was not brought back | try the Undo again |

Then send a fax, receive one (the line's person should see "New fax from
<number>" and get the e-mail), release a test number and bring it back, and sign
out and in. The full list is `docs/TESTING-695.md` and the test run page.

Every hour at minute 8 the job that takes numbers off a company whose plan
lapsed long ago runs; a `releaseInactiveDID failed` line in the error log after
it is worth reading.

## The first night

Three things happen by themselves, in UTC:

* **00:00** - the day's request logs are finished with. At a quiet moment after
  it, restart both services once and run the scrub again (step 3).
* **00:10** - the plan renewal job. It now takes its price from the same rule
  the Plan screen shows, puts back the switches of held add-ons after a renewal,
  and asks the plan being renewed onto what it includes. In
  `~/.pm2/logs/default-api-out.log`, a company renewed at the price it bought at
  writes `renewPlanCron company <uuid> charged its purchased price`; in the
  error log, `ADDON_SWITCHES_NOT_KEPT` is the line to look for.
* **02:30** - the released-numbers job. It writes `cleanupDeletedDIDNumbersCron
  found <n> soft-deleted DID numbers older than 30 days.` and, when n is above
  0, one line for each number and two to end the run:

      grep -a 'cleanupDeletedDIDNumbersCron' ~/.pm2/logs/default-api-out.log | tail -40
      grep -a -E 'VOICE_NUMBER_RELEASE_(REPORT|PENDING|REFUSED)|FAX_NUMBER_RELEASE_REFUSED|failed to archive/purge' ~/.pm2/logs/default-api-error.log | tail -40

  The run ends `completed. Processed=<n>, Failed=<n>, HeldNotReleased=<n>.`
  `HeldNotReleased` is the count of call numbers the carrier still holds and the
  job may not release yet (next section): it is expected to be above 0 while the
  switch is off, and it is not a failure. `Failed` should be 0; each failure has
  a `failed to archive/purge DID` line saying why, and its row is kept and tried
  again the next night. `NUMBER_RELEASE_SUPERSEDED` (a released number that is
  in use again: archived, no carrier told) and `VOICE_NUMBER_ALREADY_RELEASED`
  (the carrier no longer has it: archived) are the job working as written.

The next morning the daily log job runs for the first time (`cron.daily`).

## The switches

Lines in `/var/www/prod/default-api/.env`, followed by a restart of default-api.
None is required; each is off when the line is absent. Take a `report` line out
again, and restart, once what it was covering for is put right. The full table,
with the log line each writes, ends `docs/FAX-ROUND-3.md`.

    ADDON_PERMISSION_MODE=report              # buying or stopping an add-on (billing.action.change_plan, "Change Plan" under Billing)
    NUMBER_RELEASE_PERMISSION_MODE=report     # releasing a number, Bring back, release-forwarding (virtual_numbers.action.release, "Release" under Virtual Number)
    PLAN_CHANGE_PERMISSION_MODE=report        # asking for a plan change or a cancellation at the next billing date, withdrawing one, paying to change the plan now
    INCLUDED_NUMBER_MODE=report               # a seat with no included number left is given an unpaid number as before, and each one is logged INCLUDED_NUMBER_REPORT
    FAX_NUMBER_RELEASE_MODE=report            # the nightly job keeps fax numbers instead of giving them back to Telnyx (from round 2)
    VOICE_NUMBER_RELEASE_MODE=release         # the nightly job may tell the voice carrier to let a call number go (off by default - next section)
    SWAGGER_PUBLIC=true                       # /api-docs is served. Only on a host not reachable from the internet; take it out afterwards

The three permission switches turn a 403 back into a log line for their own
routes and no others, and the account owner passes in any case. They matter
because `PERMISSION_ENFORCE=enforce` is on, so the permissions take effect at
once.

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

1. Look at what the job would meet (read-only):

       SELECT did_number, company_uuid, deleted_at FROM did_numbers
        WHERE is_fax_enabled = 0 AND deleted_at IS NOT NULL ORDER BY deleted_at;

   and read a night or two of `VOICE_NUMBER_RELEASE_REPORT` lines. Every number
   those lines name is terminated on the first night with the mode on: check
   each with the other deployment (is it one of its numbers?) before the switch.
2. Prove the request on **one** number you are content to lose: release it in the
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
carrier with nobody using them. A number bought off the platform's own stock
that is waiting this way keeps its stock row `sold` to the company that
released it; when the carrier has given it up the row is marked `released`,
never put back on sale (`docs/FAX-ROUND-3.md` N11).

    grep -a 'VOICE_NUMBER_RELEASE_PENDING' ~/.pm2/logs/default-api-error.log | tail -3

## After

* **Confirm the signature check is enforcing** (it was switched on 2 Oct, 08:11
  UTC; this only confirms it is still on after the restarts above):

      grep '^TELNYX_WEBHOOK_MODE=' /var/www/prod/default-api/.env
      curl -s -o /dev/null -w '%{http_code}\n' -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'

  The first prints `TELNYX_WEBHOOK_MODE=enforce`; the second prints `401` (an
  unsigned request is refused). Then receive a fax, send one, and look for
  `verified mode=enforce` in `~/.pm2/logs/default-api-out.log`.
* **Rotate the carrier's API key at the carrier.** Until step 1, the SMS
  service's request log wrote every request body as it was, and every fax send
  carried the key in its body; the scrub masks those copies, but the key was
  readable in a file for a time, so it should be treated as seen. Rotate it
  after step 3's scrubs are done, store the new one where the old one is kept,
  and check first whether another deployment uses the same key.
* `docs/TESTING-695.md` is the manual test plan, and the test run page in the
  portal (`/admin-settings/fax-test-run`) is the same plan with somewhere to
  record each result.

## After a rebuild

The backend changes are patches to compiled files. A rebuild of default-api
from older source, or a host move, loses them: re-run the four default-api
scripts, in this order - purchase rules, settlement, licence, then
`apply-numbers-round-3.sh` (step 2). A rebuild of the SMS service loses step 1:
re-run `install-sms-api-fax.sh`. A tree that carries another cut of the round-3
patch is refused, loudly; put the originals back first (Putting it back, step
2), then run it again.

## After the review

What the review of the last four items added is in the cut at `65af1b9d`
(`ddf3913f18a2`) and is described in `docs/FAX-ROUND-3.md`, section R. **This
last change set is under independent review and may change slightly**; the cut
to install is the final one named at hand-off (top of this section). What it
means for the steps above:

* **Step 2 is one file larger**: 45 patched files (the new one is
  `models/DIDNumber.js`) and the same 10 helpers; one more group of tests in its
  report. Nothing else about steps 1 to 4 changes.
* **A tree patched with an earlier cut must be restored before this one is
  applied.** The patcher refuses it (`the live files carry ANOTHER cut of this
  patch`) and writes nothing.
* **One new step of its own**, `retire-released-stock.sh`, above.
* **Lines an operator may now meet** in default-api's error log, all in "The
  first hour": `NUMBER_SHELF_NOT_PUT_BACK`, `NUMBER_STOCK_NOT_CHECKED`,
  `IDENTITY_CALLBACK_IGNORED ... status=<status>` and `INCLUDED_NUMBER_REPORT`.

## Still accepted, not solved by round 3

* The Stripe account is shared with another deployment, and what follows from
  that is as round 2 left it (the last section of this page).
* Shared fax lines, and an automatic retry of a failed fax (**Send again** is
  manual), are still not built.
* The nightly release of call numbers is off until a person has looked (above).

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
