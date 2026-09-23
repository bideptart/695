# Recent numbers in live call pickers — handover

Build branch: `codex/recent-call-picker-20260922`, based on deployed frontend `badb8eaf`.
Reference: Dialpad permits choosing a recent destination for warm transfer; see
https://help.dialpad.com/hc/en-us/articles/54950114815643-Call-Transfers-on-Desk-Phones
This is adapted parity in Unified's existing Transfer and Add call panels.

## Scope and release order

1. On 181, back up and patch **both** `/var/www/prod/tenant-api/src` source twin
   and `/var/www/prod/tenant-api/dist` runtime. Patch the API **before** the
   frontend. `self_only: true` makes the existing call-history endpoint enforce
   `ownCallsOnly(authUser.extension)` even for admins; normal report requests
   are unchanged. The controller already passes this flag unchanged to tenant-api.
2. Deploy the frontend from the reviewed integrated branch. It also filters
   returned legs by the authenticated extension, but server enforcement is the
   primary privacy control.
3. Verify with an authorized test agent/admin that recent rows contain only
   their own history, and that selecting one only fills the destination.

The scripts are idempotent and anchor checked. On 22 Sep 2026, `--check` passed
against the exact 181 source and compiled runtime copied to an isolated temp
path. `pm2 jlist` identified process `tenant-api` (id 15) with one instance
running `/var/www/prod/tenant-api/dist/server.js`.

## Controlled 181 patch commands (operator)

Copy these two reviewed scripts from this branch's
`backend-patches/tenant-api/` directory to a temporary location on 181.
Run the following there, after checking the current files against the prepatch
hashes below and confirming no simultaneous deployment:

```
python3 patch_recent_calls_self_only.py --check /var/www/prod/tenant-api
python3 patch_recent_calls_self_only_runtime.py --check /var/www/prod/tenant-api/dist/repositories/CallListRepository.js
```

Prepatch SHA256 on 22 Sep 2026:

```
4d3019d877a6f079833e5c9da399f32fcaf57730a21b40e28caf9847e6318be2  dist/repositories/CallListRepository.js
e3659342b1e36a6d0d40624a69fe8b9e1ffff6ad6a121d415b2fe5e88ac54595  src/repositories/CallListRepository.ts
4f59d1a80cb0e8e5fe1ad6d498ab535267a22a5430da782bf8369c9fa25b3024  src/interfaces/CallListRequest.ts
```

Back up those exact three files together to a timestamped directory, preserving
relative paths and permissions. Apply source script and runtime script. Run
`node --check` on the compiled repository and inspect its diff: one guard in
`getPhoneCallList` must have changed. Restart `pm2 restart tenant-api` through
normal deployment coordination, then verify PM2 is online and an authorized
API request returns self-only rows. Do not release frontend before this check.

Rollback: restore the three backed-up files together, restart `tenant-api`,
and confirm its PM2 status and previous endpoint behavior. Then roll back the
frontend artifact to its prior known-good version if already deployed.

## Tests completed before handover

- `python3 patch_recent_calls_self_only.py --check` on 181 source copies: passed.
- Source patch on isolated copies: applied once, second run reported already
  applied.
- Compiled runtime patch on exact 181 runtime copy: one-line diff, second run
  reported already applied, `node --check` passed.
- 181 `resolveCallLogScope`: admin=all, agent=own; `ownCallsOnly('')` returns
  `1 = 0` so no extension returns no rows.
- Recent row model test: mixed admin history, caller ID spoof, ordering,
  duplicate numbers, current-call exclusion, name search, empty extension,
  outgoing internal extension. Run standalone from the frontend worktree:
  `./node_modules/.bin/esbuild src/pages/phone/console/recent-call-number-model.ts --bundle --platform=node --format=cjs --outfile=/tmp/recent-call-number-model.cjs`
  then `node tests/recent-call-numbers-test.cjs /tmp/recent-call-number-model.cjs`.
- Frontend type check and Vite build: see task handover for final result.

Recent list uses the first 20 grouped call-history results from the past 90 days.
The existing endpoint can load all detail legs in those groups; measure API cost
with high-volume histories and replace with a lean server endpoint if needed.
