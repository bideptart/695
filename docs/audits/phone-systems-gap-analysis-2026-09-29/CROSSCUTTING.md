# Phone systems — cross-cutting gap analysis
**Date:** 2026-09-29 · **Status:** CLAIMED (investigation only, nothing built, nothing changed)
**Lane:** VoIP engineer. Read-only pass. No deploys, no DB writes, no restarts, no calls placed,
no switch/FreeSWITCH config touched, nothing written outside this scratchpad.

## Hosts every piece of evidence came from

| Host | Role | How reached |
|---|---|---|
| `134.119.214.215` (215, this machine) | git checkout `/home/ucaas/mycountrymobile-web`, frontend artefacts `/home/mycountrymobile-web/dist` | local |
| `104.131.68.96` "Unified-Backend" | backend services, MySQL, Kamailio, `mcm-freeswitch` container | `ssh mcm-backend-new`, read-only commands |
| `api2.mycountrymobile.com` | public API edge | HTTPS probes from 215 |

## Live build, established first (not assumed)

`/var/log/mcm-web-deploys.log` last line:
`2026-09-29T06:17:22Z commit=4f417b84 (fix/session-cascade-on-live-dd5f4998) served=assets/index-BcKB9qOT.js`.
`dist/index.html` (mtime Sep 29 06:17) references `assets/index-BcKB9qOT.js` — agrees.

The ARG_MAX trap was avoided: `dist/assets` holds **45,140** files. I built an explicit
current-build list by mtime window (`find assets -type f -newermt '2026-09-29 06:16' ! -newermt
'2026-09-29 06:25'`) → **575 files, 494 of them .js**, entry bundle present in the list. Every
frontend grep in this report ran against that list, never a glob.

Route extraction from those 494 files yielded **476 distinct `/api/...` literals**. The route
table itself (`src/services/api/routes.tsx` at commit `4f417b84`) holds **426** declared entries.
Base URL is `VITE_API_BASE_URL:"https://api2.mycountrymobile.com"`, read out of the live bundle.

---

# DIMENSION 1 — Live route probing

Probes were sent with each route's **declared HTTP method**. This mattered: Express 404s a GET on a
POST-only route, so a naive GET sweep would have reported the whole module missing. Controls below
prove the probe discriminates.

I probed only routes with read-only semantics. Routes whose names imply a write
(`save`, `upsert`, `create`, `update`, `delete`, `remove`, `publish`, `decide`, `request`,
`cancel`, `hold`, `release`, `upload`, `agent/status`, `agent/duty`, `agent-day/breaks`) were
**not probed** — an unauthenticated POST that slipped past middleware could mutate tenant data.
Those were verified instead by grepping the live router registrations on 104.131.68.96, which is
stronger evidence of mounting than a probe anyway.

## Controls (run first, to make a 404 mean something)

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| `POST /api/login` | mounted | **422** | known-good route | control fires |
| `GET /api/user/info` | mounted, needs auth | **401** | known-good route | control fires |
| `POST /api/tenant/zzz-not-a-real-route-control/list` | not mounted | **404** | invented route | control fires |
| `GET /api/tenant/ivr/list` (POST route probed as GET) | method mismatch | **404** | deliberate mismatch | proves method matters |

## Phone-systems routes probed

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| `POST /api/call-queue/list`, `/info`, `/queue-involvement`, `/role-based-queue`, `/notes/list`, `/callbacks/list`, `/agent/duty/list` | 401 | **401** (all 7) | invented-route 404 | mounted, fine |
| `POST /api/call-queue/agent-day/summary`, `/intervals`, `/preview` | 401 | **401** (all 3) | as above | mounted, fine |
| `POST /api/call-queue/workforce/coverage`, `/schedule/list`, `/timeoff/list` | 401 | **401** (all 3) | as above | mounted, fine |
| `POST /api/tenant/ivr/list` | 401 | **401** | as above | mounted, fine |
| `POST /api/tenant/greeting/list`, `/voice-list` | 401 | **401** | as above | mounted, fine |
| `POST /api/tenant/queue-alerts/history`, `/rules` | 401 | **401** | as above | mounted, fine |
| `POST /api/tenant/forwarding-action/type` | 401 | **401** | as above | mounted, fine |
| `GET /api/tenant/department/role-based-list`; `POST /api/tenant/department/list`, `/user/involvement` | 401 | **401** | as above | mounted, fine |
| `POST /api/tenant/report/call-queue`, `/list` | 401 | **401** | as above | mounted, fine |
| `POST /api/tenant/call-handling/template/list` | 401 | **401** | as above | mounted, fine |
| `GET /api/tenant/voicemail/action` | 401 | **404** | — | **probe artefact, NOT a gap** — see below |
| `POST /api/tenant/report/call-queue/series` | 401 | **404** | siblings `/report/call-queue` and `/report/call-queue/list` both 401 | **REAL GAP** |

