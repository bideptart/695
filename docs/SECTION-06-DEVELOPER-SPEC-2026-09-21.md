# Section 6 — Company structure, roles, permissions and the contact centre

## Developer specification

**Written:** 21 September 2026 · **For:** the build team (full-stack, security-minded lead, 2–3 people)
**Status of everything in Part 2:** evidence, with its date and its host named. Nothing here is CONFIRMED.
**Depends on nothing. Sections 5 and 10 depend on this — publish Part 1 §4, the role model, before
anything else in this document is built.**

---

## Part 0 — How to read this document

This is written in three layers, and they must not be confused with each other.

| Part | What it is | How much to trust it |
|---|---|---|
| **Part 1** | **The target model.** How the established platforms in this category actually work, researched from their own published documentation between 8 and 20 September. This is the specification. Build to it. | High. It is documented behaviour, not opinion. Where the research says NOT DOCUMENTED, it says so. |
| **Part 2** | **What we have today.** Measured from the code and the live systems on the dates named. | Each row carries its evidence and its host. Re-read the database counts with a control before you migrate anything. |
| **Part 3** | **The work.** Fourteen items, each with the test that proves it. | This is the contract. An item is not finished until its test passes with its control. |

### Vocabulary — these six words are not interchangeable

**Commit** (saved locally) · **Push** (backed up on GitHub) · **Pull request** (asked for review) ·
**Merge** (accepted into `main`) · **Deploy** (installed on a live machine) · **Live verified** (proven
through the real website or a real phone call). Only *deploy* reaches customers. Never write one
meaning another.

Status words: **OPEN · CLAIMED · TESTED · CONFIRMED · MERGED · DEPLOYED · LIVE VERIFIED.**
You never mark your own work CONFIRMED. An independent auditor does that, from the real files, the
real commit and the real result.

### One naming rule

No competitor's product name goes into this codebase — not into UI text, not into a comment, not
into a branch name, not into a commit message. Part 1 is deliberately written in generic terms so it
can be quoted straight into a ticket.

---

# PART 1 — THE TARGET MODEL

## 1. Why this model, and not a simpler one

Every serious platform in this category has converged on the same shape, and they converged on it
for the same reason: **a company is not a flat list of people.** It has a head office and branches.
Branches have different opening hours, different local numbers, and different legal obligations
about what address emergency services receive. Some teams answer calls informally; some run a real
contact centre with monitoring, wallboards and quality review.

If the product cannot describe that shape, three things break, and they break in this order:

1. **Administration becomes all-or-nothing.** The only way to let the Delhi manager add a person in
   Delhi is to let them add a person anywhere. Every customer above about fifty seats notices this.
2. **Settings become per-person chores.** "Everyone in the Mumbai office records calls" has no place
   to live, so somebody sets it forty times by hand and gets it wrong twice.
3. **The contact centre has no supervisor.** Monitoring, barge, agent availability and queue
   analytics all need a scope — *which* queue — and with no scope to hang them on, they get granted
   company-wide or not at all.

So the model below is not enterprise decoration. It is the minimum shape that makes delegated
administration possible at all.

---

## 2. The object model

### 2.0 Scope: everything in this document is inside ONE customer account

**MyCountryMobile — the platform that sells these accounts — is a separate division and is not built
here.** It has its own application, its own repository and its own brief (Part 5). Nothing in this
document concerns it.

What *is* built here is what a **customer** gets: their own company, their offices, their
departments and contact centres, their people, and the roles and permissions they hand out among
themselves. A customer admin creates their own admins and sub-admins. None of them ever sees another
customer.

> **One word, two meanings — get this right in the code.**
>
> | Say | For | Never call it |
> |---|---|---|
> | **Super admin** | MyCountryMobile. One of them. Separate division, separate app | anything else |
> | **Account owner** (stored as `ADMIN`) | The top person at one customer company. Thousands of them | "super admin" |
>
> This matters because the reference platform sells direct, so it has nobody above the customer —
> and its field named `is_super_admin` means **the top person at one customer company**. It maps to
> our **account owner**. Read it as "our super admin" and you would hand thousands of customer
> bosses the powers that belong to the platform alone.

### 2.1 The tree, inside one company

```
COMPANY  ── one customer business. Identity, security, billing, the role catalogue.
   │
   ├── OFFICE (a.k.a. Site / Location) ── a place AND the calling rules for that place.
   │       │     Street address · dispatchable emergency address · timezone · main line ·
   │       │     caller ID · business hours · holidays · calling policy (recording,
   │       │     international, transfers) · the default-office flag.
   │       │
   │       ├── DEPARTMENT ──── a team that takes calls informally. Small.
   │       │                   Members, a number, call handling, hours, hold music.
   │       │
   │       ├── CONTACT CENTRE ─ a team that takes calls as a queue. Larger, licensed.
   │       │                   Everything a Department has, PLUS: queue handling, wait
   │       │                   treatment, agent availability, live monitoring, barge,
   │       │                   recordings review and queue analytics.
   │       │
   │       └── USER ── a person. Belongs to exactly one office. May belong to many
   │                   departments and many contact centres.
   │
   ├── NUMBER ── assignable. Bought into an OFFICE, then pointed at a USER, a DEPARTMENT,
   │             a CONTACT CENTRE, a MENU, a DEVICE, or the office's MAIN LINE.
   │
   └── DEVICE ── assignable. Always homed to an OFFICE (that is how it has an address),
                 then optionally assigned to a USER or left as a shared/common-area phone.
```

**Numbers and devices are not levels in the tree.** They hang off it. That is the whole point: a
number moves from a person to a team to a menu without anything else changing, and a device is
reassigned without changing where it physically is.

**An office is a place *and* a rulebook.** Some platforms split these into two objects (the address,
and the telephony configuration that points at it); the mainstream approach fuses them, and that is
what we have. Keep them fused — but be aware the address half is the highest-consequence field in
the entire product, because it is what emergency services receive.

**Larger accounts get one more level above the office: a division** — an arbitrary access boundary
("the retail brand", "EMEA", "the business we acquired"). We are **not building divisions in version
one.** They are worth knowing about because they are the natural home for a Regional Admin later,
and because the moment we add one, roles must be grantable *over* one. Leave a seam; build nothing.

---

## 3. Settings: the cascade, and the three instructions

### 3.1 The cascade

> **Company → Office → User. The most specific level that has an answer wins.**

A company rule restricting international calls applies to every office, unless that office has an
exception, which then applies to everyone in that office, unless an individual has an exception.

**One caution on that example.** The *restriction* cascades, but in the reference platform the
international-dialling **enablement flag lives on the person** (`international_dialing_enabled` on
the user object). Our own system agrees: `international_calling` is the only per-person key the
switch reads. So international dialling is a good first test case for §3.2 — it is a feature where
the person level carries the value, not the company.

**Precedence is per feature, not global.** Do not implement one global "company always wins" rule.
The established platforms allow an administrator-assigned *user-level* permission policy to beat
office and company policy, and the rules differ feature by feature. **In your report, name the
features you verified and the features you assumed.** An assumption written up as a finding is the
exact mistake this project keeps making.

**A contradiction recorded on 20 September is now closed, and it was a category error.** Another
team found a verified page naming the levels *"company, office, callcenter — not user"* with **no
precedence**, and recorded it as contradicting the cascade above. It does not. Those are **two
different features**: an *access-control policy* is a bundle of contact-centre administration
permissions aimed at a company, office or call centre; a *user-settings policy* is this cascade, and
it explicitly runs **user beats office beats company**. **§3.1 stands unchanged.** Full working in
`docs/STRUCTURE-COMPARISON-AND-CORRECTIONS-2026-09-21.md` §3.2.

### 3.2 The three instructions — the single most important paragraph in this document

**Default, Lock and Required-value are three different instructions.** Building them as one control
produces a switch that does not do what the admin believes it does.

| Instruction | Means | Does **not** mean |
|---|---|---|
| **Default** | "Use this, unless an allowed exception exists" | that anyone is prevented from changing it |
| **Lock** | "The person cannot change this" | that any particular value is in force |
| **Required value** | "Recording must be ON" | that exceptions are prevented |

**A lock does not assert a value. It freezes whatever value is already in force.**

An admin who wants everyone recorded needs **two** instructions: a value set at company or office
level, **and** a lock. A lock on its own freezes each person on whatever they happen to hold today —
so half the company stays un-recorded, permanently, and the screen says "Locked".

**Model this case explicitly and test it explicitly.** It is the one admins are most surprised by,
and it is the one that turns into a compliance incident.

### 3.3 The three classes of setting

Every setting belongs to exactly one class. Saying which, on the screen, is what makes a settings
model explicable to a customer.

| Class | Set where | Inherits? | Lockable? | Examples |
|---|---|---|---|---|
| **Global** | Company only | No — nothing below may set it | Always locked | Company name, MFA policy, password policy, session timeout, caller-ID name, audit |
| **Scoped** | Any level, narrowest wins | Yes, live | Yes, at any level | Language, recording, retention, business hours, caller ID, dial plan |
| **Personal** | User, with an admin default | The default is **copied**, not linked | Yes, per setting | Voicemail greeting, ringtone, personal hours, call handling, working location |

