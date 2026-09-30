# Local Development Setup

This file was written during initial local setup. It records what runs today,
the exact commands, and the blockers that need input from the team.

## What this repo is

The **MCM / UCaaS Unified Console** — a communications platform (voice, SMS,
video, call queues, CRM integrations). One flat git repository, no submodules.

| Path | Contents |
| --- | --- |
| `frontend/` | React 19 + Vite 6 + TypeScript 5.8 + Tailwind 4 (`my-country-mobile` v1.3.4) |
| `mcm-repos/` | 22 backend microservices in three language stacks |

### Service inventory

**Node / TypeScript (15)** — `default-api` (main gateway + auth),
`tenant-api`, `chat-api`, `sms-api`, `campaign-api`, `contact-api`,
`media-api`, `notification-api`, `video-api`, `calendar-api`,
`crm-integration-api`, `security-api`, `socket-api`, `socket-presence-api`,
`esl-manager`

**Python (3)** — `captain-api` (FastAPI, "Captain" agentic AI),
`composio-service`, `livekit-service`

**Go (4)** — `fs-xml-api`, `fs-callcenter`, `fs-configuration-api`,
`directory-manager`. All FreeSWITCH-coupled; they need a live FreeSWITCH
instance to do anything useful. Go is intentionally not installed.

### Where development is actually happening