**`GET /api/tenant/voicemail/action` — cleared, not a defect.** The live router registers
`GET /voicemail/action/:call_uuid` (`/var/www/prod/default-api/dist/routers/tenantRoute.js:66`) and
the frontend appends the uuid (`src/services/api/index.tsx:1524`:
`url: \`${routes.VOICEMAIL_ACTION_GET.URL}/${callUuid}\``). My param-less probe was wrong, not the code.
Recorded so nobody re-raises it.

## Systematic mount check (all 45 phone-systems routes, including the unprobed writes)

Each route's suffix was grepped against the live router that owns its prefix on 104.131.68.96.
**44 of 45 matched a real registration. One did not:**

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| `POST /api/tenant/report/call-queue/series` | registered in default-api | **NO-MATCH** | 44 sibling routes matched; `/report/call-queue` + `/report/call-queue/list` match on adjacent lines | **not mounted** |

The endpoint **is** implemented one layer down, in tenant-api
(`/var/www/prod/tenant-api/dist/routers/api.js:165` registers `/report/call-queue/series` with a
validator and auth middleware). default-api is the public gateway and never exposes it, so the
browser's call to `api2` dies at the gateway. The work was done and never wired through.

Frontend consumers of that endpoint (`src/hooks/use-queue-series.ts`):
`src/pages/dashboard/home/index.tsx`, `src/pages/performance/queues/index.tsx`,
`src/pages/performance/reports/queue-series-report.tsx`, `src/hooks/use-live-contact-centre.ts`.

**No routes exist at all** for ring groups, extensions, business hours or music-on-hold — these are
not 404s, they are features with no route in the table. Business hours and MOH are stored inside
other payloads (see Dimension 2); ring groups and extensions are other agents' scope.

---

# DIMENSION 2 — Database schema

Measured across **all 84 tenant databases** via `information_schema` rather than 3 samples, then
drilled into samples. Main DB is `mycountrymobile_db`; tenants are `mcm_<epoch>`.

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| `ring_groups`, `ivrs`, `ivrfiles`, `call_forwarding_template`, `call_history`, `user_template` | all 84 | **84 / 84** | — | consistent |
| `company_settings` | all 84 | **82 / 84** | `ring_groups` = 0 missing, same query shape | **2 tenants have no settings table** |
| `company_settings_history` | all 84 | **82 / 84** | as above | same 2 tenants |
| `coaching_teams` | all 84 | **50 / 84** | as above | 34 tenants lack it |
| `voicemail_actions` | all 84 | **33 / 84** (51 missing) | as above | **matches the prior pass exactly** — independent cross-confirmation |
| `report_schedules` | all 84 | **25 / 84** | as above | 59 lack it |
| `business_hours` (any form) | a table | **0 / 84, and 0 in main DB** | `ring_groups` 84/84, `voicemail_actions` 33/84 in same query | no such table — by design, see below |
| `queues`, `agents`, `call_flow`, `call_handling`, `forward_call_actions`, `voicemail_inbox`, `cc_ring_strategy`, `company_operational_hours` | — | **0 / 84** | as above | named in docs/patches, exist nowhere (queues live in MongoDB) |

**The 2 tenants with no `company_settings` table** are `mcm_1789647117826` (company 82, "sushil",
created 2026-09-17) and `mcm_1790079089214` (company 85, "Smart Education System", created
2026-09-22). Both have **12 tables**; a normal tenant has **17**. Exactly three are missing from each:
`company_settings`, `company_settings_history`, `coaching_teams`.

This is **not** a simple "newest tenants missed out" story, and I want to be precise rather than
tidy: `mcm_1789804992113` was created 2026-09-19 — *between* the two affected tenants — and **has**
all three tables. So provisioning is inconsistent, not cleanly broken from a date. I could not
locate the tenant-DB creation template: `ProvisioningService.js` mentions `company_settings` only
in a comment (line 34) and contains no `CREATE TABLE`. **Cause undetermined — stated as unknown.**

## Where business hours actually lives