Two rules make this usable, and **neither established platform applies them consistently. This is
where we can be visibly better:**

1. **Show which level supplied the effective value.** Neither reference platform can answer *"why is
   this setting this way for this person?"* Answering it is cheap for us — the resolver already
   knows — and it removes most support tickets in this area.
2. **When a parent default changes, always ask who it applies to:** everyone · only those who never
   chose for themselves · only new people. Default to the middle. (We already do this and the owner
   has confirmed it is correct. **Do not change it.**)

---

## 4. The role model — seven roles

> **Publish this section first, before any of the work in Part 3 begins. Sections 5 and 10 are
> blocked until you do.**

**Every role below lives inside one company.** The platform level (MyCountryMobile) sits above all
of them and is not in this table — see §2.0.

| # | Role | Scope | One-line job |
|---|---|---|---|
| — | *(Super admin — MyCountryMobile)* | *Every company* | *Out of scope here. Section 5. Listed only so nobody confuses it with row 1* |
| 1 | **Company Admin** — our **account owner**, stored as `ADMIN` | Everything **in their own company**, and nothing outside it | Creates offices, invites people, billing, licensing, roles |
| 2 | **Regional Admin** | **Several offices, not all** | **Not a distinct type.** It is one admin flag plus a *list* of office ids — one entry is an Office Admin, several is a Regional Admin. Corrected 21 Sep from the reference API schema; see `docs/STRUCTURE-COMPARISON-AND-CORRECTIONS-2026-09-21.md` §3.1 |
| 3 | **Office Admin** | One office | Runs that office day to day: its people, numbers and call handling |
| 4 | **Department Admin** | Their departments | Numbers, members, call handling, hours, hold music for those departments only |
| 5 | **Contact Centre Admin** | Their contact centres | The same, plus queue handling, agent availability and contact-centre analytics |
| 6 | **Supervisor** | Their contact centres | Watches and helps. **Configures nothing.** Monitoring, barge, agent availability, queue analytics, recordings for their queue |
| 7 | **User** | Themselves | Their own phone, voicemail, hours and forwarding |

**Two of the seven hang off the contact-centre side** (5 and 6). That is what makes the
Departments / Contact Centres split load-bearing rather than cosmetic — see §5.

### 4.1 The capability matrix

**Full** = across the whole account · **Scoped** = only inside the granted scope · **View** = read only ·
**None** = no access.

| Capability | Company Admin | Regional Admin | Office Admin | Dept Admin | CC Admin | Supervisor | User |
|---|---|---|---|---|---|---|---|
| Add / remove people | Full | Scoped | Scoped | None | None | None | None |
| Grant an admin role | Full | Scoped | Scoped (co-admins only) | None | None | None | None |
| **Grant *Company* Admin** | **Full** | **None** | **None** | None | None | None | None |
| Create / edit offices, addresses | Full | Scoped | Scoped | None | None | None | None |
| Buy / assign numbers and devices | Full | Scoped | Scoped | None | None | None | None |
| Company caller-ID name | Full | None | None | None | None | None | None |
| Main line: numbers, hours, handling | Full | Scoped | Scoped | None | None | None | None |
| Departments: members, hours, handling | Full | Scoped | Scoped | **Scoped** | None | None | None |
| Contact centres: agents, queue handling, hours | Full | Scoped | Scoped | None | **Scoped** | None | None |
| Live monitor / listen in / barge | — | — | — | — | Scoped | **Scoped** | None |
| Set an agent available / unavailable | Full | Scoped | Scoped | None | **Scoped** | **Scoped** | None |
| Analytics — whole company | Full | None | None | None | None | None | None |
| Analytics — office | Full | Scoped | Scoped | None | None | None | None |
| Analytics — department / contact centre | Full | Scoped | Scoped | Scoped | Scoped | Scoped | None |
| Recordings and transcripts | Full | Scoped | Scoped | Scoped | Scoped | Scoped | **Own calls only** |
| Set retention policy | Full *(separate privilege)* | Only if granted | Only if granted | None | None | None | None |
| Billing summary and history | Full | Full | Full | None | None | None | None |
| **Change another person's personal profile** | **None** | **None** | **None** | None | None | None | None |
| Edit own profile, voicemail, hours | Full | Full | Full | Full | Full | Full | Full |
| Read the configuration audit log | Full | Scoped view | Scoped view | None | None | None | None |

Three rows in that table are deliberate departures from what the established platforms do, and each
one closes a real hole:

- **An admin cannot edit somebody's personal profile.** They assign numbers, licences and roles.
  They do not rename you or change your greeting. This is how the reference platforms behave, and it
  is right.
- **Scope is part of every grant, and "whole company" is an explicit, visible choice** — never a
  default that happens by omission.
- **Nobody may grant a role they do not hold, or outside their own scope.** That one rule closes
  almost every privilege-escalation path there is.

### 4.2 The one rule that is already enforced — do not rebuild it

**Only a Company Admin may grant Company Admin.** This lives in `decideRoleChange` and is already in
place. Leave it alone.

### 4.3 Scope is part of the grant, not a property of the role

A role says *what*. A scope says *to whom*. Store them separately and resolve them together:

```
grant = { subject: user, role: <one of the seven>, scope: { level, office_uuids[], group_uuids[] } }
```

Rules, in order, when deciding whether an administrator may act on a target person:

1. The account owner is never scoped.
2. Acting on yourself is never scoped.
3. No scope stored, or level `company`: allowed.
4. Level `office`: the target's office must be in the list. **A target with no office is refused** —
   guessing "probably mine" is exactly how an admin edits somebody in another city.
5. Level `group`: the target must be a member of one of the listed groups. A target in no group is
   refused.
6. An office or group scope with an **empty** list covers nobody. Refuse, and say so plainly.

**Enforce this in the API, never only in the screen.** A hidden button is not a permission.

---

## 5. Departments and Contact Centres are different things

They look similar on a screen and they are not the same object.

**Corrected 21 September** against the reference platform's own object schemas. An earlier version
of this table said departments have no queue at all. They do. The real line is narrower, and these
are the fields that actually differ:

| | **Department** | **Contact Centre** |
|---|---|---|
| Suits | Smaller teams, informal call sharing | Volume, and teams managed as a queue |
| Both have | members · numbers · per-day hours · `first_action` · `no_operators_action` · `ring_seconds` · auto call recording · **a hold queue** · open/closed routing options | the same |
| **Caller position announced** | No | **Yes** |
| **Estimated wait announced** | No | **Yes** |
| **Queue callback** (and the key that requests it) | No | **Yes** |
| **Stay in queue after closing** | No | **Yes** |
| **Wrap-up time after a call** | No | **Yes** |
| **Service-level alerts aimed at supervisors** | No | **Yes** |
| **Per-operator skill level** | No | **Yes** |
| **Consumes a licence when somebody is added** | No | **Yes** — and the add fails if none is free |
| Roles that attach | Department Admin | **Contact Centre Admin, Supervisor** |

**A Supervisor cannot be assigned to a Department.** If they could, Supervisor would silently become
a company-wide monitoring grant, which is the single most common over-grant in this whole area.

Underneath, we already have both: **ring groups** are Departments, **call queues** are Contact
Centres. Do not merge them into one "Groups" concept.

---

## 6. Voicemail, and the rest of the setup checklist

### 6.1 Voicemail is a structure problem, not a feature

Voicemail is the clearest test of whether the object model in §2 is real, because **every single
thing in that model that can receive a call must be able to have a mailbox** — a person, a
department, a contact centre, an office's main line, and a number pointed at none of them. If
voicemail only exists on people, then a department that nobody answers drops the call, and the
customer hears nothing.

It is also the setting customers most often want set once and never argued about — "every mailbox
greets the caller in the company's own words, keeps messages for ninety days, and emails a
transcript" — which makes it a cascade problem, a lock problem and a retention problem all at once.

So voicemail is not one switch. It is **six** settings that live at four different levels:

| Voicemail setting | Lives at | Inherits? | Lockable? | Who owns it |
|---|---|---|---|---|
| **Mailbox exists at all** | Person · Department · Contact centre · Main line · Number | No — each thing has its own, or has none | Locked | Whoever administers that object |
| **Greeting** (the recording the caller hears) | Person, with a company/office default | The default is **copied**, not linked | **Yes** | The person, unless locked |
| **PIN and PIN policy** (minimum length, expiry) | Company → Office → Person | Yes | **Yes** — policy always locked | Company admin sets the policy, the person sets the PIN |
| **Voicemail-to-email / voicemail-to-text** | Company → Office → Person | Yes | **Yes** | Company admin defaults it, the person may opt out unless locked |
| **Who else may listen** (shared mailbox recipients) | Per mailbox | No | Locked | The object's admin. **This is a listening grant, not a configuration grant** — see §4.1 |
| **Retention** (how long a message is kept) | Company → Office → Department/Contact centre → Person | **Yes, live inheritance** | **Locked; a legal hold always wins** | Compliance |

