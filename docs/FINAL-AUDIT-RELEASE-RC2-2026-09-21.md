# Final release audit — customer-account RC2 (21 September 2026)

Independent auditor. Builds nothing, changes no product code.

- Branch audited: `release/customer-account-rc2-20260921`, tip `27d52c92`
- Audit branch: `audit/final-release-rc2-20260921`, cut from that tip
- Hosts: 215 = this machine (source). 181 = `ssh mcm-api-new` (104.194.8.181),
  used STRICTLY read-only (cat/md5sum/stat/grep, SELECT/SHOW). Nothing was left on 181.
- Freshness cutoff: nothing in this document was rechecked after the timestamp on its row.
- DEPLOY IS NOT APPROVED. Nothing was installed, restarted, migrated or backfilled anywhere.

## States

OPEN = the problem remains · CLAIMED = a builder says it is fixed, nothing proven ·
CONFIRMED = this auditor retested it, with a control, and it held ·
HONEST = still does not work, but the screen says so truthfully · NOT RUN = not checked this session.
A row with a blank Evidence column is OPEN whatever the state column says.

## 1. The fresh-clone test

Clone: `git clone --branch release/customer-account-rc2-20260921 --single-branch
https://github.com/bideptart/mycountrymobile-web.git <scratch>/rc2` — exit 0, HEAD `27d52c92`.
`node_modules` given as a 419-entry per-entry symlink farm from the builder worktree
`agent-ac92e528fe191064b`, with a real local `.tmp`. Nothing was written into any other tree.

**Compiler control first.** Planted `src/lib/__audit-control-typeerror.ts` with
`export const auditControlBad: number = "definitely not a number";` → `npx tsc -b --force`
exit **1**, `error TS2322: Type 'string' is not assignable to type 'number'`. The compiler is real
and does fail. Control file deleted; `git status --porcelain` clean before the gates ran.

| # | Gate (fresh clone, host 215) | Claimed | Observed | State |
|---|---|---|---|---|
| F1 | `bash scripts/prove-deploy-chains.sh` | exit 0, 233 checks, 42 rollbacks | exit 0, **checks passed: 233, failed: 0**, **42 rollbacks run**, every original file byte-for-byte back, no installed file left behind | CONFIRMED |
| F2 | `node tests/bundle-twin-drift-test.cjs` | 20 pairs, 16 bundles self-contained from an empty repo | exit 0, "bundle/twin pairs compared: 20", 9 passed 0 failed. Independent count: `find -name '*.bundle'` = **16** in the clone. Test's own controls (incremental bundle reported incomplete, complete bundle reported complete) both green | CONFIRMED |
| F3 | `npm run test:core` | passes | **exit 1 — FAILS IN A FRESH CLONE.** See defect D-A1 | OPEN |
| F3b | `npm run test:core` after fetching the one missing ref | — | exit 0. The missing ref is the only fresh-clone blocker | — |
| F4 | `npx tsc -b --force` | clean | exit 0, 0 lines of output | CONFIRMED |
| F5 | `npx eslint .` | 0 errors | exit 0, **101 problems (0 errors, 101 warnings)** | CONFIRMED |

## Defects

### D-A1 (P0 — release gate) `npm run test:core` does not pass in a fresh clone

`backend-patches/default-api/c6-governed-writers/tests/queue-retention.test.cjs:39,69`

```
const C10_BRANCH = 'origin/build/c10-voicemail-levels-20260921';
const fromC10 = (rel) => execFileSync('git', ['-C', REPO, 'show', `${C10_BRANCH}:${C10_DIR}/${rel}`], ...)
```

The suite reads C10's rules module out of a **remote-tracking ref that is not part of the
release branch**. A `--single-branch` clone of `release/customer-account-rc2-20260921` has only
`refs/remotes/origin/release/customer-account-rc2-20260921`, so the command dies
`fatal: invalid object name 'origin/build/c10-voicemail-levels-20260921'` (status 128) and the
whole gate exits 1.

- Reproduction: the fresh clone above, `npm run test:core` → exit 1.
- Control: `git ls-remote --heads origin build/c10-voicemail-levels-20260921` → the branch DOES
  exist on origin (`7ef90b1d`); after `git fetch origin refs/heads/build/...:refs/remotes/origin/build/...`
  the same command exits 0. So this is a missing-ref defect, not a missing-branch one, and it is
  the ONLY fresh-clone blocker in the core gate.
- Why it passed for the builders: their worktrees share the main checkout's full ref store.

### D-A2 (P0 — correctness) that same test proves the WRONG copy of C10's rules module

The release branch ships `backend-patches/c10-voicemail-levels/src/voicemailRetentionRules.js`
at md5 **`7987759224da77813ec04901128988f5`**. The test pins
**`442e9d254a46e93aef2866670e42dc49`** (`queue-retention.test.cjs:41`) and loads it from the
`build/c10-voicemail-levels-20260921` branch.

- Evidence: `md5sum` of the file in the clone = `798775…`;
  `git show origin/build/c10-voicemail-levels-20260921:<same path> | md5sum` = `442e9d…`;
  `diff` between them = **280 changed lines**.
- The shipped version is the NEWER one — it carries the AUDIT D-13, D-3 and D-4 corrections
  (`ring_groups.forward_call_actions` instead of the non-existent `ring_groups.settings`;
  unknown-column/timeout treated as UNKNOWN rather than "no departments"; missing hold table as
  UNKNOWN; the office lock read outside the `if (state.office)` test).
- `backend-patches/c10-voicemail-levels/patchers/patch_default_api_retention_sweep.py:100`
  sets `RULES_SOURCE = <pkg>/src/voicemailRetentionRules.js`, i.e. the **798775** file is what
  actually gets deployed.
- Net effect: the core gate's retention-precedence proof is run against a module the release
  does not install, and the module the release DOES install has no coverage in that suite.
  Fixing D-A1 by simply fetching the ref would leave this hole open.

### D-A3 (P2 — coverage, honestly declared) the narrow-viewport render half never runs

`narrow viewport (375px): 18 passed, 0 failed, 1 skipped` — the suite prints
`SKIPPED the render half: jsdom is not available. It is not in package.json`. The skip is
loud and explains itself, so it is not a skip masquerading as a pass; but no automated check
in the core gate actually renders a page at 375px. State: HONEST, with the caveat that the
375×667 evidence in section 5 below is the only real narrow-viewport evidence this release has.

## Verdict

_(written last)_
