# The reference product's model for phone numbers

**A structural audit of the reference product only. Written deliberately BEFORE
any comparison with our own product.**

Prepared 20 September 2026. Reference product studied: **Dialpad**.
Method: `.claude/skills/study-the-reference-product/SKILL.md`.

---

## 0. What this document is, and what it is not

**It is** a description of how one mature UCaaS product has decided to model
phone numbers: what a number *is* to them, the states it can be in, what it can
be attached to, which screens exist and why, how identity and address are bound,
how Numbers touches every other part of their product, and how they charge for it.

**It is not** an audit of Unified. A separate engineer is doing that in parallel.
Nothing here says what we should build. Where I think their model would be wrong
for us, I say so in §11 and leave the decision to the owner in §12.

**Their prices in this document are evidence of how a market prices this, not
our prices.** Never quote a figure from here to a customer.

**The competitor's name appears in this document only.** It must never enter
product code, UI text or code comments.

---

## 1. Plain English first — the five sentences that matter

For the owner. Everything below is the detail behind these.

1. **A number belongs to the company, never to a person.** A person is only ever
   the number's *current destination*. Take the person away and the number stays.
2. **A number is in exactly one state, and that state is "what it currently
   points at".** There is no separate "assigned yes/no" flag. "Nobody" is itself
   one of the states, and it is called *available*.
3. **The number object itself is almost empty.** It holds the digits, the type,
   the state and the thing it points at. The emergency address, the display name,
   the greeting, the hours, the routing — all of that lives on the *thing it
   points at*, not on the number.
4. **A number is a billing line.** Their invoice is literally a count of lines.
   The first number on any person or team is included in that person's or team's
   licence; every number after the first is a separate paid line.
5. **The first number a person gets is part of their identity and cannot be taken
   away or moved.** Everything after that is inventory and can be moved freely.

---

## 2. Where the corpus is — do not re-fetch it

| Source | Location | Size | Retrieved |
|---|---|---|---|
| Their help centre, mirrored as markdown | `/home/ucaas/UCAAS/research/dialpad-kb/articles/` | 918 articles, 7.6 MB | 29 Aug 2026 |
| Full article index (titles + blurbs, incl. articles not mirrored) | `/home/ucaas/UCAAS/research/dialpad-kb/index.txt` | 1,361 entries | 29 Aug 2026 |
| Their public API reference pages, with the embedded OpenAPI document | `/home/ucaas/UCAAS/research/dialpad-api/pages/` | 16 pages, 15 MB | 20 Sep 2026 |
| **The number-related schema, extracted and readable** | **`docs/numbers-reference/reference-number-api-schema.json`** | 26 KB | 20 Sep 2026 |

Also already in this folder, from the 8 September parity pass:
`numbers-identity-reference.csv` / `.xlsx` (26 rows benchmarking us against
Genesys and Dialpad) and `README.md`.

### Honest notes on the corpus

- **443 of the 1,361 indexed articles were never mirrored.** Among the missing are
  **46 country-specific porting guides** plus an index page for them. Their titles
  and one-line blurbs are in `index.txt`, so their *existence and subject* is
  proven; their *contents* are not in the corpus.
- **I could not fetch them today.** `help.dialpad.com` returns a Cloudflare
  interstitial (HTTP 403, "Just a moment…") to a plain browser-UA request.
  **I ran the control the house rules require:** the same request for
  `porting-faqs.md` — an article we already hold on disk — also returned 403.
  So the 403 is host-wide bot blocking, and is **not** evidence that those 46
  guides have gone away. Getting them needs a real browser session or a
  challenge-solving fetch; it is a half-hour job for whoever needs the detail.
- **The API spec is a better source than the prose and I have leaned on it.**
  Their docs site has `openapi_download` disabled, but the full OpenAPI document
  is embedded in each reference page as served to the renderer, and that is what
  `reference-number-api-schema.json` was extracted from. It is exhaustive and
  cannot hand-wave. Where prose and spec disagree I have said so.
- **One mirror artefact to be aware of:** the file `number-porting.md` in the
  corpus actually contains the article titled *"Port In Your Toll-Free US Number"*,
  and `number-management.md` contains *"Add Local or Toll-Free Numbers"*. Slugs
  and titles do not always line up. Cite by title, not by filename.
- Throughout, **cited** means I can point at an article or the spec.
  **Inferred** means I worked it out and it could be wrong.

---

## 3. Vocabulary — their word → what it actually means

The next engineer maps ours onto this. Note carefully the four rows where the
same English word means a *different object* in their product than in ours.