Two rules that are easy to get wrong:

1. **Ring time and voicemail are one decision, not two.** How long a phone rings before the call
   gives up, and where it lands when it does, must be set on the same screen. Split them and an
   admin sets half a rule and believes they set all of it.
2. **The right to configure a mailbox and the right to listen to it are separate grants.** The
   person who sets a department's greeting should not automatically hear that department's
   messages. This is the same principle as recordings in §4.1, and it is the single most common
   over-grant in this whole area.

### 6.2 The setup checklist — what must exist at each level

This is the full list of setup that a company structure has to carry. It is condensed from a
128-setting placement study (`docs/company-structure-reference/04-setting-placement-master-list.md`),
which gives each one its level, whether it inherits, whether it can be overridden and who should own
it. **Use it as a tick-list.** Anything on it with no screen is a gap, whether or not anybody has
noticed yet — §9 says which ones those are today.

**Company — the things there can only be one of.** Legal and display name · registered address ·
billing owner · account owner · **company caller-ID name** · default country · default language ·
default timezone · password policy · MFA policy · session and inactivity policy · **directory
visibility** · retention defaults · branding · the role catalogue · the audit log.

**Office — a place, and the calling rules for that place.** Street address · **dispatchable
emergency address** · emergency number configuration · timezone · main line · caller ID number and
name · dial plan and number classification · outbound routes · **extension pool and site prefix** ·
business hours · holidays · calling policy (recording, international, transfers) · **voicemail
rules** · the default-office flag.

**Department / Contact centre — a team.** Members · numbers and labels · caller ID · routing or
ring strategy · business hours · holidays · hold music · **its own mailbox and greeting** ·
retention · and for contact centres only: queue treatment, agent availability, monitoring and
analytics.

**Person.** Profile (name, preferred name, photo, title, **manager**) · office · extension ·
numbers · licence · role grants and scope · group memberships · **personal emergency address** ·
**voicemail, PIN and greeting** · call handling and forwarding · caller-ID choice · language ·
timezone · presence and personal hours · notification preferences · personal contacts · blocked
numbers.

**Number.** Type · owning office · **emergency capability** · caller-ID name · porting status ·
assignment target · SMS registration · label · reserved/quarantine state.

**Device.** Type · **office (mandatory — this is how it has an address)** · base settings profile ·
line keys · assigned person or shared area · **hot desking / guest login** · emergency address ·
firmware.

### 6.3 The five placement rules behind the whole checklist

1. **Security and identity go at the top and stay locked.** MFA, password policy, session timeout,
   the audit log and the break-glass account have no lower level.
2. **Anything physical goes at the office.** Address, emergency address, dial plan, outbound routes,
   timezone. These are facts about a place, not about a company.
3. **Anything personal goes at the person, with an admin default and an optional lock** — never a
   company-wide setting with an exception list bolted on.
4. **Configuration rights and listening rights are always separate grants.** The person who can turn
   recording on must not automatically be able to hear the recordings, and the person who sets a
   mailbox's greeting must not automatically hear its messages.
5. **Every inherited field shows where its value came from.** Without that, none of the four rules
   above can be verified by anybody — which is the state both reference platforms are in, and the
   opening in §7.

---

## 7. Where the established platforms are weak — our opportunity

Worth knowing, because two of these are cheap for us and neither competitor has them.

| Gap in the market | Why it matters | Cost to us |
|---|---|---|
| **No effective-value reporting.** Nobody can answer "what is this setting for this person, and which level decided it?" | It is the root cause of most settings confusion, and every support call about it is long | **Low.** Our resolver already computes it; it just does not return the source |
| **No configuration audit log** on the mainstream platform — across 918 of its own help articles there is not one | "Who turned recording off in March?" is unanswerable | **Medium.** We have the table; it needs an outcome column and failure records — item **C9** |
| **Granting someone a team's opening hours also grants every recording that team made** | The most common over-grant found in the research | **Low.** Split the capability when we build C2 |
| **No emergency-address compliance report** — no platform can list every user and device with its current dispatchable address and how it was derived | It is precisely the artefact a regulator asks for | Out of scope for version one. Noted so it is not lost |

---

# PART 2 — WHAT WE HAVE TODAY

Every row names its host and its date. **Re-read the database counts with a positive control before
you migrate anything.** A zero from a query proves nothing until the same query finds something you
know is there.

## 8. The good news: the contact-centre structure already exists

This was once reported missing, and **the report was wrong** — the fourth naming-shaped false
negative on this project. It is not a MySQL `call_queues` table and there is no static
`callcenter.conf.xml` on the switch, because the switch config is **generated from a template**.

Verified 20 September, on both hosts:

- `QueueModel`, `QueueAgentModel`, `QueueMemberModel`, `QueueTierModel` and `QueueMembershipService`
  are all deployed under `default-api/dist` on **181**.
- `/call-queue/*` routes are live on **181**. Control: an invented route prefix returned 0 hits.
- `callcenter` appears **57 times** in the running `fs-configuration-manager` binary. Control: the
  neighbouring `ivr.conf` returned **2**.
- `fs-configuration-api/templates/callcenter.conf.xml` exists on **215**, beside `ivr.conf.xml`.
- `campaign-api` carries matching queue models.

**Therefore Section 6 is an authorisation and scoping job, not a new data model, and zero people
need backfilling.** Rebuilding the contact-centre data model would consume the whole of this
section's budget and deliver nothing.

Also already present, verified in this repo on **215** on 21 September:

- Separate screens exist for Departments (`src/pages/admin-settings/phone-systems/departments/`) and
  for Call queues (`src/pages/admin-settings/phone-systems/call-queue/`). The split exists in the
  UI; what is missing is the role attachment and the vocabulary.
- A five-name role vocabulary is already unified across every screen
  (`src/pages/admin-settings/roles/role-names.ts`): Account owner · Location admin · Group admin ·
  Supervisor · Agent.
- An Admin-scope screen exists and writes a real scope to the person
  (`src/pages/admin-settings/roles/admin-scope/index.tsx`, `POST /api/person/scope/:uuid`).
- A company lock mechanism exists over **eight** settings (`src/lib/company-policy-fields.ts`):
  `voicemail_pin · recording · transcription · ai_call_monitoring · display_number ·
  operational_hours · regional · role`.
- A versioned office-policy API client exists over **six** sections, each with its own optimistic
  lock (`src/lib/site-policy-api.ts`): `voicemail_pin · recording · transcription ·
  ai_call_monitoring · display_number · operational_hours`.

## 9. Setup that is missing today — measured 21 September 2026

Everything in this section was measured by me, on 21 September, from this repository on server
**215**. It is a **frontend** measurement: it says whether a customer has a screen, not whether the
backend can do the job. Where a service might already support something with no screen over it, the
row says so.

**Method, and its control.** Each row is a case-insensitive search of `src/**/*.ts` and
`src/**/*.tsx` for the names the feature would have to use, counted as *files matched*. Positive
controls in the same sweep: `voicemail` → **188** files, `holiday` → **82**. Negative control: an
invented marker → **0**. An earlier run of this sweep used the wrong alternation syntax and returned
five false zeros; those numbers are discarded and the ones below are from the corrected run.

### 9.1 Voicemail — the company screen exists and nobody can reach it

The company's **Ringing & voicemail** page is written, built and **routed**
(`src/router/index.tsx:763` mounts it at `/admin-settings/company/voicemail`). It is **not in the
navigation**: its row is commented out of `src/pages/admin-settings/company/company-sections.ts`,
which is the single list both the router's children and the sub-navigation are built from.

So the page opens **only if somebody types the URL**. No link anywhere leads to it.

The comment in that file records that this has happened **twice** — removed, restored, removed again
— at the customer's request, and it states the cost honestly: *"Removing the row does not stop the
switch honouring whatever ring time is already stored — it stops anyone changing it from the
product."*

**That is the finding.** Company-level voicemail and ring time are set once, by whoever set them
last, and no administrator can change them from the product today.

### 9.2 The same is true of Calling — and it matters more

`/admin-settings/company/calling` is routed at `src/router/index.tsx:766` and is likewise absent from
the navigation list. Its own comment states the consequence precisely: the switch reads
`company_calling_permissions.international_calling` on the outbound path
(`dialplan_service.py:1999`), and **this screen is the only thing in the product that writes that
key** — the Policies page writes a different key under its own namespace and never reaches this one.

**So whichever countries a company is allowed to dial today stays enforced, permanently, and nobody
can change it from the product.** Two screens hidden, one of them the sole writer of a live routing
rule.

### 9.3 Office-level voicemail exists in the API and has never worked

`voicemail_pin` is one of the six sections of the office-policy API
(`src/lib/site-policy-api.ts`), so the office level of voicemail is designed and built. It has
**never saved successfully** — see §10.3 and item **C4**. Until C4 lands, the middle level of the
voicemail cascade does not exist in practice.

