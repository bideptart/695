# Runbook — restore `fs-configuration-manager`, port 9012, `104.131.68.96`

**Status: PREPARED. NOT EXECUTED.** Read-only investigation only, by
Section 7, 29 Sep 2026, at the orchestrator's instruction, following
Section 6's trace and Section 5's bound (this is the only dead
service-to-service target of 25 expected on this host). Nothing was
started, no `pm2 save` was run, the switch was not touched.

**What this fixes:** no IVR menu can play or accept a keypress, for any
tenant on this host — 47 menus across 29 tenants, 3 live phone numbers
pointing straight at one. **What it does not fix:** see §6 — most IVR
greetings will still not play, for an unrelated reason.

---

## Step 0 — fix the connection strings BEFORE starting, not after

**This is step zero, not a footnote, and it is not optional.** Section 5
confirmed a third instance of the same pattern while auditing this same
chain of services: **a stale `.env` pointing at deleted infrastructure,
with nothing obvious flagging it, papered over only because the running
process (not the file) happens to hold the right value.**
`fs-configuration-manager` has never been started since the move, so it has
no running process to paper over anything — whatever the file says is
exactly what it will get. **Starting it before fixing this is worse than
leaving it stopped**: a process that comes up, looks online in `pm2 list`,
and quietly answers FreeSWITCH's config requests with nothing is harder to
diagnose than one that is simply down, because it looks like the fix landed
when it didn't.

**Both database pointers in `/opt/fs-configuration-manager/.env` are stale,
not just one:**

| Variable | File says | Reachable? | What the sibling services actually use |
|---|---|---|---|
| `MYSQL_DSN` | `unified-ucaas-do-user-11297133-0.g.db.ondigitalocean.com:25060` | **No — times out after 15s, no response at all.** Not a credential failure, a network dead end. | `127.0.0.1:3306` (confirmed live on this host) |
| `MONGODB_URI` | `mongodb+srv://doadmin:...@db-mdb-sfo3-13875-ee598b11.mongo.ondigitalocean.com/...` | **No — this is a `mongodb+srv://` URI, which depends on a DNS SRV record for that cluster. If the cluster was deleted, so was the DNS record; the lookup itself fails, not just the connection.** | `mongodb://doadmin:...@127.0.0.1:27017/?authSource=admin` (confirmed live on this host) |

**Confirmed the same credentials work locally, for both:**
```
$ mysql -h 127.0.0.1 -P 3306 -u mcmuser -p<same password as the .env> mycountrymobile_db -e "SELECT 1, @@hostname;"
ok  @@hostname
1   Unified-Backend
```
`fs-xml-api` and `fs-directory-manager`'s *actual running* `MYSQL_DSN` and
`MONGODB_URI` (read from pm2's own process environment, not either service's
file) are the local values above — every sibling was updated after the
move; this one's file never was.

**One precise refinement, checked against the actual source, not assumed:**
`main.go` only opens a MongoDB connection at all if `DATASTORE_MODE` is
literally `"mongodb"`; it defaults to `"mysql"` when unset
(`viper.SetDefault(datastoreModeEnvKey, "mysql")`,
`internal/config/config.go`), and `DATASTORE_MODE` is **absent** from this
`.env`. So under today's file, this specific binary would never actually
attempt the dead Mongo connection — `MYSQL_DSN` is the one that gates
whether it starts working at all. **This does not change the instruction:**
fix both, in this order of consequence — `MYSQL_DSN` first because it's
load-bearing today, `MONGODB_URI` too because leaving known-dead
infrastructure configured is exactly the trap that made this a "third
confirmed instance," and because setting `DATASTORE_MODE=mongodb` later
(by anyone, for any reason) would immediately hit it.

**Do this, in order, before anything in §1 onward:**
1. Back up the file: `cp /opt/fs-configuration-manager/.env /opt/fs-configuration-manager/.env.bak-restore-<timestamp>` — same convention every patch on this platform uses.
2. Correct `MYSQL_DSN`'s host:port to `127.0.0.1:3306` (keep the same user/pass/dbname — confirmed working above).
3. Correct `MONGODB_URI` to the local form (`mongodb://doadmin:<same password>@127.0.0.1:27017/?authSource=admin`) — or remove it and add `DATASTORE_MODE=mysql` explicitly, since it's unused either way under mysql mode; either is defensible, but don't leave a dead cluster URI sitting in a file that works today by accident.
4. Re-run the local connection test above for both before starting the process.

