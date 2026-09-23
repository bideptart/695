# Section 7 — In-call controls, company voicemail, and staying up

## Developer specification — rev 2

**Written:** 21 September 2026 · **For:** the Section 7 team. The original brief said 2 VoIP engineers. **The owner confirmed on
21 September that four roles are being brought in for this work: a UI engineer, a FreeSWITCH /
Kamailio developer, and an infrastructure person, alongside the existing VoIP engineer.** The plan
below assumes all four. §12 is the contingency if one does not arrive.
**Rev 2 changes:** all working days and time estimates removed at the owner's request — §11 is now an
order of work, not a calendar. A correction to V11 is recorded in §7.3. §14 records what has already
been built.

**Status of everything in Part 2:** evidence, with its file, its host and its date. Nothing here is CONFIRMED.
**This document does not replace `docs/launch-briefs/PART-07-pbx-webrtc.md`.** V1–V9 in that brief stand
unchanged. This adds three lanes the owner asked for on 21 September that the brief does not cover.

---

## Part 0 — How to read this document

Three layers, and they must not be confused with each other.

| Part | What it is | How much to trust it |
|---|---|---|
| **Part 1** | **The target model.** How the established platforms in this category actually work, taken from the research already in this repo (`docs/pbx-feature-reference/_data/mod03.py`, `mod04.py`), captured 8 September from their own published documentation. This is the specification. Build to it. | High. It is documented behaviour with its source named, not opinion. Where the research says NOT DOCUMENTED, it says so. |
| **Part 2** | **What we have today.** Read from this repo on **215** on 21 September, and from the platform records for anything on **181**. | Each row carries its file and line, or its host and date. Re-run anything on 181 with a control before you build on it. |
| **Part 3** | **The work.** Sixteen items in three lanes, each with the test that proves it. | This is the contract. An item is not finished until its test passes **with its control**. |

### Vocabulary — these six words are not interchangeable

**Commit** (saved locally) · **Push** (backed up on GitHub) · **Pull request** (asked for review) ·
**Merge** (accepted into `main`) · **Deploy** (installed on a live machine) · **Live verified** (proven
through a real phone call). Only *deploy* reaches customers.

Status words: **OPEN · CLAIMED · TESTED · CONFIRMED · MERGED · DEPLOYED · LIVE VERIFIED.**
You never mark your own work CONFIRMED. An independent auditor does that.

### One naming rule

No competitor's product name goes into this codebase — not into UI text, not into a comment, not into
a branch name, not into a commit message. Part 1 is written in generic terms so it can be quoted
straight into a ticket.

### The one warning that applies to this section more than any other

**The record on Section 7 has been wrong more often than right.** Ten features were written down as
broken and then disproven with a control. While writing Part 2 of this document I made the same
mistake myself: I searched for call park, found nothing, and was about to record "no call park". Call
park was **built on 5 September**, has a parked-calls bar and `*7x` pick-up codes, and lives in
`src/pages/phone/console/parked-calls-strip.tsx`. My search was wrong, not the product.

**So: search by behaviour, never by name, and never report a zero without a positive control.**

---

# PART 1 — THE TARGET MODEL

## 1. Why the in-call screen feels wrong, stated precisely

The owner's report is *"when I have a call and I want to transfer or add a person, the UI is not good,
it's not user friendly, it's not up to the standard I need."* That is a real report and it has three
separable causes. Fixing the wrong one produces a prettier screen that is still hard to use.

**Cause 1 — the controls move.** Our in-call buttons are a three-column grid that is rebuilt as the
call changes state. Take a second call and **Transfer and Add Call are hidden** and replaced by
**Transfer Now and Merge**. Go into a conference and **Hold disappears entirely**. A control that
moves or vanishes cannot be learned, and an agent mid-call is the worst possible moment to ask
somebody to re-learn a screen.

> **The rule: the in-call control bar never reflows.** The same controls sit in the same places for
> the whole call. A control that does not apply right now is **disabled with a reason on hover**, not
> removed. Hangup is never a tile in that grid — it is separate, and it is the only red thing on screen.

**Cause 2 — five words for two ideas.** The screens today say **Transfer**, **Transfer Now**, **Add
Call**, **Add User** and **Merge**. There are only two ideas underneath: *hand this call to someone
else*, and *bring someone else into this call*. The reference platforms use exactly two controls, and
put every variation **inside** the panel that opens.

> **The rule: two controls. `Transfer` and `Add`.** Everything else is a choice inside the panel.

**Cause 3 — the panel that opens is too thin.** It lists people, capped at six results, and offers a
box to type a number. It cannot send a call to a queue, a department, the main line or a menu, which
is where a receptionist sends most calls.

---

## 2. Transfer — four destinations, two modes, one lifecycle

### 2.1 The destinations

The reference platform's own words: transfer to voicemail is *"available for transfers between team
members, Departments and your Main Line."* So the target picker must offer, in one search box:

| Destination | Note |
|---|---|
| **A person** | by name or extension |
| **A department or contact centre** | the shared lines — this is the one we are missing and the one reception needs |
| **The main line / a menu** | "send them back to the front" |
| **An outside number** | gated by the company's external-transfer permission — see §2.4 |
| **Straight to a person's voicemail** | *"the caller is routed directly to the recipient's voicemail greeting"* — no ringing first |

### 2.2 The two modes

| Mode | Their words | What the caller hears |
|---|---|---|
| **Transfer now** (blind) | hand it over and drop out | ringing at the new place |
| **Ask first** (warm / consult) | *"allows you to speak with the recipient before transferring the call"* | hold music while you talk |

### 2.3 The consult lifecycle — the part we half-have

Once the consult call is answered, the reference platform gives the agent **three** ways out:

> *"Once your team member/operator answers, you can choose to **complete the transfer**, **send the
> caller to voicemail**, or **end the call**."*

Genesys models the same thing as a lifecycle with its own API calls: initiate consult, *"change who
can speak"*, and *"cancel the transfer"* — each separately permissioned.

> **The rule: while a consult is running, the screen shows both parties and offers all three exits.**
> Never make the agent retype the target to finish what they started.

### 2.4 Two honesty points the reference platform publishes and we must copy

**Recording splits at the hand-off.** *"Call recordings are per call leg. The first leg of a warm
transfer will not include the full end-to-end recording ... To hear the rest of the call, you'll need
to access Agent 2's call recording."* If that is true for us too, the call record must say so, or
somebody reviewing a complaint will conclude half the call was deleted.

**Blind and warm transfer are separately grantable.** Genesys gates them with two different
permissions (`blindTransfer`, `consultTransfer`). We have one company-wide external-transfer switch.
Matching Genesys here is out of scope for version one; knowing the difference exists is not.

