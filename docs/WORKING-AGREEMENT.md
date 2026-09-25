# Working agreement

Agreed with the owner, 18 September 2026. This governs every agent on this
project. It is not advisory. An agent that has not read this file is not ready
to work.

---

## 1. Five words that are NOT the same thing

The single most common way this project has misled itself is treating these as
interchangeable. They are five separate actions and each must be named exactly.

| Word | What it actually means |
|---|---|
| **Commit** | A checkpoint saved locally. Nobody else can see it. |
| **Push** | That checkpoint copied to GitHub. Now it is backed up. Customers are unaffected. |
| **Pull request** | A request for review. Nothing has been accepted. |
| **Merge** | Accepted into the official code. Still not live. |
| **Deploy** | Placed on the live platform. **Now customers are affected.** |

Never write "done", "shipped", "live" or "working" when you mean one of these.
Say which one.

### The seven status words

Agreed with Codex, 18 Sep. These replace the earlier five-state list everywhere.

| Word | Meaning |
|---|---|
| **OPEN** | Not started, or the problem remains |
| **CLAIMED** | The builder says it is done. Nothing is proven |
| **TESTED** | Automated checks passed |
| **CONFIRMED** | An independent auditor verified it |
| **MERGED** | Accepted into `main` |
| **DEPLOYED** | Installed on the live system |
| **LIVE VERIFIED** | Proven through the real website or a real phone call |

"Pushed to GitHub" never means TESTED and never means DEPLOYED.

---

## 2. Save early. Saving is not releasing.

Do **not** wait until work is tested before putting it on GitHub. A branch on
GitHub is a backup and a history; it is not a release. Work that exists on one
disk is work that can be lost — this project lost the source of five running
production services that way, and only recovered it on 18 September.

Push to a named feature branch as soon as there is anything worth not losing.

---

## 3. The path every change takes

```
Owner and lead agree
        ↓
Write a clear requirement
        ↓
Create ONE feature branch
        ↓
Developer agent builds it
        ↓
Push branch to GitHub            <- backup happens HERE, before testing
        ↓
Automated tests run
        ↓
Security agent checks it
        ↓
Independent Auditor retests it
        ↓
Owner receives a plain-English result
        ↓
Approved pull request merges into main
        ↓
Deploy through one controlled process
        ↓
Test the real website and phone system
        ↓
Record the release and the rollback instructions
```

**A developer never marks their own work confirmed.** The Auditor verifies
independently, or it is not verified. See `run-the-audit-loop`.

---

## 4. The Change Card

Before any meaningful change, the owner gets this, in plain English:

> **What:** what we are changing
> **Why:** why it is needed
> **Where:** server, branch and system affected
> **Customer effect:** what users may notice
> **Risk:** low / medium / high
> **Testing:** how we will prove it works
> **Saving:** where it will be saved on GitHub
> **Release:** saved only / ready to merge / ready to deploy

---

## 5. Plain English is a requirement, not a courtesy

Every instruction, recommendation and result given to the owner is written so a
twelve-year-old could follow it. Explain the thing before naming it. One idea per
sentence. Then **ask** — do not act and report afterwards.

Technical precision still belongs in evidence tables, commit messages and audit
reports, where being exact matters more than being simple.

---

## 6. Standing commitments

- Explain meaningful changes in plain English **before** making them.
- Say exactly where code will be written and saved.
- Preserve other developers' and agents' unfinished work.
- Push to a named GitHub branch for backup.
- Never blur saved / tested / merged / deployed.
- Require independent testing before calling anything confirmed.
- Ask separately before any production deployment or destructive action.
- **Report failures honestly instead of marking them done.**
- **A search across a naming boundary must cross the boundary first.**
- **A correction is a claim too, and needs the same control as the claim it replaces.**
- **Name the source, not just the host.**
- **When a component logs its own decision, read the log before modelling the code.**
- **A count without its filter is not a measurement.**

A grep that returns zero proves nothing if it was asking in the wrong vocabulary.
Three times on 23-24 September a search returned nothing and was read as "not
implemented", when the thing was implemented and, in two cases, enforced:

- The transfer settings screen writes `company_calling_permissions.transfers.allow_external`.
  Searching for the screen's own variable names found nothing; the switch reads and
  enforces those flags at `dialplan_service.py:4484` and refuses at 4920-4952.
- `three_way` appears nowhere, because merge is built on the conference primitive
  rather than a dedicated FreeSWITCH application. `mergeCall` was there all along.
- `eavesdrop` was reported present from a grep of a compiled bundle. The match was a
  bundled dependency's string, not application logic; the service's own source has none.

So before a zero means anything, cross the boundary the name sits on: UI vocabulary to
storage key, feature name to protocol primitive, source to built artefact. This sits
beside the older rule that a zero needs a control - a control proves the search works,
crossing the boundary proves it is asking the right question.

A correction arrives wearing the costume of caution, so it gets waved through by
exactly the people who would have challenged the original. On 24 September four
wrong claims were made in one afternoon about a single question, by three parties
who were all being careful:

- A count of verb names in a compiled bundle was reported as zero. The bundle
  carried all six. The searcher had also read the wrong log.
- A recording-delivery rate of 28%, then 14%, was reported. The numerator counted
  voicemail as call recordings; the denominator counted second legs that are
  deliberately never armed.
