# Developer handover pack — the phone system

**The complete pack.** How calls, transfers, voicemail and staying up should work, where ours stands
today, every item with the test that proves it, how the work gets done, and the decisions needed to
start.

**21 September 2026** · For the development team · Thirteen sections, one document · **Nothing here is CONFIRMED**

---

## Scope, in one paragraph

Everything in this document is about **a live call and what a person can do to it** — answer it, hold
it, record it, hand it to someone else, bring someone else in, park it, or let it become a message —
and about **the machine underneath staying up while that happens**. It covers the browser softphone,
the desk phones, the switch that carries the audio, and the mailbox the caller lands in when nobody
answers.

**It does not cover** the contact-centre queue model, agent duty and breaks, campaigns, or billing.
Those are other sections. Where this document touches a queue it says so and stops at the boundary.

**Four roles are needed and the owner confirmed all four on 21 September:** a UI engineer, a
FreeSWITCH / Kamailio developer, an infrastructure person, and the existing VoIP engineer.

**One naming rule.** No competitor's product name appears anywhere in this codebase — not in screen
text, not in a comment, not in a branch name, not in a commit message. Throughout this document the
two products we measure ourselves against are **"the reference platform"** and **"the other reference
platform"**. Everything quoted from them is from their own published documentation, captured
8 September, and the sources are named in *What this is built on* at the end.

---

# 1 · The story — a call arrives, and everything that can happen to it

The fastest way to understand this section is to follow one call from the moment it rings to the
moment it becomes a message somebody has to answer. **Ten moments.** Each one shows a mechanism doing
its job — and says plainly where ours does not.

### 1\. The phone rings, and nobody is on duty

**How it should work.** A caller reaches a team where every agent is signed out. They hear a greeting
and hold music, and they wait — or they are offered a way out. What they must never hear is the line
simply dying.

**Today.** **The switch hangs up on them.** The setting "hold callers when no one is on duty" exists
on the screen, an admin can turn it on, and its only consumers feed a FreeSWITCH module that **is not
loaded** — `module_exists` returns false. A patch is written and has never been reviewed. Item **V3**.

### 2\. An agent answers, and the screen says whether it is recording

**How it should work.** The badge on the call screen tells the truth, in all four combinations of
"the company records by default" and "this person chose not to be recorded". If the switch is
recording, the badge is lit. If it is not, it is dark. There is no third possibility.

**Today.** **It can be wrong in at least two of the four.** The console reads the person's own setting
alone and never the company rule — the exact mistake the switch itself made until it was fixed on
20 September. This is why the owner believed the recording fix had failed when it had not. Item **V2**.

### 3\. The caller wants Sales

**How it should work.** The agent presses **Transfer**, types "sales", and sees Sales offered —
whether Sales is a person, a department, a contact centre or a menu — with the kind named on the row
so they can tell which one they are about to hand a live customer to.

**Today.** **They cannot do it at all.** Until 21 September the picker listed people with an extension,
capped at six results, plus a box to type a number. The single most ordinary transfer in any phone
system — putting somebody through to a department — had nowhere to go. Item **V12**, built on
21 September, **not yet proven on a call**.

### 4\. The agent wants to check before handing it over

**How it should work.** They press **Ask first**. The customer goes on hold, the colleague answers,
and the agent gets **three ways out**: complete the transfer, **send the customer to that colleague's
voicemail**, or drop the consult and go back to the customer.

**Today.** Two of the three. The consult bar was added on 5 September — before that the only way to
finish was to reopen Transfer and retype the target — but *send the customer to voicemail* was
missing. Item **V15**, third exit built on 21 September and **marked UNVERIFIED in the code**: if the
ordering is wrong the customer is dropped rather than shown an error.

### 5\. They need a third person on the call

**How it should work.** Press **Add**, pick somebody, and they are dialled and joined. One action.
Everyone on the call is listed, and each one can be muted or removed individually.

**Today.** Two controls and two mental models: **Add Call** places a second call and then needs a
separate **Merge**, while **Add User** only appears once you are already in a conference. The
five-person ceiling is enforced **in the browser only** — a limit only the browser knows is not a
limit. Item **V14**.

### 6\. The caller is parked for a colleague

**How it should work.** The call goes into a shared spot, the agent is free, and anyone can pick it up.

**Today.** **This works.** Built 5 September, with a parked-calls bar and `*7x` pick-up codes.
**Do not rebuild it.** It is recorded here because while writing this document I searched for it,
found nothing, and was one sentence away from reporting it missing — see *The rule about zeros* in §12.

### 7\. Nobody answers, and the caller leaves a message for the company

**How it should work.** **Every callable thing has its own mailbox.** A main line, a department and a
contact centre each have one, the whole team can see what was left, and when one person opens a
message it shows as read for everyone.

**Today — and this is the heart of the owner's complaint.** **There is only one kind of mailbox: a
person's.** Every "send to voicemail" in the product ends in an individual's box. Four of the five
companies that declared a main number declared one belonging to a person — three of them to their own
account owner on extension 1000. So a message left for the *business* lands in one person's private
mailbox. Item **V16**.

### 8\. Somebody ought to be told a message is waiting

**How it should work.** The message arrives, the light on the desk phone comes on, and an email goes
to whoever owns that mailbox with the transcript in it.

**Today.** **The light works** — built and proved live on 9 September. **The email never sends.**
Every other piece exists: the notification service is running and answering, its mail is configured,
and the switch already holds the address, the file and the duration at the moment the caller hangs up.
The one missing hop is that the save writes to disk and tells nothing. A patch is written and
**NOT DEPLOYED**. Item **V18**.

### 9\. An agent transfers a call to a number abroad

**How it should work.** If the company has turned off transfers outside the company, **the switch
refuses it**. The screen explains why before the agent tries, but the screen is the courtesy and the
switch is the gate.

**Today.** **Nothing refuses it.** One screen warned the agent and the other did not; neither ever
stopped anything, because the transfer leaves over SIP and the switch accepts it whatever the browser
thinks. The permission hook says so in its own header. DIDs on this platform are genuinely billed —
11 nightly — so this is real money. Item **V13**: the browser half was levelled up on 21 September,
**the switch half is not built and is the part that matters**.

### 10\. The machine is restarted

**How it should work.** New calls stop arriving, the calls in progress finish, and then the service
restarts. Everything needed to rebuild the machine exists somewhere else, and somebody is told within
minutes if it does not come back.

**Today.** **All of it is on one box, and none of those three things is true.** There is no drain, so
every restart drops every call in progress. The switch configuration is in git **nowhere**, so losing
the box loses the dialplan with it. Nothing watches the platform from outside, so nobody would be
told. Items **V21**, **V22**, **V23**, **V25**.

---

# 2 · Two flows, drawn out

Everything above sits on these two chains. Drawing them out is the quickest way to see where ours
breaks.