---

## 3. Add a person — what "conference" has to mean

> *"To add a caller to a live call: Select Add+ > Enter a contact's name or phone number > Press Enter
> to add them to the call ... Once they're added, the additional caller appears in the list of active
> calls — hold, mute, or transfer as necessary."*

Three requirements fall out of that sentence, and we meet none of them cleanly today:

1. **One action, not two.** You press Add, you pick somebody, they get dialled and joined. You do not
   place a second call yourself and then find a separate Merge button.
2. **A participant list you can act on.** Every party visible, each one individually mutable and
   removable.
3. **A published ceiling.** They publish one — three participants when built from a desk phone. Ours
   is five, enforced in the browser only (`MAX_CONFERENCE_CONNECTED_MEMBERS`,
   `dialpad-merge-list.tsx:25`). A limit that only the browser knows is not a limit.

Genesys builds a conference by **merging conversations** so everything stays under one conversation
id — which is why its recordings and analytics survive a conference. Dialpad dials extra legs. We dial
extra legs. That is an acceptable choice; it just means **the call record must stitch the legs back
together**, or a three-way call becomes three unrelated rows in the reports.

---

## 4. Company voicemail — the model

The owner's words: *"there is no voicemail setup on company level, how to set up and what to do."*
Part 2 §9 shows the picture is more mixed than that — a company voicemail screen does exist. But the
thing that genuinely does not exist is the one that matters most, and it is this:

### 4.1 Three mailbox scopes, not one

Genesys separates them explicitly, with a different permission for each:

| Scope | Genesys resource | Who reads it |
|---|---|---|
| **User mailbox** | `/voicemail/me/mailbox`, `/voicemail/users/{id}/messages` | the person |
| **Group mailbox** | `/voicemail/groups/{groupId}/messages`, `/policy` | everyone in the department |
| **Queue (ACD) mailbox** | `/voicemail/queues/{queueId}/messages` — guarded by its own permission `voicemail:acdvoicemail:view` | the agents on that queue |

The other reference platform says the same in plainer words:

> *"All Departments, Main Lines and Call Centers have the ability to include a voicemail. These can be
> accessed directly under the Voicemails tab."*

and adds the rule that makes a shared box usable:

> *"once a voicemail is read by an agent or operator of the group, this will be marked READ for all users."*

**We have one scope: the person.** Every "send to voicemail" in our product ends at somebody's
personal mailbox. A caller who rings the main line after hours and leaves a message leaves it in one
individual's box — and in four of five companies on the platform, the main number belongs to the
account owner on extension 1000. That is the actual gap behind the owner's report.

### 4.2 The greeting slots

Greetings are **per line and per state**, not one recording per company:

| Slot | When it plays |
|---|---|
| Open-hours welcome | on answer, during business hours |
| Closed-hours greeting | outside them |
| Hold-queue greeting | once, before hold music |
| Delay greeting | on an interval, minimum 30 seconds |
| **Voicemail greeting** | when the caller is sent to the box |
| Recording notice | the consent announcement |

Limits they publish and we should adopt: **45 seconds** for a voicemail greeting, **10 MB** for an
uploaded MP3. Each slot accepts a default, a live recording, or an upload.

A warning worth copying: the default greeting **reads the line's own name aloud**, so a line named
badly says so to every caller.

### 4.3 Where company level fits — the cascade from Section 6

Voicemail settings are **Scoped** settings in Section 6's three classes (§3.3 of that document), so
they follow **Company → Office → User, narrowest wins** — with the rule that decides everything:

> **Default, Lock and Required-value are three different instructions.** A lock on its own does not
> set a value; it freezes whatever each person already holds. An admin who wants one company greeting
> everywhere needs **two** instructions: a value at company level, **and** a lock.

This is not theory here. 60 of 64 people on the cluster have `voicemail_to_text` stored as `NO`
(`backend-patches/voicemail-transcription/README.md`, 10 Sep). An admin who locks the company rule
without also setting its value locks 60 people into "no".

### 4.4 Beyond version one — say no to these, but know they exist

**Voicemail management**: assigning a team voicemail to an agent, resolution notes, unresolve with a
reason, four reports built on the resulting states. It is the strongest feature in this whole area on
the reference platform, and it is phase two. Do not build it now. Do not design the group mailbox in a
way that makes it impossible later — an owner column and a resolved-at column cost nothing today.

---

## 5. Staying up — what "minimum downtime" actually means

The owner asked for *"redundant capacity and backup plan proper so minimum downtime and proper backup
plan."* That is one sentence containing four different promises, and they cost wildly different
amounts. Naming them separately is the most useful thing this section can do.

| Promise | Plain English | What it costs |
|---|---|---|
| **Backup** | if it is destroyed, we can get it back | Low. Mostly a nightly job and one rehearsal |
| **Recovery** | we know how to rebuild it, and how long that takes | Low — a written runbook and one dry run |
| **Redundancy** | a second one takes over when the first fails | **High.** A second switch, a second database, a shared media path |
| **Zero downtime** | nobody notices anything | **Highest**, and never fully achievable for live calls |

**My recommendation, and the owner decides:** buy the first two before launch, plan the third for
after, and do not promise the fourth to anybody. The reason is in Part 2 §10 — today the platform has
**none of the four**. Going from nothing to tested backups and a written recovery plan removes most of
the real risk. Going from that to true redundancy is a second project, with its own budget, and doing
it badly is worse than not doing it: a half-built failover that flips at the wrong moment drops every
call in progress.

### 5.1 The two numbers to agree with the owner, in plain words

| | The question | Notes |
|---|---|---|
| **RTO** | *"The phone system has died. How long may it be dead?"* | Today the honest answer is **unknown and probably days**, because the switch configuration is not backed up anywhere |
| **RPO** | *"How much do we accept losing?"* | Today: **everything since the last thing anyone happened to copy.** There is no database backup of any kind |

Write both down as numbers before building anything. Every item in Lane C is sized by them.

### 5.2 The rules that hold whatever the owner chooses

1. **The monitor cannot live on the box it watches.** If monitoring runs on 181 and 181 dies, the
   monitoring dies with it and nobody is told.
2. **Check from outside.** A check that asks the server whether it is well tests the server's opinion.
   A check from elsewhere tests what a customer experiences.
3. **A backup you have not restored from is not a backup.** Prove a restore, once, and prove the check
   can fail — a check that always passes is not a check.
4. **Two people receive every alert.** One person is a single point of failure in the same way one
   server is.
5. **Voice fails differently from web.** A web request retries and nobody notices. A call that drops is
   gone, and the customer was talking to somebody. This is why draining matters more than speed.

---

# PART 2 — WHAT WE HAVE TODAY