| Their word | What it actually means | Careful |
|---|---|---|
| **Company** | The top-level tenant. Owns all numbers, all licences, the brand registration. | |
| **Office** | A billing + regulatory + numbering region inside a company. Has its own main line, its own emergency address, its own area code, its own plan and currency, its own admins. **Not a building.** | ⚠️ We say "location" and usually mean a building. Theirs is closer to a sub-tenant. |
| **Main Line** | The company's/office's own phone line. Auto-created at signup, free, **cannot be deleted**, must keep at least one local number. | ⚠️ We have no equivalent first-class object. |
| **Shared Line** | Collective term for Main Line + Department + Contact Center — anything a number can point at that is a *team* rather than a person. | |
| **Department** | A full phone line: its own numbers, hours, greeting, hold queue, voicemail, caller ID, fax number. Up to 25 seats. | ⚠️ Much heavier than a "ring group". |
| **Contact Center** | The same thing plus on/off duty, dispositions, wrap-up, live dashboards, SLAs. Up to 500 seats. Their API calls it `callcenter`. | The dividing line from Department is **whether agent on/off-duty is recorded**. |
| **Call Router** | An API-driven routing target. You give it a number; on each call it asks *your* webhook where to send the call. | ⚠️ A number can point at a customer's own code. |
| **Room** | A shared physical phone (reception, meeting room) that holds a number in its own right and has its own emergency address. | ⚠️ Not a "meeting room" in the video sense. |
| **Operator** | A member of a Main Line or Department. | ⚠️ We would say "agent" for both. |
| **Agent** | A member of a Contact Center. | |
| **Reserved Numbers / Reserve Pool** | Numbers the company owns that point at nothing. **Still billed.** | ⚠️ "Unassigned" but *not* "free". |
| **Cooling pool** | Where a number sits for 7 days after being deleted from the reserve pool, before it goes back to the public. Recoverable by support within those 7 days. | |
| **Available** (API `status`) | The spec's name for "in the reserve pool". | |
| **Swap** | Replace a target's *primary* number with a different one in one action. Old one goes back to the pool. | Distinct from assign/unassign. |
| **Local / Toll-Free / Fax / Mobile** | Number *types*, with different rules about what they may be attached to. | |
| **Line** | Their billing unit. A "line" = one callable thing + one number. Every licence they sell is named `<something>_lines`. | ⚠️ This is the key commercial word. |
| **Additional number line** | The licence consumed by the 2nd and subsequent number on any one target. | |
| **Local Presence** | A purchased *bundle* of numbers used only as outbound caller ID, matched to the area code being dialled. API status `dynamic_caller`. | ⚠️ Numbers that are never "assigned" to anything. |
| **Relay / shadow number** | A throwaway intermediate number used so a mobile-carrier call still shows the company caller ID. Invisible to the customer as an owned number. | |
| **CNAM** | The *name* shown with a caller ID. Separate from the number, 15 characters, US/CA only, updated by CSV upload. | |
| **E911 / Registered Location for Emergency Calls** | The dispatchable street address. Held on the **office**, the **user** and the **room** — never on the number. | ⚠️ We use the word "address" for two unrelated things. |
| **Place of Primary Use (PPU)** | A *third* address, on the billing plan, that decides tax jurisdiction. | ⚠️ Third distinct address concept. |
| **Brand / Campaign** | The messaging-regulator registration (TCR). A brand is the company; a campaign is a reason for texting. Numbers inherit the company's *default* campaign. | |
| **Losing / winning carrier** | The old and new provider in a port. All ports are started by the *winning* carrier. | |
| **LOA** | Letter of Authorization. The signed document that authorises a port. | |
| **CSR** | Customer Service Record — the record you request from your old carrier that contains everything the port form needs. | |
| **FOC** | Firm Order Commitment — the losing carrier's binding date. Until FOC, no port date is real. | |
| **Failover number** | A non-platform PSTN number that calls go to if the platform itself is down. | ⚠️ Not "no answer" forwarding. |
| **Forwarding number** | A personal PSTN number (mobile) a user's calls also ring on. Max 5. The most recent doubles as their failover. | |

---

## 4. What *is* a number to them? — the answer that cascades

> **A number is an inventory item owned by the company, whose entire state is
> "the thing it currently points at".**

It is not an attribute of a person, and it is not an attribute of a line. It is
its own row, in a company-wide list, with a pointer.

The proof is the object itself, from their published API
(`protos.number.NumberProto`, cited; full text in
`reference-number-api-schema.json`):

| Field | Type / values |
|---|---|
| `number` | E.164 string |
| `type` | `free` · `local` · `mobile` · `softbank` · `tollfree` |
| `status` | `available` · `pending` · `porting` · `user` · `department` · `call_center` · `call_router` · `call_service` · `office` · `room` · `shared_line` · `dynamic_caller` |
| `target_id` | int64 |
| `target_type` | `user` · `department` · `callcenter` · `callrouter` · `office` · `room` · `channel` · `staffgroup` · `coachinggroup` · `coachingteam` · `unknown` |
| `company_id` | int64 |
| `office_id` | int64 |
| `area_code` | string |
| `deleted` | boolean — *"whether this number has been ported out"* |

Four things follow from that table, and they are the spine of the whole design.

### 4.1 The state and the assignment are the same field

`status` is documented as *"The current assignment status of this number"*. There
is no `assigned: true/false`. The lifecycle states (`available`, `pending`,
`porting`) and the assignment-target kinds (`user`, `department`, `call_center`,
`office`, `room`, …) **live in one enum**. A number is *in the state of being a
department's number*.

This is why their "Assigned to" filter on the Number Management page offers
*Reserved numbers* in the same dropdown as *Users*, *Rooms*, *Office mainlines*,
*Departments* and *Contact centers* (cited: *Number Management*). Those are not
two filters glued together; it is one field.

**This is the single biggest structural difference from a naive design**, which
almost always models `is_assigned` plus a nullable `owner_type`/`owner_id` and
then discovers the two can disagree.

### 4.2 The number object carries almost nothing

Look at what is **not** on it: no emergency address, no caller-ID name, no label,
no greeting, no routing, no hours, no messaging campaign, no purchase date, no
price, no port status detail, no country (only an area code).

Everything a user would call "the settings for this number" is held on the
**target**: `/offices/{id}/e911`, `/users/{id}/e911`, `/users/{id}/caller_id`
(cited: API paths). The number is a pointer; the behaviour is at the far end of
the pointer.

**Inferred consequence:** move a number from a department to a user and it
inherits an entirely different set of hours, greeting, voicemail and emergency
address, because none of that ever travelled with the number. That is a
deliberate simplification, and it is also why their UI can offer one-click
reassignment without a migration dialog.