The most recent substantive commit (`bdc8f55`, *"refine prompt builder for
playground mode, improve tool execution flow"*) touched only
`frontend/src/pages/admin-settings/captain/*` and `mcm-repos/captain-api`.
That is the Captain agentic-AI feature, and it is the stack this setup
targets.

---

## Status: what works today

### ✅ Verified working — Captain stack (frontend + captain-api)

Confirmed with real HTTP requests, not assumption:

- 20 Alembic migrations applied to pgvector Postgres
- `captain-api` exposes **139 routes**: 115 under `/api/captain`, the rest
  being health plus the public website-widget surface
- `GET localhost:8000/health` → **200**
- `GET localhost:8000/docs` → **200**
- `GET localhost:5173/captain-api/api/captain/settings` → **200** with
  DB-backed JSON, i.e. the full path browser → Vite proxy → captain-api →
  Postgres works end to end
- `npm run build`, `npm run lint` and `npm test` all exit **0** (none of
  them did before — see [Bugs fixed](#bugs-fixed-during-setup))

### ⚠️ Partial — default-api

Datastores run and dependencies install, but **the schema cannot be built
from the migrations**. As the code stands, **3 of 50** apply before it fails.
Working around the two diagnosed model bugs reaches **17 of 50** — that was
tested during setup and then reverted, so the tree is unmodified. See
[Known blockers](#known-blockers).

### ⛔ Not set up

The other 14 Node services (no documented ports), the 4 Go services, and
`composio-service` / `livekit-service` (not needed for Captain admin work).

---

## Port map

| Port | Service | Source |
| --- | --- | --- |
| 5173 | Vite dev server (frontend) | Vite default; already in `default-api`'s CORS allowlist |
| 8000 | `captain-api` (FastAPI) | `captain-api/.env` |
| 5438 | Postgres + pgvector | `captain-api/docker-compose.yml` |
| 6380 | Redis (captain) | `captain-api/docker-compose.yml` |
| 3000 | `default-api` | `default-api/.env` (`APP_PORT`) |
| 3306 | MySQL (default-api) | `default-api/docker-compose.dev.yml` |
| 27017 | MongoDB (default-api) | `default-api/docker-compose.dev.yml` |
| 6381 | Redis (default-api) | `default-api/docker-compose.dev.yml` |
| 4222 | NATS (message bus) | `captain-api/docker-compose.yml` |
| 8222 | NATS monitoring | `captain-api/docker-compose.yml` |
| 4000 | `socket-api` | `socket-api/.env` (`PORT`) |
| 3001 | `tenant-api` | `tenant-api/.env` (`APP_PORT`) |
| 3007 | `campaign-api` | `campaign-api/.env` (`PORT`) |
| 3022 | `security-api` | `security-api/.env` (`PORT`) |

> `captain-api/.env.example` used to state `5432` and `6379`, which do not
> match the compose file. **Fixed during setup** — it now reads 5438/6380.

---

## Running it

### Prerequisites

Node ≥ 22.16, Docker, and `uv`. Python 3.11 is required for `captain-api`
(macOS system Python is 3.9 — `uv` handles this).

```bash
colima start          # or start Docker Desktop
```

### Captain stack — the working path

```bash
# 1. Datastores (pgvector Postgres + Redis)
cd mcm-repos/captain-api
docker compose up -d postgres redis

# 2. Python env — 3.11, not system Python
uv venv --python 3.11 .venv
uv pip install --python .venv/bin/python -r requirements.txt

# 3. Migrations. env.py reads DATABASE_URL from the ENVIRONMENT, not .env,
#    so it must be exported.
export DATABASE_URL="postgresql://captain:captain@localhost:5438/captain"
.venv/bin/alembic upgrade head

# 4. Run it
.venv/bin/uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

```bash
# 5. Frontend
cd frontend
HUSKY=0 npm install    # husky looks for .git; the repo root is one level up
npm run dev            # http://localhost:5173
```

Verify:

```bash
curl localhost:8000/health
curl localhost:5173/captain-api/api/captain/settings
```

### default-api — datastores only

```bash
cd mcm-repos/default-api
docker compose -f docker-compose.dev.yml up -d
npm install
npx sequelize-cli db:migrate   # fails partway — see below
```

---

## How the frontend reaches captain-api

This looks broken at first glance and is not. Two separate clients exist:

**1. The Captain admin pages (actively developed) — no env var needed.**
Eight files hardcode:

```ts
const CAPTAIN_API_BASE = '/captain-api/api/captain';
```

`vite.config.ts` proxies `/captain-api` → `http://localhost:8000` and strips
the prefix, producing `/api/captain/...` — an exact match for the backend
mounts. So the Captain pages work with `captain-api` on `:8000` and **no
configuration at all**.

**2. `services/agentic-api/` (legacy) — reads `VITE_AGENTIC_API_URL`.**
Its route table (`routes.tsx`) uses `/api/settings`, `/api/assistants`,
`/api/conversations`, `/api/tools`. **None of these exist on captain-api**,
which serves `/api/captain/settings`, `/api/captain/assistants`,
`/api/captain/custom-tools`, and has no `/conversations` at all.

This client is imported by exactly two files —
`src/pages/messenger/sidebar/website-chats.tsx` and
`src/pages/messenger/content/website-content.tsx`. It is **pre-existing
drift**, unrelated to local setup, and those two screens will 404 regardless
of what `VITE_AGENTIC_API_URL` is set to. Worth raising with the team.

---

## Running the phone-console Copilot

The Copilot is the agent-assist panel in the phone console: coaching cards, a
say-this-next line, a pre-call brief row and the post-call summary. It reads the
live transcript off the message bus, so it needs a few things the rest of the
app does not.

### It is off unless you switch it on

`frontend/.env`:

```
VITE_COPILOT_BACKEND_ENABLED=true
```

Off, the console runs on its own browser-derived cards and makes no requests at
all. It ships off, and should stay off on any shared deployment until tenancy is
resolved on both sides — see `TODO(tenancy)` in captain-api's
`transcript_ingest_service.py`.

### Config it needs

`captain-api/.env`:

```
MAIN_API_URL=http://localhost:3000/api      # must include /api
PRIVATE_CALL_SECRET=<same value as default-api's>
NATS_URL=nats://localhost:4222              # defaults to this
```

captain-api cannot identify a caller by itself — the platform's login JWT holds
only a user uuid — so it asks default-api, both to exchange a token for a user
and to find which company owns a FreeSWITCH domain. Without `MAIN_API_URL` every
request 401s; without `PRIVATE_CALL_SECRET` every transcript line is dropped
with a warning and no cards ever appear.

`socket-api/.env` needs `SERVER` set, or nothing on the bus reaches a browser:

```
PORT=4000
SERVER=nats://localhost:4222
MAIN_API_URL=http://localhost:3000/api
PRIVATE_CALL_SECRET=<same value as default-api's>
```

### Starting it

```bash
# the bus
cd mcm-repos/captain-api && docker compose up -d nats

# schema, then the worker that follows the transcript
alembic upgrade head
python -m app.workers.copilot_transcript_worker

# the relay that gets cards to the browser
cd ../socket-api && npm install && npm run dev
```

### The five services it actually needs

`frontend`, `default-api`, `captain-api`, `socket-api`, and the copilot worker.
`security-api` is needed to log in. `tenant-api` (History pane) and
`campaign-api` (campaign features) can stay off while working on the Copilot —
worth knowing on a machine short of memory, since each dev server costs a few
hundred MB.

Note `tenant-api` uses `npm start`, not `npm run dev` like the others.

### Testing without a phone

Real calls need FreeSWITCH and the Go services, which do not run locally. The
transcript is just a message on the bus, so publishing one by hand exercises the
whole chain:

```python
import asyncio, json, time, nats

async def main():
    nc = await nats.connect("nats://localhost:4222")
    await nc.publish("socket.emitRoom", json.dumps({
        "socketId": "1000<your-domain>",      # <extension><domain>
        "emitter": "transcript",
        "payload": {
            "id": "line-1", "speaker": "Customer",
            "speakerDetails": {"role": "customer"},
            "msg": "I was charged twice and I want to cancel.",
            "sipCallId": "test-call-001", "mode": "transcript",
            "user": "1000", "domain": "<your-domain>",
            "start_time": int(time.time() * 1000),
        },
    }).encode())
    await nc.flush(); await nc.close()

asyncio.run(main())
```

`<your-domain>` must be a domain default-api can resolve to a company — it is
derived from the company's `db_name` (`mcm_` stripped, `DOMAIN_SUFFIX`
appended). A transcript on an unknown domain is deliberately dropped rather
than filed under a guess. Four or more lines are needed before the copilot will
say anything.

---

## Known blockers

### 1. `default-api` migrations cannot build a fresh database

Three distinct classes of failure, hit in sequence:

1. **Dependency ordering.** Migrations are ordered alphabetically by table
   name, not by dependency. `billings` (#4) references `users` (#37), so it
   fails immediately with *"Failed to open the referenced table 'users'"*.
   Only progresses with `SET GLOBAL FOREIGN_KEY_CHECKS=0`.
2. **Invalid DDL — auto column not a key.** Four models declare
   `id` as `autoIncrement` while `uuid` is the primary key, with no
   `unique: true`. MySQL 8 rejects this: *"there can be only one auto column
   and it must be defined as a key."* The affected models are
   `Card.ts`, `DeviceSecurityModel.ts`, `Plan.ts`, `CompanyLicense.ts`.
   Eleven sibling models (e.g. `Billing.ts`) get this right with
   `primaryKey: false, unique: true` — so the fix is to match that
   convention.
3. **Missing FK index.** With (1) and (2) worked around, it then fails at
   `identity_proofs` — *"Missing index for constraint
   'identity_proofs_ibfk_1' in the referenced table 'identities'"* — a
   consequence of building with FK checks disabled.

Reaching stage (3) applies **17 of 50** migrations and creates 20 tables.

**These migrations were never meant to create a schema.** The evidence: they
are all named `sync-*-table`, every `down` is an explicit no-op
("forward-only"), they delegate to `syncModelByTable()` which calls
`model.sync({ alter: true })`, and they are ordered alphabetically. They
exist to *reconcile* an already-provisioned database against the models.

> The model changes described in (2) were tested during setup and then
> **reverted** — the working tree is unmodified. They are recorded here as a
> finding, not applied as a fix, because changing shared models affects the
> production schema too.

### 2. There is no way to log in locally

Even with a complete schema, `POST /api/login` cannot succeed on an empty
database. `AuthController.login` calls `resolvePublicWebsiteSettings(req)`,
which requires either an `X-ORG-ID` header matching a `WebsiteSettings.uuid`,
or a `WebsiteSettings` row whose `domain` equals the frontend domain.
Without it the response is *"Website settings not found."* It then needs a
`companies` row and a `users` row with a bcrypt password.

The repo ships **one** seeder, and it seeds `ivrfiles`. There is no user,
company, or website-settings bootstrap data anywhere.

**A MySQL dump from a teammate solves both blockers at once** — it skips the
migrations entirely and brings the tenant/website/user rows needed to log in.
This is the single highest-value thing to ask for.

### 3. `npm run dev:nodb` does not work

Two reasons: `SKIP_DB` appears nowhere in `src/`, and the script body
(`set SKIP_DB=true&&`) is Windows CMD syntax. There is no DB-less boot —
MongoDB failure is `process.exit(1)` in `src/app.ts`.

---

## Bugs fixed during setup

Found while getting the project running. This branch is based on
`origin/main` at `8121959`.

> **Note on scope.** Setup originally started from `b9d6a6a`, and four
> frontend bugs found then — a tab-state mismatch that blanked the "Browse
> apps" screen, an unsafe `auth_schemes?.length` comparison, and two unused
> imports — were **already fixed upstream** in `2d1f6f0`, which rewrote
> `actions.tsx` and `tool-wizard.tsx` wholesale. Those local fixes were
> dropped rather than rebased. What remains below is the work that is still
> needed on top of current `main`.

### Real defects

| # | Bug | Fix |
| --- | --- | --- |
| 1 | **`sequelize-cli` ignored `DB_PORT`.** `config/config.js` set `username`/`password`/`database`/`host` but omitted `port`, so migrations always went to MySQL's default 3306 while the app read `DB_PORT` from `.env`. Run MySQL on any other port and migrations and the app point at different servers. | Added `port: process.env.DB_PORT` to both the `development` and `production` blocks. |
| 2 | **`captain-api/.env.example` documented the wrong ports** — `5432`/`6379`, while `docker-compose.yml` maps the containers to `5438`/`6380`. Copying the example verbatim fails to connect. | Corrected to 5438/6380. |
| 3 | **ESLint could not parse 12 files**, reporting `"parserOptions.project" has been provided...` for each. `backend-patches/` holds patch snippets for *other* repos (`default-api`, `tenant-api`, `esl-manager`); ESLint linted them with type-aware rules, but they are not in this app's tsconfig project. | Added `backend-patches/**` to the ESLint `ignores` list. `npx eslint .` now exits 0 (was 12 errors). |
| 4 | **`npm run build` was broken on `main`** — two `TS2345` errors in `captain/actions.tsx` (arrived with `2d1f6f0`). Both were `setForm({ ...t })`. `Tool` is the API shape: `description`, `request_template` and `response_template` are `string \| null`, it carries eight keys the form does not model (`id`, `assistant_id`, `slug`, `config`, `security_tier`, `kind`, `composio_tool_slug`, `composio_connection_id`), and it lacks the two UI-only fields. So `null` reached controlled `<Input>` elements and stray keys leaked into form state. | Added a `formFromTool(t)` helper that maps each field explicitly, coerces `null` to `''`, and drops the extra keys. `data_access` / `allowed_response_fields` reset to the new-tool defaults, because captain-api does not persist them (absent from `app/schemas/custom_tool.py`). |

### Hygiene

| # | Issue | Fix |
| --- | --- | --- |
| 4 | `uuid==1.30` in `captain-api/requirements.txt` — a Python-2-era PyPI package that shadows the stdlib module name. Harmless in practice (stdlib wins on `sys.path`, verified) but misleading. | Removed. |
| 5 | `docker-compose.yml` began with `version: "3.9"`, which Compose v2+ warns is obsolete on every command. | Removed the key. |

### Diagnosed but deliberately not fixed

**Two `default-api` model bugs** block building a fresh schema. Both were
reproduced; the first was tested and reverted, because the fix chain keeps
revealing new failures and these are shared models a production database
already depends on.

1. **Four `autoIncrement` columns that are not keys.** `Card.ts`,
   `DeviceSecurityModel.ts`, `Plan.ts`, `CompanyLicense.ts` declare `id` as
   `autoIncrement` while `uuid` is the primary key. MySQL 8 rejects this.
   Eleven sibling models get it right with `primaryKey: false, unique: true`.
   Patching all four moved the failure from `cards` → `company_licenses` →
   `identity_proofs`.
2. **A foreign-key type mismatch.** `identity_proofs.identity_id` is
   `STRING(36)` (a UUID), but its association —
   `IdentityProof.belongsTo(models.Identity, { foreignKey: 'identity_id' })`
   — has no `targetKey`, so Sequelize defaults to `Identity`'s primary key
   `id`, an `INTEGER UNSIGNED`. MySQL cannot build a foreign key from
   `VARCHAR(36)` to `INT UNSIGNED`. The column clearly means to reference
   `identities.uuid`, so `targetKey: 'uuid'` is the likely fix — but
   `identities.uuid` is `DataTypes.UUID` (`CHAR(36)`) against a
   `VARCHAR(36)` column, which may still not satisfy MySQL.

Also left alone: the **alphabetical migration ordering**. Renaming the files
to dependency order would change their recorded names and desynchronise
`SequelizeMeta` on every database where they have already run.

## What to request from the team

Nothing in the repository can supply these.

1. **A MySQL dump of a dev/QA `default-api` database** — resolves both the
   migration and login blockers.
2. **The real `frontend/.env`.** There is no committed `.env.example`; the
   20 `VITE_*` vars were recovered by grepping `src/`, but not their values.
   Third-party keys have no local equivalent: `VITE_STRIPE_PUBLISHABLE_KEY`,
   `VITE_PAYPAL_CLIENT_ID`, `VITE_HUBSPOT_CLIENT_ID`, `VITE_HUBSPOT_SCOPE`,
   `VITE_TURNSTILE_SITE_KEY`, `VITE_WHATSAPP_CHAT_TOKEN`.
3. **Ports for the Node services.** Every `env.example` in `mcm-repos/*` has
   a literal empty `PORT=`. The values in `default-api/.env` (3001–3009) are
   local guesses, not recovered defaults.
4. **An `OPENAI_API_KEY`** for `captain-api` — it will not boot without a
   value, and `captain-api/.env` currently holds a placeholder.
5. **A decision on the `default-api` schema bugs** diagnosed in blocker (1)
   — the four unkeyed `autoIncrement` columns and the `identity_proofs`
   foreign-key type mismatch. These were deliberately **not** patched (see
   below). Is fixing the models the intended path, or is a database dump?

---

## Gotchas worth knowing

- **`config/config.js` omits `port` entirely.** `sequelize-cli` therefore
  always connects to MySQL on 3306, while the application reads `DB_PORT`
  from `.env` via `src/config/database.ts`. They agree today only because
  MySQL was deliberately mapped to 3306. Change that port and migrations and
  the app will talk to different databases.
- **`uuid==1.30` in `captain-api/requirements.txt`** is a Python-2-era PyPI
  shim. It installs, but it is harmless: the stdlib `uuid` still wins on
  `sys.path` (verified). Dead weight, not a hazard.
- **`captain-api` requires three vars with no defaults** — `DATABASE_URL`,
  `OPENAI_API_KEY`, `JWT_SECRET`. `Settings()` raises at import if any is
  missing, so the process dies before serving.
- **`JWT_SECRET` must be byte-identical** in `default-api/.env` and
  `captain-api/.env`. `captain-api` validates tokens that `default-api`
  mints; setup generated one secret and used it in both.
- **`captain-api` CORS is `allow_origins=["*"]`**, so direct calls from the
  browser work too — the Vite proxy is convenience, not a requirement.

---

## Files created during setup

Not from upstream. All are gitignored except the compose file.

| File | Purpose |
| --- | --- |
| `frontend/.env` | 20 `VITE_*` vars, local values + documented placeholders |
| `mcm-repos/captain-api/.env` | Local DB/Redis on 5438/6380, generated secrets |
| `mcm-repos/default-api/.env` | Local datastores, shared `JWT_SECRET`, `CAPTCHA_BYPASS=true` |
| `mcm-repos/default-api/docker-compose.dev.yml` | MySQL + MongoDB + Redis (untracked; `default-api` ships no compose file) |
