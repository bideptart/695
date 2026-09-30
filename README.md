# My Country Mobile Web

This branch (`mridul-cgt-main`) keeps **Unified** at the repo root and also carries the **Captain** apps from `staging` beside it.

| Path | Application |
| --- | --- |
| repo root (`package.json`, `src/`, …) | **Unified** — unified.mycountrymobile.com |
| `frontend/` | **Captain** web — captain.mycountrymobile.com |
| `admin-portal/` | **Captain** admin — admin-captain.mycountrymobile.com |

## Unified (root)

```bash
npm install
npm run dev
npm run test:core
npm run build
```

## Captain apps

```bash
cd frontend && npm install && npm run dev
cd admin-portal && npm install && npm run dev
```

See `SETUP.md` and `deploy.sh` for Captain server setup notes from `staging`.

Upstream `staging` is Captain-only and must not replace Unified. This branch merges by **adding** Captain trees while preserving the Unified root.
