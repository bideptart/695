# Development procedure

How a change gets built and saved. Agreed 18 Sep 2026. Read
`docs/WORKING-AGREEMENT.md` first; this is the practical detail under it.

---

## 1. Where the code lives

| | |
|---|---|
| **Canonical source** | `/home/ucaas/mycountrymobile-web` on **215** |
| **Off-server copy** | GitHub `bideptart/mycountrymobile-web`, remote `origin` |
| Anything else | A deployed artifact or an old mirror. **Never a source of truth.** |

There are five other GitHub remotes (`uc1`, `uc2`, `uc3`, `ucaas`, `ucaas-india`).
Nobody has established what they are for. **Do not push to them** until the owner
says what they are. Pushing the wrong branch to the wrong place is how mirrors
become rival sources of truth.

---

## 2. One builder per feature

If Claude is building it, Codex reviews it. If Codex is building it, Claude
reviews it. **Never both editing the same files** — that produces conflicts and
destroys the independence that makes the review worth anything.

Agree who builds *before* either starts.

---

## 3. Branch naming

```
rescue/<what>      recovering something at risk
fix/<what>         a defect
feat/<what>        new capability
audit/<what>       investigation, usually docs only
chore/<what>       tooling, config, cleanup
```

One branch per change. Never work directly on `main`.

---

## 4. Saving — and the constraint that makes it odd here

**Push early. A branch is a backup, not a release.** Do not wait for tests.

`git commit` and `git merge` currently FAIL on 215 for the `ucaas` account: two
directories inside `.git/objects` are owned by root and `ucaas` is not in
sudoers. Use:

```bash
scripts/git-commit-nonroot.sh -m "message" [paths...]
```

It builds the commit in a throwaway clone and imports it as a packfile, which
lands in a directory `ucaas` can write. **Always pass explicit paths** — an
unscoped run can sweep up another agent's half-written work.

Proven for **commits** (5 uses, 1 bug found and fixed). **Not proven for merges.**
Do not rely on it there yet. The real fix is board item P0-8.

One more consequence: `backend-patches/` itself is root-owned, so a **new
top-level module directory cannot be created** there. Existing modules are fine.

---

## 5. Evidence, not description

Every claim carries what was actually run or read, and the **host it ran against**.

- A patch on disk is not a patch in the running process. Compare file mtime to
  process start time; the process must be newer.
- A deploy can succeed completely and change nothing if it hit the wrong host.
- **A zero from a search proves nothing** until the same search finds a control
  you know is there. This produced three false "absent" findings in one day.
- Name the host. `142.93.121.121` is RETIRED — five tracker rows were evidenced
  there and had to be thrown away.

---

## 6. The path

1. Owner and lead agree the change. Owner gets a **Change Card** first.
2. One feature branch.
3. Builder builds. Pushes early.
4. CI runs (`.github/workflows/ci.yml`).
5. Security agent checks it, if it touches access, money or customer data.
6. **Independent auditor** retests it. The builder never confirms their own work.
7. Owner gets a plain-English result.
8. Pull request, approved, merged.
9. Deploy — see `docs/DEPLOYMENT-PROCEDURE.md`. **Owner approval required.**
10. Live verification, then record the release and the rollback.

---

## 7. Status words

OPEN → CLAIMED → TESTED → CONFIRMED → MERGED → DEPLOYED → LIVE VERIFIED

"Pushed to GitHub" is none of these beyond saved. See the working agreement.
