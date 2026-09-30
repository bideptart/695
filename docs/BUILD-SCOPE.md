# Build scope — who builds what, and how we label it

Set by the owner, 19 September 2026. **Binding on every agent and every report.**

---

## 1. The labelling rule — read this before writing any status

There are three different things, and calling one by another's name is a
reporting error, not a style choice.

| Label | Means | Use it for |
|---|---|---|
| **WORKING** | Built, and something acts on it. Proven. | Verified capability |
| **NOT WORKING** | The screen exists, the setting saves, and **nothing acts on it** | Our Phase 1 work |
| **IN PROGRESS (owner)** | The owner is actively building it. **Not missing. Not a gap.** | The owner's lane, below |
| **PHASE 2** | Genuinely nothing exists, and we have deliberately deferred it | One line only. Do not spec it |

**Never describe anything in the owner's lane as "missing", "absent", "a gap",
or "not built".** It is being built, by the owner, right now. The correct word is
**in progress**. A report that calls the owner's active work a gap is wrong, and
will be sent back.

---

## 2. The owner's lane — we do not build these, and do not call them missing

The owner is building these personally and has said help is not needed:

| Area | Status |
|---|---|
| AI chatbot | **IN PROGRESS (owner)** |
| AI sentiment | **IN PROGRESS (owner)** |
| Copilot | **IN PROGRESS (owner)** |
| Get Started / signup with plan | **IN PROGRESS (owner)** |
| Billing | **IN PROGRESS (owner)** |

If an audit touches one of these, the correct output is a single line recording
that it is in progress in the owner's lane — not an analysis, not a gap row, not
a build estimate.

**One exception, and it is not about features:** if something in the owner's lane
is affected by a *server, hosting, security or production* problem, say so. That
is our lane even when the feature is theirs. Example: the sign-up flow is the
owner's to build, but "sign-up can fail at the final step because of a stale
one-use captcha token" is a production defect and ours to surface.

---

## 3. Already built — make these WORK, do not rebuild

The owner's position: **what exists is more than enough.** The job is to make it
work properly, to the standard of the reference product, before anything new.

| Area | Owner's statement |
|---|---|
| Cloud PBX features | Have it |
| Campaigns | Have it |
| SMS / MMS | Have it |

For each of these the only question is the third column of the audit table:
**does anything actually act on it?** Where the answer is no, that is Phase 1 work.

---

## 4. Our lane — what this team works on

**A. Make the existing product work**
- Reporting and performance — the owner named this explicitly
- Phone — the owner named this explicitly
- Everything already built where the screen promises more than the platform does

**B. Servers, hosting, security, live production**
- Backups and recoverability (board P0-11, P0-12, P0-13)
- Security enforcement (P0-5, Q-1, Q-2, B-NEW-3, B-NEW-4)
- Deployment control and release versioning
- Making production match what is in source (P0-16)

**C. Structure it the way the reference product does**
Not by copying screens — by reproducing the *judgement*. See
`.claude/skills/study-the-reference-product/SKILL.md`: mine for the rule that
decides where a capability sits, not the feature list.

---

## 4a. Standing authority — granted 19 September 2026

The owner has delegated the Phase 1 build:

> *"Continue working on these as per your recommendation and finish building, then
> just tell me when you're ready to deploy."*

**What this authorises:** working through all 26 Phase 1 items without asking about
implementation choices. Pick the sensible option and proceed.

**What it does NOT authorise, and these are unchanged:**

1. **No deployment.** Nothing reaches production without the owner's explicit
   approval, per item and per occasion. The delegation ends at "ready to deploy".
2. **No work in the owner's lane.** AI, Copilot, sign-up, billing stay theirs.
3. **No touching another builder's work in flight.**
4. **Product decisions still come back.** Implementation choices are delegated;
   decisions that change what the product *is* — who can see staff data, whether a
   customer may weaken their own security — are not. Ask those, briefly, and keep
   building everything else meanwhile.
5. **Nothing is CONFIRMED by the builder.** Independent verification still applies.

**Decisions already taken under this authority, 19 Sep:**

| Question | Owner's answer |
|---|---|
| Profile fields scope | **Admin only.** Admin defines and fills them; not shown in the directory; staff do not edit their own. The smallest version that makes the feature real. |
| **CC-14 third dead report** | **Fold it into the CC-2/CC-3 deploy, 19 Sep.** `call-script/answers-report` is live in campaign-api with no gateway line — the identical cause as Disposition Logs. One line. Fixing two dead reports while knowingly leaving a third dead one beside them makes no sense. |
| **The stale `catalog.ts:155` label** | **Wait for the next planned frontend release, 19 Sep.** It becomes untrue the moment CC-3 ships, but fixing it needs a frontend deploy, and `main` is 13 commits ahead of live — so it would ship the owner's sign-up rewrite as a side effect. A label that is briefly too pessimistic is a far smaller problem than an unplanned change to the revenue path. Recorded as owed, not forgotten. |
| **"Wrap-up by Queue" screen** | **No — Phase 2, 19 Sep.** CC-3 delivers the read; nothing renders it. Nobody asked for the screen and Phase 1 is about making what exists work, not adding surfaces. |
| **Q-2 logout hole — DEFERRAL LIFTED, 19 Sep** | **Fix it.** The owner had deferred Q-2 on 18 Sep; on 19 Sep the security engineer proved it is the one thing on the whole board a customer can exploit today — the live logout route takes `user_uuid` from the request body with no privilege gate, so any signed-in user can end a colleague's sessions and a company admin can do it across companies. Deferral lifted. Route to production is a **dist patch**, following the 63 already in `backend-patches/default-api/` — not a rebuild, because the source tree carries 154 uncommitted files of another builder's campaign work. |
| CC-10 hold-when-nobody-on-duty | **Ship it as-is, 19 Sep.** No Mongo backfill of live customer data. 35 queues will change to what their own admin's screen already promised; 9 keep holding; 142 unset keep today's behaviour. The owner accepted that 35 customers' call handling changes on deploy day, because those admins chose "leave" and the product has been ignoring them. |
| `mfa.required` switch | **Leave MFA always on.** Do not wire the switch. A customer must not be able to turn MFA off. The existing honest label stays. |

---

## 5. Phasing

**Phase 1 — now.** Make what exists work. Reporting, performance, phone, and the
production/security/backup foundation under all of it.

**Phase 2 — later.** New capability. Listed in one line each, not specced, not
estimated, not started.

---

## 6. How this changes every audit report

Every gap table gets the status vocabulary from section 1. Specifically:

- A row about AI, billing, or sign-up says **IN PROGRESS (owner)** and stops there.
- A row about something built that does nothing says **NOT WORKING** and gets the
  full treatment: what is missing, where it must be enforced, a size.
- A row about something we have never started says **PHASE 2** and gets one line.

The spine of every report is the **NOT WORKING** list, ranked by what a customer
would notice first.