### 4.3 "Primary" is a property of the assignment, not of the number

`AssignNumberMessage` carries `primary: boolean, default true` (cited). The
number does not know it is primary; the *link* does. One target has one primary
number and any amount of secondaries.

### 4.4 The only terminal state recorded on the number is "ported out"

`deleted` is documented as *"whether this number has been ported out of Dialpad"*
— not "deleted" in the ordinary sense. A number released back to the carrier pool
simply leaves the company's list. A number the customer took to a competitor is
kept as a tombstone. **Inferred:** they keep it because call records and invoices
still refer to it.

---

## 5. The lifecycle, end to end

### 5.1 Acquisition — there is no "buy a number" step

This surprised me and it is worth dwelling on.

**Their API has no number-search and no number-purchase endpoint.** The whole
number surface is: `GET /numbers`, `GET/DELETE /numbers/{number}`,
`POST /numbers/assign`, `POST /numbers/{number}/assign`, `POST /numbers/swap`,
`PATCH /numbers/tags`, `POST /numbers/format`, plus per-target
`assign_number`/`unassign_number` on users, offices and rooms (cited: API paths).

Acquisition is a *side effect of assignment*. The auto-assign endpoint is
documented as:

> *"The number is taken from the company's reserved pool if one exists, otherwise
> a new number is allocated from the provided area code."* (cited)

So the sequence is always: **you say where the number should go, and the system
finds or buys one.** In the UI the admin may pick a specific number from a search
("search by area code or major city name", cited: *Swap & Reassign Numbers*), but
even then the act is *assignment*, and the payment summary is shown inside the
assignment wizard (cited: *Add Local or Toll-Free Numbers*).

**Why this is a rule and not an accident:** a number that exists but points at
nothing is pure cost. By making acquisition impossible except as part of
assignment, unowned inventory can only be created deliberately (by unassigning),
never accidentally (by browsing a catalogue and clicking buy).

### 5.2 The states, and what is permitted in each

| State | How you get here | What you can do | What is deliberately impossible |
|---|---|---|---|
| **(does not exist)** | — | Assign one into being, by target + area code | Browse and buy without a destination |
| **`pending`** | Allocation in flight | Wait | — |
| **`porting`** | Port-in request submitted and authenticated | Pre-map it to a target; edit and resubmit if rejected | Use it. *The old service keeps working throughout* (cited: *Porting FAQs*) |
| **`available`** (Reserved pool) | Unassigned from a target; or a deleted user's number; or ported in with no mapping | Assign to any target; delete; optionally auto-forward its calls | Nothing rings on it by default. **Still billed** (cited: *Swap & Reassign Numbers* — "There is a fee for maintaining numbers in your Reserved Pool") |
| **assigned** (`user` / `department` / `call_center` / `office` / `room` / `call_router` / `shared_line`) | Assign | Reassign, swap, remove, label, use as caller ID | See §6 for what each target may hold |
| **`dynamic_caller`** (Local Presence) | Purchased as a bundle | Used as outbound caller ID only | It is never "assigned" to a person or team |
| **cooling pool (7 days)** | Deleted from the reserve pool | Recover it, **via support only**, within 7 days | Recover it yourself; recover it on day 8 |
| **released** | 7 days elapsed | Nothing — it is back in the public pool and can go to another company | Get it back |
| **`deleted: true`** | Ported out to another provider | Nothing | — |

Cited for the removal chain: *Remove Local, Toll-Free or Secondary Numbers* —
*"When a number is removed from the Reserved Numbers list, it is placed in a
cooling pool for 7 days. After 7 days, the number is released back to the public
and can be reassigned to a different company."*

### 5.3 The four deliberate impossibilities

Per the skill: structural guarantees beat validation messages. These are theirs.

1. **The main line cannot lose its last local number.** *"You need to have at
   least 1 local number assigned to your Mainline"* (cited: *Remove Local,
   Toll-Free or Secondary Numbers*). The main line number is auto-created at
   signup and *"cannot be removed"* (cited: *Number Assignment FAQs*). A company
   therefore always has a reachable front door — by construction, not by policy.
2. **An admin's own direct number cannot be moved or removed.** *"An admin's
   number cannot be reassigned because it is directly tied to their user account
   as part of their license"* (cited: *Number Assignment FAQs*). You cannot lock
   yourself out of your own tenant by shuffling numbers.
3. **A number is voice **or** fax, never both.** *"Can I use a number for both
   faxing and calling? No. When a number is assigned to a fax line, it can't be
   used for voice calls or SMS messaging"* (cited: *Purchase and Assign Fax
   Licenses*). The channel is a property of the assignment, and it is exclusive.
4. **A failover number may not be one of your own numbers.** *"The Failover
   Number must be a non-Dialpad PSTN number"* (cited: *Failover in Dialpad*). The
   escape hatch cannot depend on the thing it is escaping from.

### 5.4 Two safety behaviours worth naming

- **Automatic call forwarding for reserved numbers.** A company-wide switch
  ("Enable automated call forwarding for deleted team members") sends calls that
  land on any reserved number to the main line or another shared line, instead of
  "out of service". It **switches itself off** the moment that number is
  reassigned (cited). This is what makes staff turnover not lose customers.
  Notably: it cannot forward to a personal number, and does not cover *suspended*
  users (cited, as a known gap on their side).
- **Recovery is a support action, not a self-service one.** Within the 7-day
  cooling window you must contact support. **Inferred:** they want a human in the
  loop because a number may already be promised elsewhere.

---

## 6. Assignment targets — what a number can point at

### 6.1 The full target list, from the spec