Every row names its file and line, read in this repo on **215** on **21 September 2026**, or names its
host and date for anything measured on **181**. **Re-run anything on 181 with a control before you
build on it** — the newest 181 measurement quoted here is 20 September.

## 6. The single most important fact: there are two in-call screens

This is not a design problem. It is the root cause of most of what follows.

| | **The overlay dialpad** | **The unified console** |
|---|---|---|
| Where | `src/components/dialpad/` | `src/pages/phone/console/` |
| Mounted | **globally**, in `src/layout/auth-layout.tsx:193` — it is on every authenticated page, plus the CRM and HubSpot widgets | at `/phone`, `src/router/index.tsx:104` |
| Size | `index.tsx` 1,044 lines; `dialpad-context.tsx` 3,692 lines | `stage-column.tsx` 1,400+ lines |
| Transfer panel | `dialpad-transfer-list.tsx`, 521 lines | its own `TransferPanel`, `stage-column.tsx:356-467` |
| Newer work | — | call park (5 Sep), consult bar (5 Sep), voicemail workflow |

**Both are live. They do not behave the same.** They share the call engine (`DialpadContext`) and the
add-user and merge panels, and then each writes its own transfer UI on top. Section 7's item **V2**
already records one consequence of this split: *"the console dropped half the logic"* on the Recording
badge. The transfer difference below is a second consequence, and a worse one.

**Nothing in Lane A should be built twice. Decide which screen is the product first.** That is item
**V10**, and it gates everything else in the lane.

### 6.1 What the live screen shows — read 21 September

The owner pointed at **`https://unified.mycountrymobile.com/phone`** and supplied a screenshot of it on
**21 September**. That is the unified console, and it is what a customer sees today. Read from the
screenshot, so treat it as evidence of the screen at that moment and not of what the switch did:

| What is on screen | Why it matters here |
|---|---|
| Three zones exactly as designed: call list │ stage │ intelligence panel | The console is a finished-looking product, not a prototype. This is a strong argument for **V10** resolving in its favour |
| The stage in its **idle** state is a keypad — "CALLING AS", a contacts/number search, the digits, Call | **Every problem in Lane A lives in the *active* state, which this screenshot does not show.** Nobody should judge the transfer work from this image |
| **READY STATE: Station `WebRTC · registered`, Extension `1000`, Caller ID `+1 213 510 7512`** | WebRTC registration through Kamailio is working for this account — relevant to **V7**. And note the extension: **1000** is the same extension four of five companies pointed their main number at (§9.2.2), which is exactly the mailbox problem **V16** fixes |
| Left column tabs: **Calls · Recordings · Voicemails** | **Personal** visual voicemail exists and is reachable. There is no team or queue equivalent anywhere on this screen — the gap in §9.2.1, visible |
| Call rows carry honest state badges: Completed, Cancelled, Failed, Missed inbound, Recorded, Voicemail, Transcript | Good. The badge that is *not* honest is the in-call Recording badge — that is **V2**, unchanged |
| The panel says **"Live transcription isn't connected yet ... switch on once the AI service is linked to this site"** | This is the house style **V19** should copy for company voicemail: say plainly what is not connected rather than showing a dead control |

**Nothing in this screenshot contradicts Part 2.** It confirms three things (the console is real and
polished, WebRTC registers, personal voicemail exists) and shows none of the six in-call defects,
because those only appear once a call is connected.

## 7. Transfer today

### 7.1 What is genuinely there — do not rebuild it

- **Blind and attended transfer both exist and reach the switch.** `DialpadTransferType` is
  `'speak_first' | 'transfer_now'` (`src/context/dialpad-context.tsx:63`); `handleTransfer` is 200+
  lines at `dialpad-context.tsx:3017` and handles the consult leg, the hold, the REFER and its
  `requestSucceeded` / `failed` callbacks.
- **The console has a consult bar**, added 5 September: while "Ask first" is running it shows *"Asking
  2001 first. The caller is on hold"* with **Complete transfer** and a cancel that ends the consult and
  takes the original caller off hold (`stage-column.tsx:1208-1245`). Its own comment records why:
  *"Until 5 Sep 2026 the only way to finish was to reopen Transfer, retype the target and press Transfer now."*
- **Transfer to voicemail exists in the console** — the `*99` feature code, offered only for a 3–5 digit
  internal extension (`stage-column.tsx:455-465`).
- **External-number formatting** is careful in the overlay: `libphonenumber-js`, feature codes left
  alone, duplicate-target detection.

### 7.2 What is missing or wrong

| # | Finding | Evidence |
|---|---|---|
| 7.2.1 | **The control bar reflows mid-call.** `Transfer` and `Add Call` carry `className={... shouldShowMergeAction ? 'hidden' : ''}` and are replaced by `Transfer Now` and `Merge` the moment a second call exists. `Hold` is not rendered at all in a conference | `dialpad-connected-screen.tsx:451-461, 490-556` |
| 7.2.2 | **Hangup is a tile in the same grid** as Notes and Keypad, positioned by `col-start-2` | `dialpad-connected-screen.tsx:591-600` |
| 7.2.3 | **Five labels for two ideas** — Transfer, Transfer Now, Add Call, Add User, Merge | same file |
| 7.2.4 | **You can only transfer to a person or a raw number.** The console's picker maps `users` and keeps only those with an extension, capped at 6 unsearched / 8 searched. No department, no queue, no main line, no menu, no contacts, no recents | `stage-column.tsx:368-380` |
| 7.2.5 | **The consult bar offers two exits, not three.** Complete, or cancel. There is no "send the caller to voicemail" from a consult, which is the reference platform's third documented exit | `stage-column.tsx:1208-1256` |
| 7.2.6 | **Transfer to voicemail is console-only and extension-only.** The overlay — which is the screen on *every other page in the product* — has no transfer-to-voicemail at all | `dialpad-transfer-list.tsx`, absent; control: `*99` appears in `stage-column.tsx` |
| 7.2.7 | **The console does not check transfer permissions at all.** `useTransferPermissions` / `canTransferTo` appears **0 times** in `src/pages/phone/console/`. Control: `handleTransfer` appears **2** times in the same directory, so the search works; and the overlay calls `canTransferTo` twice (`dialpad-transfer-list.tsx:218, 255`) | grepped 21 Sep, 215 |
| 7.2.8 | **And the check it skips was never enforcement anyway.** The hook's own header says so: *"This hook runs in the browser ... the REFER goes out over SIP from `handleTransfer` and the switch accepts it whatever this file thinks ... The gate that actually stops toll fraud has to live in the call switch."* | `src/hooks/use-transfer-permissions.ts:16-31` |

### 7.3 Correction — 7.2.1 to 7.2.3 are the OVERLAY only