There is no business-hours table anywhere, and that is deliberate. Hours are a **section inside the
`company_settings` JSON store** (`section` varchar, `settings` json). `src/lib/site-hours.ts`
confirms: "They live on the company record as one section, `site_hours` … No schema change: the
sites table is untouched."

Coverage measured row-by-row across all 84 tenants:

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| tenants with **any** `company_settings` row | — | **19 / 84** | loop over all 84, non-zero printed | 65 tenants have no settings rows at all |
| `operational_hours` row present | — | **31 / 84** | same loop | 53 tenants have no company hours |
| `site_hours` row present | — | **2 / 84** | same loop | per-location hours essentially unused |

A tenant that never opened the hours dialog legitimately has no row, so "no row" is not by itself a
defect — but for the two tenants with **no table**, a save cannot land at all.

## Migration-file comparison

The repo contains **no migration directory** for these tenant tables; schema arrives through
hand-written patches under `backend-patches/`. So the "migration says X, live says Y" comparison
could not be run in the form requested — there is no migration set to diff against. What replaces
it is the 84-database census above, which is a stronger statement about live state. **Named as a
method substitution, not silently skipped.**

---

# DIMENSION 4 — File existence

`/etc/freeswitch` is bind-mounted from the host into the `mcm-freeswitch` container
(`docker inspect`: `bind /etc/freeswitch -> /etc/freeswitch`), so on-disk checks on 104.131.68.96
are checks on what the switch sees. `docker exec` is outside my allowed command list and was not used.

## Every audio path the live dialplan plays

Extracted programmatically from `/opt/fs-xml-api-1.2.5/dialplan_service.py` (absolute paths,
`CALLIE_IVR + "..."`, `CALLIE_DIGITS + "..."`, and bare `ivr-*.wav` literals), then `os.path.exists`
on each.

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| 13 distinct prompt paths | all present | **12 present, 1 missing** | 12 present files are the control | one miss |
| `/etc/freeswitch/sounds/mcm/queue/callback-return.wav` | present | **missing** | 12 siblings present | **missing but harmless — see below** |
| `/etc/freeswitch/sounds/en/us/callie/ivr/8000/` | populated | **315 files** | — | stock prompt set intact |
| `/etc/freeswitch/sounds/mcm/` | recording prompts present | 3 .wav present | — | fine |
| `/etc/freeswitch/sounds/music/8000/` | MOH files | **4 .wav** | — | fine |

**The missing prompt is guarded and does not cause silence.** `queue_callback_prompt()` at
`dialplan_service.py:6102` reads `if exists(QUEUE_CALLBACK_PROMPT): return QUEUE_CALLBACK_PROMPT`
and otherwise falls back to stock Callie phrases (hello / this is a call from / digits / press one).
So the caller hears the generic version instead of the branded one. Worth fixing cosmetically;
**not** a "caller hears nothing" defect. Recorded so it is not over-reported.

## Music on hold

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| `mod_local_stream` configured to load | yes | **`<load module="mod_local_stream"/>` active at modules.conf.xml:29** (a duplicate at :56 is commented out) | `mod_callcenter` also present at :75 | configured |
| `local_stream://moh` resolves to a real stream | yes | **yes** — `local_stream.conf.xml` defines `moh/8000`, `moh/16000`, `moh/32000`, `moh/48000` plus `default` | the 8000 path holds 4 .wav | config sound |
| dialplan MOH fallback | present | `cc_hold_music=%s % (company_hold or "local_stream://moh")` at `dialplan_service.py:6294` | — | wired |
| **mod_local_stream actually LOADED in the running switch** | — | **NOT DETERMINED** | — | needs `fs_cli`, out of bounds |

The rate-suffixed directory names are exactly how mod_local_stream resolves `local_stream://moh`,
so the earlier worry that the URI names a non-existent stream is **not** a defect. The one thing
still unproven is whether the module is loaded at runtime — config that says "load" is not proof of
a loaded module, and confirming it needs `fs_cli`, which I was told to treat as out of bounds.

## Real tenant greeting references

Every greeting filename referenced by every IVR across all 84 tenants — from
`ivrs.settings` (`media.welcome/menu/invalid`, `recording.*`) and from `ivr_option` entries —
checked against that tenant's own `ivrfiles` rows.

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| greeting references resolving to an `ivrfiles` row | all | **212 of 216 resolve, 4 dangling** | the 212 that resolve | 3 tenants affected |

Dangling references:

