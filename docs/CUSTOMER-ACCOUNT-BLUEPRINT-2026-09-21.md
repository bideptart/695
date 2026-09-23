# Customer Account Blueprint

**Everything a customer's own account contains** — the structure, who may do what, how a setting is
decided, and every piece of functionality with its state and how to build it.

**21 September 2026** · For the development team · **Nothing here is CONFIRMED**

---

## Scope, in one paragraph

Everything in this document lives inside **one customer account**. A customer gets a company,
offices, departments, contact centres and people, and hands out roles among themselves — their admin
creates their own admins and sub-admins. No-one in a customer account ever sees another customer.

**MyCountryMobile — the platform that sells these accounts — is a separate division and is not built
here.** It has its own application and its own brief. The only thing to carry across is the
vocabulary:

| Say | For | Never call it |
|---|---|---|
| **Super admin** | MyCountryMobile. One of them. Separate division, separate app | anything else |
| **Account owner** (stored as `ADMIN`) | The top person at one customer company. Thousands of them | "super admin" |

This matters because the reference platform sells direct, so it has nobody above the customer — and
*its* field named `is_super_admin` means **a customer's account owner**. Reading it as "our super
admin" would hand thousands of customer bosses powers that belong to the platform alone.

---

# 1 · The story — a company arrives, and what happens next

The fastest way to understand this model is to watch a business use it, from the day they sign up to
the day someone leaves. Ten moments. Each one shows a mechanism doing its job — and says plainly
where ours does not.

### 1. The account is born

**How it should work.** A business signs up and immediately has **a company and one office**. Not
zero offices — one. Everything needs a home: a number bought on day one has to belong somewhere, a
person has to inherit hours and a dial plan from somewhere, and a phone has to have an address
before it can dial emergency services. That first office is flagged as the default, so anything
unassigned has somewhere to fall back to.

**Today.** We create the company and a site. There is **no default-office flag**, so the question
"where does an unassigned thing go?" has no answer in the data.

### 2. The main number rings

**How it should work.** They buy a number. It becomes the company's front door. It is pointed at
**the office**, and the office decides what happens: play a menu, or ring this list of people. That
is all a main line is — **an office that owns a number and knows who to ring.** No separate object is
needed, and the reference platform does not have one.

**Today.** We have half-built a separate Main Line table, API and screen — none of it finished. **The
simpler answer is already in reach:** let the office own its numbers and its operator list, and the
feature disappears into the office. That is item **C8**, and it is a decision, not a build.

### 3. They open a branch

**How it should work.** Mumbai. It needs its own opening hours, its own local number, its own
timezone — and its own **street address**, because that is what emergency services receive when
somebody there dials for help. This is why an office is a place *and* a rulebook in one object:
separate them and the address drifts away from the rules that depend on it.

**Today.** Offices exist and work. This part is sound.

### 4. It is two in the morning

**How it should work.** A call reaches the Mumbai number outside opening hours. It should take the
**closed path** — a different greeting, a different destination, possibly nobody ringing at all. The
office holds two complete routing configurations and the hours choose between them. Holidays choose
the closed one too.

**Today.** **The caller gets the daytime route.** The hours are stored, but the office branch of the
switch has **never executed** — zero hits across 282,749 log lines, measured against a live control
of 130,018 on the same file in the same journal. The clock is not deciding anything. Items **C13**
and **C4**.

### 5. They hire

**How it should work.** Each person lands in **exactly one office** and inherits its hours, its dial
plan and its caller ID without anybody setting them by hand. An invitation goes out; the person is
*invited* until they accept, and only then *active*. No role may change while they are still invited.

**Today.** People and offices work. But **invitations are created active with a password** and the
badge says Active before anyone has ever signed in — so an admin cannot tell who has actually
arrived. Item **PE-4**.

### 6. Sales becomes a team

**How it should work.** Four people who share calls. That is a **department**: a number, members,
hold music, opening hours, and its own mailbox for when nobody picks up. Informal — whoever is free
answers. A reception handset with nobody behind it can be a member too, ringing with the team.