### 9.4 Voicemail retention has no cascade

`src/lib/voicemail-retention.ts` reads exactly one place:
`settings.company_policies.data_retention.voicemails` — **a company-wide value with no office,
department or person level beneath it.** The target model (§6.1) wants retention to inherit all the
way down, with a legal hold overriding everything. Today a company cannot say "the contact centre
keeps messages for a year, everyone else for thirty days."

### 9.5 Five setups with no screen at all

| Setup | Belongs at | Files matched | Verdict |
|---|---|---|---|
| **Company caller-ID name (CNAM)** | Company, defaulted to numbers | **0 real** | **Missing.** The one apparent match is a CSS class named `cname` on the campaign screens — nothing to do with caller ID |
| **Company directory visibility** | Company, narrowed per office | **0** | **Missing.** Who appears in the company directory, and to whom, cannot be set |
| **Extension pool / office extension prefix** | Company pool → office prefix → person | **0** | **Missing.** Extensions are assigned ad hoc, so two offices can collide and nothing warns |
| **Manager / reporting line on a person** | Person | **0** | **Missing.** It was consciously deferred on 9 September. It is also what rule-driven group membership and every hierarchy report are built on |
| **Hot desking / guest login on a device** | Office opt-in, session per person | **0** | **Missing.** A shared desk cannot be signed in to |

### 9.6 Five things that are present, and were wrongly on my first missing list

Recorded so nobody re-reports them. All confirmed present in this repository on 21 September:

| Setup | Where it lives |
|---|---|
| MFA / two-factor | `company/company-security.tsx`, `settings/security/trusted-devices.tsx`, the login page — 9 files |
| Session and inactivity timeout | `company/company-security.tsx`, `people/authentication.tsx`, `hooks/use-idle-timeout.ts` — 7 files |
| Dial plan | 24 files |
| International calling | 12 files — **but see §9.2: the screen is unreachable** |
| Licence / plan on a person | 50 files |

**This is the fourth time on this project that a search has produced a false negative and the report
went out before the control was run.** The corrected numbers above each carry one.

---

## 10. The bad news, in order of severity

### 10.1 Deleting a person destroys a number's entire routing record — **live, today**

Removing a user runs:

```js
// UserController.js:820
DIDNumber.update({ user_uuid: null, type: "P", forward_call_actions: null, settings: null })
```

`forward_call_actions` and `settings` are **the number's whole routing record** — opening hours,
holidays, greeting, hold music, voicemail, recording rules and destination. Not the person's
ownership. The number's.

- **35 of 47 live numbers carry a `user_uuid`** (read from 181, 20 September).
- **Four of the five companies that declared a main number declared one belonging to a person** —
  three of them to their own account owner on extension 1000.
- `removalRouting.ts` was written to prevent exactly this and **excludes the numbers it was meant to
  protect**, because it runs *after* the blanket update has already nulled them.

This is item **C7**. It is cheap and it is losing data now.

### 10.2 The permission data cannot express the role model

| Fact | Where it was read |
|---|---|
| The `roles` table holds **4 rows, all `company_uuid = 'PREDEFINED'`** — one shared set that every company uses | 181, 20 Sep |
| **AGENT, MANAGER and SUB-ADMIN are byte-identical.** ADMIN differs from MANAGER in **2 leaves** | 181, 20 Sep |
| Per-company variation lives in `custom_roles` (**16 rows**) and `role_features` (**51 rows**) — not in `roles` | 181, 20 Sep |
| Custom roles have a ceiling of **50** | Lane C |
| The frontend already knows a **SUPERVISOR** role. The server's role table has no SUPERVISOR row, so the preset falls back to a MANAGER parent | This repo, 215, 21 Sep — `roles/add-new-role/role-presets.ts:204` |

An earlier "17 of 82 companies" framing was **misleading and is withdrawn**: this is not a property
of seventeen companies. It is one shared definition affecting all of them.

**Nothing in the seven-role model can be expressed until this is fixed.** That is item **C1**, and it
gates C2 and C5.

### 10.3 Office Policy has never successfully saved. Ever.

The screen is built, deployed and reachable at `locations/:locationId/policies`, covering six policy
sections. It **is** linked — two links, one of them in the deployed production chunk. An earlier
"unreachable" finding was wrong. But:

- `site_policy_sections` has `AUTO_INCREMENT=4` on **0 rows**.
- A raw scan of the MySQL binlogs on **181** — which reach back past the table's own `CREATE` — found
  **zero row events for it, ever.** Controls: `company_profile_history` showed exactly its three
  INSERT events, and a deliberate proof row appeared as one INSERT plus one DELETE.
- So those three allocated ids were **three save transactions that rolled back. The saves failed.**
- And the office branch of the switch has **never executed**: `operational-hours policy resolved`
  appears **0** times and `display-number policy resolved` **0** times over 14 days and 282,749 log
  lines on 181. Positive controls in the same journal: `voicemail light answered` 130,018,
  `display-number rule applied` 551, `outside opening hours` 282. Negative control:
  an invented marker, 0.

**A fix was deployed. A successful save after that fix has never been tested.** That test is item
**C4**: roughly one hour of work, and it is the highest value-per-hour item in the whole section.

### 10.4 The lock leaks on two screens

An admin can set business hours, voicemail or recording to **Locked**, and the person can still
change it from their own screens.

| Honours the lock | Ignores the lock |
|---|---|
| `settings/general` · `components/common-settings` · `people/update-forwarding` · `company-voicemail` | `settings/phone` (`operational_hours`, `voicemail`) · `settings/greetings` (`recording`, `voicemail`) |

The rule is honoured on the path the **admin** walks and ignored on the path the **user** walks —
which is the wrong way round, because the user's path is the one the lock exists for. Nothing is
wrong with the mechanism; two screens were never wired to it. Folded into **C5**.

### 10.5 Admin scope is stored, but enforcement is unproven

An earlier claim that admin scope has no persistence anywhere was **withdrawn as an error — the
scope is stored.** It is written on the person and the code claims to enforce it on remove, edit,
change role, restore, suspend and reactivate. Lists and reports do **not** filter by scope yet, and
the screen says so honestly.

**What has never been done is exercising a refusal.** No refusal has been proven live: not the role
guard, not the scope guard. That is item **C3**, and the word to watch is *proven* — reading the code
is not proof.

### 10.6 Supervisor duty powers are company-wide

`duty.others` is on for every Location admin and Group admin, with **no scope check at all** — zero
references to scope in `WorkdayPermissionGuard`. The established platforms switch this per contact
centre, off by default for supervisors. Folded into **C2**.

### 10.7 The audit trail records successes only

`AuditTrail.js:49` returns early outside a 2xx response, and `company_audit_logs` has **no outcome
column** (control: it has 13 columns). So a refused action is invisible. The one audited read logged
**0** rows against **661** 302-redirects. Item **C9**.

### 10.8 Main Line is half-built and must not be read as finished

**Built:** ownership rules, office-then-company resolution, and 55 assertions wired into `test:core`.
**Not built:** the `main_lines` table (the DDL is written, never run), the `/api/main-line/*` routes,
the deletion guard, and the screen. Item **C8** — and it is a decision, not a build.

**Two notes from the 21 September schema reading.** First, the reference platform has **no separate
main-line object at all** — an office simply owns phone numbers, and its own `first_action` and
operator list are the main line. That is a simpler design than the table we have half-built, and it
strengthens the case for deferring C8. Second, an office's operators include **rooms as well as
people** — a room phone can answer for a group. That partly closes a question another team recorded
as unresolved; the call-centre case is still unproven, because that endpoint returned 404 at four
spellings while the office one loaded. **A 404 is not a zero. Do not record it as one.**

### 10.9 The guard code production depends on is not committed

`/root/UCAAS/mcm-repos/default-api` carried 26 modified and 86 untracked files including
`PermissionGuard`, `RoleGuard`, `WorkdayPermissionGuard`, `roleGuard`, `adminScope` and
`removalRouting` (read 9 September). This is exactly how a guard was lost once before, on 31 August.
Several `backend-patches/*/README.md` files in this repo still open with **"NOT DEPLOYED"**.

**Before any other work on this section: push those files to a named branch, by file name, never
`git add -A`.** Backup comes before testing.

---

# PART 3 — THE WORK

Fourteen items. Each one is finished when **its test passes with its control** — not when the code
is written, not when it is pushed.

**C1–C9** are the original nine. **C10–C12** were added on 21 September after a setup sweep of the
code found voicemail and four other pieces of setup either missing or unreachable — §6 and §9.
**C13** was added the same day after reading the reference platform's API schema, which showed a
structural idea we did not have. **C1 was re-scoped by that same reading — read it before you
start it.**

---

### C1 · Per-company role trees, and seven distinct roles · **gates C2 and C5**

**Problem.** One shared `roles` definition serves every company, and three of its four rows are
byte-identical. The seven-role model cannot be expressed.