## A call is handed to somebody else

```
1.  WHAT KIND OF DESTINATION IS THIS?
    A person, a department, a contact centre, a menu, or an outside
    number. Each is reachable by its own extension.
    ✗ Until 21 Sep the picker offered people and raw numbers only.
                              |
                              v
2.  IS THIS AGENT ALLOWED TO SEND A CALL THERE?
    Outside the company, and abroad, are two separate permissions.
    THE SWITCH DECIDES. The screen only explains.
    ✗ Ours has no switch-side gate at all. One screen warned, one did
      not, and neither ever refused anything.
                              |
                              v
3.  BLIND, OR ASK FIRST?
    Blind: hand it over and drop out.
    Ask first: the caller goes on hold while the agent speaks to the
    colleague.
                              |
                              v
4.  IF ASK FIRST — HOW DOES IT END?
    Complete it, send the caller to that colleague's VOICEMAIL, or
    cancel and go back to the caller. THREE EXITS, NOT TWO.
    ✗ Ours had two until 21 Sep. The third is built and UNVERIFIED.
                              |
                              v
5.  WHAT HAPPENED TO THE RECORDING?
    A warm transfer may split the recording across two legs. If it
    does, THE CALL RECORD MUST SAY SO, or someone reviewing a
    complaint concludes half the conversation was deleted.
    ✗ Nobody has established which ours does. UNVERIFIED.
```

## A caller leaves a message

```
1.  WHOSE MAILBOX IS THIS?
    A person, a department, a contact centre, or the main line.
    EVERY CALLABLE THING HAS ONE.
    ✗ Ours has exactly one kind: a person's. A message left for the
      company lands in an individual's private box.
                              |
                              v
2.  WHICH GREETING PLAYS?
    The mailbox's own, else the company default. Open hours and closed
    hours are different recordings.
    ✗ Ours has no company-level greeting to fall back to.
                              |
                              v
3.  THE MESSAGE IS RECORDED AND STORED
    ✓ This works.
                              |
                              v
4.  THE LIGHT ON THE DESK PHONE COMES ON
    ✓ This works. Built and proved live 9 September.
                              |
                              v
5.  IS IT WRITTEN OUT AS TEXT?
    Company rule if locked, else the person's choice, else the
    company's, else on.
    ✓ This works, and is live.
                              |
                              v
6.  IS ANYBODY TOLD?
    An email to whoever owns the mailbox, carrying the transcript.
    ✗ NEVER SENDS. The save writes to disk and tells nothing. One hop.
                              |
                              v
7.  WHO CAN READ IT, AND WHEN DOES IT STOP BEING NEW?
    A team mailbox is read by the whole team, and one person opening
    it marks it read FOR EVERYONE.
    ✗ Nothing to attach this to, because there is no team mailbox.
```

---

# 3 · The single most important fact: there are two call screens

This is not a design preference. It is the root cause of most of §1.

| | **The overlay dialler** | **The unified console** |
|---|---|---|
| Where | `src/components/dialpad/` | `src/pages/phone/console/` |
| Mounted | **globally**, `src/layout/auth-layout.tsx:193` — on every signed-in page, plus the CRM and HubSpot embeds | at `/phone`, `src/router/index.tsx:104` |
| Transfer panel | `dialpad-transfer-list.tsx`, 521 lines | its own, inside `stage-column.tsx` |
| Controls when a second call starts | **Transfer and Add Call are hidden**, replaced by Transfer Now and Merge | unchanged; Merge is **disabled with a reason** |
| Controls in a conference | **Hold disappears** | unchanged |
| Checked transfer permissions | yes, in the browser | **no — not once** |
| Could send a caller to voicemail | no | yes |
| Newer work | — | park, the consult bar, the voicemail workflow |

**Both are live and they do not agree.** They share one call engine and then each writes its own
transfer screen on top. The recording-badge fault (§1.2) is one consequence. The permission gap
(§1.9) is a worse one.

**Nothing in the call-screen work should be built twice. Decide which screen is the product first** —
item **V10**, and it gates the rest.

> **A correction, recorded rather than quietly fixed.** An earlier draft of this pack aimed the
> "controls must stop moving" item at the **console**. That was wrong: the console already renders
> every control every time and disables what does not apply with a reason in the tooltip. Count of the
> `hidden` class in the console: **0**. **Control:** the same count in the overlay's connected screen
> is **6**, so the search finds it where it exists. The reflow problem is the overlay's alone. This is
> the fourth time on this project a fault has been pinned on the wrong file.

---

# 4 · What the live screen shows

The owner supplied a screenshot of **`https://unified.mycountrymobile.com/phone`** on 21 September.
Read from an image, so it is evidence of what that screen looked like at that moment and evidence of
nothing the switch did.

- **Three zones as designed** — call list │ softphone stage │ intelligence panel. The console is a
  finished-looking product, which argues for **V10** resolving in its favour.
- **Ready state: `WebRTC · registered`, extension `1000`.** Registration through Kamailio is working
  for that account. And note the extension — **1000** is the same one four of five companies pointed
  their main number at, which is precisely the mailbox problem in §1.7.
- **Tabs: Calls · Recordings · Voicemails.** Personal visual voicemail exists and is reachable. There
  is no team or queue equivalent anywhere on the screen.
- **The panel says "Live transcription isn't connected yet."** This is the right house style, and
  item **V19** should copy it: say plainly what is not connected instead of showing a dead control.

**The stage in the screenshot is idle.** Every fault in §1.3, §1.4, §1.5 and §1.9 appears only once a
call is connected. **Nobody should confirm or dismiss any call-control item from that image.**

---

# 5 · Transfer — four destinations, two modes, three exits

**The destinations.** One search box over: **a person** · **a department** · **a contact centre** ·
**the main line or a menu** · **an outside number** · and **straight to a person's voicemail**,
which the reference platform describes as routing the caller *"directly to the recipient's voicemail
greeting"*, with no ringing first.

A fact that makes this cheap: **departments, contact centres and menus each carry an `extension` of
their own.** So handing a call to a team is the same REFER that already works for a person. Only the
picker was missing.

**The modes.** *Transfer now* hands it over and drops out. *Ask first* puts the caller on hold while
the agent speaks to the colleague.

**The three exits from a consult**, in the reference platform's own words: *"you can choose to
complete the transfer, send the caller to voicemail, or end the call."*

**Two honesty points to copy.** First, recordings may be **per leg**, so a warm transfer can produce
two files rather than one — if that is true for us, the call record must say so. Second, the other
reference platform gates blind and warm transfer with **two separate permissions**; we have one
company-wide switch. Matching that is out of scope for version one. Knowing it exists is not.

---

# 6 · Adding a person

The reference platform: *"Select Add+ > Enter a contact's name or phone number > Press Enter to add
them to the call ... the additional caller appears in the list of active calls — hold, mute, or
transfer as necessary."*