**Today.** Departments work. **Rooms as team members is a new idea for us** — we treat handsets and
people as unrelated things, and a reception desk is exactly the case that needs it.

### 7. Sales gets busy

**How it should work.** Four becomes forty and informal stops working. It becomes a **contact
centre**: callers wait in a queue and are told their position, they can ask for a callback instead of
holding, agents get wrap-up time after each call, agents are rated on skills so the right one is
offered the call, and a supervisor watches the queue, listens in and helps. **That supervisor is a
supervisor of this queue — not of the company.**

**Today.** Most of the queue machinery is built. Two things are not: **a supervisor's powers are
company-wide** — zero scope checks in the guard — and **listening in, whispering and barging have no
permission check on the server at all.** It is not an ordinary web request, which is why every
previous audit walked past it. Items **C2** and **S-3**.

### 8. They delegate

**How it should work.** The Mumbai manager should run Mumbai — its people, its numbers, its hours —
and be **refused** if they reach for Delhi. The sales supervisor should watch the sales queue and
configure nothing. Neither should ever be able to grant a role they do not hold themselves. The scope
is not a note attached to the role; **the scope is the record** — an office list on the person, and a
role on each team membership.

**Today.** The scope is stored. Whether it refuses anything has **never been proven**, because **not
one of 4,166 people has a scope set** — so no refusal has ever fired in real life, not once. Item
**C3**. And the role table cannot even express these roles: it holds four rows shared by every
company, three of them byte-identical. Item **C1**.

### 9. Compliance says record everything

**How it should work.** The admin turns recording on for the company — and that is only half the job.
Turning it on is a **default**; it reaches the people who never chose for themselves. To stop anyone
opting out they must also **lock** it. Two instructions, deliberately separate, because a lock on its
own freezes each person on whatever they happen to hold today — which leaves half the company
un-recorded forever while the screen says "Locked".

**Today.** The company rule exists and the switch reads it. But **the lock leaks**: it is honoured on
the path an admin walks and ignored on the two screens the person walks, which is exactly the wrong
way round. Items **C5** and **CO-4**.

### 10. Someone leaves

**How it should work.** Their access ends. Their **number keeps working** — it loses its owner and
keeps its hours, its greeting, its voicemail and where it sends calls, ready to be handed to whoever
takes the job next. Removing a person is an *ownership* change, never a routing change.

**Today.** **Deleting a person wipes the number's entire routing record** — hours, holidays,
greeting, hold music, voicemail, recording rules and destination, all set to nothing. **35 of 47 live
numbers carry a person**, and four of the five companies that declared a main number declared one
belonging to a person. A guard was written to prevent exactly this and it runs *after* the damage.
Item **C7** — first on the build list.

---

**The pattern across all ten.** Almost nothing here is missing. It is built, and then one link in the
chain is absent — the flag, the scope, the lock, the guard, the menu entry. That is why this reads as
a long list of small items rather than a rewrite, and it is why **proving each one refuses, with a
control, matters more than writing more code.**

---

# 2 · How a call is routed, and how a setting is resolved

Two flows sit under everything above. Drawing them out is the quickest way to see where our chain
breaks.

## A call arrives

```
1.  WHICH NUMBER WAS DIALLED?
    It points at an office, a department, a contact centre, a person,
    a menu or a room.
                              ↓
2.  IS THAT THING OPEN RIGHT NOW?
    Its own hours, and the holiday list. This picks WHICH of the two
    routing configurations applies.
    ✗ Ours never asks this. The hours branch has never executed.
                              ↓
3.  FIRST ACTION — MENU, OR RING THE OPERATORS?
    From the configuration chosen in step 2.
                              ↓
4.  RING, FOR THIS LONG, IN THIS ORDER
    Ring strategy, skills where it is a contact centre, and each
    person's own do-not-disturb and personal hours.
                              ↓
5.  NOBODY ANSWERED — THE FALLBACK
    Voicemail, another team, an external number, a menu. EVERY CALLABLE
    THING HAS ITS OWN MAILBOX, so the caller never hears silence.
```

## A setting is read

