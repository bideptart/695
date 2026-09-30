# Backup and disaster recovery

Written 18 Sep 2026, the day this project discovered the source of five running
production services existed on exactly one disk.

---

## 1. Read this first

**GitHub is currently the only off-server copy of anything.** There is no other
backup that anyone has verified. If both 215 and GitHub were lost on the same
day, the source would be gone.

That is a real gap. It is recorded here rather than assumed away.

---

## 2. What is backed up, and what is not

| What | Where | Verified? |
|---|---|---|
| Frontend + patch sources | GitHub `origin`, branch `rescue/deployed-source` | ✅ 18 Sep. All 199 rescued blobs proved retrievable from GitHub, OID-for-OID |
| The modified runtime sources | Same branch, commit `20ec869` | ✅ 6 previously-wrong files re-verified committed-vs-disk, with a deliberate-mismatch control |
| Compiled `default-api` running on 181 | **NOT fully backed up.** The running binary is compiled from source not entirely in the repo | ❌ Open |
| Databases | **Unknown.** No backup location established | ❌ Open |
| Call recordings | Object storage (Wasabi). 666 uploaded in 14 days | ⚠️ ~2.3% strand locally and never upload |
| FreeSWITCH / Kamailio config on 181 | **Not backed up to GitHub** | ❌ Open |
| Server 215 itself | Unknown | ❌ Open |

---

## 3. The lesson that produced this file

On 18 Sep the Central Command programme — identity, company profile, office
policy, propagation dashboard, and the AI consumer on port 3035 — was certified
**live in production** while ~50 of its source files had **never been committed
to git at all**.

Two rules came out of it, and they are in the working agreement:

1. **Push early. A branch is a backup, not a release.** Never wait for tests
   before saving.
2. **Certifying something "deployed and working" says nothing about whether its
   source can be recovered.** They are separate questions and must be asked
   separately.

---

## 4. A backup you have not restored from is not a backup

The rescue was only believed after someone proved git could hand the files
**back**, byte-for-byte, and proved the check could detect a mismatch when one
existed.

Apply the same test to anything called a backup:

```bash
git cat-file -p <commit>:<path> | diff - <path>     # must be identical
```

and then a **control** — deliberately corrupt one side and confirm the check
notices. A check that always passes is not a check.

---

## 5. If server 215 is lost tomorrow

1. Clone from GitHub `origin`. The frontend source and every patch module come back.
2. **You will not get back:** the 86 modified files not yet organised into
   branches, any worktree state, and anything in `backend-patches/` created since
   the last push.
3. The live site keeps serving — it is built and served from elsewhere, and 181
   is a different machine.

**So: pushing regularly is the entire recovery plan for 215 right now.**

## 6. If server 181 is lost tomorrow

**Calls stop.** FreeSWITCH, the API and the recording pipeline are all on it.
Recovery is not currently written down, and the switch config is not in git.

This is the biggest single point of failure on the platform and it has no plan.
It should get one before any new feature work.

---

## 7. What we owe

- [ ] Get the 86 modified files onto named branches and pushed
- [ ] Back up the FreeSWITCH and Kamailio config on 181 into git
- [ ] Establish where the databases are and how they are backed up
- [ ] Write a recovery plan for 181
- [ ] Prove a restore, once, from GitHub into a scratch machine
- [ ] Decide whether the other five GitHub remotes are mirrors or rivals