An earlier draft of this document sent V11 at the console. **That was wrong, and the console is
already right.** Re-read on 21 September:

- The console's control bar renders Mute, Hold, Transfer, Add, Merge, Keypad, Record, Park and
  Speaker **on every render**, and disables what does not apply **with a reason in the title**
  (`Merge` → *"Needs a second call to merge"*). It does not hide anything.
- Count of the `'hidden'` class in `src/pages/phone/console/stage-column.tsx`: **0**.
  **Control:** the same count in `src/components/dialpad/components/dialpad-connected-screen.tsx`
  is **6**, so the search finds it where it exists.

So the reflow problem is the **overlay's**, and if V10 resolves in the console's favour, most of V11
disappears with it. This is the fourth time on this project that a defect was recorded against the
wrong file — the lesson each time is the same: name the file, and run the control.

**7.2.7 and 7.2.8 together are the security item in this section.** An admin who unticks "allow
transfers outside the company" is warned on one screen, not warned on the other, and protected on
neither. DIDs are genuinely billed on this platform — 11 nightly — so the money is real.

## 8. Conference / "add a person" today

| Finding | Evidence |
|---|---|
| Conferencing is **server-side and socket-driven**: the browser emits `add-call-conf` and the backend returns `conference_id` and `conference_members` | `dialpad-merge-list.tsx:158`, `dialpad-add-user-list.tsx:225` |
| There are **two ways in and they are different controls**: `Add Call` (mode `pre-conference`, places a call and then needs `Merge`) and `Add User` (mode `conference`, only appears once you are already in one) | `dialpad-connected-screen.tsx:479-506`, `dialpad-add-user-list.tsx:22` |
| A **members list exists** — `dialpad-conference-members-list.tsx`, 231 lines, filtering on a `left` flag | read 21 Sep |
| The **5-participant cap is enforced in the browser only** | `dialpad-merge-list.tsx:25` |
| **Hold is unavailable during a conference** | `dialpad-connected-screen.tsx:451` |

## 9. Voicemail today — the honest picture

### 9.1 More exists than the report suggests

The owner's report that there is no company-level voicemail setup is **partly a false negative**. What
exists, read 21 September:

- **A company voicemail screen**, 488 lines, `src/pages/admin-settings/company/company-voicemail.tsx`,
  with an unusually honest header comment recording what each key really does.
- **Company-level lock** over voicemail through `voicemail_pin.override`, read by
  `src/lib/company-policy.ts:32,74` and consumed by `common-settings/index.tsx:48`.
- **Voicemail-to-text, and it is real** — company rule when locked, else the person's own choice, else
  the company's, else on (`backend-patches/voicemail-transcription/VoicemailProcess.js`, live since
  10 Sep; transcription itself live since 5 Sep).
- **Email notification of a new message** is designed and its settings are stored —
  `voicemail_notify` with `person` / fixed `address` targets and a deliberate default of **not**
  attaching the audio.
- **The message-waiting light works**, built and proved live 9 September
  (`backend-patches/voicemail-light/`) — a sweep every 20 seconds, per-login addressing, and the
  subscription key enabled in all four desk-phone vendor templates.
- **A greetings library** exists with a Voicemail section (`src/pages/greetings/`, mounted also at
  `/admin-settings/phone/media/voicemail`).
- **Voicemail is a routing destination** in numbers, departments and queues
  (`set-number-forwarding/constants.ts:138`, `departments/new-department/index.tsx:183`,
  `call-queue/constant.ts:321`).

### 9.2 What is genuinely missing — and it is the important half

| # | Finding | Evidence |
|---|---|---|
| 9.2.1 | **There is no mailbox that belongs to anything but a person.** The queue's after-max-wait voicemail destination carries `personal: true`. A main line, a department or a queue has nowhere of its own to put a message | `call-queue/constant.ts:321-327` |
| 9.2.2 | **And personal mailboxes are the wrong place for it here.** Four of the five companies that declared a main number declared one belonging to a person — three to their own account owner on extension 1000 | Section 6 §8.1, read on 181, 20 Sep |
| 9.2.3 | **The email never sends.** Every piece exists — `notification-api` answers on `127.0.0.1:3002`, SMTP is configured, and `voicemail_save()` holds the address, the file and the duration by the time the caller hangs up. **The missing hop is that `voicemail_save()` records to disk and stops.** A patch is written and NOT DEPLOYED | `company-voicemail.tsx:91-108`; `backend-patches/fs-xml-api/patch_vm_email.py`, `apply-voicemail-email.sh`, `voicemail-email.lua` |
| 9.2.4 | **Nothing ever asks for a voicemail PIN.** Grepped across `save-voicemail.lua`, `read-voicemail.lua` and `functions.lua` on 1 Sep with no hit. The PIN is stored, copied between forms, and checked by nothing. There is no dial-in retrieval path at all | `company-voicemail.tsx:70-84` |
| 9.2.5 | **`mod_voicemail` is not loaded.** Our voicemail is a custom implementation. That is a legitimate choice and it is why 9.2.4 is true — but it means every mailbox feature is ours to build, and none of it comes free with the switch | `backend-patches/voicemail-light/README.md` |
| 9.2.6 | **There is no company-level voicemail *greeting*.** The company screen sets transcription, the lock, and email notification. The greeting is a per-person and per-line recording with no company default and no lock | `company-voicemail.tsx` form shape, read 21 Sep |
| 9.2.7 | **No shared read state, because there is no shared box.** The reference behaviour — one agent opening a message marks it read for the team — has nothing to attach to | follows from 9.2.1 |
| 9.2.8 | **60 of 64 people have `voicemail_to_text` stored as `NO`**, the default the person dialog writes. An admin locking the company rule without setting its value locks all 60 into "no" | `backend-patches/voicemail-transcription/README.md`, 10 Sep |

## 10. Staying up today — measured

Everything below is quoted from `docs/PLATFORM-MAP.md`, `docs/BACKUP-AND-RECOVERY.md` and
`docs/launch-briefs/PART-02-backup-redundancy.md`, whose newest measurement is 18–20 September.

### 10.1 The shape of it

**Everything runs on one machine**, `104.194.8.181`, hostname `reliablesite`: all 15 backend APIs,
FreeSWITCH in Docker as `mcm-freeswitch`, **Kamailio as the public SIP edge on `0.0.0.0:5060/5061`**,
MySQL 8.4.11 (87 databases, 82 tenants, 2.5 GB), MongoDB 8.0.30 (557 MB), Postgres and Redis.
Recordings in `/opt/call-recordings`, uploaded to Wasabi on a 60-second timer.