### Blocker — the binary will not read its own `.env` file, even the corrected one

Confirmed by reading the actual source (`main.go`, `internal/config/config.go`
in `/opt/mcm-repos/fs-configuration-api`): configuration is loaded with
[`viper`](https://github.com/spf13/viper), bound directly to OS environment
variables (`viper.BindEnv(...)`). **There is no `.env`-file loader anywhere
in this codebase** — `godotenv` isn't even a dependency (checked `go.mod`,
`go.sum`, and grepped every `.go` file for it: zero hits). The `.env` file
sitting next to the binary is a **reference for a human or process
manager to load**, not something the program reads itself.

**Every sibling service already handles this correctly, and it explains why
their fix is invisible to this one:** `pm2 jlist` shows the *actual
process environment* pm2 handed `fs-xml-api`/`fs-directory-manager` already
contains `MYSQL_DSN`/`MONGODB_URI` as real key-value pairs — pm2 was told to
inject them, the same values living in a nearby `.env` did not get there by
themselves.

**If `fs-configuration-manager` is started as a bare `pm2 start
./fs-configuration-manager`, it will not crash — it will silently fall back
to the compiled-in defaults**, which are wrong in every dimension that
matters:
| Setting | Compiled-in default if unset | What's needed |
|---|---|---|
| `HTTP_LISTEN_ADDR` | `localhost:9000` | `localhost:9012` |
| `MYSQL_DSN` | *(empty)* | the corrected local DSN, see Step 0 |
| `TEMPLATES_DIRECTORY` | `./templates` (relative to cwd) | `/opt/fs-configuration-manager/templates` |
| `DATASTORE_MODE` | `mysql` (this one happens to be right by default) | `mysql` |

A process that "started" and is "running" under pm2, listening on the wrong
port with no real database, looks like success on a status check and fixes
nothing. **This is the single most important thing in this runbook**: do not
let "pm2 says online" stand in for "the shim can reach it" — §4 gives the
actual proof.

---

## 1. Which path is authoritative

**`/opt/fs-configuration-manager/` is the runtime deployment. `/opt/mcm-repos/fs-configuration-api/` is the source checkout it was built from.** This is not a guess — it's the same shape every other working service on this host uses:

| | Runtime (`/opt/<service>`) | Source (`/opt/mcm-repos/<service>`) |
|---|---|---|
| `fs-xml-api` | `/opt/fs-xml-api-1.2.5/` — pm2 runs from here | `/opt/mcm-repos/fs-xml-api/` — git checkout, not what runs |
| `fs-configuration-manager` | `/opt/fs-configuration-manager/` — has the live, rotated `.env` (see below), `templates/` populated with the 3 real files | `/opt/mcm-repos/fs-configuration-api/` — git checkout, `go.mod`/`main.go`, its own stale `.env` |

**The two locations' binaries are four different builds, none identical
(md5-checked: runtime binary, source-checkout binary, `.baseline-build`, and
`.new-build` in the source directory are all different hashes).** This
means the code currently sitting in the authoritative runtime path may not
match what's in source control today — worth a separate look before anyone
assumes a rebuild-and-redeploy would be a no-op. Not investigated further
here; out of scope for "start what's already there."

**Do not use the source checkout's `.env`.** It points at
`localhost:9002` — **already occupied by `callcenter-config-shim`**
(confirmed: `ss -tlnp` shows `127.0.0.1:9002` held by that process's real
pid) — and at an entirely different, older database (`pbx` user,
`ucass-mysql-do-user-...l.db.ondigitalocean.com`, no explicit `tls=`
parameter). Using it as-is would collide with a running service on the
port and likely fail to reach that older database too.

**Binary:** `/opt/fs-configuration-manager/fs-configuration-manager` — a
compiled Go binary, no interpreter. Confirmed executable
(`-rwxr-xr-x`), 20174658 bytes, dated 3 Sep.