| Tenant DB | IVR name | Missing file |
|---|---|---|
| `mcm_1787814329776` | akash | `f873dd6c-d676-425d-9309-ec6501e6ad88.mp3` |
| `mcm_1789462561544` | testivr | `25487050-5930-43a3-afcc-7399992d5e0a.mp3` |
| `mcm_1789462561544` | testivr | `d6d23055-dacd-49d6-b3ef-1e1b9c0bafa8.mp3` |
| `mcm_1789464524722` | 12222 | `0eb3798f-a7bc-4a14-9f31-a903ef3bc50f.wav` |

Two of the three are obvious test IVRs. The class matters more than the count: a DB row can name a
greeting that has no backing file, and nothing validates it at save time.

## Greeting cache and fetch health

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| greeting cache populated | — | **19 company dirs, 41 files** under `/etc/freeswitch/sounds/mcm/greetings/` | — | cache is lazy; absence ≠ loss |
| most recent cache write | recent | **2026-09-29 06:23:47** (`mcm-default-hold-bach-prelude.mp3`) | — | fetch chain alive today |
| greeting-fetch errors in live logs | none | **0** in last 3,000 lines | same log has **13** "greeting" lines, **26** "queue" lines, **44** error/warn lines | genuine zero, control fires |

**Object storage (Wasabi) was not checked** — same limitation the prior pass recorded for voicemail.
An `ivrfiles` row whose file is absent *from Wasabi* would not show up in any check I ran; the cache
being lazily populated means I cannot distinguish "never fetched" from "fetch would fail".

---

# DIMENSION 5 — Lineage gap

**Search method, stated so a "not found" can be trusted.** Directories searched on 215:
`docs/` (465 files) and `backend-patches/` (3,072 files), both at the current checkout.

1. **Service paths.** `grep -rhoE '/opt/[...]|/var/www/prod/[...]|/etc/freeswitch/[...]'` over both
   trees → 259 distinct paths, narrowed to 40 top-level service roots, then each tested with
   `[ -e ]` on 104.131.68.96.
2. **Settings keys.** Section/key names extracted from `src/`, `backend-patches/`, `docs/`
   (52 distinct), then each grepped against the live switch services on 104.131.68.96
   (`fs-xml-api`, `queue-agent-service`, `fs-directory-manager`, `callcenter-config-shim`,
   `esl-manager`, `call-manager-api`), excluding `.bak`, `__pycache__`, `node_modules`.
3. **Table names.** `FROM|JOIN|INTO|UPDATE|CREATE TABLE` captures over both trees → 1,053 candidates,
   narrowed to 68 phone-systems-sounding names, tested against `information_schema` (Dimension 2).

Controls for step 2: `operational_hours`, `site_hours` and `closed_hour_action` were run through the
identical search and **all three were found** in `/opt/fs-xml-api-1.2.5/`. The zeros below are
therefore real absences, not a broken search.

## Services referenced in docs/patches with no counterpart live

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| `/opt/ws-contact-reaper` | present (docs/RECOVERY-PLAN-181.md; patch dir has `.py` + `.service`) | **absent**, no process, no systemd unit | 30 sibling `/opt` paths tested the same way, most present | **absent on the new host** |
| `/var/www/prod/pbx-identity-consumer` | present (docs/RECOVERY-PLAN-181.md, backend-patches/central-identity) | **absent** | `campaign-api`, `tenant-api`, `default-api` all present | absent |
| `/var/www/prod/ai-central-consumer`, `billing-identity-consumer`, `video-identity-consumer` | present | **absent** | as above | absent (outside my lane, noted) |
| `/opt/charge-ledger.py`, `/opt/fax-coverage-refresh.js` | present | **absent** | as above | absent (billing/fax, outside my lane) |
| `/opt/fs-configuration-manager` | present | **present** | — | fine (another agent's question) |
| `cdr-ingest` | running | **healthy** — timer fires every 60s, last run 07:27:58, exit 0 | `systemctl list-timers` | **not a gap** |

**`ws-contact-reaper` is the one that reaches real calls.** Its own header documents why it exists:
Kamailio stamps browser contacts with `;alias=<ip>~<port>~6`, pinning a contact to one TCP/TLS
connection; when the WebSocket dies FreeSWITCH keeps handing that contact out for up to 180s.
Measured on the old host on 16 Sep: `ws=50 regs=42 dead_contacts=12` — ~28% of browser contacts
dead — and because FreeSWITCH keeps only the *first* element of a `user/` leg's comma list inside a
multi-leg bridge, one dead contact at the head is enough that **the person does not ring at all**.

The premise still holds on 104.131.68.96: Kamailio is active, FreeSWITCH is the registrar in a
container, and `event_route[websocket:closed]` exists at
`/etc/kamailio/include/routing.cfg:448`. Two caveats I will not paper over:
- Whether dead contacts are *currently* accumulating here **could not be measured** — that needs
  `fs_cli`/`kamcmd`, which is out of bounds for this pass.
- The reaper follows the Kamailio journal for that line, but on this host it is logged at
  **`L_DEBUG`**, not `INFO` as the reaper's docstring assumes (repo copy at
  `backend-patches/switch-live/etc/kamailio/include/routing.cfg:385` is also `L_DEBUG`). So
  installing the reaper alone would likely not be sufficient — it would see nothing at default log
  level. Both halves are absent, and that is worth knowing before anyone "just installs it".