- The correction to that - "arming for recording destroys the record" - was itself
  wrong. Every destroyed record was armed, but only 11 of 176 armed calls lost
  anything. Necessary is not sufficient; this is affirming the consequent.
- The narrower replacement added "on an outbound call", which had not been counted.
  Measured, the direction field read identically on both populations.

Only the fourth was caught before it reached the owner, and only because the rule
above had been written an hour earlier. Apply to a correction every test you would
apply to the thing it corrects.

The second rule is smaller and was learned the same afternoon. One party cited
`recording-control` as "the service"; another checked systemd, found nothing, and
concluded it did not exist. It is a pm2 process. On a host running systemd units
and thirty pm2 processes, "the service" names nothing. This is not a naming
boundary - that is two systems using different words for one thing, and the fix is
a glossary. This is evidence hygiene, and the fix is to name the registry, the
process manager and the file, not only the host.

Three hypotheses were also proposed and killed that afternoon - at 4 of 177, at
0 of 179, and one that was wrongly dismissed and later
confirmed as the actual cause. None reached the owner as fact, because each
shipped with the condition that would disprove it. That is the standard: propose
the falsification with the claim, not after it - but see the third rule below for
what a falsification condition has to contain.

The third rule was the most expensive lesson of 24 September and it belongs to
the section that paid for it.

`effective_recording_policy()` writes its own verdict to the journal, naming the
layer that decided and the mode it chose. That emitter had already been quoted in
a message. Instead of grepping it, the investigation counted 4,176 stored user
records to model what the switch *would* decide - while the switch had already
written down 391 times what it *did* decide. One grep replaced an afternoon.

Worse, the model was then refuted by a second party running a test with the wrong
population, and the refutation was believed for three hours, because a model can
be knocked over by another model. An observation cannot. The counts were
reproduced later by both parties within one decision of each other.

Two consequences, both now standing rules:

- Before building a model of what a component decides, check whether it records
  its decisions. Dialplan policy, permission guards, the in-call gate and the
  audit hop all do. Read the record first; model only what is not recorded.
- **A falsification condition must name its population and its observation, not
  just its test.** "Do armed calls belong to the four locked companies" left the
  denominator empty and invited a test across all eighty-four when the claim
  concerned thirteen. "Of calls at the thirteen record-everything companies, what
  does the decision log name as the deciding layer" would have settled it in ten
  minutes and could not have been knocked over.

The fourth rule cost an afternoon and produced no error at all, which is what
makes it worth writing down.

Two sections measured how many tenants have recording switched on. One said 15,
one said 13. Both were right: 15 have `automatic.enabled = true`, and 13 of those
also have `value = "all"`. The two extra record incoming or outgoing only. Nobody
had made a mistake, and the distributions underneath differed too, so it read
exactly like one party being wrong.

Two careful people disagreeing and both being correct is the most expensive
disagreement available, because it is indistinguishable from an error until
somebody states both filters side by side. So a count never travels alone: say
"13 recording everything" or "15 recording something", never a bare number, and
when two counts disagree, reconcile the definitions before reconciling the
figures.

The same day produced the cheaper version of this: a falsification condition that
named a test but not a population invited a test across all 84 tenants when the
claim concerned 13, and the wrong answer stood for three hours. Population, filter
and observation are part of the measurement, not context for it.

---

## 7. Stabilisation order — agreed before any new feature work

1. Investigate the missing recording-upload markers. **In progress.**
2. Independently verify the second rescued-source commit (`20ec869`).
3. Protect recording playback, so one customer cannot reach another's recordings.
4. Organise the remaining 86 modified files into named, reviewable branches.
5. Finish merging or closing the remaining important branches.
6. One deployment pipeline, with a lock, so two deploys cannot overwrite each other.
7. GitHub Actions for build, tests, security and formatting. **None exist today.**
8. Browser tests for login, calling, messaging, billing, administration. **None exist today.**
9. Retest everything previously tested against the wrong server.
10. Only then restart normal feature development.

### Two amendments the lead proposed and the owner should weigh

- **Item 3 may belong above item 2.** When the recording-playback gap was first
  written down, recording was OFF. It is ON now and calls are being recorded
  daily. An unlocked door matters more once there is something behind it.
- **"Retest on server 181" (item 9) needs confirming first.** 181 is the API
  host. The five bad results concern the *phone system*, which runs elsewhere.
  Retesting phone behaviour on the API box would repeat the exact error being
  corrected — testing the wrong machine. Confirm the correct host before anyone
  retests.

---

## 8. Five documents we owe

- Platform map — what servers 215 and 181 each contain.
- Development procedure — how changes are built and saved.
- Deployment procedure — how code reaches customers.
- Security and testing checklist.
- Backup and disaster-recovery instructions.

---

## 9. Known state of the guard rails, 18 Sep 2026

Measured, not assumed:

| Guard rail | State |
|---|---|
| Automatic GitHub checks | **None.** No `.github/workflows` at all |
| Browser / end-to-end tests | **None.** No Playwright, no Cypress |
| Unit tests | 125 files exist; no single complete gate |
| Worktrees | **54** |
| Unorganised modified files | **86** |
| Deploy collision protection | Not proven under two concurrent publishers |
| Non-root commit workaround | Proven for commits (3 uses, 1 bug found and fixed). **NOT proven for merges — do not rely on it there yet.** |