**RE-SCOPE THIS BEFORE STARTING IT.** On 21 September the reference platform's API schema was read
for the first time, and it does **not** model seven flat roles. It uses two axes:

1. **On the person:** `is_super_admin` (company), and `is_admin` + `admin_office_ids[]` (an array —
   one office is an Office Admin, several is a Regional Admin).
2. **On each group membership:** `{ group_id, group_type, role }` where **`role` is an enum of four
   values — `admin`, `operator`, `supervisor`, `null`.** Department Admin, Contact Centre Admin,
   Supervisor and Agent are *that field*, not roles on a person.

**Why this matters: it makes C1 smaller, and it makes C2, C3 and PE-5 nearly free.** In a flat role
model, "Supervisor" is a role and somebody must remember to scope it. In this model the scope *is*
the row — you cannot be a supervisor without being a supervisor **of something**. That removes the
whole class of bug those three items exist to fix.

**Build.** The two admin booleans and the office-id array on the person; a `role` enum on the
existing group-membership record; and `group_type` respected so a supervisor cannot land on a
department. Keep the permission tree for what it is genuinely good at — the fine-grained
can-this-person-press-this-button checks — and stop asking it to answer scope as well.

Migrating to per-company role trees may still be worth doing **for the permission tree**. "Make
seven role rows distinct" is the wrong target and should not be built. Full working in
`docs/STRUCTURE-COMPARISON-AND-CORRECTIONS-2026-09-21.md` §1.

**Where.** `default-api` · `roles`, `custom_roles`, `role_features`.

**Test.** Two companies' role trees can be made to differ. *Control: today they cannot — all 4 rows
are `PREDEFINED`.* Then AGENT and MANAGER differ in at least one leaf **that changes observable
behaviour** — not merely a different byte.

**Watch for.** Existing people, assignments and legacy roles must be unchanged by the migration.
Check a fingerprint of every user's role assignment before and after. Run it dry first.

---

### C2 · Attach Supervisor and Contact Centre Admin to the contact centre

**Problem.** Neither role is proven to be scoped. Supervisor duty powers are company-wide today
(§10.6).

**Build.** Attach both roles to: queue membership · live monitoring · analytics · recordings · agent
availability · queue administrative controls. Add the per-contact-centre switch for duty changes,
**off by default**. Eight live files already implement the underlying behaviour — wire to them,
do not rewrite them.

**Where.** `default-api`, `campaign-api`.

**Test.** A Supervisor of queue A gets **403** on queue B's monitoring, analytics **and** recordings.
*Control: queue A returns 200, and a Contact Centre Admin gets both.*

---

### C3 · Enforce admin office scope on the server

**Problem.** The scope is stored. Whether it is enforced has never been proven by exercising a
refusal.

**Build.** Prove it first. If it does not hold, enforce it — **in the API, not in the screen.**
`backend-patches/admin-scope/` holds the existing work; its README still says NOT DEPLOYED, so check
what is actually running on 181 before writing anything.

**Where.** `backend-patches/admin-scope/`, `default-api`.

**Test.** An office-scoped admin calling an API for a different office gets **403**.
*Control: their own office returns 200.* Include the two edge cases from §4.3: a target with no
office is refused, and an empty office list covers nobody.

---

### C7 · Stop the delete from destroying a number's routing · **do this in week one**

**Problem.** §10.1. Live data loss, today, on 35 of 47 numbers.

**Build.** Guard the update at `UserController.js:820` so it nulls **ownership only** — never
`forward_call_actions`, never `settings`. Fix `removalRouting.ts` so it runs **before** the blanket
update instead of after it.

**Where.** `UserController.js:820`, `removalRouting.ts`.

**Test.** In a **disposable test company named in advance**, delete a user who owns a number. The
number keeps its hours, greeting, voicemail and destination. *Control: the same flow today loses all
of them.*

**Never run this test against a real company.**

---

### C4 · Make an office policy save, end to end · **one hour, enormous value**

**Problem.** §10.3. Six policy sections, one screen, zero successful saves in the product's history.

**Build.** Test a save through the already-deployed fix. Fix whatever is still wrong. Expect the
failure to be in the write path, not the screen — the screen has been fine all along.

**Where.** `locations/:locationId/policies` · `/api/site/policy/*` · `site_policy_sections`.

**Test.** Two halves, and **both** are required:
1. A save produces a row in `site_policy_sections` **that survives**. *Control: the binlog shows an
   INSERT with no rollback — an allocated id is not a saved row.*
2. The switch log on 181 shows `operational-hours policy resolved` **at least once**.
   *Control: it is 0 today over 282,749 lines, while `voicemail light answered` is 130,018.*

---

### C5 · Default, Lock and Required-value as three separate things

> **Expanded and corrected 24 September.** This section absorbed the file
> `C5-SPECIFICATION-ADDENDUM-2026-09-24.md`, which existed only because this document was
> briefly unwritable. **This is the governing specification for C5.**

#### Why C5 moved to the front

**A measurement on the live API box moved it, on 24 September:**

```
  people on the platform                4,198
  carrying a recording preference       4,176
  DISTINCT SHAPES of that preference        4
      byte-identical, incl. a shared embedded id   4,172
      enabled = true                                   3
      empty                                            1

  CONTROL — voicemail PIN, a setting people genuinely change:  7 distinct shapes
```

4,172 people share one preference, identical down to an embedded identifier. **That is a template
stamped at signup, not four thousand choices.** The control matters: the same method over a setting
people really do change finds seven shapes, so it can see variation when variation exists.

The stamped value reads `"value": "all"` with `"enabled": false` — **the company's intent and its
negation in the same object.**

##### What that does to a rule that is working correctly

The precedence rule on this platform is:

> *Applying a setting without locking it reaches only the people who never chose for themselves.*

**That rule is correct. The owner settled it. Three tests protect it. It does not change.**

But it assumes **a stored preference means somebody chose.** Stamp one on everybody and *nobody on
the platform counts as "never chose"* — so a company asking to record every call correctly reaches
**no one**. The rule behaves exactly as specified. The data underneath it is lying about consent.

**So the ask is not "change precedence."** **Anyone proposing to change the precedence rule has
misread this item.**

---

##### ⚠ CORRECTION, 24 September — "the company needs a lock" was WRONG

**An earlier version of this addendum said a company has only ever had a default and needs a lock.
That is false, I wrote it, and it would have funded the building of something that already exists.**

Measured by me, across every tenant's `company_settings` row where `section='recording'` — and note
this table is **one row per section**, not one blob, which is what my first query got wrong and why
it returned zeros with an uninformative all-zero control:

```
  companies recording SOMETHING (automatic.enabled = true) : 15
    of which recording EVERYTHING (…and value = "all")     : 13
    the other 2 record incoming or outgoing only

  Those 15, by their apply / locked flags:
                              true  / true                3
                              true  / false               2
                              false / false               2
                              false / true                1
                              (absent) / (absent)         7      <-- neither key exists
  CONTROL: an invented key inside the same object returns 0 on every row
```

**Always name the filter beside the count.** Say *"13 recording everything"* or *"15 recording
something"* — never a bare number. Two sessions produced 13 and 15 today and **both were right**;
they were answering different questions, and an afternoon went into noticing that.

**`apply` and `locked` exist as separate stored keys.** The lock is not missing. **C5 adds no lock.**

**What is actually wrong is worse, and it is the same disease one level up: three flags for one
idea, read by different layers.**

| Flag | Where it lives | Who reads it |
|---|---|---|
| `apply` | the stored company section | the resolvers |
| `locked` | the stored company section | the resolvers |
| `override` | the same stored object | **the website** — `src/lib/company-policy-fields.ts` maps `recording` to `recording.override` |

So the screen an admin uses decides "locked" from **`override`**, while the stored setting also
carries **`apply`** and **`locked`**. Three flags, overlapping meanings, different readers. That is
the overloading this item exists to end — I had simply named the wrong instance of it.

**And 7 of the 15 carry neither `apply` nor `locked` at all**, which is a second
failure with a known cause: see the note on destructive saves below.

##### The third flag is a trap that has not sprung — which is the argument for fixing it

Measured across every tenant's recording section, my own query, control clean:

```
  apply and override AGREE      12
  they DISAGREE                  0
  no override key at all        19
  override present, apply absent 0
```

**No company currently has the two disagreeing.** So the website reading `recording.override` while
the resolvers read `apply` is a **real structural defect that has not yet bitten anyone** — the two
are in step, by luck or by a writer that happens to keep them so.

**That makes it more worth fixing, not less, and this table is why the item survives challenge.** A
defect nobody has hit is easy to argue away as theoretical. The honest framing is: three stored
flags for one idea, with different readers, currently agreeing. Nothing enforces that agreement.
The first writer that touches one and not the other produces an admin screen that says *locked*
over a setting the resolver treats as open — and by the time anyone notices, the recordings it was
supposed to guarantee do not exist.