## Settings keys written by the product that no switch service reads

| Item | Expected | Actual | Control used | Verdict |
|---|---|---|---|---|
| `emergency_address` | read by the switch | **0 hits across every /opt switch service** | `operational_hours`/`site_hours`/`closed_hour_action` all found by the identical search | **inert at the switch** |
| `duty_policy` | read by the switch | **0 hits** | as above | not enforced switch-side |
| `break_reasons` | — | **0 hits** | as above | app-side concern, acceptable |
| `queue_alerts` | — | **0 hits** | as above | app-side alerting, acceptable |
| `recording_access` | — | **0 hits** | as above | access control, app-side, acceptable |
| `voicemail_notify` | — | 0 in switch, **found in `/var/www/prod/default-api/dist/controllers/VoicemailProcess/index.js`** | `voicemail_pin` found in 3 default-api files | **not a gap** — handled in the API |
| `skill_match` | — | 0 in switch | — | **not a gap** — it is a campaign report *filter* key (`src/pages/auto-dialer/campaign/campaign-call-logs/skill-match-filter.tsx`), not a routing setting |
| queue **skills** routing | enforced | **enforced** — `split_menu_skill()` at `dialplan_service.py:4636`, `"<queue uuid>~<skill id>"` | — | **not a gap** |

`emergency_address` is the serious one, and it independently corroborates the existing
"no emergency call path" finding from a different angle: the product collects an emergency address
per company and **no switch-side service reads it**.

## Correction to my own brief — the canonical example is out of date

My role brief states `closed_hour_action` "appears **zero times** in the live dialplan" and that the
only closed-hours check is company-wide at line 1609. **That is no longer true on 104.131.68.96.**

Measured: `grep -c "closed_hour_action" /opt/fs-xml-api-1.2.5/dialplan_service.py` → **7**
(control: `operational_hours` → 27 in the same file). The live code has
`closed_hour_action_route()` at line 2419, applied to numbers (5431), IVR menus (5538), and — the
part the brief says is missing — **per-person hours** at 2891:

```
    # 3. The person's own hours. Same judge as the company's; only a definite
    # "closed" diverts.
    hours = _person_dict(settings.get("operational_hours"))
    if hours and business_hours_state(hours) == OPERATIONAL_HOURS_CLOSED:
        route = (person_route(hours.get("closed_hour_action"), own_ext)
                 or person_route(incoming.get("closed_hour_action"), own_ext))
        ...
        plan["reroute"], plan["rule"] = route, "personal hours closed"
```

The worked example was fixed at some point before this host. Anyone still citing it as a live
defect is citing stale evidence. I have **not** proven it works on a real call — that needs a call,
which is out of bounds here — only that the code is present and reached by the running process.

**Running process confirmed, not just the file:** `fs-xml-api` pid 1586336 started
`Tue Sep 29 06:23:41 2026`; `dialplan_service.py` mtime is `2026-09-28 17:55:30`. Process is newer
than the file, so the running service is the code I read.

---

# "X cannot work because Y is absent" — ordered, most user-visible first

1. **Queue trend charts on the dashboard, the Performance → Queues page and the queue-series report
   show nothing, because `POST /api/tenant/report/call-queue/series` is not mounted on the public
   gateway.** tenant-api implements it (`api.js:165`); default-api never exposes it, so the browser
   gets a 404 from `api2`. Proven twice — live probe 404 with its two siblings returning 401, and a
   source grep returning NO-MATCH where 44 sibling routes matched.

2. **People using the browser phone can fail to ring at all, because `/opt/ws-contact-reaper` is
   absent on 104.131.68.96 and the Kamailio line it depends on is logged at `L_DEBUG`.** Dead
   WebSocket contacts stay in FreeSWITCH for up to 180s and a dead contact at the head of a `user/`
   leg's comma list collapses the fan-out. This hits every inbound path that rings a browser —
   extensions, ring groups and queues alike. *Current dead-contact count not measured (needs
   `fs_cli`/`kamcmd`, out of bounds).*