`user` · `department` · `callcenter` · `callrouter` · `office` (main line) ·
`room` · `channel` · `staffgroup` · `coachinggroup` · `coachingteam` · `unknown`

The last four barely appear in the prose. `channel` — a *messaging channel* can
hold a number — is a real and interesting capability that their help centre does
not document in the numbers articles at all. **Inferred**, from the enum only.

### 6.2 Rules by number type (all cited: *Number Assignment FAQs*, *Porting FAQs*)

| Number type | May be assigned to |
|---|---|
| **Local** | Team member · Main Line · Department · Contact Center · Room phone |
| **Toll-free** | Main Line · Department · Contact Center · Room phone — **never a person** |
| **Fax** | User · Department (spec restricts the fax target enum to exactly `department` and `user`) |
| **Mobile (France)** | Users only — *"no main lines, shared lines, departments, etc."*, and each one must be 1:1 mapped to a real French personal mobile (cited: *Requirements for New International Geographic and Mobile Phone Numbers*) |

**The toll-free rule is the interesting one.** A toll-free number is a *company's
front door*, and a front door that belongs to one employee is a liability the day
they leave. They made it structurally impossible rather than advising against it.

### 6.3 Cardinality

| Question | Their answer |
|---|---|
| Can one target hold several numbers? | Yes. **Up to 30** per shared line or per user, local or toll-free (cited: *Add Local or Toll-Free Numbers*) |
| Can one target hold several *fax* numbers? | No. *"Departments can only have 1 assigned fax number"* (cited) |
| Can one number serve two things at once? | **No.** The number has one `target_id`/`target_type`. One pointer, one destination |
| Can a target have no number? | Yes for a department or contact center — and the consequences are spelled out below |
| Can a *person* have no number? | Yes — that is what `contact_center_lines` and `admin_lines` are (see §10) |
| How many forwarding numbers per user? | 5, of which only the most recent acts as failover (cited: *Forwarding Number FAQs*) |
| How many personal working locations per user? | 10 (cited: *E911 Emergency Services*) |

### 6.4 The consequence of a team having no number

This is a good example of mining for the rule rather than the feature. Asked
*"Do I need to add a number to my Department or Call Center?"* they answer *"not
necessarily"* and then say exactly what breaks (cited: *Number Assignment FAQs*):

> Without a direct number your team cannot *"allow operators/agents to use the
> Department or Call Center caller ID"* or *"message customers with the Department
> or Call Center caller ID"*. Calls from the shared inbox fall back to the main
> line number.

**The rule:** a number is not needed to *receive* — routing can reach a numberless
department from the main line's menu. A number is needed to *originate*. Inbound
is addressed by routing; outbound identity must be a real number, and if there
isn't one the main line's number is borrowed.

This same rule shows up twice more: Local Presence only appears as a caller-ID
option once the contact center has at least one number (cited), and department
caller ID cannot be configured until the department has a number (cited: *Enable
Office-Wide Caller ID*).

---

## 7. The dividing lines — why each list is its own screen

The brief asks for their equivalents of our seven pages (all / in-use / unused /
released / by-line / identities & addresses / coverage) and, more importantly,
*why each is separate*. Here is what they actually have.

| Their screen | Where it lives | What is in it | Why it is separate — the state and the permitted actions |
|---|---|---|---|
| **Number Management** | My Company → Number Management | Every number the company owns, with type, assignee, textable flag, brand, campaign, registration status | This is **read + export only**. *"Can I assign numbers from this page? Not yet"* (cited). It exists because the **compliance** view of numbers is company-wide, while every *action* on a number is office-scoped. It is the only screen that crosses offices |
| **Reserved Numbers** | Office → Users → Reserved Numbers tab | Numbers in state `available` | A materially different state with **different permitted actions**: assign, bulk-delete, and (company-wide) auto-forward. These actions exist nowhere else, and *none of the in-use actions* (label, caller ID, routing) apply. It sits under **Users** because its main source is departed staff |
| **Per-target number lists** | On each Main Line / Department / Contact Center / User / Room | The numbers pointing at that one thing | **There is no "in use" screen.** In-use numbers are only ever seen from the thing that uses them. This is the strongest structural statement in their whole design — see below |
| **Number Porting** | Office → Number Porting | Pending port requests with approved / pending / rejected status | Numbers in flight are not yet the company's, so they cannot appear in the owned-number lists. The permitted actions are entirely different: authenticate, set a date, resubmit after rejection |
| **Port Out** | `dialpad.com/portout` | Numbers eligible to leave, PIN generation | Separate because it is an act of *disposal*, needs a PIN, and is deliberately at its own URL |
| **Failover Settings** | Office → Failover Settings | One row per shared line, with the external PSTN number and a Test action | Separate because the object is not a number the company owns — it is an *external destination*, and it has an action (Test) that exists nowhere else |
| **Local Presence** | Office Settings → Local Presence | Purchased area-code bundles and coverage | Separate because these numbers are never assigned. They are a *caller-ID capability* that happens to be made of numbers |
| **Registered Location for Emergency Calls** | Office Settings (also per-user, per-room) | One address, plus who gets notified | Separate, and **not a number screen at all** — see §8 |
| **SMS Registration Dashboard** | Company → SMS Registration | Brands and campaigns, with status | Separate because registration is a property of the *company*, and numbers merely inherit it |
| **Country Coverage** | Help centre only | Per-country matrix: standard vs restricted service, caller ID, emergency calling, in-country toll free, mobile app, porting, geo / toll-free / mobile number availability | **Coverage is documentation, not a product screen.** See §11 |

### 7.1 The dividing line they actually drew

Read that table for what it has in common rather than what is in it.