Three requirements fall out of that one sentence, and we meet none cleanly:

1. **One action, not two.** Add → pick → dialled and joined. No separate merge step for the ordinary case.
2. **A participant list you can act on** — every party visible, each individually mutable and removable.
3. **A ceiling the server enforces.** Ours is five and lives only in the browser.

The other reference platform builds a conference by **merging conversations**, so everything stays
under one identifier and its recordings and analytics survive. We dial extra legs. That is an
acceptable choice — it just means **the call record has to stitch the legs back together**, or one
three-way call becomes three unrelated rows in the reports.

---

# 7 · Voicemail is three mailboxes, not one

**The model.** The other reference platform separates three scopes and guards each with its own
permission: a **user** mailbox, a **group** mailbox, and a **queue** mailbox. The reference platform
says the same in plainer words: *"All Departments, Main Lines and Call Centers have the ability to
include a voicemail"*, and adds the rule that makes a shared box usable: *"once a voicemail is read by
an agent or operator of the group, this will be marked READ for all users."*

**We have one scope: the person.** That is the gap.

**The greeting slots** are per line and per state, not one recording per company: open-hours welcome,
closed-hours, hold-queue, delay, **voicemail**, and the recording notice. Published limits worth
adopting: **45 seconds** for a voicemail greeting, **10 MB** for an uploaded file. A warning worth
copying too — the default greeting **reads the line's own name aloud**, so a badly named line says so
to every caller.

**The cascade.** Voicemail settings are scoped settings: **company → office → person, narrowest
wins.** And the rule that decides everything:

> **Default, Lock and Required-value are three different instructions.** A lock on its own sets no
> value — it freezes each person exactly where they already are. An admin who wants one company
> greeting everywhere needs **two** instructions: a value at company level, **and** a lock.

This is not theory here. **60 of 64 people** on the cluster have "write messages out as text" stored
as `NO`. An admin who locks the company rule without also setting its value locks all 60 into "no",
permanently, while the screen says "Locked".

**Phase two, and say no for now:** assigning a team voicemail to an agent, resolution notes, and the
reports built on them. It is the strongest feature in this area on the reference platform. Do not
build it now — but do not design the team mailbox in a way that forbids it later. An owner column and
a resolved-at column cost nothing today.

---

# 8 · Staying up — four promises at four very different prices

The owner asked for *"redundant capacity and backup plan proper so minimum downtime."* That is one
sentence containing four promises. Naming them apart is the most useful thing this section can do.

| Promise | Plain English | What it costs |
|---|---|---|
| **Backup** | if it is destroyed, we can get it back | Low — a nightly job and one rehearsal |
| **Recovery** | we know how to rebuild it, and how long that takes | Low — a written runbook and one dry run |
| **Redundancy** | a second one takes over when the first fails | **High** — a second switch, a second database, a shared media path |
| **Zero downtime** | nobody notices anything | **Highest**, and never fully achievable for live calls |

**My recommendation, and the owner decides:** buy the first two before launch, plan the third as a
separate project, and promise the fourth to nobody. Today the platform has **none of the four**.
Going from nothing to tested backups and a written recovery plan removes most of the real risk. Doing
redundancy badly is worse than not doing it: a half-built failover that flips at the wrong moment
drops every call in progress.

**Two numbers to write down before anything is built.** *"The phone system has died — how long may it
stay dead?"* and *"how much are we willing to lose?"* Today the honest answers are **unknown**, and
**everything since the last thing anyone happened to copy**.

**Five rules that hold whatever is chosen.**

1. **The monitor cannot live on the box it watches.** If it runs on the same machine and that machine
   dies, the monitoring dies with it and nobody is told.
2. **Check from outside.** A check that asks the server whether it is well tests the server's opinion.
3. **A backup nobody has restored from is not a backup** — and prove the check can *fail*.
4. **Two people receive every alert.** One person is a single point of failure in the same way one
   server is.
5. **Voice fails differently from web.** A web request retries and nobody notices. A dropped call is
   gone, and somebody was talking.

**And the fact under all of it:** everything runs on **one machine** — every API, FreeSWITCH in
Docker, **Kamailio as the public SIP edge**, MySQL, MongoDB, Postgres and Redis. **FreeSWITCH listens
only on `127.0.0.1`. A rebuild that restores FreeSWITCH without Kamailio produces a switch no phone
can reach.**

---

# 9 · The functionality register

Six areas. Every function this part of the product needs, the state it is in today, and the work that
closes it. **Where a state was measured it names its evidence. Where it was not, it says so** — an
unproven claim presented as a finding is the failure this project keeps repeating.

**WORKS** built and behaving · **PARTIAL** built, not finished or not wired · **BROKEN** built, and it
does the wrong thing · **MISSING** no screen, no field · **UNPROVEN** code exists, nobody has made it
refuse · **CLAIMED** built, not yet retested by anyone else · **DEPLOYED** on the live site, and proven
to be there — but **not proven on a call**

> **Updated after the deploy of 21 September, 10:27 UTC** — commit `a1c42fa4`, entry bundle
> `index-BInZWdSb.js`, logged. Verified by fetching the live site's own chunks: every new screen's text
> present, the old screen's text absent, with an invented string returning 0 and a known word returning
> 15 to prove the search worked. **DEPLOYED is gate 5. Gate 6, live verified, still needs a phone call.**

## A · The in-call control surface

| Function | How it should work | State | What to build |
|---|---|---|---|
| The control bar, console | Same controls, same places, all call long. What does not apply is disabled with a reason, never hidden | **DEPLOYED** 21 Sep | Rebuilt from eleven tiles to **six** — Mute, Hold, Transfer, Add, Keypad, More — with the rest behind More |
| The control bar, overlay | The same | **BROKEN** — unchanged | **V11** — still hides Transfer and Add Call at a second call, and Hold in a conference. Only its **Add** now opens the new screen |
| Hangup | Separate from the grid, and the only red thing on screen | **BROKEN** (overlay) | **V11** — it is a tile among Notes and Keypad, placed by `col-start-2` |
| One vocabulary | Two controls: Transfer, and Add | **BROKEN** | **V11** — five labels for two ideas: Transfer, Transfer Now, Add Call, Add User, Merge |
| Hold, mute, speaker, keypad | Always available on a connected call | **WORKS** (console) · **PARTIAL** (overlay) | **V11** — Hold is not rendered at all in an overlay conference |
| Call park | Park to a shared spot, pick up from a bar or by dialling the slot | **WORKS** | — built 5 Sep. **Do not rebuild** |
| Recording badge | Matches the switch in all four combinations of company rule and personal choice | **another session's fix is now live** (`8cbfbd34`, carried in by the 10:21 deploy) | **V2** — I have **not** verified it. Somebody must check all four combinations before it is believed |
| Recording toggle | Starts and stops recording, and the screen reflects what the switch did | **PARTIAL** | Sends the `*2` / `*3` feature codes and keeps its own optimistic state, which is part of why the badge lies. Folded into **V2** |