```
1.  IS THIS SETTING LOCKED ABOVE THE PERSON?
    If a company or office lock applies, that level's value wins and the
    person cannot change it. A LOCK WITH NO VALUE BEHIND IT FREEZES EACH
    PERSON WHERE THEY ALREADY ARE — the case admins are most surprised by.
    ✗ Ours honours the lock on the admin's screens and ignores it on two
      of the person's.
                              ↓
2.  HAS THE PERSON SET IT THEMSELVES?
    If yes, and it is not locked, their value wins. Most specific wins.
                              ↓
3.  HAS THEIR OFFICE SET IT?
    The office value applies to everyone in that office who has not chosen.
    ✗ Ours has never saved an office rule successfully — not once in the
      product's history.
                              ↓
4.  OTHERWISE, THE COMPANY DEFAULT
    And whatever level supplied the answer, SAY SO ON THE SCREEN — no
    platform in this market does, and ours already computes it.
```

---

# 3 · The shape of an account

Three levels, and three things that hang off the side. A branch office needs its own hours, its own
numbers and its own emergency address; the person who runs it should be given that and nothing more.
Every other decision in this document follows from that.

```
COMPANY ── one customer business. The things there can only be one of.
   │   legal and display name · registered address · branding and logo
   │   CALLER-ID NAME · default country, language, timezone
   │   password policy · MFA policy · session timeout · DIRECTORY VISIBILITY
   │   retention defaults · holidays · the role catalogue · audit log
   │
   │   Its most senior person is the ACCOUNT OWNER. They can create further
   │   admins beneath them, and can see nothing outside this company.
   │
   └── OFFICE ── a place AND the calling rules for that place. One object, not two.
         │   DEFAULT-OFFICE FLAG · EMERGENCY ADDRESS · street address
         │   country · timezone · hours Monday–Sunday · holidays
         │   ITS OWN NUMBERS — these ARE the main line
         │   first action: menu or ring the operators · fallback · ring seconds
         │   OPEN + CLOSED ROUTING · EXTENSION PREFIX
         │   calling policy: recording, international, transfers · voicemail rules
         │
         │   The address half carries the highest-consequence field in the whole
         │   product — it is what emergency services receive.
         │
         ├── DEPARTMENT ── a team that shares calls informally. Ours are RING GROUPS.
         │     members · numbers · caller ID · hours and holidays · hold music
         │     a hold queue · call handling and fallback · auto recording
         │     its own mailbox and greeting
         │
         ├── CONTACT CENTRE ── a team managed as a queue. Ours are CALL QUEUES.
         │     everything a department has, PLUS:
         │       max callers held · max wait · announce position
         │       announce wait time · queue callback · stay in queue after closing
         │       wrap-up time · service-level alerts · per-agent skill level
         │       monitor, whisper, barge · consumes a licence per agent
         │
         │     A department DOES have a hold queue — that is not the dividing line.
         │     The line is wrap-up, supervisor alerts, callback, announcements,
         │     skills and licences.
         │
         └── PERSON ── one home office; as many group memberships as they need.
               ONE OFFICE · GROUP MEMBERSHIPS, EACH WITH A ROLE
               name, photo, job title, pronouns · MANAGER · extension · numbers
               LICENCE · state: invited, active, suspended, removed
               INTERNATIONAL DIALLING · voicemail, PIN and greeting
               call handling and forwarding · caller-ID choice
               personal hours and do-not-disturb · blocked numbers
               personal emergency address

── hanging off the tree, never sitting in it ──

NUMBER   Bought into an office, then pointed at a person, a department, a contact
         centre, a menu, a device, or the office's main line — and moved between
         them without changing anything else. That is the whole point of keeping
         it outside the tree.

DEVICE   Always homed to an office — that is how it has an address. Then
         optionally given to a person. Hot desking lets someone sign in to a
         shared desk and keep their own identity on it.

ROOM     A phone with nobody behind it. A room can be an OPERATOR OF A GROUP,
         exactly like a person — a reception handset that rings with the team.
         We treat rooms and people as unrelated things.
```

---

# 4 · Who may do what — two axes, not seven roles