3. **Two live companies cannot store any company setting — including business hours, greetings,
   recording and hold-music choices — because their tenant databases have no `company_settings`
   table at all.** `mcm_1789647117826` ("sushil") and `mcm_1790079089214` ("Smart Education
   System") have 12 tables where a normal tenant has 17; they also lack
   `company_settings_history` and `coaching_teams`. Cause of the inconsistent provisioning
   undetermined — a tenant created *between* the two has all three tables.

4. **Emergency address cannot affect an emergency call, because no switch-side service reads
   `emergency_address`.** Zero hits across every `/opt` switch service while three control keys
   were found by the identical search. Independently corroborates the existing "no emergency call
   path" launch blocker from a different direction.

5. **Voicemail actions cannot be recorded for 51 of 84 companies, because those tenant databases
   have no `voicemail_actions` table.** Re-measured independently here and matches the prior pass
   exactly (33/84 present), with a working control (0/84 missing `ring_groups`).

6. **Four IVR menu entries across three companies will play nothing, because the greeting filename
   the IVR row names has no matching `ivrfiles` row.** 212 of 216 references resolve, so the check
   has a working positive control. Two of the three tenants are test IVRs; the missing guard at
   save time is the real finding.

7. **Agent duty policy is not enforced by the switch, because `duty_policy` appears in no switch
   service.** The duty *routes* are mounted and the UI works; whether an off-duty agent still gets
   offered calls depends on logic I did not trace end-to-end. Flagged as unverified, not proven broken.

8. **Per-location opening hours are effectively unused rather than broken: `site_hours` is set on
   2 of 84 tenants and `operational_hours` on 31 of 84.** The switch *does* read both
   (`dialplan_service.py`, 9 and 3 occurrences). A tenant that never set hours legitimately has no
   row, so this is an adoption observation, not a defect.

9. **The queue callback prompt plays generic Callie phrases instead of the branded recording,
   because `/etc/freeswitch/sounds/mcm/queue/callback-return.wav` is missing.** Cosmetic only — the
   code guards with `if exists(...)` and falls back deliberately. Listed low precisely because it
   looks worse than it is.

---

# Not determined, or deliberately skipped

- **Whether `mod_local_stream` is LOADED in the running switch.** Config says load and the `moh/*`
  streams are correctly defined, but proving a module is loaded needs `fs_cli`, which I was told to
  treat as out of bounds. This is the one MOH question the prior pass left open and it remains open.
- **Whether dead WebSocket contacts are currently accumulating** on 104.131.68.96 — needs
  `fs_cli`/`kamcmd`.
- **Wasabi / object storage contents.** An `ivrfiles` row whose audio is missing *from Wasabi*
  would pass every check I ran. The cache is lazily populated, so "not in cache" does not mean lost.
- **Write-semantics routes were not probed** (`save`, `upsert`, `create`, `update`, `delete`,
  `remove`, `publish`, `decide`, `request`, `cancel`, `hold`, `release`, `upload`,
  `agent/status`, `agent/duty`, `agent-day/breaks`). Verified by live router grep instead.
  `GET /api/did/release-forwarding` was skipped despite being a GET — the name implies it releases
  forwarding, and an unauthenticated GET that mutates is exactly the risk I was told not to take.
- **Migration-file vs live comparison could not be run as specified** — there is no migration
  directory for these tenant tables; schema arrives via hand-written `backend-patches/`. Replaced
  with a full 84-database census, which is a stronger statement about live state.
- **Tenant-DB creation template not located**, so I cannot say whether the *next* new company will
  also be missing `company_settings`.
- **Not re-investigated (per instructions):** the campaign-queue MongoDB URI defect (closed today)
  and `agents.ring_contact`. One live observation worth passing on without analysis: at
  `2026-09-29T06:19:00Z` the dialplan logged
  `"campaign call has no queue to land in", queue 6ab9fe58b4424531664d8458`.
- **Out of scope by instruction:** ring groups, extensions, IVR menus as standalone components,
  and the fs-configuration-manager / mod_callcenter dependency question.

---

**Status: CLAIMED.** Nothing here is CONFIRMED — that is the Auditor's word. No fixes proposed,
none applied. Everything above is a read: HTTP probes, file reads, `SELECT`/`SHOW`, and
`grep` over live bytes on the named hosts.