## B · Transfer

| Function | How it should work | State | What to build |
|---|---|---|---|
| Blind transfer | Hand it over, drop out | **WORKS** | — reaches the switch, `handleTransfer` |
| Warm transfer (ask first) | Caller on hold, agent speaks first | **WORKS** | — consult bar added 5 Sep |
| Transfer to a person | By name or extension | **WORKS** | — |
| **Transfer to a department, contact centre or menu** | The same picker, kind named on the row | **DEPLOYED** 21 Sep | **V12** — on the site. **The live-call test is still owed**: does a call transferred to a queue reach an agent of that queue? |
| Transfer to an outside number | Allowed or refused by company rule | **WORKS** as a dial · **BROKEN** as a rule | **V13** |
| **Transfer permission enforced** | The switch refuses it | **MISSING** | **V13** — the switch half. This is the item that matters and it is not built |
| Transfer permission explained | The screen says why, before they try | **DEPLOYED** 21 Sep | **V13** browser half. Both screens now check. **This is a courtesy, not a gate** |
| Transfer straight to voicemail | Caller goes to the mailbox without ringing | **PARTIAL** | **V15** — console only; the overlay, which is on every other page, has none |
| The third consult exit | Complete · to voicemail · cancel | **DEPLOYED, UNVERIFIED** | **V15** — on the site and untested on a call. **Failure mode is a dropped caller, not an error message.** Prove it before anyone relies on it |
| Recording across a hand-off | The call record says which file holds which part | **UNPROVEN** | **V15** — nobody has established whether ours splits |

## C · Adding a person

| Function | How it should work | State | What to build |
|---|---|---|---|
| Add a third party | One action: pick, dial, join | **DEPLOYED** 21 Sep | One **Add**, a visible keypad, contact match by number, and the join happens automatically once they answer. **The automatic join is the thing to test first** |
| Participant list | Everyone visible | **DEPLOYED** 21 Sep | A roster on the call screen: name, number, how long each person has been on, You / Host |
| Remove one party | Per participant | **DEPLOYED** 21 Sep | **Drop** works per person, and warns when only two remain, because that ends the call |
| Mute or hold one party | Per participant | **MISSING** | **V14** — no socket event exists. Shown greyed with the reason |
| The ceiling | Enforced by the server | **BROKEN** | **V14** — five, still browser-only. Now at least **visible** on screen as "n of 5" |
| Hold during a conference | Available | **BROKEN** (overlay) | **V11** / **V14** |
| Legs stitched in the call record | One conversation, not three rows | **UNPROVEN** | **V14** — we dial extra legs, so this has to be done deliberately |

## D · Voicemail

| Function | How it should work | State | What to build |
|---|---|---|---|
| A person's mailbox | Records, stores, plays back | **WORKS** | — |
| Visual voicemail | A list you read and play in any order | **WORKS** | — the Voicemails tab |
| **A department's / contact centre's / main line's mailbox** | Every callable thing has one | **MISSING** | **V16** — the substance of the owner's report |
| Shared read state | One person opens it, it is read for the team | **MISSING** | **V16** — nothing to attach it to yet |
| Message-waiting light | The lamp on the desk phone | **WORKS** | — built and proved live 9 Sep. **Do not rebuild** |
| Voicemail to text | Company rule when locked, else the person's, else the company's, else on | **WORKS** | — live since 10 Sep |
| **Email when a message arrives** | To whoever owns the mailbox, with the transcript | **BROKEN** | **V18** — every piece exists; the save writes to disk and tells nothing. Patch written, **NOT DEPLOYED** |
| Attach the audio to that email | Off unless explicitly chosen | **PARTIAL** | **V18** — the setting is stored and correct; nothing sends |
| Company default greeting | Set once, inherited, lockable | **MISSING** | **V17** |
| Per-line greeting slots | Open hours, closed hours, hold, voicemail | **PARTIAL** | **V17** — a greetings library exists; the slots are not wired to a cascade |
| Voicemail PIN | Asked for when someone rings in to collect | **BROKEN** | **V20** — stored, edited nowhere, **checked by nothing**. There is no dial-in path at all |
| Honest status on the admin screen | Each card says whether the switch acts on it | **PARTIAL** | **V19** |
| Retention | Cascades company → office → person | **PARTIAL** | Company-wide only. Boundary with Section 6 — do not build it twice |

## E · The call path

| Function | How it should work | State | What to build |
|---|---|---|---|
| WebRTC registration | A browser registers through Kamailio and can call | **WORKS** for the account in the screenshot | **V7** — prove it for a *new* customer, end to end |
| Desk phone provisioning and registration | Same, on a real handset | **UNPROVEN** | **V7** |
| Audio both ways, hold, transfer, DTMF | On a handset and in a browser | **UNPROVEN** | **V7** |
| Hold callers when nobody is on duty | Hold treatment, not a hangup | **BROKEN** | **V3** — its consumers feed a module that is **not loaded** |
| Ring strategies | Five choices produce five behaviours | **CLAIMED, deployed 20 Sep** | **V1** — never proven on a call. Control: three of five behaved identically before the fix |
| A person's own recording choice | Honoured against a company default | **CLAIMED, deployed 20 Sep** | **V1** — never proven on a call |
| Skills on a routed call | The skill suffix survives to the switch | **BROKEN** | **V5** — the term appears **0** times in the running binary and its source; control **57** for a common one |
| Campaign number released after use | Reusable by the next campaign | **BROKEN** | **V4** — routing works, nothing releases it |
| Which command makes callee-leg recordings | Known and written down | **UNPROVEN** | **V6** — one candidate provably never runs (**0 of 232**), another is never invoked |
| Emergency calling | We can answer where it goes and what is presented | **UNPROVEN** | **V8** — no longer a launch blocker by the owner's decision, still an unanswered question |
| Recordings reaching storage | Uploaded and linked | **WORKS** | — 666 in 14 days. **Do not rebuild.** ~2.3% strand locally — see **V25** |
| Very short recordings discarded | A deliberate rule the owner knows about | **WORKS, undisclosed** | **V9** — 107 under 4,096 bytes in 14 days. Needs a decision, not a fix |

## F · Staying up