**So the revised job of C5 is:** define what each of the four `apply`/`locked` states means, make one
concept have one flag with one reader, and fix the three measured failures — **not** to add an
instruction the system already has.

---

#### C5.0 · The remedy already exists in this codebase — copy it, do not invent it

**Added 24 September, and it makes this build considerably smaller.** The behaviour C5 asks for is
not hypothetical. **Two keys in the same settings blob already do it.**

Distinct shapes per key across 4,178 people — my own query, control `zzqq_not_a_key` returning 0/0:

```
  STAMPED ON EVERYONE                     NOT STAMPED
    group            4,176 carried / 1 shape        transcription        52 / 2
    recording        4,176 / 4                      ai_call_monitoring   55 / 2
    role             4,176 / 16                     profile_fields        1 / 1
    display_number   4,176 / 13
    voicemail_pin    4,177 / 7
```

**`transcription` and `ai_call_monitoring` are written only when somebody actually chooses, or a
company rule applies.** Fifty-two people, against four thousand one hundred and seventy-six.

**That is an existence proof inside our own system.** The precedence rule is not broken — *it works
today, for transcription, for exactly the reason it fails for recording.* The difference is not the
resolver, not the cascade and not the rule. **It is that one key is stamped at signup and the other
is not.**

So the specification does not have to design a mechanism. **It has to make `recording` behave the
way `transcription` already behaves.** Anyone estimating this item should price it as "make one key
match another key in the same object", not as a settings-engine rewrite.

**And `group` is the cleanest exhibit of the defect** — 4,176 people, **one shape**. Not "hardly
anybody changes it". *Nobody, ever.* If a reader doubts the template argument, that row settles it
without rhetoric.

**It also confirms C5.3 from the other side.** Transcription has no provenance marker and does not
need one, **because it never writes a value nobody chose.** Absence carries the provenance. That is
the "write nothing at signup" recommendation, already implemented, three keys away.

---

#### C5.1 · The three instructions, distinguished

The present defect is **one flag carrying two meanings.** The first job of this build is to make
sure that overloading is not reproduced under new names. Each instruction must answer *both* cases —
the level below holding a stored value, and holding nothing:

| Instruction | Person HAS a stored value | Person has NO stored value | May they change it afterwards? |
|---|---|---|---|
| **Default** (value, no lock) | **Their value wins.** The default never reaches them | The default applies | **Yes** |
| **Lock only** (no value) | **They are frozen where they are** | Frozen on the inherited value — see the warning | **No** |
| **Value + lock** | **The set value wins and overrides theirs** | The set value applies | **No** |
| **Required value** (value + lock + no exceptions) | The set value wins | The set value applies | **No, and no exception list may be created** |

**Lock and Required-value differ only in the last column, and that is the whole difference.** A lock
freezes; a required value additionally forbids anyone writing an exception later. **Build them as
two fields.** The moment they share a flag, this item has been reproduced under new names.

##### The warning: "lock with no value, person with no value"

Two defensible readings. **The build must choose one and write it down.**

- **(a) Snapshot** — freeze on the effective value at the moment of locking. Later parent changes do
  not move them.
- **(b) Freeze the ability only** — and keep following the parent.

**Recommendation: (a).** Under (b) a lock silently becomes "follow the parent", which is a *third*
instruction wearing the lock's name — precisely the overloading this item exists to end. Whichever
is chosen, **say it on the screen**; an admin cannot infer it.

---

#### C5.2 · The migration — 4,172 stamped rows

They do not disappear when a lock is added. Three options were put to me. **This is not a choice
between three migrations. Two of them fix recording; one fixes the class.**

| Option | What it does | Verdict |
|---|---|---|
| **Leave them; the lock overrides** | Recording gets fixed | **No.** The lie persists. Every future "apply to those who never chose" reaches nobody, for every setting this system will ever govern |
| **Clear them** | Recording gets fixed | **No.** Irreversible, and it destroys the 3 people who *did* choose unless they are excluded by hand. Afterwards nobody can tell whether someone genuinely chose "off" |
| **Mark them as unchosen** — add provenance | The precedence rule can finally tell *chose* from *was stamped* | **Yes** |

**The reasoning, which is stronger than "it is the tidiest of three".** The defect is not the
values. **The defect is missing provenance.** A settings system that cannot distinguish *set by a
person* from *stamped by a template* will regenerate this fault for **every setting it governs** —
recording is simply where it surfaced first. Options 1 and 2 fix a symptom; option 3 fixes the
mechanism.

**And it can be targeted precisely, because the stamp has a fingerprint.** The 4,172 rows are
byte-identical including a shared embedded identifier. Mark exactly those; leave anything that
diverges alone — which automatically protects the 3 real choices without a hand-built exclusion list.

**This is a production data change.** It needs the owner's approval, a dry run, and a proven reverse
before it touches anything.

##### The cause underneath, which is bigger than C5 and is boarded separately

**7 of the 15 companies recording something carry no `apply` or `locked` key at all.** One of them is known to have
had them and lost them, so this is a **destructive write, proven rather than inferred**: the company
settings save issues `UPDATE … SET settings = :settings`, **replacing the document instead of
merging it.** Any client posting a partial section silently destroys whatever it left out.

**That is not a recording defect. It is any section, any flag, any company** — the same sentence
this document uses about C5, now true one level further down. It is boarded above C5, because C5
fixes a consequence and that fixes the cause of a class.

**Consequence for this migration:** repairing flags is pointless while the save still overwrites.
**Sequence the destructive-save fix first**, or the 4,172 marks and any repaired flags can be erased
by the next partial save from any screen.

---

#### C5.3 · The signup default — or the fix regenerates behind you

**If accounts keep being stamped, every account created after the migration recreates the defect.**
Fix the emission in the same release as the migration, or the migration is a one-off tidy-up of a
tap that is still running.

**Recommendation: write nothing at signup**, exactly as `transcription` already does (C5.0). The
cleanest representation of "this person has made no choice" is the absence of a value. If something
genuinely depends on the key existing, write it **with explicit provenance marking it system-set** —
never as a value indistinguishable from a choice.

##### Where the stamp is written — verified, and it is NOT one call site

I was told this lands in a single call site. **It does not, and the difference decides the build.**
Read from the source on 215, `default-api`:

| Caller | What it is |
|---|---|
| `src/controllers/UserController.ts:1648` | Creating a person — the expected one |
| `src/controllers/DID/DidController.ts:91` | **The numbers controller.** Takes a `user` and a `userUuid` |
| `src/controllers/DID/DidController.ts:1959` | **The numbers controller again** |

All three call `CommonHelper.generateDefaultGeneralSetting` (defined at `CommonHelper.ts:1391`).

**The function is one. The callers are three, and two of them are in the numbers path.** So a person
who already exists can be **re-stamped when a number is touched** — which means a remedy applied
only to user creation leaves a second tap running, and the migration of C5.2 would be silently
undone for any person whose number is later reassigned.

**Consequence for the build:** fix it in `generateDefaultGeneralSetting` itself, or fix all three
callers deliberately and say why. **Do not fix `UserController` alone.**

**Test.** Assign a number to a person who has genuinely chosen a recording setting. **Their choice
survives.** *Control: a person carrying only a stamped value is still reachable by a company default
afterwards — the assignment must not convert a stamp into a choice.*

---

#### C5.4 · Build, and the tests that close it

**Build.** The three instructions, **per feature**, with the cascade — including the
lock-with-no-value case. Wire `settings/phone` and `settings/greetings` to `useCompanyPolicy` the
way `settings/general` already does. A locked control must be **visible but not editable, and must
say who locked it**; a greyed control with no explanation reads as broken.

**Where.** `default-api` · company / office / person settings · `src/lib/company-policy.ts`.

**Tests — seven, each with its control.**

| # | Test | Control |
|---|---|---|
| 1 | A company **value with no lock** is overridable by a person | — |
| 2 | A **lock with a value** is not overridable | — |
| 3 | A **lock with no value** freezes each person where they are | Two people holding different values stay different |
| 4 | After the migration, a company default **reaches** a person carrying only a stamped value | It does **not** reach a person who genuinely chose |
| 5 | A **required value** refuses the creation of an exception | A plain lock permits one |
| 6 | A newly created account is reachable by a company default | A person who has genuinely set the value is still not reached |
| 7 | The screen states which level supplied the effective value, and which level locked it | — |

Say in your report which features you **verified** and which you **assumed**.

---

#### Sequencing and ownership

- **Design and specification may proceed now.** None of it touches code.
- **The build is ordered behind CA-B6b**, because both touch the same resolver, and building on a
  file that is about to change is how collisions happen.
- **This session owns the specification. The other Section 6 session owns the build.**
- **If this specification and the code disagree, escalate it.** Neither side resolves it quietly.

#### What is measured here, and what is not

**Measured by me on 24 September, on the live API box, read-only:** the 4,198 / 4,176 / 4-shapes /
4,172-identical counts and the voicemail-PIN control; the per-key table in C5.0 with its
`zzqq_not_a_key` control; and the three call sites in C5.3, read from the `default-api` source on 215.

