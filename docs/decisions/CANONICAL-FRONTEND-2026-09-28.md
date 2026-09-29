# Which frontend is the product — decision and migration plan, 28 September 2026

## The decision

**`mycountrymobile-web` is the canonical frontend.** `web-portal` is a stale
variant and no new work goes into it.

**But the deployed build is NOT switched today.** The reasons are in "Scenarios"
below; in short, 27 URL paths differ and launch is 1 October.

## What was measured, not assumed

| | `mycountrymobile-web` | `web-portal` (deployed) |
|---|---|---|
| source files | **1,348** | 696 |
| distinct routes | **331** | 208 |
| files touching `dashboard` | 48 | 31 |
| files touching `admin-settings` | **186** | 74 |
| files touching `greetings` | 87 | 38 |
| files touching `integration` | 35 | 22 |
| `park-call` / `call-transfer` / `recording-control` | **present** | **absent** |
| credential leaks (token, password) | none | both, until 28 Sep |
| **src files changed in the last 7 days** | **150** | **2 — both written by the orchestrator this morning** |
| remote | `github.com/bideptart/mycountrymobile-web` | Bitbucket (**unreachable from 215**), plus a "backup" pointing at `mcm-backend`, a different repo |

**Controls:** `dashboard` and `admin-settings` return non-zero in both trees, so
the search discriminates. An invented path returns zero in both.

## The criteria used, in order

1. **Where does development actually happen?** 150 files in seven days against 2.
   Decisive on its own.
2. **Is one a superset?** Roughly 2.4x the files in every functional area. The 27
   routes present only in `web-portal` are **not missing features** — `company-info`,
   `ivr-menus`, `type-voicemail` and `zapier` all exist in the canonical tree, at
   different URL paths. The earlier "27 routes lost" reading compared path strings,
   not capability, and was wrong.
3. **Does it carry the product's own features?** The in-call controls — transfer,
   park, record — exist only in the canonical tree. **The deployed frontend has no
   buttons for the call-control work the backend lanes have been restoring.**
4. **Is it reachable and owned?** The canonical tree is on the owner's GitHub. The
   other's origin is an unreachable Bitbucket and its backup remote is named for a
   different repository.
5. **Recency alone was rejected as a criterion.** `web-portal` has the newer
   timestamp, and that is only because the orchestrator edited it this morning.

## Scenarios considered

**A — Switch the deployed build now. Rejected.**
27 URL paths change at once, three days before launch. Every bookmark, every deep
link in an email or notification, and any integration holding a URL breaks
simultaneously, with no redirect layer. The two live credential leaks that made
urgency arguable are **already fixed in what is deployed**, so nothing forces this
today.

**B — Never switch; adopt `web-portal` as canonical. Rejected.**
It would mean abandoning 150 files of a week's work, re-implementing the in-call
controls that already exist, and treating an unreachable Bitbucket remote as the
home of the product.

**C — Run both. Rejected.**
The divergence is the defect. Two frontends means every fix is made twice or
forgotten once — which is exactly what happened with the retry loop, present in
both and fixed twice.

**D — Declare canonical now, migrate deliberately after launch. CHOSEN.**
Stops the divergence today at no risk, and puts the switch behind evidence rather
than behind a date.

## The plan, and what must be true before each step

**Phase 0 — now, no risk.** Canonical declared. **No new frontend work in
`web-portal`.** Any fix already made there is re-made in the canonical tree — the
socket retry fix already has been (`4c648a7c`).

**Phase 1 — before anything is deployed.** Prove the canonical tree builds
reproducibly: a committed lockfile, `npm ci`, and a build whose output can be
compared. Today neither tree has a committed lockfile — `package-lock.json` is
gitignored in both, which is the root cause of the "cannot build reproducibly"
problem and will recur until it is changed.

**Phase 2 — the URL question, and it is the real work.** Enumerate all 27 differing
paths and decide, per path: redirect, accept the break, or align the canonical tree
to the old path. **This is a product decision about existing links, not a technical
one.** It cannot be skipped by hoping nobody bookmarked anything.

**Phase 3 — the switch, gated.** Same ladder as every other deploy on this
platform: stage beside the live build, verify every asset `index.html` references
exists, compare chunk counts and total size, run the credential gate, swap by
rename, verify over the served path, keep the old build for rollback. **The
frontend deploy done on 28 September is the worked example.**

## What this does not decide

- Whether the host serving it (`104.131.68.96`) is permanent. The owner has
  confirmed it is a development host treated as production, with five production
  hosts planned.
- The `build-portals.sh` script still builds `/opt/mcm-repos/web-portal`. **It must
  be re-pointed as part of Phase 3, not before** — re-pointing it earlier would make
  the next ordinary build swap the frontend by accident.