> **A number gets its own list only while it is *not* doing a job. The moment it
> is doing a job, it is shown on the job.**

- Not in use → *Reserved Numbers*, its own screen, its own verbs.
- In flight → *Number Porting*, its own screen, its own verbs.
- Leaving → *Port Out*, its own URL, its own verb.
- In use → **no screen of its own.** You look at the department.

The one exception is Number Management, and it proves the rule: it was built for
**SMS compliance** — *"especially helpful for organizations who need to manage
their SMS Campaign(s)"* (cited) — and it is deliberately read-only. When they
needed a company-wide view of every number, they built a *report*, not a
*console*, and left the verbs where they already lived.

**Inferred, and I think this is the most transferable idea in the document:** a
list of numbers exists as its own screen when the numbers in it have verbs that
nothing else can perform. Where the verbs already belong to another object, the
list is folded into that object. A seven-tab numbers console with the same three
buttons on every tab is the failure mode this avoids.

---

## 8. Identity, address and compliance — where each thing is bound

This is the area most likely to differ from us, and it does.

### 8.1 Three different addresses, none of them on the number

| Address | Held on | Purpose | Verified? |
|---|---|---|---|
| **E911 / registered emergency location** | **Office** (default for everyone in it), **User** (up to 10 personal working locations), **Room phone** | Where the ambulance goes | Yes — validated on entry for US, CA, FR, AU (cited) |
| **Billing address** | Company / office plan | Which taxes and fees apply | — |
| **Place of Primary Use (`ppu_address`)** | The plan object (cited: `protos.plan.PlanProto`) | Telecoms tax jurisdiction | — |

**The number never carries an address.** The address follows the *device or person
making the call*, which is why Dynamic E911 exists at all: it updates the address
from the network the laptop is on, and *"the Working location setting is disabled
for your affected desktop and browser apps, ensuring a single source of truth"*
(cited: *Dynamic E911*).

**The rule:** an emergency address answers *"where is the human right now"*, and a
number is not a place. Binding the address to the number would be wrong the
moment anyone opened a laptop somewhere else.

Two details worth stealing conceptually:

- **Confirmation is forced, not offered.** *"When team members first access their
  accounts, they'll be prompted to confirm their E911 location"* (cited).
- **There is a dial-in self-test.** Dialling **933** reads back the number you are
  calling from and the address provisioned for it, and returns a reference code if
  it is unprovisioned (cited, with the full status table). A read-back test is
  cheap and removes an entire class of silent failure.
- **An agent without their own number cannot set an emergency address** — they
  inherit the office's (cited). Emergency address is attached to *having a number*.

### 8.2 Caller ID: number and name are two different objects

- **Caller ID number (CID)** is a *user setting* (`/users/{id}/caller_id`, and the
  in-app Global Caller ID picker). The default is the user's own primary number.
  A user may only pick from numbers they are entitled to — their own, or a shared
  line they operate — and the office admin controls whether main-line and group
  numbers are offered at all, and whether hiding caller ID is allowed (cited:
  *Enable Office-Wide Caller ID*).
- **Caller ID name (CNAM)** is a property of the *number*, but it is not stored as
  a product field — it is **a CSV upload of `number, display name`** under Company
  Settings → CNAM Updates (cited: *How to Request a New Caller ID Name*).
  Constraints: 15 characters including spaces, no special characters, letters
  cannot be all-numeric, displayed in capitals, **toll-free not supported**, US
  and Canada only. Validated against restricted-word and other-company-name lists.
  Takes effect immediately internally and *"7-10 business days or more"* externally
  because carriers "dip" the national registry rarely.

**The rule:** they separated *what a customer may display* (per-user permission)
from *what the network will display* (per-number registration with a third party
and a long lag). The first is a product feature; the second is a submission queue.

Three consequences they document rather than hide, which is itself a lesson: CNAM
may never appear on mobile carriers; a blocked caller ID shows UNKNOWN; a
toll-free caller ID shows digits only.

### 8.3 Regulatory identity: **per country, not per number, and off-product**

This is the sharpest difference from the way our sheet says we do it.

There is a large published matrix of per-country ordering requirements (cited:
*Requirements for New International Geographic and Mobile Phone Numbers* and the
toll-free equivalent), with columns: **Standard lead time · Regulatory
requirements · Registered address · Proof of address · Address must match
geolocation of the number · Proof of ID · Business registration · Other**.

Representative rows:

| Country | Lead time | Reg. reqs | What is demanded beyond an address |
|---|---|---|---|
| United Kingdom | 5 business days | No | — |
| France | 5 business days | Yes | Proof of address, business registration, KBIS extract under 3 months old |
| Germany | 5 business days | Yes | Proof of address, geolocation match, proof of ID, business registration |
| Italy | 5 business days | Yes | Proof of ID, company VAT, signatory *Codice Fiscale* |
| Taiwan | 30 business days | Yes | Full KYC, minimum order 10 numbers, affidavit of use, number usage list |
| China | 30 business days | Yes | Stamped application form, licence, stamped ID copies of legal representative |
| Kenya | 30 business days | Yes | Proof of in-region address under 3 months old |

But **none of this is a product object.** There is no identity, no document, no
proof-of-address, no verification state anywhere in their API's number schema —
I looked. The route to an international number is *"Open a ticket with your
request and we'll take care of the rest"* (cited). The matrix is a help-centre
article; the process is a support queue.

The only identity feature genuinely *in* their product is **account-level
anti-fraud**: flagged self-serve signups must upload a government ID through
Stripe Identity within 72 hours or the account is cancelled (cited: *Identity
Verification*). That is fraud prevention, not telecoms regulatory identity.

