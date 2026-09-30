# Fax Phase 1 — carrier-driven availability

## The fault this fixes

`faxDidCountryList` decided what to offer by reading `did_countries_package_cost`
— a **price** table. It has no knowledge of carrier stock. Measured 16 Sep 2026
against Telnyx across all 56 offered countries:

- **31** country/type combinations advertised that the carrier cannot fill
- **6** the carrier has that we refused (AU local, AT toll-free, BE local,
  CZ toll-free, DO local, GB local)
- only **35 of 56** countries had at least one type that genuinely worked

About one choice in three was a dead end. Slovakia was the reported case: our
table claimed toll-free, Telnyx answered `10015 no coverage`.

## The change

New table `fax_number_coverage` splits one conflated fact into two:

| column | meaning | maintained by |
|---|---|---|
| `is_covered` | what the carrier can deliver | `fax-coverage-refresh.js`, nightly |
| `is_enabled` | what we choose to sell | a human, in super-admin |

Offered only when both are true. Seeded to **United States only** — every number
this company has sold is American and no customer uses fax yet, so a narrow
provably-working shelf beats a wide broken one. Widening is one `UPDATE`.

The endpoint's response shape does not change. `local.isAvailable` and
`toll_free.isAvailable` simply start telling the truth, so **no frontend change
is required**.

## Refresh cadence

Nightly the job re-checks only the countries that are **enabled** — two rows
today, so it is nearly free. Weekly it runs `--all`, surveying every country's
coverage. That survey is not operational: it is the evidence behind any future
decision to open another country, so the answer is real rather than a guess.

## Order of operations

The patched controller offers nothing when coverage is empty. `install.sh`
therefore creates the table, runs the refresher, **verifies something is
sellable**, and only then patches the controller. It refuses rather than
blacking out the shelf.

## Rollback

    cp -a /var/www/prod/default-api/dist/controllers/FaxController.js.bak-faxcoverage-<TS> \
          /var/www/prod/default-api/dist/controllers/FaxController.js
    pm2 restart default-api

The table and cron are inert once the patch is reverted.

## Guard

Written against `FaxController.js` md5 `360af3efa638e816da1d7da5618f1477`.
The installer refuses on any other hash — see
`parallel-sessions-share-one-tree`.