| Function | How it should work | State | What to build |
|---|---|---|---|
| Database backup | Nightly, encrypted, off the box | **MISSING** | Part 2's **B1** — not this team. Coordinate |
| **Switch configuration in git** | Dialplan, FreeSWITCH **and Kamailio** | **MISSING** | **V22** |
| A rebuild runbook | Someone who has never seen it can follow it | **MISSING** | Part 2's **B7**, plus **V22** for the call path |
| Drain before restart | Calls in progress finish | **MISSING** | **V23** |
| A maintenance window | Agreed, and honoured | **MISSING** | **V23** |
| Known capacity | How many calls before quality goes | **MISSING** | **V24** |
| Monitoring from outside | SIP answers, a registration succeeds | **MISSING** | **V25** |
| Alerting to two people | Never one | **MISSING** | **V25**, with Part 2's **B8** |
| Redundancy / failover | A second one takes over | **MISSING** | **Out of scope — see §8 and decision 6** |

---

# 10 · What to build, in order

No dates and no day counts — the team sizes its own work. What is fixed is the **order**, because
breaking it wastes effort or causes an outage. Nothing in a later group starts until the group before
it is landing.

## First — cheap, and everything else is safer once they are done

- **V1** — Live-verify the two fixes already deployed and never proven: ring strategy, and a person's
  own recording choice. **Cheaper than anything else in this pack.**
- **V10** — Decide which call screen is the product. One page. **Everything in the call-screen lane
  would otherwise be built twice.**
- **V21** — Say the four promises apart with the owner and get the two numbers. One conversation.
- **V22** — Get the switch configuration into git, **Kamailio first**. It exists on one disk today.

## Second — the work with the most behind it

- **V16** — A mailbox that belongs to a team. **This is the owner's actual complaint.**
- **V13** — The switch-side transfer gate. Real money.
- **V18** — Make the voicemail email send. One missing hop, patch already written.
- **V2** — Make the recording badge tell the truth.
- **V3** — Make "hold callers when nobody is on duty" do something.
- **V23** — A written way to restart the switch without dropping every call.
- **V25** — Watch the call path from outside.
- **V7** — Prove a new customer can get a desk phone and a browser working, end to end.

## Third — completes the parity, none of it gates anything else

- **V11** — The overlay's control bar. *Read the correction in §3 first: if V10 picks the console,
  this shrinks to cutting the overlay down to a status strip.*
- **V12**, **V15** — Finish and **prove** what was built on 21 September.
- **V14** — Add a person as one action, with a list you can act on.
- **V17**, **V19** — Company voicemail greetings, and honest labels on the screen.
- **V4**, **V5** — Campaign number release, and skills reaching the switch.
- **V24** — Measure what one box can carry.

## Decisions, not builds

- **V8** — Emergency calling. Investigate and write the answer down.
- **V9** — Tell the owner 107 very short recordings were discarded, and ask whether that is wanted.
- **V20** — Voicemail PIN and dial-in: **is it needed at all?** If not, take the dead field off the screens.

## Investigation, and it can slip

- **V6** — Settle which command makes callee-leg recordings. **Until it is settled, say UNVERIFIED
  rather than guessing.**

---

**Before any of it.** A screen is not finished when the code is written. It is finished when a second
person has retested it against the real system **with a control**, it is installed, and somebody has
made a real phone call through it. Every claim names the machine its evidence came from. **No builder
marks their own work confirmed.**

---

# 11 · Every item, with the test that proves it

An item is finished when **its test passes with its control** — not when the code is written, not when
it is pushed. **V1–V9 come from `docs/launch-briefs/PART-07-pbx-webrtc.md` and are unchanged.**

## FIRST — cheap, and everything is safer once they are done

### V1 · Prove the two fixes that are already deployed

**Problem.** Ring strategy and a person's own recording choice were both fixed and installed on
20 September. **Neither has ever been proven on a call.** Building on top of an unproven fix is how
this project has wasted whole weeks.

**Build.** Nothing. Place calls.

**Test.** Call a ring group set to each of the five strategies and show **five different behaviours**
in the switch console. *Control: before the fix, three of the five behaved identically.* Then: a
person who chose "do not record" is **not** recorded in a company that records by default. *Control:
a colleague who made no such choice **is** recorded on the same kind of call.*

### V10 · Decide which call screen is the product · *gates the whole call-screen lane*

**Problem.** Two screens are live and disagree (§3). Either everything gets built twice, or the two
copies drift apart again.

**Build.** A one-page written decision. **Recommendation: the console.** The owner pointed at
`/phone` on 21 September, and the newer work already lives there. The overlay then becomes a
**call-status strip** — answer, hangup, mute, and a button that opens the console. **Do not delete the
overlay:** it is mounted in `auth-layout.tsx:193` and in the CRM and HubSpot embeds, so deleting it
removes calling from those.

**Test.** Every in-call control on the overlay either does exactly what the console's does, or is
gone. *Control: before this work the permission check appeared **2** times in the overlay's transfer
list and **0** times in the whole console directory. Afterwards the two paths agree, whatever the
number is.*

### V21 · Say the four promises apart, and get the two numbers

**Problem.** "Redundancy and minimum downtime" is four promises at four prices (§8), and we have none
of them. Building the expensive one badly is worse than not building it.

**Build.** One page for the owner: the four promises, what each costs, the recommendation in §8, and
the two numbers written down as numbers. Confirm at the same time that launching reverses the earlier
decision to accept no backups.

**Test.** Two numbers and one decision, recorded with a date. Every other staying-up item is sized by
them, so this is first.

### V22 · The switch configuration goes into git, Kamailio first

**Problem.** The dialplan, the FreeSWITCH config and the Kamailio config exist on **exactly one disk**.
This is the same failure that nearly lost the source of five running services on 18 September.

**Build.** FreeSWITCH config, **Kamailio config**, dialplan templates, the Lua scripts and the systemd
units into a repository with a remote. **Push first, tidy later — backup comes before testing.** By
file name, never `git add -A`.

**Test.** A fresh clone contains every file that differs from the vendor default, and each one is
byte-identical to the live copy. *Control: deliberately corrupt one side and confirm the check
notices. **A check that always passes is not a check.***

## SECOND — the work with the most behind it

### V16 · A mailbox that belongs to a team · *the owner's actual complaint*

**Problem.** Every "send to voicemail" ends in a person's box. Four of five companies pointed their
main number at a person — three at their own account owner on extension 1000. **A message left for the
business lands in somebody's private mailbox.**

**Build.** A mailbox owned by a **main line, a department or a contact centre**, alongside the personal
one. Minimum shape — and leave the phase-two seam in, because it costs nothing today:

```
mailbox = { owner_type: 'user' | 'department' | 'queue' | 'main_line',
            owner_uuid, greeting_ref, notify, retention,
            assigned_to, resolved_at, resolution_note }
```

Plus the rule that makes a shared box work: **read state is shared.** One member opens a message and
it is read for the team.

**Test.** A caller sent to a department's voicemail leaves a message **every member of that department
can see, and nobody outside it can.** *Control: show the same call today landing in one individual's
mailbox — name the person and the extension.*

### V13 · The transfer gate, where it actually counts · *security*

