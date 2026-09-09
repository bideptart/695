# Company object model

How a cloud phone account is put together: what the objects are, what attaches at each
level, and what the two reference products call them.

Vendor names appear here because this is internal research. They must never reach product
or UI copy.

---

## The hierarchy

```
COMPANY  ── the account. One per customer. Identity, security, billing.
   │
   ├── DIVISION  ── an access boundary. "The retail brand", "EMEA", "the acquired business".
   │       │        Optional: a small customer sees one, called Home, and never thinks about it.
   │       │        Objects live in exactly one. Roles are granted over one, several, or all.
   │       │
   │       ├── SITE  ── a place, and the calling rules for that place.
   │       │      │      Splits into two objects underneath: a LOCATION (the street address,
   │       │      │      with floors) and the telephony configuration that points at it.
   │       │      │
   │       │      ├── GROUP  ── a team. Takes calls, or grants access, or organises people.
   │       │      │      │       Membership is manual or rule-driven.
   │       │      │      │
   │       │      │      └── USER  ── a person. Belongs to one site and one division;
   │       │      │                    may belong to many groups.
   │       │      │
   │       │      └── USER (people not in any group still belong to a site)
   │       │
   │       └── (queues, flows, contact lists, campaigns, schedules — all division-scoped)
   │
   ├── NUMBER   ── assignable. Bought into a SITE, then pointed at a USER, a GROUP,
   │               a MENU/FLOW, a DEVICE, or a site's MAIN LINE.
   │
   └── DEVICE   ── assignable. Always homed to a SITE (that is how it has an address),
                   then optionally assigned to a USER or left as a common-area phone.
```

**Numbers and devices are not levels.** They hang off the tree rather than sitting in it.
That is the whole point: a number can move from a person to a team to a menu without
changing anything else, and a device can be reassigned without changing where it is.

---

## What attaches at each level

### Company
The things there can only be one of.

Legal and display name · registered address · billing owner · primary admin · default
country · default language · password policy · MFA policy · session and inactivity policy ·
directory visibility policy · retention policy default · CNAM requests · the role catalogue ·
the division list · audit log.

Everything here is a **global** setting: set once, always locked, no lower level can override.

### Division
An access boundary, not a settings level. It holds no configuration of its own — it holds
*objects*, and roles are granted *over* it.

What it isolates: users, queues, flows, campaigns, contact lists, extensions, schedules,
scripts, wrap-up codes and more. What it does **not** isolate: billing, security policy, or
the audit log. Customers routinely assume a division is a mini-company; it is not, and saying
so on the division screen avoids an expensive misunderstanding.

### Site
A place, and the calling rules for it.

Street address (with floors) · **dispatchable emergency address** · emergency number
configuration · timezone · main line · caller ID number and name · dial plan / number
classification · outbound routes · business hours · holidays · calling policy (recording,
international, transfers) · the default site flag.

This is where most of the operational configuration lives, and it is where the
highest-consequence field in the whole model lives — the address emergency services receive.

### Group
A team.

Members (manual or rule-driven) · numbers and labels · caller ID · routing method · business
hours · holidays · hold music · retention policy · optionally, a granted role.

A group should be one object with capability flags — *takes calls*, *grants roles*, *appears
in the directory*, *is a chat space* — not four different object types. A team that grows
past twenty-five people should gain features, not require migration to a different object.

### User
A person.

Profile (name, preferred name, photo, title, manager) · site · division · extension ·
numbers · licence · role grants · group memberships · personal working location (emergency
address override) · voicemail and greeting · call handling and forwarding · caller ID choice ·
language · timezone · presence and personal hours · notification preferences · personal
contacts · blocked numbers.

Most of these are **personal** settings: user-owned, admin-defaultable, admin-lockable.

### Number (assignable)
Type (local / toll-free / fax / SMS) · owning site and location · **emergency capability** ·
caller ID name · porting status · assignment target · SMS registration · label.

### Device (assignable)
Type (managed / bring-your-own SIP / app / room / analogue adaptor) · **site** (mandatory —
this is how it has an address) · base settings profile · line keys · assigned user or common
area · device-reported or static emergency address · firmware.

---

## Genesys vs Dialpad naming