**One relayed figure corrected:** the settings blob was described to me as carrying fourteen
top-level keys. Measured, **the widest carries nine** and the narrowest one, across 4,178 people.
Nothing in this document depended on the fourteen, but it was repeated in conversation and should
not survive into anyone's estimate.

**Not measured, and stated as a hypothesis with its own falsification:** that this stamped
preference is what suppresses call recording. *If a meaningful number of calls armed for recording
belong to people carrying the `enabled:false` template, that hypothesis is dead.* Three teams built
outside-in models of the recording gap on 24 September and **all three were refuted** — the honest
conclusion, shared across all three, is that nobody outside the switch code can see which branch it
takes. **Do not let this specification be read as having settled that.** It has not.

---

### C6 · Split Departments from Contact Centres in the model and the language

**Problem.** The UI has two screens but the model and the vocabulary still treat them as one idea,
so a contact-centre role can land on a department.

**Build.** Ring groups = Departments. Call queues = Contact Centres. Supervisor and Contact Centre
Admin appear **only** on the contact-centre side.

**Where.** `src/pages/departments/`, `src/pages/admin-settings/phone-systems/call-queue/`, and the
role-assignment path in `default-api`.

**Test.** A Supervisor role **cannot** be assigned to a Department.
*Control: it can be assigned to a Contact Centre.*

---

### C9 · Record failures in the audit trail

**Problem.** §10.7. Successes only, and no outcome column.

**Build.** Add the outcome column to `company_audit_logs` and record refusals as well as successes.
Remove the early return at `AuditTrail.js:49`.

**Where.** `AuditTrail.js`, `company_audit_logs`.

**Test.** A refused action appears in the audit log with a **failure** outcome.
*Control: today the one audited read logged 0 rows against 661 redirects.*

---

### C8 · Main Line — a decision, not a build

**Recommendation: leave it out of version one.** C7 removes the data-loss risk that made it urgent,
and finishing it means the table, the API, the deletion guard and the screen — four pieces, none of
them started.

**Deliverable, either way.** Either an end-to-end main-line call, **or** a written deferral plus
proof that the branch is not in the release. What is not acceptable is the branch quietly sitting
half-built where somebody mistakes it for finished.

---

### C10 · Voicemail setup, at every level it belongs at

**Problem.** §6.1 lists six voicemail settings across four levels. We have the person level and a
per-object mailbox, and not much else that works: the company screen is unreachable (§9.1), the
office level has never saved (§9.3), retention is company-only with no cascade (§9.4), and the
voicemail lock leaks on two personal screens (§10.4).

**Build.**
1. **Make the cascade real for voicemail**: PIN policy, voicemail-to-email and voicemail-to-text
   resolve Company → Office → Person, most specific winning, using the same resolver C5 builds.
   Voicemail is the right first feature for C5 to prove itself on.
2. **Give retention the same cascade**, Company → Office → Department/Contact centre → Person, with
   a legal hold overriding every level.
3. **Confirm every callable object can hold a mailbox** — person, department, contact centre, main
   line, and a number pointed at none of them. The shared voicemail dialog is already wired into the
   queue, department, IVR and number editors, so this is a check and a gap-fill, not a rebuild.
4. **Separate the two grants.** Configuring a mailbox and listening to its messages become different
   permission keys. Do this while C2 is open — it is the same shape of change.

**Where.** `default-api` · `src/lib/voicemail-retention.ts` · `src/lib/company-policy.ts` ·
`src/components/common-settings/voicemail-dialog/` · the office-policy `voicemail_pin` section.

**Test.** Four, and each needs its control:
1. A company PIN minimum of 6, an office exception of 4, and a person in that office is held to 4.
   *Control: a person in a different office is held to 6.*
2. Retention set to 30 days at company and 365 at one contact centre — a message in that contact
   centre survives day 31. *Control: a personal mailbox message does not.*
3. A department with no member available sends the caller to **the department's own** mailbox.
   *Control: the greeting played is the department's, not the account owner's.*
4. Somebody who may configure a department's mailbox gets **403** listening to its messages.
   *Control: the person holding the listening grant gets 200.*

**Depends on C5** for the resolver, and **C4** for the office level to save at all.

---

### C11 · The two company screens nobody can reach — decide, then act

**Problem.** §9.1 and §9.2. Ringing & voicemail, and Calling, are both built, both routed and both
missing from the navigation. Between them they are the only way to change company ring time,
company voicemail, and which countries a company may dial — and the last of those is read live by
the switch on every outbound call.

**This is an owner decision before it is a build**, because both were removed at a customer's
request, twice. See question 5 in §14.

**Build, whichever way the decision goes.** There is no third option where they stay as they are:

- **If they come back:** add the two rows to `company-sections.ts`. That is the whole change — the
  routes and the pages are untouched and have been all along.
- **If they stay out:** remove the routes as well, and move the settings they were the only writer
  of to a screen that *is* reachable. **A page that exists only to somebody who guesses its URL is
  worse than either option**, because the product looks as though the setting cannot be changed
  while quietly still enforcing it.

**Where.** `src/pages/admin-settings/company/company-sections.ts`, `src/router/index.tsx:763` and
`:766`.

**Test.** Sign in as a company admin and reach both settings **by clicking only** — no typed URL.
*Control: today, clicking cannot reach either, and typing reaches both.* Then change international
calling from the product and see the outbound path honour it.

---

### C12 · The five setups with no screen at all

**Problem.** §9.5: company caller-ID name, company directory visibility, extension pool and office
prefix, manager / reporting line, and hot desking. Each one measured at zero files, with controls.

**Recommendation — not all five belong in version one.** My order:

| Setup | Recommendation | Why |
|---|---|---|
| **Extension pool and office prefix** | **Build it** | Without it two offices can allocate the same extension and nothing warns. That is a live routing fault waiting to happen, and it gets more expensive with every person added |
| **Manager / reporting line** | **Build the field** | One column and one picker. Rule-driven group membership, hierarchy reports and most of Section 10's reporting are all built on it, and adding it later means backfilling every person by hand |
| **Company caller-ID name** | **Build it** | Customers expect their business name to show on outbound calls. Today it cannot be set at all |
| **Directory visibility** | **Defer** | Matters at scale and for privacy-sensitive customers. No launch customer has asked |
| **Hot desking** | **Defer** | A real feature, not a gap in the structure. It belongs with desk phones, in its own piece of work |

**Where.** `default-api` for all three builds · new screens under `admin-settings/company` and
`admin-settings/people`.