Proven by reading the **running** `default-api` process's own established connections — control: 1,216
established connections on the box and **not one** database connection leaves it. There is no managed
or external database anywhere.

**FreeSWITCH listens only on `127.0.0.1`.** Kamailio is the only thing a phone can reach. **A rebuild
that restores FreeSWITCH without Kamailio produces a switch no phone can reach.**

### 10.2 What is missing

| Problem | Evidence |
|---|---|
| **No database backup of any kind.** `crontab -l` → nothing; 15 systemd timers, **zero** backup jobs. Control: 2 units match "recording", so the search works | PART-02, board P0-12 |
| **The switch configuration is not in git at all.** Lose 181 and the dialplan, the Kamailio config and the FreeSWITCH config go with it | `docs/FOR-THE-DEVELOPERS.md` §4 |
| **The object-store credentials live on the box they protect against.** `media-api/.env` on 181 holds the only keys to the only off-box copy of anything | board P0-13 |
| **181 has never been seen to start from cold.** No reboot since 5 September — five days *before* the migration that installed this stack | board P0-11 |
| **No tenant database tracks its migrations.** `SequelizeMeta` in **0 of 83**. Control: `call_history` in **83**. Drift is already measurable — `company_settings` 82, `coaching_teams` 50, `voicemail_actions` **23** | board PS-4 |
| **Nothing tells anyone the platform is down.** No monitoring, and nothing off-box | PART-02 B8 |
| **~2.3% of recordings strand locally and never upload** | `docs/RECORDING-UPLOAD-DIAGNOSIS-2026-09-18.md` |

`P0-11`, `P0-12` and `P0-13` were marked **WONTFIX by the owner** while this was a staging platform.
**Launching reverses that.** Confirm it with the owner before this lane starts — it is a judgement call, not a task.

### 10.3 What this means for calls specifically

Three things follow from §10.1 that the general backup brief does not say, and that this team owns:

1. **Restarting anything drops calls.** FreeSWITCH, the APIs and the databases are the same box. There
   is no drain, no second switch to move registrations to, and no maintenance window written down.
2. **A restore does not restore a call.** Even a perfect backup brings back configuration and history.
   Every call in progress at the moment of failure is gone. Say this out loud to the owner — it is the
   difference between "backup" and "redundancy" in §5.
3. **Capacity is unmeasured.** 16 live channels were observed on 18 September. Nobody has measured what
   the box carries before audio degrades, and `apply-licence-channels.sh` suggests a channel limit
   exists somewhere without anyone having stated what it is.

---

# PART 3 — THE WORK

Sixteen items in three lanes. **V1–V9 in `PART-07-pbx-webrtc.md` are unchanged and still come first** —
V1 in particular, because two fixes are already deployed and unproven, and proving them is cheap next to
rebuilding anything.

Each item is finished when **its test passes with its control** — not when the code is written, not
when it is pushed. **Nobody deploys.** The owner's developer performs every deploy.

### The three lanes and who runs them

| Lane | What | Who | Can it run in parallel? |
|---|---|---|---|
| **A** | In-call controls — transfer and add a person | **The UI engineer** owns it; **the FreeSWITCH / Kamailio developer** owns the switch half of V12, V13 and V15 | Yes, after V10 |
| **B** | Company voicemail | **The FreeSWITCH / Kamailio developer** owns the mailbox and the switch path; the full-stack team owns the screens | Yes |
| **C** | Staying up | **The infrastructure person** — overlaps Part 2's team, coordinate before starting or they will collide | Yes, and should start first |

**This was more work than the original two VoIP engineers could carry, which is why the owner is
adding three people.** With four, the three lanes run in parallel. If any of the three does not
arrive, cut in the order in §12 — do not spread four lanes of work across two people and hope.

---

## LANE A — IN-CALL CONTROLS

### A · V10 · Decide which call screen is the product · **gates V11–V15**

**Problem.** Two in-call screens are live (§6). They share a call engine and then disagree about
transfer: one checks permissions and the other does not; one can send a caller to voicemail and the
other cannot. Every item below would otherwise be built twice, and the two copies would drift again.

**Build.** A written decision, one page, agreed with the owner. My recommendation: **the unified
console is the product** — and on 21 September the owner pointed at `/phone`, which is the console, so
treat that as the working answer and confirm it in writing before Lane A starts. It is also the better screen on
the evidence: the newer work — call park, the consult bar, the voicemail workflow — is already there.
The overlay is then reduced to a **call-status strip with answer, hangup, mute and a button that opens
the console.** Do not delete the overlay: it is mounted in `auth-layout.tsx:193` and
in the CRM and HubSpot widgets, so removing it removes calling from those embeds.

**Where.** `src/layout/auth-layout.tsx`, `src/components/dialpad/`, `src/pages/phone/console/`.

**Test.** Every in-call control on the overlay either does the same thing as the console's, or is gone.
*Control: today `canTransferTo` appears 2 times in the overlay's transfer list and **0** times in the
whole console directory — after this item, the count is equal on both paths, whatever it is.*

---

### A · V11 · The control bar stops moving · **the overlay only — read §7.3 first**

**Problem.** Controls are hidden and swapped as the call changes state (§7.2.1–7.2.3). Five labels
cover two ideas. Hangup is a tile in the same grid as Notes.

**Scope correction (§7.3).** This is true of the **overlay** and **not** of the console, which
already renders every control on every render and disables what does not apply with a reason.
**If V10 makes the console the product, this item reduces to cutting the overlay down to a status
strip and most of the work below does not need doing at all.** Do not rebuild the console's control
bar — it is already the thing this item asks for.

**Build.**
1. **A fixed control bar**: Hold · Mute · **Transfer** · **Add** · Keypad · Record · More. The same
   controls in the same places for the whole call, in every state including conference.
2. **A control that does not apply is disabled with a reason on hover**, never removed. "Merge" stops
   being a control and becomes what the Add panel does when there is already a second call.
3. **Hangup leaves the grid** — its own full-width control, the only red thing on the screen.
4. Both `Add Call` and `Add User` collapse into one **Add**.

**Where.** `src/components/dialpad/components/dialpad-connected-screen.tsx` — **not** the console.

**Test.** Record one screen capture of a call on the overlay that goes: connected → second call →
conference → back to one call. **No control changes position or disappears at any point.** *Control: the same
recording made today shows Transfer and Add Call vanishing at the second call, and Hold vanishing at
the conference.*

---

### A · V12 · The transfer panel can reach a team, not just a person

**Problem.** The picker offers people with an extension, capped at six, plus a typed number (§7.2.4).
Reception's most common transfer — "putting you through to sales" — cannot be done.