The obvious design is a list of seven roles on a person. The reference platform does not do that,
and its way is both simpler and safer. Administration of the company and its offices lives on the
person. Everything else is a single field on a membership.

## Axis 1 — on the person: *am I an admin, and of what?*

| Field | Meaning |
|---|---|
| `is_account_owner` | The whole company. Only they may grant this |
| `is_admin` | This person administers *something* |
| `admin_office_ids[]` | **A list.** One office is an Office Admin. Several is a Regional Admin. All of them is company-wide — and that is an explicit, visible choice, never something that happens by leaving the list empty |

**An empty list must cover nobody, and a target with no office must be refused.** Guessing "probably
mine" is exactly how an admin edits someone in another city.

## Axis 2 — on each membership: *what am I inside this group?*

| Field | Meaning |
|---|---|
| `group_id` | which group |
| `group_type` | office · department · contact centre · coaching team |
| `role` | one field, four values: **admin · operator · supervisor · none** |

**The scope cannot be forgotten, because the scope is the row.** You cannot be a supervisor without
being a supervisor *of something*.

## Every role, and what it actually is

| Role | Stored as | What they may do |
|---|---|---|
| **Account owner** | `is_account_owner` | Everything in this company. Billing, licensing, offices, people, roles. **Only they may make someone else an account owner** — already enforced, do not rebuild it |
| **Company admin** | `is_admin` + all offices | Runs the company day to day. Not billing ownership |
| **Regional admin** | `is_admin` + several office ids | Those offices only. Not a separate type — the same flag with a longer list |
| **Office admin** | `is_admin` + one office id | That office: its people, numbers, hours and call handling |
| **Department admin** | membership · department · `admin` | Their departments: members, numbers, hours, handling, hold music |
| **Contact centre admin** | membership · contact centre · `admin` | Their contact centres: agents, queue handling, hours, analytics, agent availability |
| **Supervisor** | membership · contact centre · `supervisor` | Their contact centres only: monitor, whisper, barge, analytics, recordings, agent availability. **Configures nothing** |
| **Agent** | membership · contact centre · `operator` | Answers that queue's calls. Their own phone and settings |
| **Main-line answerer** | membership · office · `operator` | Rings when the company's main number is called |
| **User** | no flags, no admin memberships | Their own phone, voicemail, hours and forwarding. Their own calls only |

## Three rules that close almost every hole

- Nobody may grant a role they do not hold, or outside their own scope.
- An admin may assign numbers, licences and roles but may **not** edit somebody's personal profile.
- The right to **configure** a team and the right to **listen** to its calls are separate grants,
  always. Setting a team's opening hours must not hand over every recording it ever made.

---

# 5 · How a setting is decided

## The cascade

**Company → Office → Person. The most specific level that has an answer wins.** A company rule
restricting international calls applies to every office, unless that office has an exception, which
applies to everyone in it, unless an individual has one.

**Per feature, not global.** Do not write one "company always wins" rule. Some features genuinely
carry their value at the person level — international dialling is one, and our own switch already
reads it there. Establish the rule for each feature you touch, and say in your report which you
**verified** and which you **assumed**.

## Three instructions that are not the same thing

| Instruction | Means | Does **not** mean |
|---|---|---|
| **Default** | Use this, unless an allowed exception exists | that anyone is prevented from changing it |
| **Lock** | The person cannot change this | that any particular value is in force |
| **Required value** | Recording must be ON | that exceptions are prevented |

**A lock does not assert a value. It freezes whatever is already in force.** An admin who wants
everyone recorded needs *two* instructions — a value, and a lock. A lock on its own leaves half the
company un-recorded forever while the screen says "Locked". Model and test that case explicitly; it
is the one admins are most surprised by, and the one that becomes a compliance incident.

## Three questions, three mechanisms — kept apart

1. **Admin flags** — *May this person administer this object at all?* The account-owner flag, or the
   admin flag plus the office list.
2. **Membership role** — *May they administer, answer for, or watch over **this** group?* The role on
   their membership row for that department or contact centre. Nothing global is consulted.