**The rule, inferred:** they judged that per-country regulatory identity is
low-volume, high-variance, document-heavy and changes without notice — so they
kept it as *published knowledge plus humans*, and kept the product model clean.

**This is a genuine strategic fork and it belongs to the owner** (see §12).

### 8.4 Messaging compliance binds at company level and is inherited

- The company registers a **brand** (legal name, tax ID, address, website) and one
  or more **campaigns** (why you text) with The Campaign Registry.
- *"When a number is assigned to a user, group, or room, it automatically connects
  to your default campaign"* (cited: *SMS Registration Guide*). The admin picks
  which campaign is the default.
- Unregistered numbers have **outbound** SMS blocked; inbound is unaffected (cited).
- Registration status is one of the filters on Number Management: *Registered · In
  progress · Unregistered · Not applicable* (cited).

**The rule:** compliance state is a company property, numbers inherit it, and the
*only* per-number view of it is a read-only report. Compare with §8.1 — the same
shape as emergency address. **Nothing regulatory is edited on a number.**

### 8.5 Two blocking concepts that are easy to confuse

| Object | Scope | Direction | Where |
|---|---|---|---|
| `blockednumbers` | Company-wide | **Inbound** — calls and texts from that number are rejected for everyone | `POST /blockednumbers/add` (cited) |
| `number_tags` (`do_not_call`, `do_not_text`) | Per external number | **Outbound** — we must not contact them | `PATCH /numbers/tags` (cited) |
| In-app Block | Per user, or per shared line | Inbound, with three severities: to voicemail / mark spam / appear out of service | cited: *Block a Number* |

Both apply to **other people's** numbers, not the company's own. Easy to model in
the wrong table.

---

## 9. How Numbers associates with every other section

The owner asked for this explicitly. The short version: **configuration lives on
the target; the number is only the address.**

| Section | The association | Configuration lives… |
|---|---|---|
| **Users** | A user's *primary* number is created with them and is part of their licence. Secondary numbers are inventory. An admin's primary can be neither moved nor removed. Deleting a user sends their numbers to the reserve pool | On the user: caller ID, e911, forwarding numbers, working locations |
| **Departments / Contact Centers** | A number is what lets the team *originate*. Without one, routing can still reach them and outbound borrows the main line | On the department/contact center: hours, greeting, routing, hold queue, voicemail, hold music, failover, fax resolution notes |
| **Main Line / Office** | Auto-created, free, undeletable, must keep ≥1 local number. It is the fallback caller ID for every numberless shared line, and the default forwarding destination for reserved numbers | On the office: e911, caller-ID permissions, holidays, reserved-pool restriction, Dynamic E911, Local Presence, licences |
| **Rooms / desk phones** | A room holds a number in its own right and consumes a `room_line`. A room phone uses its assigned number as caller ID *specifically so the right emergency location is sent* (cited) | On the room |
| **Call routing** | Numbers are the *entry points*. Everything downstream — menus, fallbacks, hold queues, workflows, AI agents, geographic routers, external forwarding — is configured on the shared line, never on the number. A number can also point at a **call router**, handing the routing decision to the customer's own webhook | On the shared line |
| **Labels** | A number can carry a **label** so an agent seeing a transferred call knows which line it arrived on. Only on Main Line / Department / Contact Center numbers, and *"labels will not appear on direct calls to users … or direct calls to shared lines with only one number"* (cited). ⚠️ **No label field exists in the public API's number schema** — either it is private, or it is stored on the target's number list. Flagged as an inconsistency, not resolved | UI: the shared line's number list |
| **Billing / licensing** | A number *is* a billing line. See §10 | On the office plan |
| **Porting** | Its own workflow and its own screens. See §11 |
| **Messaging** | Numbers inherit the company's default campaign; textability and registration status are shown per number on the compliance report | Company |
| **Reporting** | Per the 8 Sep parity sheet in this folder, the reference exports *"total calls to and from a number"* as a standard analytics guide — i.e. **the number is a reporting dimension**, not merely a routing detail | — |
| **Directory sync** | There is a documented flow for syncing numbers out to Okta (cited: *Syncing Dialpad Phone Numbers to Okta*) — the number is treated as an attribute of the identity record downstream | — |

---

## 10. The commercial model — mined from the licence schema

Per the skill §3, a plan table is the densest artefact available. Theirs turned
out to be even denser in the API than in the marketing pages.

### 10.1 The rule that decides everything

From `protos.plan.PlanProto`, their own words (cited):

> **"additional-number lines are consumed when multiple numbers are assigned to a
> target. i.e. if any callable entity has more than one direct number, one
> additional-number line is consumed for each number after the first number."**

That is the entire commercial model of numbers in one sentence:

> **The first number on any callable thing is included in that thing's licence.
> Every number after the first is a separately-sold line.**

### 10.2 Every licence they sell is a *line*

| Licence (`available_licenses`) | Consumed by | Includes a number? |
|---|---|---|
| `talk_lines` | A user | **Yes**, a primary number |
| `sell_lines` | A user who can also be a contact-centre agent | **Yes** |
| `contact_center_lines` | A user who can be an agent | **No** — explicitly *"does not include a primary number"* |
| `admin_lines` | An admin-only user | **No** |
| `base_user_lines` | Standard user allocation | — |
| `lite_lines` | Limited-functionality user | — |
| `room_lines` / `tollfree_room_lines` | A room with a dedicated number | **Yes** |
| `additional_number_lines` / `tollfree_additional_number_lines` | Every number past the first on any target | It *is* the number |
| `fax_lines` | A fax number on a user, office or department | **Yes** |
| `dpde_one_lines` / `dpde_all_lines` | Digital engagement, one channel or all | — |