**Problem.** One screen warned, the other did not, and **neither ever refused anything** — the REFER
leaves over SIP and the switch accepts it regardless. The permission hook says exactly this in its own
header. DIDs are genuinely billed, 11 nightly.

**Build.** Two halves, and **the switch half is the item.** On the switch: refuse a transfer leg to an
outside or international number when the company's stored flags say so. In both screens: keep the
browser check as what it is — an explanation before the agent tries. **Keep the existing rule that a
missing company record allows everything**; reading "no record" as "deny" would take transfers away
from every tenant that never opened the page.

**Test.** With the external-transfer flag stored as `false`, a transfer outside the company is refused
**by the switch**, proven in the log. *Control: the same call with the flag `true` completes and
reaches the number.* Then **remove the browser check temporarily** and confirm the refusal still
happens. **If it does not, this item is not done.**

### V18 · Make the voicemail email send

**Problem.** Every piece exists — the notification service answers, its mail is configured, and the
switch holds the address, the file and the duration when the caller hangs up. **The one missing hop is
that the save writes to disk and tells nothing.** A patch is written and **NOT DEPLOYED**, and this
project has lost a guard to exactly that state before.

**Build.** **Review the patch — do not assume it is right.** Then honour the settings already stored:
send to the person or to one fixed address, and **attach the audio only if explicitly chosen** — the
default is off deliberately, because a voicemail can carry card details and an attachment sits outside
every retention rule this product has. Adopt the published suppression rules: no email when there is
no audio, when the transcript is under six characters, or when the message is five seconds or shorter.

**Test.** A real message produces an email carrying the transcript and **no** audio attachment.
*Control: turn the notification off, leave a second message, confirm no email arrives — and confirm
the message itself still lands.*

### V2 · Make the recording badge tell the truth

**Problem.** The badge reads the person's own setting **alone** and never the company rule. It can be
wrong in at least two of the four combinations. This is why the owner believed the recording fix had
failed when it had not.

**Build.** Read both, exactly as the switch now does.

**Test.** The badge matches the switch's real decision in **all four** combinations. *Control: today it
is wrong in at least two of them — show which two before you change anything.*

### V3 · Make "hold callers when nobody is on duty" do something

**Problem.** Its only consumers feed a FreeSWITCH module that **is not loaded**. The control is inert.

**Build.** Either load the module or reroute the behaviour. **A patch exists — review it, do not assume
it is right.**

**Test.** Call a queue with zero agents on duty: the caller hears **hold treatment, not a hangup**.
*Control: `module_exists` now returns true, or the alternative path is named and traced in the log.*

### V23 · Restart the switch without dropping every call

**Problem.** Everything is one box. There is no drain, no maintenance window and no written procedure,
so **every restart is a gamble with live calls**.

**Build.** A drain: stop accepting new calls, wait for live channels to fall to zero or an agreed
floor, then restart. Plus a maintenance window agreed with the owner, and a rule that a switch restart
never happens outside it without the owner saying so.

**Test.** Run the drain with one call in progress: **that call completes normally**, and a call placed
during the drain is refused cleanly rather than failing strangely. *Control: record the live channel
count before, during and after — 16 was the count observed on 18 September.*

### V25 · Watch the call path from outside

**Problem.** Nothing tells anybody the phones are down. **FreeSWITCH can be perfectly healthy while
Kamailio is down and no phone can reach anything.**

**Build.** Three checks, **from outside the box and not running on it**: SIP answers a real request;
a synthetic registration succeeds; the recording pipeline is still moving and the strand rate is not
climbing past its usual ~2.3%.

**Test.** Stop Kamailio deliberately, in the agreed window, and confirm an alert reaches **a phone**.
*Control: with everything healthy, no alert fires.* **Two people receive it, never one.**

### V7 · A new customer can actually make calls

**Problem.** Registration is proven for one existing account and nothing else. Provisioning, a real
handset, audio both ways, hold, transfer and DTMF are all unproven for somebody new.

**Build.** Whatever the walkthrough exposes.

**Test.** Section 4's manual script passes **on a real handset and in a browser**, with the machine
named in the result.

## THIRD — completes the parity

### V11 · The overlay's control bar stops moving · *read §3 first*

**Problem.** On the overlay, Transfer and Add Call are **hidden** when a second call starts, and Hold
is not rendered at all in a conference. Five labels cover two ideas. Hangup is a tile among Notes and
Keypad.

**Build.** A fixed bar — Hold · Mute · **Transfer** · **Add** · Keypad · Record. What does not apply is
**disabled with a reason**, never removed. Hangup leaves the grid and becomes the only red thing on
screen. **If V10 picks the console, this reduces to cutting the overlay down to a status strip.
Do not rebuild the console's bar — it already does this.**

**Test.** One screen recording of an overlay call: connected → second call → conference → back to one.
**No control moves or disappears at any point.** *Control: the same recording today shows Transfer and
Add Call vanishing at the second call, and Hold vanishing at the conference.*

### V12 · Transfer reaches a team · *built 21 Sep, CLAIMED*

**Problem.** The picker offered people with an extension, capped at six, plus a typed number.
"Put me through to Sales" had nowhere to go.

**Build.** One search box over people, departments, contact centres, menus and an outside number,
grouped with the kind named on the row, cap removed. **Done in the browser on 21 September.** The
switch half remains: confirm a REFER to each kind routes correctly, and **if one does not, say which
and stop — do not guess.**

**Test.** A live call transferred into a call queue is **answered by an agent of that queue**, traced
on the switch. *Control: the same transfer to a person still works.*

### V15 · Three exits from a consult, and the recording question · *partly built, UNVERIFIED*

**Problem.** The consult offered complete or cancel. The third exit — send the caller to voicemail —
was missing. And nobody knows whether our recording splits across a warm transfer.

**Build.** The third exit **(built 21 September, and marked UNVERIFIED in the code — its failure mode
is a dropped caller, not an error message)**. Then: establish on a real call whether the recording
splits, and if it does, make the call record say which file holds which part. Transfer-to-voicemail on
**both** screens.

**Test.** One traced warm transfer: the number of recording files it produced, named, and the call
record showing the legs joined. *Control: a blind transfer of the same shape, for comparison.* **Until
a real call answers the recording question it stays UNVERIFIED — say so rather than guessing.**

### V14 · Add a person as one action

**Problem.** Two controls, two mental models, a browser-only ceiling, and no way to mute or remove one
party.

**Build.** Add → pick → dialled and joined. A participant list with **per-participant mute and
remove**. **The server enforces the ceiling** and the browser shows the same number the server holds.
Hold works in a conference.

**Test.** A three-party call where the initiator mutes one party and removes another, **both effective
on the audio**, verified by a person on each leg. Then try to add one past the ceiling **with the
browser check bypassed** and show the server refusing. *Control: show that same attempt succeeding
before the fix.*

### V17 · Company voicemail greetings, with the cascade and the lock

