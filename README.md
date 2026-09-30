# Captain application — `staging` branch

**This branch is not unified.** It holds the Captain web application that runs on
167.71.242.252 and serves `captain.mycountrymobile.com` and
`admin-captain.mycountrymobile.com`.

| branch | application |
|---|---|
| `main` | Unified (215 / 96) |
| `staging` | **Captain (167.71.242.252)** |

## Never merge this branch into `main`

They are different products with unrelated file trees. A merge would replace
unified with Captain, or bury Captain inside unified. Keep them apart.

## What is here

- `frontend/` — captain.mycountrymobile.com
- `admin-portal/` — admin-captain.mycountrymobile.com
- `deploy.sh`, `SETUP.md` — as they are on the server

The `.env` files are deliberately excluded; get them from the server.
`mcm-repos/` is left out too: those are backend services and live in
`bideptart/mcm-backend`.

Upstream is `SMSLocal/floatchat`, which this repo cannot push to — this branch is
a copy taken from the running server, not a fork that can send changes back.