**Build.** One search box over **five destination kinds**: people · **departments** · **contact
centres** · **the main line and menus** · an outside number. Results grouped by kind with the kind
named on the row. Recents above the list. Remove the 6/8 cap; paginate or scroll.

The switch half: confirm that a REFER to a department, queue or menu destination routes correctly, and
if it does not, say which and stop — do **not** guess. `apply-transfer-context.sh` and
`patch_transfer_context.py` exist in `backend-patches/fs-xml-api/`; **read the row before assuming
either is right or deployed.**

**Where.** `stage-column.tsx:356-467`; `backend-patches/fs-xml-api/patch_transfer_context.py`.

**Test.** A live call transferred into a call queue is answered by an agent of that queue, traced in
`fs_cli` on **181**. *Control: name a destination kind that is **not** offered and show the picker
refusing it, so the test is not passing on an empty search.*

---

### A · V13 · Transfer permission, enforced where it counts · **security**

**Problem.** The console never checks it (§7.2.7). The overlay checks it in the browser, where it is a
warning and not a gate — the hook says so itself (§7.2.8). DIDs are genuinely billed, 11 nightly.

**Build.** Two halves, and **the switch half is the item**:
1. **On the switch**, refuse a transfer leg to an outside number, or to an international number, when
   the company's stored `company_calling_permissions.transfers` flags say so. This is the gate.
2. **In both screens**, keep the browser check as what it is: an explanation shown before the agent
   tries, with the reason in a sentence.
3. Keep the hook's existing rule — **a missing company record allows everything**. Reading "no record"
   as "deny" would take transfers away from every tenant that never opened the page.

**Where.** `fs-xml-api` on 215 → deployed to 181 by the developer; `src/hooks/use-transfer-permissions.ts`.

**Test.** With `allow_external` stored as `false`, a transfer to an outside number is refused **by the
switch**, proven from the log on 181 — not by the button being disabled. *Control: the same call with
the flag stored as `true` completes, and the call reaches the outside number.* Then delete the browser
check temporarily and confirm the refusal still happens: **if it does not, this item is not done.**

---

### A · V14 · Add a person is one action, with a list you can act on

**Problem.** Two controls and two mental models (§8). The 5-participant cap lives only in the browser.
Hold is unavailable in a conference.

**Build.**
1. **Add → pick → they are dialled and joined.** No separate Merge step for the ordinary case.
2. **A participant list** showing every party with its state, and **per-participant mute and remove**.
3. **The cap is enforced by the server**, and the browser shows the same number the server holds.
4. **Hold works in a conference.**

**Where.** `dialpad-add-user-list.tsx`, `dialpad-merge-list.tsx`,
`dialpad-conference-members-list.tsx`, the `add-call-conf` socket handler on the backend.

**Test.** A three-party call where the initiator mutes one party and removes another, both effective on
the audio, verified by a person on each leg. Then attempt to add a sixth party **with the browser check
bypassed** and show the server refusing. *Control: today that refusal is browser-only — show it
succeeding before the fix.*

---

### A · V15 · The consult has three exits, and the call record survives the hand-off

**Problem.** The consult bar offers complete or cancel (§7.2.5). The reference platform offers a third:
send the caller to voicemail. And a warm transfer splits the recording across two legs — if that is
true for us, nothing on screen says so.

**Build.**
1. A third exit on the consult bar: **send the caller to voicemail**.
2. **Find out whether our recording splits at the hand-off**, on a real call, and write the answer
   down. If it splits, the call record shows both legs joined, and the recording list says which part
   of the conversation each file holds.
3. Transfer-to-voicemail available from **both** screens and for any person target, not only a 3–5
   digit extension (§7.2.6).

**Where.** `stage-column.tsx:1208-1256`; the call-history writer; `fs-xml-api`.

**Test.** One traced warm transfer on **181**: the number of recording files it produced, named, and
the call record showing the legs joined. *Control: a blind transfer of the same shape, for comparison.*
Until the recording question is answered from a real call, it stays **UNVERIFIED — say so rather than
guessing.** That is the same discipline as V6.

---

## LANE B — COMPANY VOICEMAIL

### B · V16 · A mailbox that belongs to a team · **the item behind the owner's report** · gates V17–V19

**Problem.** Every "send to voicemail" in the product ends in a person's mailbox (§9.2.1), and in four
of five companies the main number belongs to a person — usually the account owner (§9.2.2). A message
left for the company is left in somebody's personal box.

**Build.** A mailbox that can be owned by **a main line, a department or a contact centre**, alongside
the personal one — the three scopes of §4.1. Minimum shape:

```
mailbox = { owner_type: 'user' | 'department' | 'queue' | 'main_line',
            owner_uuid, greeting_ref, notify, retention,
            /* leave the seam for phase two, cost nothing now: */
            assigned_to, resolved_at, resolution_note }
```

Plus the rule that makes a shared box work: **read state is shared.** One member opening a message
marks it read for the team.

**Where.** `default-api`; the switch's voicemail path (`functions.lua`, `voicemail_save()`);
`backend-patches/voicemail-light/`.

**Test.** A caller sent to a department's voicemail leaves a message that **every member of that
department can see, and no one outside it can**, on 181. *Control: show the same call today landing in
one individual's mailbox — name the person and the extension.*

---

### B · V17 · Company voicemail greetings, with the cascade and the lock

**Problem.** There is no company-level greeting and no lock over one (§9.2.6). Section 6 §3.2's trap
applies directly: a lock without a value freezes 60 people on "no" (§9.2.8).

**Build.**
1. **A company default voicemail greeting**, settable once and inherited by every line and person that
   has not set their own — Company → Office → User, narrowest wins.
2. **Default and Lock as two separate instructions**, with the screen saying plainly what each does.
3. **Per-line greeting slots** wired to the existing greetings library: open-hours welcome,
   closed-hours, hold-queue, voicemail. Adopt the published limits: **45 seconds**, **10 MB**.
4. **Show which level supplied the greeting that is in force.** Neither reference platform can answer
   this and our resolver already knows. It is the cheapest visible win in the section.

**Where.** `src/pages/admin-settings/company/company-voicemail.tsx`, `src/pages/greetings/`,
`src/lib/company-policy.ts`, `src/lib/voicemail-greeting.ts`.

**Test.** Set a company greeting and lock it: a person who had their own greeting now plays the company
one, and cannot change it. Then **unlock without changing the value** and confirm the person's own
greeting returns. *Control: today setting the company greeting has no effect on any call, because there
is nowhere to set one.*

---

### B · V18 · The voicemail email actually sends

**Problem.** Every piece exists and one hop is missing: `voicemail_save()` writes to disk and tells
nothing (§9.2.3). A patch is written and **NOT DEPLOYED** — and this project has lost a guard to
exactly that state before.