3. **Settings policy** — *May they change this particular field on this screen?* A policy set at
   company, office or person level, most specific winning. Anything not selected is made read-only —
   and that read-only *is* the lock.

**Keeping these three apart is the point.** Our system tries to answer all three from one permission
tree, which is why scope enforcement keeps landing in the wrong layer. Keep the tree for question 3,
where it is genuinely good.

## Two things to do that nobody in this market does well

- **Show which level supplied the value.** No major platform can answer "why is this setting this way
  for this person?" Our resolver already computes it — it just does not return the source. Cheap, and
  it removes most support calls in this area.
- **When a parent default changes, always ask who it applies to** — everyone, only those who never
  chose for themselves, or only new people. Default to the middle. **We already do this and it is
  correct. Do not change it.**

---

# 6 · Open and closed are two configurations, not one plus an exception

Every object that answers calls — office, department, contact centre — should carry **two complete
routing configurations**. The hours decide which one is in force. We store hours and rely on the
switch comparing the clock, which is why a 2am call has taken the daytime route on this platform
more than once.

| | **Open** | **Closed** |
|---|---|---|
| 1 | first action — play a menu, or ring the operators | a *different* first action |
| 2 | its own operator list and ring strategy | a *different* operator list — or none at all |
| 3 | fallback when nobody answers | a *different* fallback destination |

**Why it is the better model.** Closed-hours behaviour becomes something an admin can see, set and
test — instead of an absence they have to reason about. Holidays pick the closed configuration too.

---

# 7 · Voicemail is six settings at four levels

**Everything that can receive a call must be able to have a mailbox** — a person, a department, a
contact centre, the main line, and a number pointed at none of them. If voicemail only exists on
people, a department nobody answers just drops the call.

| Setting | Lives at | Inherits | Lockable | Owned by |
|---|---|---|---|---|
| **The mailbox itself** | person · department · contact centre · main line · number | no — each has its own, or none | locked | whoever administers that object |
| **Greeting** | person, with a company or office default | copied, not linked | yes | the person, unless locked |
| **PIN and PIN policy** | company → office → person | yes | policy always locked | admin sets the rule, person sets the PIN |
| **To email / to text** | company → office → person | yes | yes | admin defaults it, person may opt out unless locked |
| **Who else may listen** | per mailbox | no | locked | the object's admin — **a listening grant, not a configuration grant** |
| **Retention** | company → office → department or contact centre → person | **yes, live** | locked; a legal hold beats every level | compliance |

**Ring time and voicemail are one decision, not two.** How long a phone rings before it gives up, and
where the call lands when it does, belong on the same screen. Split them and an admin sets half a
rule believing they set all of it.

---

# 8 · The functionality register

Seven areas. Every function a customer account needs, the state it is in today, and the work that
closes it. **Where a state was measured, it names its evidence. Where it was not, it says so** — an
unproven claim presented as a finding is the failure this project keeps repeating.

**WORKS** built and behaving · **PARTIAL** built, not finished or not wired ·
**BROKEN** built, and it does the wrong thing · **MISSING** no screen, no field ·
**UNPROVEN** code exists; nobody has made it refuse

## A · Company

| Function | How it should work | State | What to build |
|---|---|---|---|
| Company profile | Name, address, logo, branding. One owner of the record, with a version so two admins cannot silently overwrite each other | WORKS | — |
| Security policy | MFA, password rules, session timeout, IP allowlist, SSO. Company level only, always locked | WORKS | — |
| Caller-ID name | The business name shown on outbound calls, defaulted down to each number | **MISSING** | **C12** — build it. Customers expect it and it cannot be set at all today |
| Directory visibility | Who appears in the company directory, and to whom. Narrowed per office | **MISSING** | **C12** — defer. No launch customer has asked |
| Company rules | Recording, transcription, monitoring, display number, hours, voicemail — each a default with an optional lock | WORKS | Locks are the gap — **C5** |
| Ringing & voicemail | Ring time and where the call lands, together on one screen | **BROKEN** | **C11** — built and routed but has no menu link. Nobody can change it. Two rows in one file |
| Calling / international | Which countries this company may dial | **BROKEN** | **C11** — same fault, and this screen is the *only* writer of a rule the switch reads on every outbound call |
| Extra profile fields | Employee ID, start date and the like, defined once and filled per person | **BROKEN** | **CO-2** — the store returns nothing. The one company row that survived the September re-check |
| Holidays | Company list, pushed down to offices and lines, with bulk apply | WORKS | Make holidays select the closed configuration — **C13** |
| Retention policy | Recordings, voicemail, messages. Cascades all the way down; a legal hold beats every level | PARTIAL | **C10** — company-wide only today, no cascade beneath it |
| Audit / change log | Who changed what, what it was before, **and refusals as well as successes** | PARTIAL | **C9** — records successes only; no outcome column. One audited read logged 0 rows against 661 redirects |
| Role catalogue | The company's own roles, which it may extend | **BROKEN** | **C1** — one shared definition serves every company and three of its four rows are identical |
| Break reasons · duty policy · campaign timers · alerts · messaging · desk-phone rules | Company defaults for the contact-centre workday and hardware | WORKS | — |