Three readings of that table:

1. **Their billing unit is the *line*, meaning "one callable thing plus one
   number".** Not the seat, not the number. Everything is named `*_lines`.
2. **A contact-centre agent is cheaper precisely because they get no number.**
   That is a real product decision expressed as a licence: hundreds of agents can
   answer the queue's number without each owning one, and the same article notes
   such agents cannot set their own emergency address (§8.1). The commercial
   model and the safety model agree with each other.
3. **Toll-free is a separate licence at every level** — separate additional-number
   line, separate room line. Its cost structure is different, so it is a different
   SKU rather than a flag.

### 10.3 Where metering appears, and where it stops

| Thing | How it is charged |
|---|---|
| A number | Monthly line, **whether or not it is assigned**: *"Dialpad charges for all purchased licenses, even if they're inactive and unassigned"* (cited), and the reserve pool carries a fee (cited) |
| Calls | Plan allowance first, then the matching commitment wallet, then universal credits (cited, in that order) |
| Toll-free inbound | **Credits, not the monthly bill.** Run out and callers hear "this number is currently not in service" (cited: *Port In Your Toll-Free US Number*). Auto-recharge is strongly pushed |
| SMS/MMS | Per segment, from credits. First 250 outbound per Connect licence per month are free, **pooled at office level**, direct numbers only — not shared lines (cited) |
| Fax | Local free to 1,000 pages/line/month, then per page; toll-free and international per minute. **Inbound fax needs credits** and unsent faxes are not queued (cited) |
| E911 | A flat regulatory fee **per line able to place outbound calls** (cited: *View Your Dialpad Billing Summary*) |
| SMS registration | Brand and campaign fees charged through to the customer, itemised on the invoice, explicitly attributed to the third party (cited) |
| Local Presence | A purchased **bundle** (three sizes), or an add-on licence if not on the right plan; **not poolable** (cited) |
| Porting, US/CA local and toll-free | **Free.** International ports carry a fee (cited: *Porting FAQs*) |

### 10.4 What they give away, and why

Per the skill: look at what is free.

- **The main line number is free and undeletable.** They give away the one number
  the company cannot operate without. The front door is never a revenue event.
- **US and Canadian porting is free.** The single largest friction in switching
  provider costs nothing. International porting — where real carrier costs exist —
  is charged.
- **Internal messages are unlimited and free**; external ones are metered.
- **Toll-free is metered on credits rather than bundled**, because inbound
  toll-free has genuine per-minute cost.

**The line, inferred:** *acquisition* is free; *usage* and *inventory* are metered.
Anything that would make a customer hesitate to move in is given away. Anything
that costs them money every month is charged every month.

### 10.5 The licence pool — a rule worth understanding before copying

A company gets **one licence pool per currency**. Unassigned licences drift back
into it and any office may claim them (cited: *Manage License Pool*). Restrictions
they publish: bundle plans only; same currency; identical pricing across
participating plans; all-or-nothing per currency; **turning it on cannot be undone
without an engineering data migration**; a 30-minute settling delay; and a list of
licence types that may never pool (Agentic AI, recurring credits, omnichannel
sessions, speech IVR sessions, **Local Presence**, Autoreach).

This exists only because *offices* are separately-billed units. A single-office
company needs none of it (§11).

---

## 11. Where their model does **not** fit us

Said plainly, because adopting a convention you do not need costs money for nothing.

1. **The whole Office layer is optional for us.** Office is their unit of
   *separate billing, separate currency, separate regulatory address, separate
   area code and separate admin scope*. A product serving one company in one
   country does not need it — and once you have it, you also need licence pools,
   regional admins, office-specific reserve-pool restrictions, cross-office
   transfer rules and per-office e911 defaults. **That is five features that exist
   only to manage the complexity of the first one.** If we do not have offices,
   we must not import any of the five.

2. **Their "reserve pool is billed" rule is a consequence of their carrier
   contracts, not a law.** It is worth knowing that a mature product charges for
   idle numbers, but whether *we* should is a pricing decision, not a modelling one.

3. **Their per-country regulatory identity is deliberately off-product.** Our own
   8 Sep sheet records that we are *ahead* here — we have identity objects, proof
   documents with a type taxonomy, per-country requirements and a verification
   state on the number row. Copying their model would mean *deleting* working
   capability. Their approach is right for a company with a support organisation
   that can absorb document collection; it is not obviously right for us.

4. **CNAM by CSV upload is a workaround, not a design.** It exists because the
   downstream registry is slow and batchy. It is not a model to admire.

5. **Coverage is not a screen for them.** Their per-country matrix lives in the
   help centre and goes stale between releases (Luxembourg and Singapore are both
   marked "temporarily unavailable" in a published table). If we make coverage a
   *product* screen driven by real data, that is a genuine advantage — but only if
   it is driven by real data. A hand-maintained coverage page is strictly worse
   than a help article, because it looks authoritative.

6. **Porting is barely a product at all on their side.** There is **no porting API
   whatsoever** — I checked the full path list. In-portal there is a local-US
   port-in form with phone-call verification (12 attempts across 6 calls), batching
   up to 5,000 numbers, a status chip and a resubmit-after-rejection flow. Toll-free
   and everything international is email, LOA and a support queue, taking **1–3
   months and sometimes 6**. What they *do* have in bulk is **content**: ~46
   country porting guides plus a rejection-code resolution guide. **Inferred:**
   they concluded the winning move in porting is answering questions, not building
   software. That is a cheap lesson to take and an expensive one to ignore.