| Our term | Genesys Cloud | Dialpad | Notes |
|---|---|---|---|
| Company | Organization | Company | Genesys `Organization` carries name, defaultLanguage, defaultCountryCode, defaultSiteId |
| Division | **Division** (max 50; Home is default and undeletable; "All" = org-wide) | **— none —** | The single biggest structural difference. Dialpad's only scope is the office |
| Site — the place | **Location** (street address, floors, site contact, emergency ANI) | *(part of Office)* | Genesys keeps these as two objects; Dialpad fuses them into one |
| Site — the calling rules | **Site** (timezone, media model, caller ID, number plans, outbound routes) | **Office** | A Genesys site *references* a location; several sites can share one |
| Main company number | *(no object — a DID assigned to a call flow)* | **Main Line** | Dialpad has a first-class object; Genesys assembles it from generic parts |
| Group — takes calls | **Queue** (+ skill expression groups for dynamic membership) | **Department** (≤25 seats) or **Contact Center** (≤500, licensed) | Dialpad splits on scale and licence; Genesys does not |
| Group — organises people | **Group** (general; `callsEnabled`, `rolesEnabled` flags) | *(no direct equivalent)* | Genesys uses one object with capability flags |
| Group — supervision unit | **Work team** | **Coaching Team** | Assignable to a queue as a unit in Genesys |
| Group — grants access | **Group** with `rolesEnabled` | **— none —** | Dialpad: *"Is there group-level granularity? Not yet"* |
| User | **User** / "Person" | **User** / "team member" | |
| Reporting line | **User.manager** (required for hierarchy views) | **— not documented —** | Genesys builds group membership rules on it |
| Extension | **Extension** + **extension pool** | **Extension** (per user) | Genesys manages pools; Dialpad assigns ad hoc |
| Number | **DID** / **toll-free number**; **DID Range**, **DID Assignment** | **Number** (local / toll-free / fax / SMS) | |
| Unassigned number | *"Unassigned"* filter | **Reserved Pool** (with provenance) | Dialpad's is a real object with history |
| Device | **Phone** (Managed / Unmanaged / Remote / WebRTC) | **Desk phone** / **Room phone** | Genesys categorises by control level, Dialpad by who it is for |
| Device template | **Base settings profile** (with chain-link inherit/override) | **— none —** | The best inheritance UI found in either product |
| Common-area phone | **Phone** assigned to a site, no user | **Room phone** (no user account, no voicemail) | |
| Role | **Role** (custom roles supported; 1,435 permissions in 74 domains) | **Admin tier** + 5 fixed **roles** (custom roles not supported) | |
| Role grant | **Grant** = subject × division × role | Role + selected office(s) | |
| Emergency address | Location emergency ANI + **HELD** for phone-reported location | **E911 location** + **Dynamic E911** for apps | Complementary: one covers hardware, the other covers remote workers |
| Personal setting lock | **— none —** | **User Settings Policy** (15 settings, 3 levels) | The reverse of the usual pattern |
| Business hours | **Operating schedule** (a reusable object) | Per-line **Business Hours** (duplicated everywhere) | Genesys's scales better; Dialpad bolted on bulk holiday editing |
| Audit log | **Audit Viewer** (14-day UI window, APIs beyond, EventBridge stream) | **— not documented —** | |
| Retention | Recording retention policies + **deletion protection** (legal hold) | **Retention Policy** at 5 targets, inheriting downward | Complementary again |

---

## The three settings classes

Every setting in this model belongs to exactly one of three classes. Saying which, on the
screen, is what makes a settings model explicable.

| Class | Where it is set | Inherits? | Lock? | Examples |
|---|---|---|---|---|
| **Global** | Company only | No — nothing below can set it | Always locked | Company name, MFA policy, password policy, session timeout, CNAM, audit |
| **Scoped** | Any level, narrowest wins | Yes, live | Lockable at any level | Language, recording, retention, business hours, caller ID, dial plan |
| **Personal** | User, with an admin default | Default is copied, not linked | Lockable per setting | Voicemail greeting, ringtone, personal hours, call handling, working location |

Two rules make this work, and neither reference product applies them consistently:

1. **Show which level supplied the effective value,** using the chain-link idiom that already
   exists on device settings in one of the reference products. Neither product can currently
   answer "why is this setting this way for this person?" — that gap is the root cause of
   most of the confusion catalogued in Area 10 of the workbook.
2. **When a parent default changes, always ask who it should apply to** — everyone, only
   those who have not overridden it, or only new people — and default to the middle option.
   One reference product already does exactly this on emergency addresses, and it is the best
   single interaction found anywhere in this research.

---

*Full detail, with citations, in `company-structure-reference.xlsx`.*