**Working directory:** `/opt/fs-configuration-manager` — not strictly
required by the code (both `TEMPLATES_DIRECTORY` and the database DSNs are
given as absolute values once corrected), but matches every sibling's
convention and removes any doubt about the `./templates` default ever being
reached accidentally.

**Entry point:** the binary directly, no arguments — `main.go` takes no CLI
flags; every setting is env-only.

---

## 2. Whether it can start at all

| Check | Result |
|---|---|
| Binary present and executable | Yes — confirmed |
| `templates/` directory | Present, exactly 3 files: `callcenter.conf.xml`, `ivr.conf.xml`, `notfound.xml` — matches what the shim's XML-curl requests need |
| Port 9012 free right now | Confirmed free (`ss -tln`, no listener) |
| Port 9002 (source `.env`'s port) | **Occupied** — by `callcenter-config-shim`, do not use this port |
| MySQL reachable with the runtime `.env`'s credentials | **No, at the configured host** — see Step 0. **Yes, at `127.0.0.1:3306`** with the same user/password |
| `DATASTORE_MODE` | Absent from the runtime `.env`; code defaults to `mysql` if unset — correct by accident, but write it explicitly so the next person doesn't have to re-derive this |
| `DEFAULT_TRUNK` | Absent from the runtime `.env`; defaults to empty string. Traced as far as being stored on the `Ivr`/`Callcenter` structs but not found read anywhere further in the parts of the code checked — likely low risk, not fully traced past that point. Flagging rather than asserting it's safe. |
| `PRIVATE_CALL_SECRET` | Present in the runtime `.env`, matches the value other services (e.g. `socket-api`) check against — consistent, nothing to change |
| `NATS_URL` | Present (`127.0.0.1:4222`) — not traced further whether this binary actually uses NATS for anything beyond what's in `main.go` (it isn't referenced there); noted, not chased |

**Net answer: yes, it can start, once Step 0's connection strings are
corrected and the env-loading gap above is handled explicitly.** Neither is
a code change — both are operational (fix two connection strings, load the
env file properly) — but skipping either produces a process that looks
alive and does nothing useful, or worse, looks alive and serves nothing to
FreeSWITCH while everyone believes the fix landed.

---

## 3. What it will do on start — and whether it changes live call routing

**It serves FreeSWITCH's `mod_xml_curl` configuration lookups** (routed
through `callcenter-config-shim` on :9002 → this service on :9012) for two
XML config sections: IVR menus and call-center queues/agents/tiers. This is
read-only configuration serving — it does not itself place, hold, or modify
any call.

**IVR: this takes effect immediately, on the next call that hits an IVR
menu, no reload needed.** `mod_xml_curl` bindings are evaluated fresh each
time FreeSWITCH needs that configuration section, not once at boot. As soon
as the shim gets a real answer instead of "connection refused," the very
next inbound call that reaches an IVR menu gets a resolved menu instead of
"not found." That is the fix working as intended — expect it, don't read it
as a side effect.

**Call-center queues: checked directly, and native `mod_callcenter` cannot
affect live routing today, with or without this fix.**
- `mod_callcenter` **is loaded** right now (confirmed: `show modules` lists
  it; a known-loaded control, `mod_dptools`, and an invented module name
  were checked alongside it, so the check itself is trustworthy).
- **Nothing in the live dialplan or Lua scripts ever invokes it.** Grepped
  the whole of `/etc/freeswitch/` for the native `callcenter` application
  being called from a dialplan action or an `api_execute` — **zero
  matches.** Calls into queues are handled entirely by `queue-agent-service`
  (Python, port 9006) and `esl-manager`'s own call-control logic, a
  completely separate path from FreeSWITCH's built-in queue application.
- `callcenter_config queue list` and `tier list`, run live, both come back
  empty right now — matching the reported symptom (mod_callcenter's own
  state genuinely has nothing in it today).
