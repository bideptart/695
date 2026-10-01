# Putting the fax licence work live on 695

Written 1 Oct 2026 for the release built on branch `feature/fax-round-2`.
What the work is: `docs/FAX-V2-CONTRACT.md` and `docs/FAX-LICENCE-MODEL.md`.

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

Every script below is **report-only without `--apply`**: run it bare first and
read what it says it would do. Each one tests a copy before touching anything,
keeps a backup of every file it changes, checks the service came back, and puts
the old files back by itself if it did not. Each prints how to back out.

Run them from the checkout that holds the release:

    cd /root/UCAAS/worktrees/695-fax-ui && git log -1 --oneline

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

On 695 today this writes one licence, for +16146359495, at 0.00 a month (that
number was recorded at no monthly cost because another deployment took its
payment). Change that licence's price afterwards if it should be charged here.

That number's row was also written without its owner columns. Once step 6 is
done, **Numbers -> the fax row -> Reassign -> the same person** fills them in
(or run `adopt-fax-number.sh` with the same arguments as before and `--apply`).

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
carrier's own price.

## 6. Portal

    bash scripts/deploy-release.sh staging --build
    bash scripts/deploy-release.sh staging --apply

after `feature/fax-round-2` has been merged to `develop` and `develop` to
`staging`.

## After

* Send one fax to a number outside the company and receive one. When
  default-api's log shows the carrier's events as `verified`, set
  `TELNYX_WEBHOOK_MODE=enforce` in `/var/www/prod/default-api/.env` and restart
  default-api. Until then a forged carrier event could refund or charge a fax.
* `docs/TESTING-695.md` is the manual test plan.

## Still not solved by this release

* Stripe sends its events to another deployment (`api2…`), not to 695. A paid
  licence whose card succeeds at once is now recorded in the same request, so
  buying a licence works; anything that completes later (3-D Secure) and every
  renewal still depend on those events. 695 needs its own Stripe keys or account.
* The backend changes are patches to compiled files. A rebuild of default-api or
  the SMS service from older source loses them; re-run steps 1 to 3 after one.