7. **`channel`, `staffgroup`, `coachinggroup` as number targets** appear only in
   their enum and nowhere in the prose. Do not build targets you cannot explain.

---

## 12. Open questions — the owner's decisions, not mine

Flagged, not answered. Each one changes the data model, and each gets harder to
unpick the longer it is left.

1. **Is a number owned by the company, or is it an attribute of a line?** The
   reference is unambiguous: owned by the company, pointing at a line. Our own
   sheet records that we currently have *"no company main number object"* and that
   a number's link to a line lives in the routing blob. This is the root decision
   and at least six other things follow from it.

2. **Do we adopt one state field, or keep separate "assigned" and "owner"
   fields?** Their single `status` enum makes an inconsistent state unrepresentable.
   Ours reportedly reconstructs ownership backwards from routing.

3. **Do we want a reserved pool at all — and if so, is it billed?** Note their pool
   is *optional per company* ("otherwise the number will be released"). Without a
   pool, unassign means release, and staff turnover permanently loses numbers.

4. **How long is our cooling window, and who may recover a number in it?** Theirs
   is 7 days, support-only. Ours is undefined.

5. **Do we keep per-number regulatory identity, or move it off-product like they
   have?** We are currently ahead here. Ahead is only valuable if the process
   behind it actually runs.

6. **Is an emergency address bound to a number, a person, a device or a place?**
   They chose person + place + device and never the number. Our sheet records the
   emergency address is *"recorded and never routed"*, so this is unresolved on our
   side and is a safety question, not a feature question.

7. **Does the first number on a person become undeletable, as theirs does?** It
   is a small rule with a large effect on how safe reassignment feels.

8. **Do we sell numbers as licences, or as inventory?** Their whole billing model
   is `*_lines`. If we bill per number, the first-number-included rule is the one
   worth copying, because it makes "add a person" a single price.

9. **Voice-or-fax exclusivity — do we enforce it structurally?** They made it
   impossible. It is one constraint that removes an entire class of support ticket.

10. **Do we build a numbers console, or a numbers report plus verbs on the
    targets?** Per §7 this is the biggest UI-shape decision in the area, and they
    chose the second.

---

## 13. Citation index

All help-centre citations resolve to
`/home/ucaas/UCAAS/research/dialpad-kb/articles/<slug>.md`.
All spec citations resolve to
`docs/numbers-reference/reference-number-api-schema.json`, extracted from
`/home/ucaas/UCAAS/research/dialpad-api/pages/`.

**Number lifecycle and assignment**
`number-management.md` (titled *Add Local or Toll-Free Numbers*) ·
`number-management-page.md` (titled *Number Management*) ·
`number-assignment-faqs.md` · `swap-reassign-numbers.md` ·
`remove-local-toll-free-or-secondary-numbers.md` ·
`automated-call-forwarding-for-reserved-numbers.md`

**Targets and structure**
`manage-a-main-line.md` · `manage-an-office.md` ·
`add-and-manage-multiple-offices.md` ·
`differences-between-departments-contact-centers.md` ·
`ivr-external-number-company-setting.md` · `relay-phone-numbers.md`

**Identity, address, compliance**
`e911-emergency-services.md` · `dynamic-e911.md` · `caller-id-faqs.md` ·
`customize-your-caller-id.md` · `enable-office-wide-caller-id.md` ·
`how-to-request-a-new-caller-id-name.md` · `identity-verification.md` ·
`stirshaken-for-dialpad-users.md` · `sms-registration.md` ·
`sms-registration-guide.md` · `block-a-number.md`

**Porting**
`porting-faqs.md` · `port-in-your-local-us-number.md` ·
`number-porting.md` (titled *Port In Your Toll-Free US Number*) ·
`porting-out-dialpad-numbers.md` · `international-porting-basics.md` ·
`porting-and-number-customization.md` ·
`porting-rejection-code-and-resolution-guide.md` ·
plus 46 country guides listed in `index.txt` but **not mirrored**

**Commercial**
`manage-dialpad-license-billing.md` · `manage-license-pool.md` ·
`understanding-flex-licenses.md` · `add-on-licenses.md` ·
`purchase-and-assign-fax-licenses.md` · `dialpad-credits-and-usage.md` ·
`view-your-dialpad-billing-summary.md` · `local-presence.md` ·
`local-presence-area-codes.md`

**Coverage and country rules**
`country-coverage.md` ·
`requirements-for-new-international-geographic-and-mobile-phone-numbers.md` ·
`requirements-for-new-international-toll-free-phone-numbers.md` ·
`supported-american-and-canadian-service-numbers.md`

**Spec**
`protos.number.NumberProto` · `protos.number.Target` ·
`protos.number.AssignNumberMessage` · `protos.number.SwapNumberMessage` ·
`protos.number_tags.TagsProto` · `protos.faxline.FaxNumberProto` ·
`protos.plan.PlanProto` · `protos.plan.AvailableLicensesProto` ·
and the `/api/v2/…` path list in the same file

---

## 14. What I did not check

- **The 46 country porting guides.** Blocked by Cloudflare today; control fetch
  also blocked, so their absence from the corpus is a fetch problem, not a finding.
- **Anything behind their login.** Everything here is public documentation or the
  public API reference. I have not seen a live tenant.
- **Genesys.** The 8 Sep sheet in this folder covers it thinly and honestly says
  so. This document is the Dialpad model only.
- **Whether the `channel` / `staffgroup` / `coachinggroup` number targets are
  real, live capabilities.** They appear only in the enum.
- **Number labels in the API.** The UI documents a label; the public schema has no
  field for it. Unresolved.
- **Our own product.** Deliberately — that audit belongs to the other engineer.