- **`esl-manager` already tries to populate it, independent of this fix.**
  Its `CallCenterController` issues real ESL commands —
  `callcenter_config queue load/reload/unload` — in response to
  `cacheevents` NATS messages (queue create/update/delete elsewhere in the
  platform). Those calls almost certainly fail silently today because the
  XML-curl chain they depend on to actually fetch a queue's config is dead
  — the same root cause as the IVR problem, one level removed. **So a
  plausible and expected side effect of this fix: `mod_callcenter`'s
  internal queue/tier/agent state may start populating for real**, the next
  time any of those cacheevents fire (a queue edited or reloaded somewhere
  in the app) — not because anything new was configured, but because the
  loads `esl-manager` was already attempting can finally succeed.

**Net answer to the question you care most about: no, this does not change
how any live call is routed today.** IVR menu resolution changes
immediately and intentionally — that's the fix. `mod_callcenter`'s internal
state may stop being empty, but nothing reads that state to route a call;
only `queue-agent-service` does, and it is untouched by this. If
`mod_callcenter`'s queue list is non-empty after this starts, that is
expected and inert — not a sign that something is now live-routing calls
through a different path. Confirmed by reading the actual dialplan, not
inferred from Section 6's finding, though it agrees with it.

---

## 4. How to prove it worked — exact checks, before and after

Run every "before" check first and record the numbers. Then start the
service (owner's action, not this document's). Then run every "after"
check.

| # | Check | Command | Before (measured 29 Sep) | What "after" must show |
|---|---|---|---|---|
| 1 | Shim's not-found count | `grep -c "upstream unreachable, answering not found" /root/.pm2/logs/callcenter-config-shim-out.log` | **75** | Must **stop growing** — re-check a minute later; same number twice in a row |
| 2 | Port answers | `curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:9012/` | connection refused | Any real HTTP response code (200/404/etc — anything but "connection refused") |
| 3 | Shim reaches it | `curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:9002/v1/configuration` (or the shim's real request shape — read its source for the exact path/params it forwards) | shim answers "not found" itself | Shim's own log shows a request to `:9012` that is **not** followed by "upstream unreachable" |
| 4 | An IVR menu actually resolves | Trigger the XML-curl fetch for a known real IVR menu (one of the 47) the way FreeSWITCH would — either place a real call into it, or replay the same XML-curl request the shim makes, by hand, against `:9012` directly | 404 / not-found XML | A real `<extension>`/menu XML document back, naming that tenant's actual menu options |
| 5 | A real call reaches the menu and accepts a keypress | Place one real call into one of the 3 live DID numbers reported broken, listen for the menu, press a digit, confirm it routes | Menu never plays / call fails | Menu plays, keypress is accepted and routes correctly — **this is the only check that proves the actual reported symptom is fixed**, the rest prove the mechanism |
| 6 | No routing regression | `callcenter_config queue list` / `agent list` inside the container (`docker exec mcm-freeswitch fs_cli -x "callcenter_config queue list"`) may go from empty to populated — expected, per §3. Separately, confirm a real queue call (the kind `queue-agent-service` already handles) still behaves exactly as before starting this | queue/tier list empty | queue/tier list may populate; **queue call behavior itself must be unchanged** — if it isn't, stop and treat that as a real regression, not an expected side effect |

**Control discipline, matching this platform's own standard**: check #1's
75 is itself only meaningful because it's a real, currently-growing number
in a real log — re-confirm it's still climbing right before you start (in
case something else changed it in between), the same way every other
before/after measurement on this project pairs a claim with a fresh control.

---

## 5. How to undo it

**This is a new process, not a patched file — the undo is simply stopping
it,** which returns the platform to exactly its current state (shim answers
"not found" again, IVR menus fail exactly as they do today). No file on
disk needs to be reverted; nothing else was touched to get here.

```bash
pm2 stop fs-configuration-manager
pm2 delete fs-configuration-manager   # only if you don't want it to persist across a pm2 resurrect
```

**Do not run `pm2 save` until §4's checks pass**, per the orchestrator's
instruction and standard practice here — an unproven process should not
survive a reboot by default. If `pm2 save` was already run and needs
reverting, pm2 keeps a dump file (`~/.pm2/dump.pm2`) — restore the
pre-change copy if one was taken before saving, or manually remove the
service from the current dump and save again.