## B · Office

| Function | How it should work | State | What to build |
|---|---|---|---|
| Create and edit an office | Name, country, timezone, address. Cloning an existing office saves most of the work when a company opens its fifth | WORKS | Cloning is worth adding later; not version one |
| Default office | A flag, so anything unassigned has somewhere to fall back to | **MISSING** | Small. Add the flag with the office work |
| Emergency address | Per office, overridable per person for home workers. The highest-consequence field in the product | WORKS | Person-level override — check it exists before assuming |
| Hours and holidays | Per day, per office, and they must actually decide routing | **BROKEN** | **C13** — stored, but the office branch of the switch has **never executed**: 0 hits over 282,749 log lines, against a live control of 130,018 |
| Open / closed routing | Two complete configurations, hours decide which | **MISSING** | **C13** — the highest-value structural change in this document |
| Main line | The office's own numbers, its first action and its operator list. **No separate object is needed** | PARTIAL | **C8** — half-built as a separate table. **Recommend dropping it** and letting the office own its numbers, which is how the reference platform does it |
| Office policy | Six sections: voicemail PIN, recording, transcription, monitoring, display number, hours | **BROKEN** | **C4** — **has never saved successfully, ever**. 0 rows, and a binlog scan found zero row events in the table's whole history. A fix was deployed and never tested |
| Extension prefix / pool | Company pool → office prefix → person, so two offices cannot collide | **MISSING** | **C12** — build it. Extensions are assigned ad hoc and nothing warns |
| Office admins | The admin flag plus this office's id on a person | UNPROVEN | **C3** — scope is stored; **0 of 4,166 people have one set**, so no refusal has ever fired |

## C · Departments and contact centres

| Function | How it should work | State | What to build |
|---|---|---|---|
| The two are different objects | Ring groups are departments. Call queues are contact centres. Supervisor and contact-centre admin exist only on the contact-centre side | PARTIAL | **C6** — two screens exist; the model and the language still treat them as one idea |
| Members and operators | People **and rooms**, each membership carrying its own role | PARTIAL | **C1** — the join exists, the role on it does not. Rooms as operators is a new idea for us |
| Numbers, hours, hold music, greeting | Per group, defaulting from the office | WORKS | — |
| Its own mailbox | Every group that can be called has one | PARTIAL | **C10** — the shared dialog is wired into queue, department, menu and number editors. Confirm every path, fill the gaps |
| Queue treatment | Max callers, max wait, position and wait-time announcements, callback, stay-in-queue after closing | PARTIAL | Settings exist. **Verify each reaches the switch, with a control** — this area has produced false findings in both directions |
| Wrap-up time | After a call, before the next one is offered | PARTIAL | Defaults exist at company level; confirm per-queue |
| Skills per agent per queue | Rated on the person, used to choose who is offered the call | PARTIAL | **PE-8** — the real feature exists and is hidden in a drawer, while a column labelled "skills" shows queues |
| Service-level alerts | Thresholds that tell a supervisor the queue is in trouble | WORKS | — |
| Monitor, whisper, barge | Contact-centre admin and supervisor, **for their own queues only** | **BROKEN** | **S-3** — **no server-side role check at all.** Not an HTTP route, which is why every route audit missed it. The permission tree actively grants agents barge and listen |
| Agent availability / duty | A supervisor may set an agent available, for their own queues, and only if the company allows it | **BROKEN** | **PE-5** — company-wide today, zero scope checks in the guard. Ship the switch **off** |
| Licence on join | Adding an agent consumes a contact-centre licence and fails cleanly if none is free | **MISSING** | Worth copying. Prevents silent over-assignment |