**Build.** Review `backend-patches/fs-xml-api/patch_vm_email.py` and `voicemail-email.lua` — **review
them, do not assume they are right**, the same instruction V3 carries. Then wire the notification so
it honours the settings that are already stored: `person` or fixed `address`, and **audio attached only
if explicitly chosen** (the default is off, deliberately — a voicemail can carry card numbers, and once
it is an attachment it is outside every retention rule this product has).

Adopt the suppression rules the reference platform publishes: **no email if there is no audio, if the
transcript is under 6 characters, or if the message is 5 seconds or shorter.** Note that 107 recordings
under 4,096 bytes were discarded in 14 days (V9) — the same class of thing.

**Where.** `backend-patches/fs-xml-api/`, `notification-api` on `127.0.0.1:3002`.

**Test.** A real message left on 181 produces an email to the address on the mailbox, within a minute,
carrying the transcript and **no** audio attachment. *Control: turn the notification off and confirm no
email arrives for a second message — and confirm the message itself still lands.*

---

### B · V19 · Make the company voicemail screen match what the switch does

**Problem.** The screen's own header comment is careful about which keys are real, which is admirable —
but a person reading the screen still cannot tell. And after V16–V18 half those notes become stale.

**Build.** Every card on the company voicemail screen carries an honest status: **Active** (the switch
acts on it), **In this app only** (the browser does the work and nothing behind it checks again), or
**Coming soon** (we have not built it). Update every one of them as V16, V17 and V18 land. The PIN is
the worked example: **stored, edited nowhere, checked by nothing** (§9.2.4).

**Where.** `src/pages/admin-settings/company/company-voicemail.tsx`.

**Test.** For each card, the badge matches a traced call on 181. *Control: at least one card is badged
"In this app only" or "Coming soon" and the trace agrees — if every card comes out Active, the audit
was not done.*

---

### B · V20 · The voicemail PIN and dial-in question — a decision, not a build

**Problem.** A PIN is stored and asked for by nothing; there is no dial-in retrieval path at all
(§9.2.4). `mod_voicemail` is not loaded, so none of this comes free (§9.2.5).

**Build.** One page for the owner answering three things, and **no code until they answer**:
1. Does anyone need to ring in and hear their messages, or is the app and the email enough?
2. If yes, that is a real build — a dial-in path, a PIN prompt, PIN storage and reset. It is not an
   afternoon.
3. If no, **remove the PIN field from every screen** rather than leaving a control that does nothing.

**Test.** An owner decision recorded, with a date, in the tracker. Same shape as V9.

---

## LANE C — STAYING UP

**Coordinate with the Part 2 team before starting.** Items B1–B9 of `PART-02-backup-redundancy.md`
cover backups, the restore rehearsal, monitoring and the rebuild runbook. **Do not build those again.**
Lane C is the call-path half that Part 2 does not cover.

### C · V21 · Say the four promises apart, and get the two numbers

**Problem.** "Redundancy and minimum downtime" is four different promises at four very different prices
(§5), and today the platform has none of them. Building the expensive one badly is worse than not
building it.

**Build.** One page for the owner: the four promises, what each costs, **the recommendation in §5
(backup and recovery before launch; redundancy as a second project; never promise zero downtime)** —
and the two numbers, **RTO and RPO**, written down as numbers. Confirm at the same time that launching
reverses the WONTFIX on P0-11, P0-12 and P0-13 (§10.2).

**Test.** Two numbers and one decision, recorded with a date. Every other item in this lane is sized by
them, so this is first.

---

### C · V22 · The switch configuration goes into git, Kamailio first

**Problem.** The dialplan, the FreeSWITCH config and the Kamailio config exist on exactly one disk
(§10.2). This is the same failure that nearly lost the source of five running services on 18 September.

**Build.** FreeSWITCH config, **Kamailio config**, the dialplan templates, the Lua scripts and the
systemd units into a repository with a remote. `fs-configuration-api` on **215** holds
`templates/callcenter.conf.xml` and `ivr.conf.xml`.

**Push first, tidy later. Backup comes before testing.** By file name, never `git add -A`.

**Test.** A fresh clone contains every file that differs from the vendor default, and
`git cat-file -p <commit>:<path> | diff - <path>` is identical for each. *Control: deliberately corrupt
one side and confirm the check notices. A check that always passes is not a check.*

---

### C · V23 · A written way to restart the switch without dropping every call

**Problem.** Everything is one box (§10.1). There is no drain, no maintenance window and no written
procedure, so every deploy that touches the switch is a gamble with live calls (§10.3.1).

**Build.** A **drain procedure**: stop Kamailio accepting new calls, wait for live channels to fall to
zero (or to an agreed floor), then restart. Plus an agreed **maintenance window** with the owner, and a
rule that a switch restart never happens outside it without the owner saying so.

**Test.** Run the drain on 181 with one call in progress: **that call completes normally**, and a new
call placed during the drain is refused cleanly rather than failing strangely. *Control: record the
live channel count before, during and after — 16 was the count observed on 18 September.*

---

### C · V24 · Find out what one box can carry

**Problem.** Capacity is unmeasured (§10.3.3). Nobody can answer "how many calls before it degrades",
which means nobody can answer "when do we need the second machine".

**Build.** A measured answer: concurrent calls against CPU, memory and audio quality, and the channel
limit that `apply-licence-channels.sh` implies — **named, with where it is set**. Write down the number
at which quality starts to go.

**Real calls cost real money and reach real phones.** Agree a test number and a budget with the owner
**before** any load test. Prefer internal extension-to-extension legs, which cost nothing, and use
external legs only to confirm the internal result.

**Test.** A number, with the method that produced it and the host it was measured on. *Control: the
same measurement at idle, so the load figure means something.*

---

### C · V25 · The call path is watched from outside

**Problem.** Nothing tells anyone the phones are down (§10.2). Part 2's B8 covers general monitoring;
this is the voice-specific half, and it is the one that fails first and most visibly.

**Build.** Three checks, **from outside 181** and **not running on 181**:
1. **SIP on 5060/5061 answers** — a real OPTIONS from elsewhere, not a port scan. This is the check
   that matters: FreeSWITCH can be perfectly healthy while Kamailio is down and **no phone can reach
   anything**.
2. **A registration succeeds** — synthetic, from a test account.
3. **The recording pipeline is moving** — the upload timer has run and the strand rate is not climbing
   past its usual ~2.3%.

**Test.** Stop Kamailio deliberately, in the agreed window, and confirm an alert reaches a phone.
*Control: with everything healthy, no alert fires for an hour.* Two people receive it, never one.

---

## 11. The order of work

**No dates and no day numbers here on purpose.** What matters is the order and what gates what, not a
calendar somebody has to defend. Work down this list; anything in the same band can run at the same
time.