**If Step 0's connection strings were edited in `/opt/fs-configuration-manager/.env`
before starting**, back up the original first
(`cp .env .env.bak-restore-<timestamp>` — same convention every other patch
on this platform uses) so the edit itself is reversible independent of the
process.

---

## 6. What this will not fix

**Most IVR greetings still will not play, even with menus resolving
correctly — Section 6's finding, and the code here explains a plausible
mechanism for it, not just repeats the count.** The runtime `.env` has **no
`HTTP_EXTERNAL_ADDR`** set at all (present only in the stale source-checkout
`.env`, as `https://api.mycountrymobile.com/api/v1` — not confirmed correct
either, just present). `main.go` passes `HTTPExternalAPIAddr` into both the
IVR and call-center configuration builders, and it is very plausibly used to
construct the URL an IVR menu's greeting is actually fetched from. With it
unset in the environment this fix uses, any greeting-fetch URL built from it
would be malformed or empty — consistent with Section 6's "39 of 42
greetings still can't play, no fetch-from-storage path" finding.

**Do not read "the fix landed" as "greetings now play."** Menus will
resolve and accept keypresses — the actual reported break. Whether the
audio behind each menu option plays is a separate, still-open problem, and
this runbook does not touch it. If a future pass addresses it, start from
`HTTP_EXTERNAL_ADDR` being absent here — that's a concrete, evidenced lead,
not a rediscovery task.

---

## Adjacent risk found in the same investigation — not this fix, do not disturb it

**While auditing this same chain of services, Section 5 found the identical
stale-`.env` pattern in two services this runbook does not touch. Neither
needs any action from this runbook — both need a warning attached so nobody
restarts them casually while working in this area.**

- **`queue-agent-service` — the service that actually delivers campaign
  calls to agents today (see §3).** Its `.env` points at the same dead
  Mongo cluster; the *running process* holds the correct local value, which
  is why it works right now. **It will break on its next restart**, for the
  same reason `fs-configuration-manager` would have. **Do not restart it as
  part of this or any nearby work.** If it ever needs restarting, its `.env`
  must be corrected first, the same way as Step 0 above.

- **`fs-xml-api` — more serious, because it's already been touched once.**
  Its `.env` has `SERVER_IP` set to `142.93.121.121`, a **retired** host; the
  running process holds the correct `104.131.68.96`. The code's own default
  if the variable is missing entirely is a **third, out-of-scope host**,
  `45.58.113.194`, whose SIP port is open. `SERVER_IP` feeds `sip_from_uri`
  and the LiveKit bridging, and the router does read this file on start.
  **A restart today would put a retired address into live SIP From-URIs.**
  It was restarted once already (this morning, unrelated work) and came back
  fine only because pm2 held the correct value in the process environment —
  that was luck, not something to rely on again. **Before any future restart
  of `fs-xml-api`, check `SERVER_IP` in the file itself, not in the running
  process, and correct it first if it's wrong.**

Neither of these is part of what this runbook asks the owner to do. They're
recorded here because whoever executes the `fs-configuration-manager` fix
will be working in exactly this part of the host, and the same category of
mistake (trusting a file that looks current because the process next to it
is) is the one this whole runbook exists to avoid.

---

## Trap notes for whoever executes or re-verifies this

- **`fs_cli` is not a bare command on this host — FreeSWITCH runs inside a
  container named `mcm-freeswitch`.** Use `docker exec mcm-freeswitch
  fs_cli -x "..."`. Running bare `fs_cli` doesn't error usefully; it can
  read as a false zero. (Cost the orchestrator a full measurement earlier
  the same day, on an unrelated check — passing it on.)
- **A `mysql` connection to an unreachable managed-DB host hangs rather than
  failing fast** — always bound it (`timeout 15 mysql ...`), or a bad DSN
  looks like the tool hanging, not like a clear error.
- **pm2 "online" is not proof of anything here.** A misconfigured start
  (the env-loading trap below) produces a process pm2 is perfectly happy to report as
  running, healthy, and doing nothing useful. Use §4's checks, not `pm2
  list`, to decide if this worked.