**Problem.** There is no company-level greeting and no lock over one. And the trap in §7 is live here:
60 of 64 people have "write messages out as text" stored as `NO`, so a lock without a value freezes
all 60 into "no".

**Build.** A company default greeting inherited by anyone who has not set their own. **Default and Lock
as two separate instructions**, with the screen saying plainly what each does. Per-line slots wired to
the greetings library, with the published limits — **45 seconds**, **10 MB**. And **show which level
supplied the value in force**: no platform in this market does, and our resolver already knows.

**Test.** Set a company greeting and lock it: a person who had their own now plays the company one and
cannot change it. Then **unlock without changing the value** and confirm their own greeting returns.
*Control: today setting a company greeting changes nothing on any call, because there is nowhere to
set one.*

### V19 · Make the voicemail screen match what the switch does

**Problem.** A reader of the screen cannot tell which controls are real. After V16–V18, half the
existing notes go stale.

**Build.** Every card carries an honest status — **Active** (the switch acts on it), **In this app
only**, or **Coming soon** — updated as each item lands. Copy the wording style already used for live
transcription (§4). The PIN is the worked example: stored, edited nowhere, **checked by nothing**.

**Test.** For each card, the badge matches a traced call. *Control: at least one card comes out "In
this app only" or "Coming soon" and the trace agrees. **If every card comes out Active, the audit was
not done.***

### V4 · Release a campaign number after use

**Problem.** The routing works and **nothing ever releases it**, so the number cannot be reused.

**Build.** Release it when the campaign ends.

**Test.** The number is used by the next campaign. *Control: show the before state — today it is not
released.*

### V5 · Let a skill survive to the switch

**Problem.** The config service has no concept of a skill: the term appears **0** times in the running
binary and **0** times in its source. *Control: a common term appears **57** times, so the search
works.* The caller's skill suffix is dropped. **The source is `fs-configuration-api`, not `-manager` —
two earlier searches failed on the name alone.**

**Build.** Teach it about skills.

**Test.** A non-zero count in the rebuilt binary *(control: the common term still **57**)*, and a
skill-routed call **reaches the right agent**.

### V24 · Measure what one box can carry

**Problem.** Nobody can say how many calls it takes before quality goes, so nobody can say when a
second machine is needed.

**Build.** Concurrent calls against CPU, memory and audio quality, and the channel limit **named, with
where it is set**.

**Test.** A number, with the method that produced it and the machine it was measured on. *Control: the
same measurement at idle, so the load figure means something.* **Real calls cost real money and reach
real phones — agree a test number and a budget with the owner first, and prefer internal legs, which
cost nothing.**

## DECISIONS, NOT BUILDS

### V8 · Emergency calling

No longer a launch blocker by the owner's decision, but still an unanswered question a customer will
ask. **Write down three things:** where the call goes, what address is presented, and what the caller
hears. There is existing emergency-call code in the frontend whose behaviour has never been audited.
**If the lawyer engaged separately says an obligation exists, this reopens as a blocker.**

### V9 · The very short recordings

**107 recordings under 4,096 bytes — about a tenth of a second — were discarded in 14 days.** This is
deliberate and correct behaviour by the uploader. **Nobody has told the owner it happens.**
**Test:** an owner decision, recorded with a date.

### V20 · The voicemail PIN and dial-in

A PIN is stored, editable nowhere, and **checked by nothing**; there is no dial-in path at all, and the
voicemail module is not loaded so none of it comes free. **Answer one question:** does anyone need to
ring in and hear their messages? If yes, it is a real build — a dial-in path, a prompt, storage and
reset. **If no, take the dead PIN field off every screen** rather than leaving a control that does
nothing. **No code until the owner answers.**

## INVESTIGATION

### V6 · Which command makes callee-leg recordings

Nobody knows. One candidate **provably never runs** — 0 of 232 executions — and another is never
invoked. Raise the log level or trace one live call, and **write down the answer**. **Until then it
stays UNVERIFIED — say so rather than guessing.**

---

# 12 · How this gets done, and what "done" means

## The single most important fact before anybody writes code

**This area's record has been wrong more often than right.** Ten features in this section were written
down as broken and then disproven with a control: the eight "dropped" queue settings, the after-hours
action, nine company rules the switch "ignored", country blocking, agent states, the dialler timers,
skills ratings, the CPU and restart alarm, and recordings not reaching storage. **Every one was
real and working.**

Two of those were **naming false negatives** — somebody searched for a name the code does not use.
A third happened while writing this pack: call park, searched for, not found, one sentence away from
being reported missing, and it has been working since 5 September.

**So: search by behaviour, never by service name. And read the board row before you rebuild anything.**

## Six gates. A piece of work is finished when all six are true.

| # | Gate | Who proves it | What counts |
|---|---|---|---|
| 1 | Built | Builder | On a named branch, pushed |
| 2 | Tested | Builder | Suite green, and a **forced** typecheck — the incremental one can lie when builds share a cache |
| 3 | Reviewed | Reviewer | A second person read the diff, commit by commit |
| 4 | Confirmed | Auditor | Retested independently against the real system, **with a control** |
| 5 | Deployed | Release | Installed, with the running process proven **newer** than the file |
| 6 | Live verified | Auditor | **Proven through a real phone call** |

**A call feature that stops at gate 5 is not finished.** In this section more than any other, gates 4
to 6 are where the failures happen — four items in the original brief are deployed and have never been
proven on a call.

## Six words that are not the same thing

**Commit** (saved on your disk) · **Push** (backed up) · **Pull request** (asked for review) ·
**Merge** (accepted into the main code) · **Deploy** (installed on a live machine) · **Live verified**
(proven through a real call). **Only deploy reaches customers.** Never write one meaning another —
five tracker rows on this project had to be thrown away over exactly this.

## The rule about zeros

**A zero proves nothing until the same search finds a control of the same shape** — same term, same
file, same machine. This project has withdrawn finding after finding from well-formed searches aimed
at the wrong name. **Every zero you report carries its control beside it. A blank is never a zero.**

Worked examples from this pack: the console had **0** references to the transfer-permission check —
control, the overlay had **2**. The console has **0** hidden controls — control, the overlay has **6**.
The config service mentions skills **0** times — control, a common term appears **57** times.

## Four traps that have each bitten this project

- **The quick typecheck can lie.** Parallel builds share a cache. Use the forced form.
- **Never read an exit code through a pipe.** `build | tail` reports *tail's* success, not the build's.
- **A backup file named `.js.bak-…` fails a syntax check on its extension** and looks corrupt. Copy to
  a real `.js` name first.
- **A patch on disk is not a patch in the running process.** Compare the file's timestamp to the
  process start time — **the process must be newer.** And a deploy can succeed completely and change
  nothing if it reached the wrong machine, so confirm behaviourally.

## Deploying

