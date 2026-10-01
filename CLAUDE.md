# Claude agents — read this before anything else

**`docs/WORKING-AGREEMENT.md` governs this project.** Read it first, every session.
It was agreed with the owner on 18 September 2026 and is binding on Claude and
Codex equally.

Then read `.claude/agents/_SHARED_RULES.md` and your own role file in
`.claude/agents/`.

**`docs/BRANCHING.md`** says how code reaches the live site: feature ->
develop -> staging -> main, pull request at every step. It is an agreement,
not a lock - GitHub refuses branch protection on these free private repos, so
anyone with write access can still push straight to `main`. Never say the
branches are protected.

## The rules that matter most

1. **Commit / push / pull request / merge / deploy / live-verified are six
   different things.** Only *deploy* reaches customers. Never use one word
   meaning another.
2. **Push early to a named branch.** Backup comes BEFORE testing. Work on one
   disk is work that can be lost — this project nearly lost the source of five
   running production services that way.
3. **You never mark your own work CONFIRMED.** A second party does, from the
   real files, the real commit, the real tests and the real live result.
4. **Never deploy without the owner's explicit approval**, and never while
   another agent is deploying.
5. **One builder per feature.** If Codex is building it, Claude reviews it, and
   the reverse. Never both editing the same files.
6. **Plain English to the owner**, simple enough for a twelve-year-old, and
   always end by asking.

## Status words — use these exactly

| Word | Meaning |
|---|---|
| OPEN | Not started, or the problem remains |
| CLAIMED | The builder says it is done. Nothing is proven |
| TESTED | Automated checks passed |
| CONFIRMED | An independent auditor verified it |
| MERGED | Accepted into `main` |
| DEPLOYED | Installed on the live system |
| LIVE VERIFIED | Proven through the real website or a real phone call |

"Pushed to GitHub" never means tested, and never means live.

## Before claiming anything

- A patch on disk is not a patch in the running process. Compare file mtime to
  process start time; the process must be newer.
- A deploy can succeed completely and change nothing if it hit the wrong host.
  Confirm behaviourally.
- A zero from a search proves nothing until the same search finds a control you
  know is there.
- **Name the host every piece of evidence came from.** Five tracker rows were
  evidenced against a retired machine and had to be thrown away.

## The verified platform map

See `docs/PLATFORM-MAP.md`. Do not work from memory or from older documents.