**Test.** For each of the three built: set it, read it back after a reload, and see it take effect
where it is supposed to — the extension pool refuses a duplicate across two offices *(control: a
free extension is accepted)*; the manager field appears on a report that groups by manager
*(control: a person with no manager is listed as unassigned, not hidden)*; the caller-ID name reaches
an outbound call *(control: a number with its own name overrides the company's)*.

---

### C13 · Open hours and closed hours as two routing configurations · **added 21 September**

**Problem.** This is not a defect we found in our code — it is a structural idea we did not have.
The reference platform stores, on every object that answers calls (office, department, call centre),
a `routing_options` field holding **two complete routing configurations: one for open hours, one for
closed hours.** Each has its own menu, its own operator list and its own fallback.

We store hours, and then rely on the switch comparing the clock and picking a different path. That
is why "a 2am call takes the daytime route" has been reported on this project more than once, and
why `operational-hours policy resolved` has never appeared in the switch log (§10.3).

**Two configurations is a better model than one configuration plus an exception**, because the
closed-hours behaviour becomes a thing an admin can see, set and test — rather than an absence they
have to reason about.

**Build.** Give offices, departments and contact centres an open configuration and a closed
configuration, each with its own first action, operators and fallback. The hours decide which one is
in force. Show both on the screen.

**Where.** `default-api` · the office, department and call-queue editors · the dialplan generator.

**Test.** Set a different destination for closed hours. Place a call inside opening hours and a call
outside them, and see two different destinations. *Control: today both calls take the same path —
and the switch log shows the hours branch has never executed at all.*

**Dependencies.** None strictly, but it is most efficient alongside **C4**, because both are about
making the hours actually decide something.

---

### C14 · Reserve "super admin" as a role name · **added 21 September**

**Problem.** Four built-in role names are reserved, so a company cannot create a custom role called
ADMIN, MANAGER, SUB-ADMIN or AGENT — that reservation exists because a custom role *named* ADMIN
once made its holders the account owner. **`SUPER-ADMIN` and `SUPERADMIN` are not on that list**,
and two live screens match role names as strings:

- `src/pages/admin-settings/company/company-security.tsx:147` —
  `FIXED_ADMIN_ROLES = ['ADMIN','SUB-ADMIN','SUPER-ADMIN','SUPERADMIN']`, used to decide who may
  **not** be put on the MFA exception list;
- `.../call-queue/add-edit-call-queue/add-members/index.tsx:58` —
  `MANAGER_ROLES = ['MANAGER','ADMIN','SUB-ADMIN','SUPER-ADMIN']`, used to decide who may manage a
  queue, and it reads `custom_role_data?.name` first.

**Be precise about what this is and is not.** Both lists are *defensive* — they widen who counts as
an administrator, they do not grant platform powers, and neither gives anybody sight of another
company. **This is not a live escalation to MyCountryMobile.** What it is: a tenant can create a
custom role named "Super Admin" and have it silently match name-based checks, which is the same
shape as the defect the four reserved names were introduced to close, and it makes the word mean
two things in one product (§2.0).

**What I did not check:** whether the server does any name matching on these strings. **Check
`default-api` before deciding the blast radius.** If it does, this stops being tidy-up.

**Build.** Add `SUPER-ADMIN`, `SUPERADMIN` and `SUPER ADMIN` to the reserved custom-role names,
beside the existing four. Then stop matching on names anywhere a resolved role key is available.

**Where.** The reserved-names list in `default-api`, `company-security.tsx:147`,
`add-members/index.tsx:58`.

**Test.** Creating a custom role named "Super Admin" is refused with a message naming the reserved
word. *Control: a custom role named "Billing Admin" is still accepted* — that one is deliberate, and
`company-security.tsx` documents why: it should carry admin powers.

---

## 11. Order of work

**This section carries no dates and no day estimates — only order.** The team sizes the work itself
once it can see the code. What is fixed is the sequence, because breaking it wastes work.

```
BEFORE ANYTHING
    Push the uncommitted guard files to a named branch. Backup comes before testing.
    Re-read the counts in §10.2 with a positive control.
    PUBLISH §4, the role model. Sections 5 and 10 are blocked until you do.

FIRST — depends on nothing, and all three are cheap
    C7   the delete is losing routing data right now
    C11  two rows in one file, once the owner has decided (question 5)
    C14  reserve "super admin" as a role name, and check whether the
         server matches role names too — that check decides its size

SECOND — the gate everything else waits on
    C1   per-company role trees.  C2 and C5 cannot be right until this lands
    C4   make an office policy save.  C10 waits on this

THIRD — parallel, once C1 and C4 are landing
    C2   C3   C5   C6   C9

THIRD — parallel, once C1 and C4 are landing  (continued)
    C13  open hours and closed hours as two routing configurations.
         Best done alongside C4 — both are about making the hours decide something

FOURTH — needs C4 and C5 both
    C10  voicemail at every level
    C12  the three missing setups

A DECISION, NOT A BUILD
    C8   Main Line — recommended out of version one
```

**Dependencies:**
C1 → C2 · C1 → C5 · **C4 → C10** (the office level must save before voicemail can cascade
through it) · **C5 → C10** (voicemail is the feature C5's resolver should prove itself on).
C7, C11 and C12 depend on nothing and should not wait for anything.

**C11 is the cheapest item on this list** — two rows in one file — and until it is decided, two
company settings cannot be changed from the product at all.

---

## 12. What this team must NOT do

- **Do not rebuild the contact-centre data model.** It exists in MongoDB and the API models and is
  deployed on both hosts (§8). Rebuilding it would consume this section's whole budget.
- **Do not rebuild `decideRoleChange`.** "Only a Company Admin may grant Company Admin" is already
  enforced there.
- **Do not change "apply to everyone."** Applying a setting without locking it reaches only the
  people who never chose for themselves. The owner has confirmed this is correct and it matches the
  reference behaviour. Three tests protect it. **Leave them alone.** What is missing is the *lock* —
  that is C5.
- **Do not touch billing permissions.** That is Section 3, item S7.
- **Do not remove an honesty label** from a screen before an independent auditor confirms the
  behaviour, and never in the same change as the fix.
- **Do not build divisions.** Leave the seam; build nothing (§2).
- **Do not write a competitor's name** into the product, a comment, a branch or a commit message.

---

## 13. Before you claim anything

- **A patch on disk is not a patch in the running process.** Compare the file's mtime with the
  process start time. The process must be the newer of the two.
- **A deploy can succeed completely and change nothing** if it reached the wrong host. Confirm
  behaviourally, not from the deploy's exit code.
- **A zero proves nothing until the same search finds a control you know is there.** Every zero in
  Part 2 carries one. Every zero you report must carry one too.
- **Name the host every piece of evidence came from.** Five tracker rows on this project were
  evidenced against a retired machine and had to be thrown away.
- **You do not mark your own work CONFIRMED.**

---

## 14. Open questions for the owner

| # | Question | My recommendation |
|---|---|---|
| 1 | **Main Line** — finish it in version one, or defer it? | **Defer.** C7 removes the risk that made it urgent, and it is four unstarted pieces |
| 2 | ~~**Regional Admin** — a distinct access type, or an Office Admin holding several offices?~~ **ANSWERED 21 Sep, and my earlier recommendation was wrong.** | **An array of office ids.** The reference platform stores `is_admin` plus `admin_office_ids[]`; one entry is an Office Admin, several is a Regional Admin. "Regional" is a label on a screen, not a type in the data. This is cheaper than the distinct type I recommended. **No decision needed from you** |
| 3 | **Group admin identity powers** — today a Group admin can delete, re-role and suspend members of their group. The reference platforms give a group-level admin membership and duty only | **Narrow it to membership and duty.** Identity belongs to the office admin or the owner |
| 4 | **Supervisor changing an agent's duty** — allowed by default? | **No.** Ship the company switch **off**, per contact centre, as the reference platforms do |
| 5 | **The two hidden company screens** (§9.1, §9.2) — Ringing & voicemail, and Calling. Both were taken out of the menu at a customer's request, twice. Both still work if the URL is typed, and Calling is the **only** place the product can change which countries a company may dial | **Put both back.** If you would rather they stayed out, then we must delete the routes as well and move those settings somewhere reachable. What we cannot do is leave them half-hidden: right now the product looks as though the setting cannot be changed, while the switch quietly goes on enforcing it |
| 6 | **Which of the five missing setups go in version one?** (§9.5) | **Three of them:** extension pool, manager field, company caller-ID name. **Defer** directory visibility and hot desking. Reasoning in C12 |

---

## 15. Sources and honesty statement

**Part 1** is drawn from research carried out on 8 and 20 September 2026 against the published help
documentation and public API specifications of the established platforms in this category, held in
`docs/company-structure-reference/` and `docs/people-roles-audit-2026-09-09/`. Where those sources
did not state something, the research recorded NOT DOCUMENTED rather than guessing, and this
document carries those gaps forward rather than filling them in.

**The role list in §4 has been wrong twice before** — first five roles, then six, now seven. Treat it
as a specification to verify against the documentation as you build, not as an authority. Where the
documentation disagrees with §4, the documentation wins, and say so in your report.

**§6 (voicemail and the setup checklist)** is condensed from the same research, specifically
`docs/company-structure-reference/04-setting-placement-master-list.md` — 128 settings, each with its
level, its inheritance, its lock and its owner. The six-row voicemail table in §6.1 is my
arrangement of those settings, not a quotation: the underlying placements are sourced, the grouping
into "six settings at four levels" is mine.

**Part 2, what I verified myself on 21 September 2026,** from this repository on server 215:

- the frontend files named in §8 — the five-name role vocabulary, the admin-scope screen, the
  six-section office-policy client, the eight governed lock fields, the separate Departments and
  Call queue screens, the SUPERVISOR preset fallback;
- the "NOT DEPLOYED" headers in `backend-patches/`;
- **everything in §9** — the two unreachable company screens (routed at `src/router/index.tsx:763`
  and `:766`, absent from `company-sections.ts`), the company-only voicemail retention key, and the
  five zero-file setup gaps, each counted with positive controls (188 and 82 files) and a negative
  control (0) in the same sweep.

**A correction inside §9, made before this document went out.** My first setup sweep used `\|` as
the alternation operator under `grep -E`, where it means a literal pipe character. It returned
**five false zeros**, and I was about to report MFA, session timeout, dial plan, international
calling and per-person licences as missing. All five exist. The sweep was re-run with correct syntax
and with controls, and §9.6 lists them so nobody repeats the mistake. This is the fourth
search-shaped false negative on this project, and it is the reason every zero in this document
carries a control beside it.

**Part 2, what I did not verify and am quoting from others:** every count read from 181 — the 4 role
rows, 16 custom roles, 51 role features, 35 of 47 numbers, `site_policy_sections` at 0 rows, the
binlog scan, the 282,749 switch log lines and their controls, and the audit-log counts. Those were
read from 181 on 20 September by others, and the office-policy gate evidence is set out in full in
`docs/AUDIT-POLICY-GATE-2026-09-20.md`. **Re-read them, with a control, before you migrate anything.**

**What is still unverified in §9, and matters.** §9 measures the **frontend only**. A setup with no
screen may still be supported by a backend service — I did not check `default-api` for any of the
five gaps in §9.5, and nobody should assume from a missing screen that the data model is missing
too. Check the service before you build a table.

I touched no live system to write this document. Nothing here is CONFIRMED.