**Nobody on this team deploys.** The owner's developer performs every deploy, with the owner's written
approval, and never while another team is deploying. Builders finish at **a pushed branch plus a
written handover**. Status ends at TESTED.

## What this team must NOT do

- **Do not restore FreeSWITCH without Kamailio.** FreeSWITCH listens only on `127.0.0.1`. A rebuild
  that skips Kamailio produces a switch **no phone can reach**.
- **Do not rebuild the console's control bar, call park, the message-waiting light, voicemail-to-text,
  or the recording upload pipeline.** All five work. Three of them were reported broken first.
- **Do not attempt real failover here.** A half-built failover that flips at the wrong moment drops
  every call in progress.
- **Do not rebuild the general backup items** — they belong to the infrastructure brief. Coordinate
  before starting or the two teams will collide.
- **Do not test anything on the retired machine.** Five findings evidenced there had to be thrown away.
- **Real calls cost real money and reach real phones.** DIDs are genuinely billed — 11 nightly. Agree
  a test number and a budget with the owner before any load testing.

---

# 13 · Decisions and approvals — sign once

The team should not have to come back for these one at a time. Each carries my recommendation.
Anything *not* on this list comes back as a fresh question.

| # | Decision | My recommendation |
|---|---|---|
| 1 | **Fix the file ownership on the source machine** | Some files are owned by root and the team cannot write them — it has blocked this work twice today, and a second agent running as root keeps recreating them. **Do this first.** It is the only physical action asked of you |
| 2 | **Which call screen is the product** | **The console at `/phone`.** You pointed at it, the newer work is already there, and it already behaves correctly where the overlay does not. The overlay stays as a small status strip, because deleting it removes calling from the CRM and HubSpot embeds |
| 3 | **A test number and a call budget** | **Approve both, in writing, with the number named.** Nothing in this section can reach gate 6 without real calls, and real calls cost real money and reach real phones |
| 4 | **A maintenance window, and one controlled restart** | **Approve.** Until the drain exists, every restart drops live calls, and nobody has ever seen this machine start from cold. Better to find out on a planned evening than on a Monday morning |
| 5 | **Reverse the earlier "accept no backups" decision** | **Approve.** It was the right call for a staging platform with nothing to lose. **Launching reverses it.** Today there is no database backup of any kind and the switch configuration is on one disk |
| 6 | **Real redundancy** | **Say no for now, and say it out loud.** Backup and recovery before launch; a second machine as its own project afterwards. **Promise zero downtime to nobody** — a dropped call cannot be retried the way a web page can |
| 7 | **The voicemail PIN and dial-in** | **My recommendation is no dial-in for version one** — the app and the email cover it — **and take the dead PIN field off the screens.** If you want dial-in, say so and it becomes a real build, not an afternoon |
| 8 | **107 very short recordings discarded in 14 days** | **Approve the behaviour, or tell us to change it.** It is deliberate and correct — roughly a tenth of a second of audio each — but you have never been told it happens, and that is the part that was wrong |
| 9 | **Emergency calling** | **Keep it off the launch blocker list, as you decided** — but let the hour of investigation run, because a customer will ask and we cannot currently answer. If the lawyer says an obligation exists, it reopens |
| 10 | **Merging reviewed work** | **Approve as a standing rule.** Merging is not deploying; nothing reaches a customer. Asking separately each time stalls the team |
| 11 | **Who builds and who checks** | **Approve as a standing rule: whoever builds an item does not confirm it.** I built three things on 21 September; somebody else has to prove them. This is already in the working agreement and it matters most here, where the proof is a phone call |

---

# 14 · What is on the live site — status DEPLOYED, not LIVE VERIFIED

Deployed **21 September, 10:27 UTC**, commit `a1c42fa4` on branch
`build/section-07-incall-on-live-20260921`, entry bundle `index-BInZWdSb.js`, recorded in the deploy log.
Rollback command printed by the script and kept with the release.

**How it was verified:** the live site's own chunks were fetched and searched. Every new screen's text
is present; the old screen's text (`Add User to Call`) returns **0**; an invented string returns **0**
and a common word returns **15**, which is what proves the search works at all. The same search run
before the deploy found the reverse — the old text present, every new marker absent.

| What is on the site now | Item |
|---|---|
| The control bar: **six controls** — Mute, Hold, Transfer, Add, Keypad, More — that never move, with the rest behind More | V11 (console half) |
| Transfer reaching **people, departments, contact centres and menus**, grouped by kind | V12 |
| The company's transfer rules **explained** on both screens, re-checked at the press | V13 (browser half) |
| A third consult exit: **Caller to voicemail** | V15 (part) |
| **Add a person**: one button, a visible keypad, contact match by number, Ask first, and an automatic join when they answer | V14 (part) |
| A **roster** of everyone on a merged call, with **Drop** per person | V14 (part) |
| The overlay's **Add Call** on every other page opening the same screen | V10 (part) |

**Gates passed:** 1 built and pushed · 2 tested (forced typecheck, regression suite, lint — all exit 0)
· 5 deployed and proven to be on the site.

**Gates NOT passed: 3 reviewed · 4 confirmed by a second party · 6 live verified.**
**Nothing here has been proven on a phone call.** The seven tests that would do it, each with its
control, are in the deploy handover note — `docs/DEPLOY-HANDOVER-SECTION-07-2026-09-21.md` §6. The one
that carries real risk is adding a person: if the automatic join misfires, the failure is a dropped
caller, not an error message. It is designed to leave both calls up and say so, and that is exactly
what needs proving.

**What this deploy did NOT change:** the switch. No dialplan, no API, no database. Every item in
Lane B (voicemail) and Lane C (staying up) is untouched, and the switch-side transfer gate (V13) — the
one that actually stops toll fraud — is still not built.

# What this is built on

**The target behaviour** — transfer destinations and modes, the three consult exits, the conference
model, the three mailbox scopes, the greeting slots and their limits — was read from the two reference
platforms' own published documentation and machine-readable API contracts, captured **8 September
2026** and held in this repository under `docs/pbx-feature-reference/`. Where those sources say a
thing is not documented, this pack says so rather than filling the gap with an opinion.

**What was measured and what was quoted.** The screen and code states in §3, §4, §9 and §14 were read
in this repository on **21 September**, and every one names its file so it can be re-read. The counts
from the live machines — 0 loaded modules, 0 and 57 for the skills search, 666 recordings in 14 days,
107 discarded, 35 of 47 numbers, 16 live channels, ~2.3% stranded — were read by others on **18 to
20 September**. **Re-run any of them, with a control, before you build on them.**

**No live system was touched to produce this document.** I did not connect to the call machine, did not
open a switch console, and did not place a call. §4 is read from a screenshot the owner supplied.

**Nothing here is CONFIRMED** — that word belongs to an independent auditor, and it is earned by
retesting against the real thing. In this section, the real thing is a phone call.