## D · People

| Function | How it should work | State | What to build |
|---|---|---|---|
| Invite and add | Invited, then active on first accepted sign-in. No role change while invited | **BROKEN** | **PE-4** — invites are created active with a password and the badge says Active before anyone has ever signed in |
| Lifecycle | Invited · active · suspended · removed, with a grace period and restore | WORKS | 72-hour restore is ahead of the market |
| Identity fields | Name, email, job title, office. Admin-owned | WORKS | — |
| Presentation fields | Photo, preferred name, **pronouns**. Person-owned | PARTIAL | **MA-6** — add pronouns |
| Manager / reporting line | Feeds rule-driven group membership and every hierarchy report | **MISSING** | **C12** — build the field. One column and one picker; adding it later means backfilling every person by hand |
| Extension | From the office's pool | PARTIAL | Needs the pool — **C12** |
| Licence | Separate from role. Clamp the role's tree to the plan on save | WORKS | — |
| Role and scope | Two admin flags, an office list, and a role per group membership | **BROKEN** | **C1**, then **C2** and **C3** |
| Group admin powers | A group-level admin owns membership and duty — never email, licence, office, role or delete | **BROKEN** | **PE-6** — ours can delete, re-role and suspend members of their group |
| Numbers assigned | Primary plus additional | WORKS | — |
| Removing a person | Clears **ownership only**. The number keeps its routing | **BROKEN** | **C7** — **live data loss.** Deleting a person nulls the number's entire routing record: hours, greeting, hold music, voicemail, destination. **35 of 47 live numbers carry a person** |
| Reserved role names | Nobody may create a custom role called by a built-in name | PARTIAL | **C14** — four names are reserved; "super admin" is not, and two screens match role names as text |
| Screens tell the truth | A screen never claims a guard that is not there, or denies one that is | **BROKEN** | **PE-7** — three screens currently say the opposite of what the server does |

## E · A person's own settings

| Function | How it should work | State | What to build |
|---|---|---|---|
| Profile, preferences, phone, security | Person-owned, with an admin default and an optional lock | WORKS | Security is the one screen whole end to end |
| Notifications | One person's preferences never reach another's | PARTIAL | **MA-1** — the isolation helper is built and **not wired** |
| Greetings | Their own recordings, playable | PARTIAL | **MA-2** — a repair is prepared and has never been run: 9 broken slots across 6 people |
| Voicemail and PIN | Person sets the PIN; the company sets the rule | WORKS | Cascade is the gap — **C10** |
| The lock is honoured | A locked setting is visible, not editable, and says who locked it | **BROKEN** | **CO-4** — honoured on the admin's path, ignored on the person's, which is the wrong way round |
| Forwarding, do-not-disturb, personal hours | Person-owned, bounded by the office's hours | WORKS | — |
| Blocked numbers | Personal list; a shared line's list is admin-owned | WORKS | — |
| Two tabs, two edits | Both survive | **BROKEN** | **MA-5** — every save starts from a record read minutes ago; no screen re-reads before sending |
| Signing out | You may only sign yourself out | **BROKEN** | **MA-4** — the server takes the target from the request and never checks it is you |
| One place to find it | One URL tree, every screen reachable by clicking | PARTIAL | **MA-3** — two trees serve the same screens, and Video exists in only one of them |

## F · Numbers, devices and rooms