**Band 1 — before anything else in the lane.**

| Lane | Item | Why it is first |
|---|---|---|
| — | **V1** (original brief) | Two fixes are deployed and unproven. Proving them is cheaper than anything else here |
| A | **V10** | Decides which screen is the product. Everything else in Lane A would otherwise be built twice |
| C | **V21** | The RTO and RPO numbers size every other item in Lane C |
| C | **V22** | The switch config exists on one disk. Until it is in git, every other item is built over a hole |

**Band 2 — the substance.**

| Lane | Items |
|---|---|
| A | V11 *(overlay only — see the note in V11)*, **V13** |
| B | **V16**, then **V18** |
| C | **V23**, **V25** |
| — | V2, V3, V7 from the original brief |

**Band 3 — completes the parity, none of it gates anything else.**

| Lane | Items |
|---|---|
| A | V12, V14, V15 |
| B | V17, V19, V20 |
| C | V24 |
| — | V4, V5, V9 from the original brief. V6 is investigation |

**The rule that replaces a schedule:** an item moves out of a band when **its test passes with its
control**, not when somebody says it is done, and not because a date arrived.

## 12. Contingency — what to cut if a role is not filled

**The owner confirmed all four roles on 21 September, so this section is a fallback, not the plan.**
If the UI engineer or the infrastructure person is not available, cut in this order rather than asking
the remaining people to cover every lane:

1. **Keep** V10, V13, V21, V22 whatever happens. V10 stops the work doubling; V13 is real money; V21
   is one conversation; V22 is the thing that stops a bad night becoming a lost platform.
2. **Keep** V16 and V18. V16 is the actual substance of the owner's voicemail report, and V18 is one
   missing hop with the patch already written.
3. **Cut to phase two:** V12, V14, V15, V17, V19, V20, V24. Say no and put them in phase two.
4. **V11 is the judgement call.** It is the item that makes the screen feel different, which is what the
   owner asked for — but it is the largest piece of UI work here and it is not a call-carrying
   defect. If there is no UI engineer, it moves.

## 13. What this team must NOT do

- **Do not restore FreeSWITCH without Kamailio.** FreeSWITCH listens only on `127.0.0.1`.
- **Do not rebuild anything in the "already works" table** of `PART-07-pbx-webrtc.md`. Read the board
  row first; several were "broken" on paper for weeks while carrying real traffic.
- **Do not rebuild Part 2's items** — B1–B9 belong to the infrastructure team. Coordinate.
- **Do not deploy.** The owner's developer performs every deploy, with the owner's written approval, and
  never while another team is deploying.
- Do not test anything on `142.93.121.121`.
- **Do not attempt true failover as part of this section.** A half-built failover that flips at the wrong moment drops
  every call in progress.
- **Real calls cost real money and reach real phones.** DIDs are genuinely billed — 11 nightly. Agree a
  test number and a budget with the owner before any load testing (V24).
- **Do not restart the switch outside the agreed window** once V23 exists.

## 14. What has already been built — status CLAIMED

Written by Claude on 21 September, in this repo on **215**. **Status CLAIMED. Not CONFIRMED, and not
live verified.** A second party must retest this from the real files and a real call before any of it
is believed, and the owner's developer performs the deploy.

| Item | What was built | File |
|---|---|---|
| **V12** | The console's transfer picker now searches **people, departments, contact centres and menus** in one box, grouped with the kind named on each row, plus a typed number. The old six-result cap is gone; results are capped per group so people cannot push every department off the list. Rows with no extension are dropped rather than offered and then failing | `src/pages/phone/console/stage-column.tsx` |
| **V13** (browser half) | The console now calls `canTransferTo` — it never did. The reason is shown under the buttons, not just as a disabled control, and it is re-checked at the moment of the press, not only when the button rendered. **The switch half of V13 is NOT built and is still the item that matters** | same file |
| **V15** (part) | The consult bar has its **third exit**: *Caller to voicemail*. It ends the consult, restores the caller, then sends them to the mailbox — in that order, because `handleTransfer` acts on whichever session is active, and during a consult that is the colleague's leg | same file |

**Automated gates that passed**, run on 215 on 21 September, exit code read directly and never through
a pipe: `npx tsc -b` → **0**; `npm run test:core` → **0** (9 tests, person-profile-fields 32 passed,
recording-policy 30 passed).

**What those gates do NOT prove:** that any of it works on a call. Nothing here has touched a switch.

**The three things that must be proven on 181 before this is believed:**

1. A live call transferred to a **department or queue extension** is answered by that team. *Control:
   the same transfer to a person still works.*
2. With `allow_external` stored as `false`, the console **shows the refusal** — and then, separately,
   that the switch refuses it too, which is the part that is not built.
3. **Caller to voicemail from a consult.** This one carries real risk: if the ordering is wrong the
   caller is dropped rather than shown an error. It is marked UNVERIFIED in the code comment. Prove it
   before anyone is told it works.

## 15. What I did not verify

I did not connect to **181**, did not run `fs_cli`, did not run `kamcmd`, and did not place a call.
I did not open the live site myself — **§6.1 is read from a screenshot the owner supplied on
21 September**, so it is evidence of what that screen looked like at that moment and evidence of
nothing the switch did. Every in-call defect in Lane A is in the *active* call state, which that
screenshot does not show, so **nobody should confirm or dismiss a Lane A item from it.**

- **Part 1** is quoted from `docs/pbx-feature-reference/_data/mod03.py` and `mod04.py`, captured from
  the reference platforms' own published documentation on **8 September**, with their source URLs in
  those files. Where they say NOT DOCUMENTED, I have not filled the gap with an opinion.
- **Part 2 §6–§9** I read myself, in this repo on **215**, on **21 September**. Every file and line is
  named and can be re-read. Where I state an absence I have given the control that proves the search
  works; §7.2.7 is the worked example.
- **Part 2 §10** is quoted from `docs/PLATFORM-MAP.md`, `docs/BACKUP-AND-RECOVERY.md` and
  `docs/launch-briefs/PART-02-backup-redundancy.md`. The newest measurement in them is **20 September**,
  the oldest 18 September. **Re-run anything you are about to depend on, with a control, before you
  build on it.**
- **Four rows of the original brief are CLAIMED or DEPLOYED and never independently retested** —
  CC-8, CC-9, CC-10 and P1-9. That is why V1 is first.
- I have **not** confirmed that `patch_vm_email.py`, `patch_transfer_context.py` or
  `patch_hold_when_no_agent.py` are correct or deployed. Several `backend-patches/*/README.md` files in
  this repo still open with **"NOT DEPLOYED"**. Review each one; do not assume.
