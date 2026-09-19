# Release procedure — versions, the log, and going back

Agreed 18 Sep 2026, after the owner's developers raised version structure.
They were right to. This project currently has **zero** named versions.

---

## 1. Why this matters more than it sounds

`git tag` count on 18 Sep 2026: **0**.

Thousands of saved points exist, and **not one has a name**. So "go back to
version 1" has no answer today, because nothing is called version 1.

Worse, an actual incident on 18 Sep showed the deeper problem. The deploy log
recorded three deploys as `commit=b0c6a68`. That commit was the **stale** local
`main`, 13 commits behind `origin/main`. The live site was proven to be missing
the newest sign-up work — control string present, test string absent.

**So "what is live" and "what is in git" had silently come apart, and the deploy
log's own commit field did not reveal it.** A name on each release is what makes
that visible.

---

## 2. Version numbers

`MAJOR.MINOR.PATCH`, matching `package.json`.

| Part | Increase it when |
|---|---|
| **PATCH** `1.3.4 → 1.3.5` | A fix. No new capability, no database change |
| **MINOR** `1.3.4 → 1.4.0` | New capability. Existing things keep working |
| **MAJOR** `1.3.4 → 2.0.0` | Something existing changes or is removed |

Add `+db` to the release notes for **any** release that changes the database.
That flag decides whether rollback is safe.

---

## 3. Tag at the moment it goes live — not before

A tag means "this exact code was live". Tag after the deploy is verified, not
when the code is written.

```bash
git tag -a v1.4.0 -m "What changed, in one line"
git push origin v1.4.0
```

**Never move or delete a tag.** If a release was bad, the tag stays and records
that it happened. The next release is `v1.4.1`, not a rewritten `v1.4.0`.

---

## 4. Never deploy a working tree

The 18 Sep incident happened because the build came from a working directory
holding **86 uncommitted changes**, while the log recorded only the commit.

**What is live must be rebuildable from a commit, by anyone, from a clean
checkout.** If it is not, there is no version to go back to — only a directory
someone happened to have.

Before any deploy:
- [ ] `git status` is clean, or every change is committed and pushed
- [ ] The checkout is not behind `origin/main` (the deploy script enforces this)
- [ ] The commit being deployed is the one being tagged

---

## 5. The release log

`docs/RELEASE-LOG.md` in the repo. One row per release, newest first.

The deploy script already writes the raw facts to `/var/log/mcm-web-deploys.log`
— timestamp, commit, branch, served bundle, **backup path**, who, result. That
file is root-owned on 215 and nobody reads it. The release log is the version
people actually read, and it adds what the raw log cannot know: the version name,
who approved it, whether the database changed, and the tested undo command.

---

## 6. Going back — the honest table

| What changed | Can you roll back? | How |
|---|---|---|
| Look, text, buttons | ✅ Yes, seconds | Restore `index.html` from the deploy backup |
| Code behaviour, no database change | ✅ Yes | Redeploy the previous tag |
| **Database changed, nobody used it yet** | ⚠️ Only with a tested undo | Run the migration's `down`, then redeploy |
| **Database changed, customers used it** | ❌ Usually roll *forward* | Fix in the next release. Rolling back may strand or destroy real data |

**The trap:** rolling the code back to v1 leaves the database in v2 shape. Old
code meets a database it has never seen. That is often worse than the bug you
were escaping.

---

## 7. Every database change must be tested backwards BEFORE it goes live

Not "does it work" — **"does undoing it work"**.

Good news: 4 of 4 recent migrations checked on 18 Sep **do** have a `down` step.
Somebody already had this discipline. The gap is that having a `down` is not the
same as having *run* it.

Required before a `+db` release:
- [ ] The migration has a `down`
- [ ] The `down` has been **run**, on a copy, and the schema returned to its
      previous shape
- [ ] Someone has said out loud what happens to data created between the up and
      the down — kept, converted, or lost
- [ ] If the answer is "lost", the release notes say so, and the owner is told
      before deploy, not after

---

## 8. Rollback is rehearsed, not improvised

The deploy script prints the exact undo command and keeps the previous build.
Read that line **before** you need it. A rollback nobody has read is a rollback
nobody can run at 2am.