| Function | How it should work | State | What to build |
|---|---|---|---|
| Buy and assign | Into an office, then pointed at a person, group, menu, device or main line | WORKS | — |
| Caller-ID name per number | Defaults from the company, overridable per number | **MISSING** | Follows **C12** |
| Reserved pool | Released numbers return to a pool with their history, and are quarantined before reuse | PARTIAL | An archive exists; quarantine and provenance do not |
| Number coverage screen | Guarded like every sibling | **BROKEN** | **PE-2** — it carries **no guard at all** while every sibling carries one |
| Desk phones | Homed to an office, then given to a person | WORKS | — |
| Rooms as operators | A room handset rings with the team, like a person | **MISSING** | New concept for us. Cheap, and it is what a reception desk actually needs |
| Hot desking | Sign in to a shared desk, keep your own identity | **MISSING** | **C12** — defer. It belongs with desk phones, in its own piece of work |

## G · The settings engine, across everything

| Function | How it should work | State | What to build |
|---|---|---|---|
| The cascade | Company → office → person, most specific wins, per feature | PARTIAL | **C5**. The office level cannot work until **C4** makes a save survive |
| Default, lock, required value | Three instructions, including a lock with no value behind it | PARTIAL | **C5** — three tests, three different results |
| Apply to everyone | Applying without locking reaches only people who never chose for themselves | WORKS | **Do not change it.** Confirmed correct; three tests protect it |
| Which level decided this? | Every inherited field says where its value came from | **MISSING** | Our resolver already knows — it just does not return the source. Cheap, and nobody in this market does it |
| Settings templates | A named set of settings a new person starts with, chosen by their role | PARTIAL | Roles and templates both exist and have never been introduced to each other. Pick a role, get its settings |

---

# 9 · What to build, in order

No dates and no day counts — the team sizes its own work. What is fixed is the order, because
breaking it wastes effort or causes an outage. Nothing in a later group starts until the group
before it is landing.

## First — depends on nothing, and all three are cheap

- **C7** — Stop a person's deletion wiping a number's routing. **It is losing data now.**
- **C11** — Put the two unreachable company screens back in the menu. Two rows in one file.
- **C14** — Reserve "super admin" as a role name, and check whether the server matches names too.
  That check decides how big it is.

## Second — the two gates everything else waits on

- **C1** — The role model: two admin flags, an office list, a role on each membership.
  **Re-scope it before starting** — it is smaller than first written.
- **C4** — Make an office policy save, end to end. Until a save survives, there is no office level
  for anything to cascade through.

## Third — parallel, once the gates are landing

- **C2** — Attach contact-centre admin and supervisor to their queues. Closes the monitoring hole
  with it.
- **C3** — Enforce office scope on the server, and **make a refusal actually fire**.
- **C5** — Default, lock and required value as three separate things.
- **C6** — Split departments from contact centres in the model and the words.
- **C9** — Record refusals in the audit log, not only successes.
- **C13** — Open and closed as two routing configurations. Best done beside C4.

## Fourth — needs both gates finished

- **C10** — Voicemail at every level it belongs at.
- **C12** — Extension pool, manager field, company caller-ID name. Directory visibility and hot
  desking wait.

## A decision, not a build

- **C8** — Main Line. **Recommend dropping the separate table** and letting an office own its
  numbers — which is how the reference platform does it, and it is less to build.

---

**Before any of it.** A screen is not finished when the code is written. It is finished when a second
person has retested it against the real system **with a control**, it is installed, and somebody has
signed in and used it. Every claim names the machine its evidence came from. **No builder marks their
own work confirmed.**

---

# What this is built on

**The structure, the role model and the settings mechanisms** were read from the reference
platform's public API schema on 21 September 2026 — a machine-readable contract, not a help page.
The admin tiers and the settings cascade come from search extracts of help pages that refuse
automated retrieval; treat those as strong inference, not as read.

**What is measured and what is quoted.** Counts from the live API box — 0 policy rows, 282,749 log
lines, 35 of 47 numbers, 0 of 4,166 scopes, 9 broken greeting slots — were read by others on 19 and
20 September and should be re-read with a control before anything is migrated. The screen and routing
states were checked in the code on 21 September.

No live system was touched to produce this. Nothing here is CONFIRMED — that word belongs to an
independent auditor, and it is earned by retesting against the real thing.
