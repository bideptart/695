# How the reference products model number stock

Research note, 22 September 2026. **Research only — nothing was built, changed or
deployed.** This document answers *how the two reference products actually model
phone-number inventory in an admin console*, so that our own design is settled by
evidence rather than by opinion.

> **Vendor names appear in this note only.** Never in product screens, product
> copy, code, comments, branch names or commit messages.

---

## 0. What this is built on, and how trustworthy each source is

| Source | What it is | How good it is |
|---|---|---|
| **Dialpad help centre, local mirror** | `/home/ucaas/UCAAS/research/dialpad-kb/articles/` — 918 markdown articles, retrieved 29 Aug 2026 | **Good.** Prose, behaviour, admin screens. 443 indexed articles were never mirrored, including ~46 country porting guides |
| **Dialpad public API schema** | `docs/numbers-reference/reference-number-api-schema.json`, extracted 20 Sep 2026 from the OpenAPI document embedded in `developers.dialpad.com/reference/` | **Excellent.** This is the object model in their own words |
| **Genesys Cloud platform API spec** | `https://api.mypurecloud.com/api/v2/docs/swagger` — re-fetched **22 Sep 2026**, 22,968,777 bytes, 2,186 paths, 4,944 definitions, no login needed | **Excellent on objects, silent on behaviour.** A spec says what exists, not what it does |
| **Prior repo research** | `docs/numbers-reference/REFERENCE-MODEL.md` (20 Sep), `docs/genesys-cloud-reference.md` §2.1 | **Verified, not trusted** — see §0.2 |

### 0.1 Two access problems, stated honestly

- **`/root/dialpad-kb` is unreadable from this account.** `ls` returns
  `Permission denied`. The brief named it as the mirror to check. A readable copy
  of the same corpus exists at `/home/ucaas/UCAAS/research/dialpad-kb/` and that
  is what was used.
- **`help.dialpad.com` serves no article text to a fetch.** Every request returns
  `HTTP 403` with `cf-mitigated: challenge` from Cloudflare, including the site
  root. A control fetch of an article known to exist returned the same 403, so
  this is host-wide bot blocking, not a missing page. **However, the redirects
  still resolve**, so every live URL cited below was obtained by following the
  `301` from the old `/docs/<slug>` path to the current canonical article URL, and
  is therefore a real, current link even though its body could not be read here.

### 0.2 Prior research was checked, not assumed

The brief said to verify `genesys-cloud-reference.md` §2.1 rather than trust it.
Both prior documents were re-tested against the primary sources:

| Prior claim | Verdict |
|---|---|
| "Pools are ranges, not lists. `startPhoneNumber`/`endPhoneNumber`" (§2.1) | **Confirmed.** Both fields exist on `DIDPool` |
| "Extension Pool — a range of internal numbers: start → end" (§2.1) | **Confirmed**, though the fields are named `startNumber`/`endNumber`, not `start/endPhoneNumber` |
| "Number Plan … `match`, `matchType`, `digitLength`, `normalizedFormat`, `priority`, `classification`" | **Confirmed** as `NumberPlan` properties |
| "When a number is removed from the Reserved Numbers list, it is placed in a cooling pool for 7 days" (REFERENCE-MODEL §5.2) | **Confirmed verbatim** in the mirror, `remove-local-toll-free-or-secondary-numbers.md` line 64 |
| "There is a fee for maintaining numbers in your Reserved Pool" | **Confirmed verbatim**, same article and `swap-reassign-numbers.md` |
| REFERENCE-MODEL's `NumberProto` status enum | **Confirmed** against the schema file |

**Three corrections to the prior reading:**

1. **Genesys `DID.state` is not a number lifecycle.** It is the platform's generic
   read-only resource state, identical on every object. See §1.2.
2. **`genesys-cloud-reference.md` §2.1 lists classification values**
   ("Emergency, International, Local, Extension…") in a way that reads as though
   the spec enumerates them. **It does not.** `NumberPlan.classification` and
   `NumberPlan.matchType` are bare strings with no `enum` and no description; the
   values are discoverable only at runtime. See §4.
3. The prior note did not mention **`DIDNumber`**, which is the one Genesys object
   that models unassigned stock. See §1.2.

Also worth recording for whoever re-runs this: two searches in this area produce
confident wrong answers. `portIn` matches nothing real but *looks* like 141 hits
because of *reporting* and *exporting*; `portability` returns four hits that are
all the inside of the word *supportability*. Every count in this note is
word-boundary and has a named control.

---

## 1. The state machine — the heart of it

### 1.1 Dialpad: one field holds both the state and the owner

This is the single most important structural fact in this document. Dialpad's
number object has **no `assigned` boolean and no separate owner-type column**.
The lifecycle states and the assignment kinds live in **one enum**, documented as
*"The current assignment status of this number"*.

*Citation: `protos.number.NumberProto`, property `status`, in
`docs/numbers-reference/reference-number-api-schema.json`.*

```
   ┌─────────────────────────────────────────────────────────────────────┐
   │  OPERATOR STOCK — held by Dialpad, belongs to no customer           │
   │  "Dialpad does keep an inventory of numbers ready for use by our    │
   │   customers." A customer cannot browse it; a customer CAN ask       │
   │   support to have more ordered for an area code or country         │
   │   (24 hours to over a week).                                        │
   └────────────────────────────────┬────────────────────────────────────┘
                                    │
             ┌──────────────────────┼──────────────────────┐
             │                      │                      │
    assign-with-area-code    pick a specific number   submit a port-in
    (auto-allocate)          (area code / city, or    (requires an EXISTING
             │                the unassigned pool)     paid subscription)
             │                      │                      │
             ▼                      ▼                      ▼
       ┌──────────┐           ┌──────────┐          ┌──────────────┐
       │ pending  │           │ pending  │          │   porting    │
       │(in flight)│          │          │          │  old service │
       └────┬─────┘           └────┬─────┘          │  still works │
            │                      │                └──────┬───────┘
            │                      │      ┌────────────────┤
            │                      │      │ rejected →     │
            │                      │      │ edit & resubmit│
            │                      │      │ (amending      │
            │                      │      │  restarts the  │
            │                      │      │  clock)        │
            │                      │      └────────────────┘
            └──────────┬───────────┴────────────────────────┘
                       │
                       ▼
   ┌─────────────────────────────────────────────────────────────────────┐
   │                        ASSIGNED  (in service)                       │
   │  status = user | department | call_center | call_router | office |  │
   │           room | shared_line | call_service                         │
   │  the SAME field also carries: dynamic_caller  (Local Presence pool) │
   │                                                                     │
   │  allowed here: reassign · swap · add as secondary · use as caller   │
   │                ID · port out (self-service PIN)                     │
   │  SMS registration attaches/detaches automatically with assignment   │
   └──────┬───────────────────────────┬──────────────────▲───────────────┘
          │                           │                  │
   user is DELETED          number removed /      "Assign This Number"
          │                 swapped out                  │
          ▼                           │                  │
   ┌──────────────────────┐           │                  │
   │ 72-HOUR GRACE PERIOD │           │                  │
   │ "Deleted Users" tab. │           │                  │
   │ Number ON HOLD —     │           │                  │
   │ CANNOT be reassigned │           │                  │
   │  · Restore  → back to ASSIGNED   │                  │
   │  · Permanently Delete → frees it early              │
   │  · 72h elapse ───────┐           │                  │
   └──────────────────────┼───────────┤                  │
                          ▼           ▼                  │
   ┌──────────────────────────────────────────────────────┴──────────────┐
   │     available   — "Reserved Numbers" / "Reserve Pool" /             │
   │                   "Unassigned Numbers"  (three names, one thing)    │
   │   Owned by the company. Points at nothing. STILL BILLED monthly.    │
   │   The tab shows: who the number was last for · which office ·       │
   │   the date it was unassigned.                                       │
   │   Optional safety net: auto-forward its calls to the main line,     │
   │   which switches itself off the moment the number is reassigned.    │
   │   Default without that switch: callers hear "out of service".       │
   └───────────────┬─────────────────────────────────────────────────────┘
                   │
         "Remove this number" (single, or bulk via checkbox + trash)
                   │
                   ▼
   ┌─────────────────────────────────────────────────────────────────────┐
   │              cooling pool — 7 days                                  │
   │   Recoverable ONLY by contacting support. Not self-service.         │
   └───────────────┬─────────────────────────────────────────────────────┘
                   │  7 days elapse
                   ▼
   ┌─────────────────────────────────────────────────────────────────────┐
   │   released to the public pool — can be issued to a DIFFERENT company│
   │   Unrecoverable. (And un-portable: a disconnected number is         │
   │   rejected for porting — rejection code "TN Disconnected".)         │
   └─────────────────────────────────────────────────────────────────────┘

   Separate terminal state, reached only from ASSIGNED:
   ┌─────────────────────────────────────────────────────────────────────┐
   │   deleted = true   — "this number has been ported out of Dialpad"   │
   │   Kept as a tombstone, not erased. Call records and invoices still  │
   │   refer to it.                                                      │
   └─────────────────────────────────────────────────────────────────────┘
```

**Three states, not one.** Notice that the diagram has *three* different holding
places, and they behave differently. A number whose user was deleted spends
72 hours where **nobody can reassign it**, then falls into the reserve pool where
**anybody can**, and only a second deliberate action drops it into the 7-day
cooling pool where **only support can**. Getting less strict, then much stricter.
A naive design usually has one "unassigned" bucket and cannot express any of it.

**Citations for each transition**

| Transition | Evidence |
|---|---|
| `pending`, `porting`, `available`, `dynamic_caller` and the assignment kinds are one enum | `protos.number.NumberProto.status` enum = `available, call_center, call_router, call_service, department, dynamic_caller, office, pending, porting, room, shared_line, user` |
| There is a real operator-held stock behind the customer | *"Dialpad does keep an inventory of numbers ready for use by our customers, but if there are specific area codes or regions you'd like to have a set quantity of numbers in … our Support Team can easily arrange for new numbers to be ordered. It could take as little as 24 hours or more than a week to complete, depending on the country and particular carrier in that region."* — **Office Setup**, https://help.dialpad.com/hc/en-us/sections/51890744207771-Office-Setup |
| Acquisition happens *through* assignment, not separately | `protos.number.AssignNumberMessage` has `area_code` — *"An area code in which to find an available phone number for assignment"* |
| Deleting a user puts the number on hold for 72 hours first | *"Dialpad offers a 72-hour grace period when you delete a user. When deleted, users are placed in the **Deleted Users** tab for 72 hours, and their number is on hold."* … *"During the grace period, the number cannot be reassigned. Select **Permanently Delete** at any time within 72 hours to delete the user and their data forever, and free up their number."* … *"If the user never accepted their invitation and the account remains pending, the number and account will be permanently deleted immediately and cannot be restored."* — **Add & Remove Team Members**, https://help.dialpad.com/hc/en-us/articles/55207563459227-Add-Remove-Team-Members |
| The reserve pool is one thing with three names, and the tab has three columns | *"This tab displays all your unassigned numbers and shows you who the number was last for, in what office, and the date it was unassigned."* — **Manage Your Users**, https://help.dialpad.com/hc/en-us/articles/55034766552219-Manage-Your-Users |
| Without the forwarding switch, a reserved number is dead air | *"When a deleted team member's numbers are moved to the reserve pool, choose to have calls to these numbers be redirected to the office's mainline default number instead of playing the 'out of service' message."* — **Manage an Office**, https://help.dialpad.com/hc/en-us/articles/55007948339227-Manage-an-Office |
| A port-in needs an existing paid account, so the customer holds two numbers for a while | *"We require that you have a paid subscription to Dialpad before offering the ability to port in any existing numbers."* … *"if you do not request to have one of your Dialpad assigned numbers removed, your account will be charged for your Dialpad number and ported number."* — **Porting FAQs**, https://help.dialpad.com/hc/en-us/articles/54832794013467-Porting-FAQs |
| Admin may instead pick a specific number, or take one from the pool | *"Select by searching area code or major city name for a number / Select one of our suggested numbers / Select **Unassigned Numbers** to pull from your unassigned pool"* — **Swap & Reassign Numbers**, https://help.dialpad.com/hc/en-us/articles/55190650091803-Swap-Reassign-Numbers |
| Unassign returns the number to the pool, it is not destroyed | *"When an admin deletes a user or removes a previously assigned number in Dialpad, the number is stored in the **Reserved Numbers** section of your user list. Reserved numbers can be assigned to another user or line at any time."* — **Remove Local, Toll-Free or Secondary Numbers**, https://help.dialpad.com/hc/en-us/articles/55189378036123-Remove-Local-Toll-Free-or-Secondary-Numbers |
| Idle stock is billed | *"There is a fee for maintaining numbers in your reserve pool."* — same article |
| The 7-day cool-off and who may reverse it | *"When a number is removed from the **Reserved Numbers** list, it is placed in a cooling pool for 7 days. After 7 days, the number is released back to the public and can be reassigned to a different company. If you make a mistake and wish to reassign the number or keep it in your reserve pool for later use, please contact our support team within 7 days."* — same article |
| Ported-out is a tombstone, not a delete | `protos.number.NumberProto.deleted` — *"A boolean indicating whether this number has been ported out of Dialpad."* |

### 1.2 Genesys: there is no number lifecycle at all

The obvious place to look is `DID`. It has a `state` — but it is the platform's
**generic resource state, used on every object in the system**, and it is
read-only:

> `DID.state` — *"Indicates if the resource is active, inactive, or deleted."*
> `readOnly: true`, enum `["active", "inactive", "deleted"]`

The identical field, with the identical description, is on `DIDPool` and
`ExtensionPool`. **There is no `available`, no `reserved`, no `pending`, no
`porting` anywhere on the voice DID object.**

There *is* one object that knows about unassigned stock, and it is worth naming
because it shows exactly how far they took the idea and no further:

> `DIDNumber` — *"Represents an unassigned or assigned DID in a DID Pool."*
> Its state is a single boolean: `assigned` — *"True if this DID is assigned to
> an entity.  False otherwise."* When unassigned, `owner` and `ownerType` are
> both NULL.
>
> `GET /api/v2/telephony/providers/edges/didpools/dids` takes a **required**
> `type` parameter whose enum is the entire vocabulary of DID inventory state in
> this platform: `["ASSIGNED_AND_UNASSIGNED", "UNASSIGNED"]`.

**A boolean and a two-value filter.** That is the whole of it for voice.

A real number-stock state machine does exist — but only in the **messaging**
corner of the platform, on a different object:

> `SmsPhoneNumber.phoneNumberStatus` — *"Status of the provisioned phone
> number."* enum `["INVALID", "ACTIVE", "PORTING", "PENDING",
> "PENDING_CANCELLATION", "INITIATED"]`

```
   GET /api/v2/routing/sms/availablephonenumbers
       (search carrier stock: countryCode, region, city, areaCode,
        pattern, phoneNumberType, addressRequirement)
                     │
                     │  POST /api/v2/routing/sms/phonenumbers
                     ▼
             ┌──────────────┐        ┌──────────┐
             │  INITIATED   │───────▶│ PENDING  │      ┌──────────┐
             └──────────────┘        └────┬─────┘      │ PORTING  │
                                          │            └────┬─────┘
                                          ▼                 │
                                     ┌─────────┐◀───────────┘
                                     │ ACTIVE  │
                                     └────┬────┘
                                          │ DELETE /…/phonenumbers/{id}
                                          ▼
                              ┌──────────────────────┐
                              │ PENDING_CANCELLATION │
                              └──────────────────────┘

             ┌──────────┐
             │ INVALID  │  (terminal / error state)
             └──────────┘
```

**There is no way to hold a number while you decide.** The search endpoint is
documented as *"This request will return up to 30 random phone numbers matching
the criteria specified.  To get additional phone numbers repeat the request."* —
no paging, no cursor, no total, and no hold token. You search, then you POST, and
you race anyone else doing the same thing. Provisioning is asynchronous: `POST`
returns `202 "Accepted - the phone number create is in progress."` and `DELETE`
returns only `202 "Accepted -The phone number delete is in progress."` The job
record `SmsProvisioningStatus` has an `action` enum of exactly
`["Unknown", "Create", "Update", "Delete"]` — **no reserve, no port, no release.**

One trap worth flagging: `POST /api/v2/routing/sms/phonenumbers/import` is **not
porting.** It registers a number you already hold at an outside SMS provider
against a Genesys integration, and sets `provisionedThroughPureCloud: false`. No
carrier changes hands and nothing moves.

**And that is the whole of it.** Word-boundary searches of the 23 MB spec, run
with a proven control:

| Term | Word-boundary hits in the spec | What they actually are |
|---|---|---|
| `didPoolId` (**control**) | 4 | Proves the search works |
| `startPhoneNumber` (**control**) | 2 | Proves the search works |
| `quarantine` | 1 | A **DMARC** email policy enum. Nothing to do with numbers |
| `cooling` | 0 | — |
| `aging` | 0 | — |
| `reservation` | 6 | All **agent** reservation on callbacks. Nothing to do with numbers |
| `port-in` / `ported` / `LNP` / `in-transit` | 0 | — |
| `porting` | 2 | Both are the `phoneNumberStatus` enum above |

> **A raw substring search is misleading here and nearly produced a wrong
> finding.** `aging` matches *messaging* and *managing* (1,196 raw hits, 0 real).
> `porting` matches *reporting*, *supporting*, *exporting* (179 raw hits, 2 real).
> All counts above are word-boundary, case-insensitive, with the two controls
> proving the method.

**Finding:** Genesys documents **no quarantine, no cool-off, no reservation and
no port-in/port-out workflow** anywhere in its public specification. For voice
DIDs it documents **no number lifecycle whatsoever**. This is *not documented*,
and for porting it is *probably also not present as an API* — but the help site
renders nothing to a fetch, so behaviour cannot be ruled out from here.

---

## 2. Area by area

### 2.1 Is there a stock at all?

| | Dialpad | Genesys | Citation |
|---|---|---|---|
| **Numbers owned but unassigned** | **Yes, first-class.** The *Reserved Numbers* / *Reserve Pool*, reachable at Admin Settings → Office → Users → Reserved Numbers | **Yes, but implicitly.** A `DID` row exists with `owner` unset; there is no state that says so | Dialpad: **Remove Local, Toll-Free or Secondary Numbers** (URL above). Genesys: `DID.owner`, `DID.ownerType` are optional |
| **Is idle stock billed?** | **Yes.** *"There is a fee for maintaining numbers in your reserve pool."* | **NOT DOCUMENTED.** `/api/v2/billing/reports/billableusage` returns `BillingUsageResource` described as *"Identifies the resource (e.g. license user, device)"* — no number | Dialpad: same article. Genesys: `BillingUsage`, `BillingUsageResource` |
| **Is there a dedicated inventory screen?** | **Yes, and it is read-only.** *My Company → Number Management* | **NOT DOCUMENTED as a screen.** The API surface is DID pools and DIDs | Dialpad: **Number Management**, https://help.dialpad.com/hc/en-us/articles/55182271524891-Number-Management |
| **Can you buy from that screen?** | **No.** *"Can I assign numbers from this page? Not yet, but we're working on it."* | n/a | Same article |
| **Operator-held stock, behind the customer** | **Yes, and it is stated outright** — plus a support-mediated "order more in this area code" path taking 24 hours to over a week | **NOT DOCUMENTED.** `DIDPool.provider` is only `PURE_CLOUD` or `PURE_CLOUD_VOICE`; `carrierCode` exists solely on the disaster-recovery object | Dialpad: **Office Setup** (URL in §1.1). Genesys: `DIDPool.provider`, `NumberRouting.carrierCode` |
| **A second, invisible stock** | **Yes.** *Relay / shadow numbers* are allocated per contact so a mobile call shows the Dialpad caller ID. The customer never manages them | **NOT DOCUMENTED** | **Relay Phone Numbers**, https://help.dialpad.com/hc/en-us/articles/54854092864539-Relay-Phone-Numbers |
| **Can you enumerate what is buyable?** | **NOT DOCUMENTED** as a browsable catalogue. Vanity numbers and specific area codes go through support | **No — by design.** Search returns *"up to 30 random phone numbers"*, no paging, no total | Dialpad: **Add Local or Toll-Free Numbers**. Genesys: `GET /api/v2/routing/sms/availablephonenumbers` |

**What the inventory screen actually offers** — this is the closest thing either
product has to what the owner is asking for, so it is worth listing exactly
(*Number Management*, cited above):

| Tool | Values |
|---|---|
| Search bar | users and numbers; a user with several numbers shows all of them |
| Number type | Local · Fax · Toll-free · SMS |
| **Assigned to** | **Reserved numbers** · Users · Rooms · Office mainlines · Departments · Contact centers |
| Registration status | Registered · In progress · Unregistered · Not applicable |
| Campaign | the A2P messaging campaign the number belongs to |
| Export | *"Export selection"* or *"Export All"*, delivered as a CSV by email |

Note that **"Reserved numbers" sits in the same dropdown as Users and
Departments.** That is not two filters glued together — it is the one `status`
field from §1.1 rendered as a filter. The screen is a direct projection of the
data model.

### 2.2 Ranges versus rows

| | Dialpad | Genesys | Citation |
|---|---|---|---|
| **Storage shape** | **Rows.** One object per number | **Ranges.** `DIDPool` carries `startPhoneNumber` and `endPhoneNumber` | `protos.number.NumberProto` vs `DIDPool.startPhoneNumber` / `.endPhoneNumber` |
| **Internal extensions** | Rows, managed per target | **Ranges.** `ExtensionPool.startNumber` / `.endNumber` | `ExtensionPool` |
| **Can you create one number?** | Yes — assignment creates it | **No.** `/api/v2/telephony/providers/edges/dids` is **GET only**. `/dids/{didId}` is **GET only** | Verified against the spec's path list: no POST, PUT, PATCH or DELETE on either |
| **So how does a DID row appear?** | By assignment | Implicitly, by creating a pool over a range. `POST /api/v2/telephony/providers/edges/didpools` takes a DID pool body | Same |
| **What a row can hold** | `number, type, status, target_id, target_type, company_id, office_id, area_code, deleted` | `phoneNumber, owner, ownerType, didPool, division, name, description, state` + `createdBy, createdByApp, dateCreated, modifiedBy, modifiedByApp, dateModified, version` | Both schemas |

**What the range buys, and what it costs.** It is cheap to store and cheap to
validate — a carrier hands you a contiguous block and you record two numbers
instead of a hundred rows. The cost is that **a range has no per-number state.**
You cannot mark number 47 of 100 as reserved, quarantined or mid-port, because
there is no row to mark. Genesys pays exactly that price: the DID row is
read-only and derived, which is *why* §1.2 found no lifecycle. **The two findings
are the same finding.** If we want a state machine per number — and the owner's
question assumes we do — we need rows, and we can keep ranges only as a *bulk
input method* that expands into rows.

### 2.3 Who owns the inventory — the operator/customer boundary

This is the question closest to what the owner is asking for, and Dialpad answers
it with **two separate consoles**.

| Operation | Ordinary Admin Portal | Enterprise Support Portal (`dialpad.com/es`) | Dialpad support only |
|---|---|---|---|
| See all company numbers, filter, export CSV | ✅ | ✅ *Dialpad #s* lookup, filter by status, country, number type | |
| Assign / reassign / swap a number | ✅ (from the **target**, not the number) | ✅ incl. *Number Search on ES* against carrier stock | |
| Remove a number to the reserve pool | ✅ | ✅ | |
| Delete from the reserve pool | ✅ (single + bulk) | | |
| **Recover a number inside the 7-day cool-off** | ❌ | ❌ | ✅ |
| **Change the company main-line number** | ❌ | ❌ | ✅ |
| **Choose a vanity number** | ❌ | ❌ | ✅ *"please contact our Customer Care Team, and we'll verify its availability"* |
| **Have numbers ordered for an area code or new country** | ❌ | ❌ | ✅ 24 hours to over a week |
| **Port in toll-free / international / Canadian / Hawaiian** | ❌ | ❌ | ✅ *"All international, toll-free, Canadian, and Hawaiian numbers must be submitted manually."* |
| **Remove the temporary number after a port completes** | ❌ | ❌ | ✅ (otherwise you are billed for both) |
| **Fix a failed emergency-address validation** | ❌ | ❌ | ✅ |
| Bulk add users via CSV | ❌ | ✅ | |
| Bulk add/edit/clear extensions via CSV | ❌ | ✅ | |
| Port-request tracking across the company | ❌ | ✅ *Port Requests*, by batch ID, company, office, LNP ID, # of DIDs, port type, dates | |
| Bulk port-eligibility check by CSV | ❌ | ✅ | |
| Proxy into a user's account | ❌ | ✅ (must be enabled by a CSM; logged) | |
| Feature flags per company / per user | ❌ | ✅ | |
| Detailed history of number changes | ❌ | ✅ *Changelog & Notes* | |

*Citations: **Use the Enterprise Support Portal**,
https://help.dialpad.com/hc/en-us/articles/54752813709083-Use-the-Enterprise-Support-Portal
— including "Contact Customer Care to enable the Enterprise Support Portal",
"View a detailed history of number changes in the Changelog & Notes section", and
the Port Requests filter list. Main line: "How can I change my mainline number?
Reach out to our Customer Care team" — **Manage a Main Line**,
https://help.dialpad.com/hc/en-us/articles/55007679123227-Manage-a-Main-Line.
Cool-off recovery: **Remove Local, Toll-Free or Secondary Numbers** (URL above).*

**The shape of the answer:** the bulk and cross-customer operations are *not* in
the customer-facing console. They are in a second, higher-privilege console that
has to be switched on per account. That is very close to the "super-admin number
stock" the owner is describing — **and it is a separate screen from the
customer's own number list on purpose.**

**Where exactly they drew the line:** a customer admin can move numbers freely
between holders and in and out of the reserve pool. What they *cannot* do is
touch number **identity** — choose which number they get beyond an area code,
un-delete past 7 days, alter an admin's own direct number, or remove the main
line's last local number. Routing is the customer's; identity is the operator's.
Two finer points worth keeping: the Number Management page is **Company Admin
only**, not Office Admin, and swap/reassign *"is not supported while on a free
trial"* — so plan state gates inventory verbs, not just features.

One more boundary worth naming: **numbers can be fenced to an office.** A company
setting, *"Restrict number assignment to office-specific reserved pool"*, stops
one office's stock being auto-assigned to another office's users (**Swap &
Reassign Numbers**, URL above).

**Genesys draws the boundary differently** — not two consoles, but a permission
scope *inside* one. Every inventory object carries `division`, described as *"The
division to which this entity belongs"*: it is on `DID`, `DIDPool` and
`ExtensionPool`. Admins are granted access per division.

And there is exactly one place in the whole platform where a number is owned by
one customer and used by another — the disaster-recovery number routing:

> `NumberRouting` — `ownerOrganizationId` *"Owner organization of numberId"*;
> `activeOrganizationId` *"The orgId where the number is currently routing to"*;
> `pendingOrganizationId` *"OrganizationId where the number will be routed to
> during a change routing event"*; `carrierCode` *"Code that indicates which
> carrier manages the number ie. VERIZON"*; `status` enum
> `["Normal", "Redirected", "Pending"]`; `linkedOrganizationIds`.
>
> Endpoints: `GET`/`POST /api/v2/telephony/numbers/routing`,
> `POST /api/v2/telephony/numbers/routing/reset` (body
> `NumberRoutingResetOrganizationRequest`, *"Organization Id where all rerouted
> numbers will be reset to"*).

**This is the cleanest idea found in either product.** Ownership and routing are
two different pointers on the same number. A number can keep its billing owner
while temporarily answering somewhere else, and "put everything back" is one
call.

### 2.4 Assignment

| Question | Dialpad | Genesys | Citation |
|---|---|---|---|
| **What can a number point at?** | `user · department · callcenter · callrouter · office (main line) · room · channel · staffgroup · coachinggroup · coachingteam · unknown` | **Four only:** `USER · PHONE · IVR_CONFIG · GROUP` | `protos.number.Target.target_type`; `DID.ownerType`. `DID.owner` is described as *"A Uri reference to the owner of this DID, which is either a User or an IVR"* |
| **Can one number serve two purposes at once?** | **No.** One `target_id` + one `target_type` | **No.** One `owner` | Both schemas |
| **Can one target hold several numbers?** | Yes — *"Shared lines and users can have up to 30 numbers (local or toll-free) each."* One primary, the rest secondary | **NOT DOCUMENTED** | Dialpad: **Add Local or Toll-Free Numbers**, https://help.dialpad.com/hc/en-us/articles/55081748118683-Add-Local-or-Toll-Free-Numbers |
| **Is one-number-one-purpose stated explicitly?** | **For forwarding numbers, yes**, with a consequence: *"a forwarding number can only be assigned to one account at a time. If you try to assign a forwarding number to another account, the number will be removed from the first account… The account that is losing the forwarding number will receive an email confirmation."* For Dialpad DIDs it is **NOT DOCUMENTED in prose**, only enforced by the single `target_id` in the schema | Enforced by the single `owner` field; not stated in prose | **Forwarding Number FAQs**, https://help.dialpad.com/hc/en-us/articles/54848056432155-Forwarding-Number-FAQs |
| **Does every user get a number?** | **No.** *"Contact Center users don't automatically get a direct number (DID)."* This is a licence decision, and it has a safety consequence — see §2.8 | **NOT DOCUMENTED** | **SCIM FAQs**, https://help.dialpad.com/hc/en-us/articles/55089792390683-SCIM-FAQs |
| **Primary vs secondary** | A property of the **link**, not the number: `primary: boolean, default true` | **NOT DOCUMENTED** | `protos.number.AssignNumberMessage.primary` |
| **Toll-free restriction** | Never to a person — main line, department, contact centre or room phone only | **NOT DOCUMENTED** | **Number Assignment FAQs**, https://help.dialpad.com/hc/en-us/articles/55008291839771-Number-Assignment-FAQs |
| **Swap in place** | Yes, three ways: by area code, auto-assigned, or a specific number | **NOT DOCUMENTED** | `protos.number.SwapNumberMessage` with `AreaCodeSwap` / `AutoSwap` / `ProvidedNumberSwap` |
| **Campaign caller-ID pool** | **Yes, a real state.** Local Presence is bought as a bundle and enabled on a *contact centre*, never on a person; such numbers show `status = dynamic_caller`. Returned calls route back to the rep who placed the call. Falls back by LATA, then to the contact-centre area code. **No SMS on these numbers** | **No pool.** `Campaign.callerAddress` is a plain **string** — *"The caller id phone number to be displayed on the outbound call."* Same for `Site.callerId` | Dialpad: **Local Presence**, https://help.dialpad.com/hc/en-us/articles/54707012551323-Local-Presence. Genesys: `Campaign.callerAddress`, `Site.callerId` |

Two consequences worth stating plainly:

- **Genesys caller ID is free text, not a pointer into inventory.** Nothing stops
  a campaign advertising a number the organisation does not own. Dialpad made the
  caller-ID pool a genuine number state instead. Dialpad is right.
- **A number is not needed to receive, only to originate.** Dialpad answers *"Do I
  need to add a number to my Department or Call Center?"* with *"not
  necessarily"*, and explains that without one you cannot use the department's
  caller ID for calls or messages — outbound falls back to the main line number
  (**Number Assignment FAQs**, URL above).

### 2.5 Release and reclaim

| Question | Dialpad | Genesys | Citation |
|---|---|---|---|
| **Where does a released number go?** | To the company's Reserved Numbers — recoverable and reassignable at any time | **NOT DOCUMENTED.** No release concept exists | Dialpad: **Remove Local, Toll-Free or Secondary Numbers** |
| **Quarantine before reissue to another customer?** | **Yes — 7 days**, and reissue to a different company is explicit | **NOT DOCUMENTED** (searched `quarantine`, `cooling`, `aging`, `reservation` with controls — §1.2) | Dialpad: same article |
| **Who can reverse it?** | **Support only**, within the 7 days | n/a | Same article |
| **Guard rails on removal** | *"You need to have at least 1 local number assigned to your Mainline"*; the free main-line number *"cannot be removed"*; an admin's own number *"cannot be removed because it is directly tied to their user account"*; the ES portal shows *"An error message … if you try to remove a number from a user or shared line that requires an assigned number"* | **NOT DOCUMENTED** | **Remove Local, Toll-Free or Secondary Numbers**; **Number Assignment FAQs**; **Use the Enterprise Support Portal** |
| **What happens to routing?** | Calls to a reserved number can be auto-forwarded to the main line or another shared line by a company-wide switch, which **turns itself off** as soon as the number is reassigned | **NOT DOCUMENTED** | **Automated Call Forwarding for Reserved Numbers**, https://help.dialpad.com/hc/en-us/articles/55083862933403-Automated-Call-Forwarding-for-Reserved-Numbers |
| **What happens to messaging registration?** | **It follows assignment automatically, both ways** — *"Numbers are managed automatically and are added or removed from registration when they are assigned to or unassigned from the company's number pool."* Being unregistered is not cosmetic: *"All outbound SMS/MMS messages from phone numbers not associated with an 'Approved' A2P Campaign **will be blocked.**"* (inbound is unaffected) | **NOT DOCUMENTED** | **A2P SMS Registration and Compliance FAQs**, https://help.dialpad.com/hc/en-us/articles/54915922645275-A2P-SMS-Registration-and-Compliance-FAQs; **SMS Registration**, https://help.dialpad.com/hc/en-us/sections/54800652937627-SMS-Registration |
| **…and at scale?** | **Crossing ~49 numbers changes the paperwork.** *"A client with more than 49 numbers requires an additional verification called Number Pooling to register the remaining numbers"*, and *"number pooling is required which takes ~4 additional weeks for approval and provisioning"* (Dialpad's own two articles disagree, saying 49 and 48) | **NOT DOCUMENTED** | Same, plus **Text Message Campaign Registry FAQs**, https://help.dialpad.com/hc/en-us/articles/54924066672027-Text-Message-Campaign-Registry-FAQs |
| **What happens to recordings and call history?** | **They survive the holder and then anonymise on a retention clock**, not on release: *"After a user is deleted, their call history, voice recordings, and call transcripts will remain in the system until the data is anonymized. Data anonymization is determined by the retention policy applied to the type of data."* Before that, calls still show the person with a *deactivated* status; after it, *"these calls are also removed from the call history page"*, and *"You can play the recording, and the contact history remains, but the AI call summary and transcription will no longer be available."* | **NOT DOCUMENTED** | **Analytics for Deleted Users**, https://help.dialpad.com/hc/en-us/articles/54808886640283-Analytics-for-Deleted-Users |
| **What happens to billing?** | Charging continues while the number sits in the reserve pool. Number and **licence are decoupled** — removing a person does not remove their licence, and *"Dialpad charges for all purchased licenses, even if they're inactive and unassigned."* Licences prorate on purchase and are *"removed at the end of the current billing cycle"*. **Whether the number charge itself prorates on removal is NOT DOCUMENTED** | **NOT DOCUMENTED** | **Manage Dialpad Licenses**, https://help.dialpad.com/hc/en-us/articles/54927988386587-Manage-Dialpad-Licenses; **Add & Remove Team Members** |

### 2.6 Bulk operations

| Operation | Dialpad | Genesys |
|---|---|---|
| **Buy 50 at once** | **NOT DOCUMENTED** as a bulk action. Acquisition is one-at-a-time through assignment | **Effectively yes** — `POST /api/v2/telephony/providers/edges/didpools` creates a whole `startPhoneNumber`→`endPhoneNumber` range in one call |
| **Assign a block** | **NOT DOCUMENTED — and the absence is well evidenced.** The one bulk-settings feature *enumerates* its supported fields (AI for calls, transcription, voicemail greeting, hold music, ring duration, call handling, caller ID, languages, working hours, missed-call routing) and **no number field is among them** | **NOT DOCUMENTED** — `DID` has no writable endpoint at all |
| **Port in a block** | **Yes, and it is the largest batch either product documents** — *"Administrators can batch up to 5000 local numbers in one request… enter each phone number, separated by a comma."* Verification is sampled, not per-number: *"you must choose at least one number from the batch for verification"* | **NOT DOCUMENTED** |
| **Move a block between customers** | **NOT DOCUMENTED** | **Yes** — `POST /api/v2/telephony/numbers/routing` takes a `drRoutingList`; `POST /…/routing/reset` puts an organisation's numbers back in one call |
| **Bulk release** | **Yes** — *"If you'd like to remove numbers in bulk, fill the checkboxes and select the **Trash icon**"* | **NOT DOCUMENTED** |
| **Bulk port-out** | **Yes** — select numbers (or *Select All*), set one shared 4-digit PIN via *Set Bulk Pin* | **NOT DOCUMENTED** |
| **Bulk port-eligibility check** | **Yes**, CSV upload, US and Canada only | **NOT DOCUMENTED** |
| **Bulk extension management** | **Yes**, CSV, across Users, Rooms, Departments, Contact Centers and Offices; bad rows are skipped and re-uploaded | Ranges make this unnecessary |
| **Export the inventory** | **Yes**, *Export selection* / *Export All*, CSV by email | Paged `GET` with `phoneNumber`, `owner.id`, `didPool.id`, `id` filters |

*Citations: bulk release — **Swap & Reassign Numbers**; bulk port-out — **Port Out
Dialpad Numbers**, https://help.dialpad.com/hc/en-us/articles/54832906456219-Port-Out-Dialpad-Numbers;
bulk eligibility and CSV extensions — **Use the Enterprise Support Portal**;
export — **Number Management**.*

*Bulk port-in — **Port In Your Local US Number**,
https://help.dialpad.com/hc/en-us/articles/54828720309019-Port-In-Your-Local-US-Number.
Bulk user settings field list — **Bulk User Settings**,
https://help.dialpad.com/hc/en-us/articles/54695851513115-Bulk-User-Settings.*

**The pattern, and the gap.** Dialpad's bulk verbs are all *destructive or
administrative* — release, port out, port in, check eligibility — and several
live in the higher-privilege portal. On the Genesys side, a sweep of **all 100
paths containing `bulk`** found **none** relating to numbers or DIDs; the only
telephony-adjacent one, `POST /api/v2/telephony/prefixes/bulk`, is an allow/block
dialling list (`Prefix.type` enum `["Allow", "Block"]`), not inventory.

So: **neither product documents bulk *assignment* of numbers, and neither
documents bulk *purchase into stock*.** Genesys cannot, because ranged pool
creation is its only multi-number write. Dialpad cannot, because it has no
buy-into-stock step at all. This is the clearest place where an operator console
built for a real number stock would be ahead of both references rather than
behind them.

### 2.7 Audit and billing

| Question | Dialpad | Genesys | Citation |
|---|---|---|---|
| **Is there a per-number change history?** | **Yes**, in the higher-privilege portal: *"View a detailed history of number changes in the Changelog & Notes section of the ES Portal"*. Proxy sessions are logged there too, including when a Dialpad employee does it | **Yes, generically.** Every inventory object carries `createdBy`, `createdByApp`, `dateCreated`, `modifiedBy`, `modifiedByApp`, `dateModified`, `version` | Dialpad: **Use the Enterprise Support Portal**. Genesys: `DID`, `DIDPool`, `ExtensionPool`, `SmsPhoneNumber` properties |
| **Is there a queryable audit log?** | **NOT DOCUMENTED** as an API | **Yes** — `/api/v2/audits/query`. `AuditLogMessage` carries `user`, `client`, `remoteIp`, `serviceName`, `entity`, `entityType`, `action`, `propertyChanges`, `status` (`SUCCESS`/`FAILURE`/`WARNING`), `eventDate`, `transactionInitiator` | `AuditLogMessage` |
| **Does the audit log cover telephony?** | n/a | **NOT DOCUMENTED.** `AuditQueryRequest.serviceName` is a free string and the list of services is discovered at runtime from `/api/v2/audits/query/servicemapping`. The spec never enumerates them, so "Telephony" can be neither confirmed nor ruled out from the document | `AuditQueryRequest`, `AuditQueryService`, `AuditQueryServiceMapping` |
| **How does a number tie to a charge?** | **The number *is* a licence.** *"additional-number lines are consumed when multiple numbers are assigned to a target … one additional-number line is consumed for each number after the first"* | **NOT DOCUMENTED.** `BillingUsageResource` is *"Identifies the resource (e.g. license user, device)"* — numbers are not named | Dialpad: `protos.plan.PlanProto`. Genesys: `BillingUsage`, `BillingUsageResource` |
| **Is the first number free?** | **Yes** — included in the target's licence. Every number after the first is a separately-sold line. Toll-free is a separate SKU at every level | n/a | `protos.plan.AvailableLicensesProto` — `talk_lines`, `contact_center_lines` (*"does not include a primary number"*), `additional_number_lines`, `tollfree_additional_number_lines`, `fax_lines`, `room_lines` |
| **Purchase / renewal dates on the number** | **NOT DOCUMENTED** — not on `NumberProto` | **Partially.** `SmsPhoneNumber` has `purchaseDate`, `renewalDate`, `cancellationDate`, `autoRenewable` — but all four are documented as applying only *"if the phoneNumberType is shortcode"* | `SmsPhoneNumber` |
| **What does idle stock cost?** | *"a small monthly fee per number to hold them in your reserve pool when they are not associated with a user/room phone or department line"* — **the amount is NOT PUBLISHED** anywhere in the 918 mirrored articles | n/a | **Office Setup** (URL in §1.1) |
| **Is there an unassigned-licence economy?** | **Yes, and it has its own hold state.** Unassigned licences return to a company-wide pool after a **30-minute grace period**, then any office may claim them; *"A license is billed only once. It's charged either to the office using it or to the shared license pool when it's not assigned."* Turning pooling on is *"a one-way transition"*. Local Presence is explicitly **non-poolable** | **NOT DOCUMENTED** | **Manage License Pool**, https://help.dialpad.com/hc/en-us/articles/55272550000539-Manage-License-Pool |

### 2.8 Emergency services

| Question | Dialpad | Genesys | Citation |
|---|---|---|---|
| **Is the address on the number?** | **No.** Never. It binds to the **office**, the **user** and the **device/place** | **No.** It binds to the **Site**, via `Site.location` → `LocationDefinition` | Dialpad: `/api/v2/offices/{id}/e911` and `/api/v2/users/{id}/e911` are the only e911 paths — there is no `/numbers/{number}/e911`. Genesys: `Site.location`, `LocationDefinition`, `LocationEmergencyNumber` |
| **How many addresses per user?** | Up to 10 personal working locations | **NOT DOCUMENTED** | **E911 Emergency Services**, https://help.dialpad.com/hc/en-us/articles/53073119778203-E911-Emergency-Services |
| **No number ⇒ no personal address** | **Yes, and this is the sharp edge.** *"Contact Center agents without their own numbers cannot change their E911 location — their E911 address will automatically be set to their Office's E911."* The number is what carries the location, so a person without one inherits the building's | **NOT DOCUMENTED** | Same article |
| **Is the address verified?** | *"Dialpad will verify the address whenever an E911 location is added or edited in the United States, Canada, France or Australia."* A 933 test call reports **Provisioned** or **Unprovisioned** (*"no endpoint record exists for it"*, reference code 1A) | **Yes, as three separate read-only flags** on the location: `addressVerified` *"states if the address has been verified as an actual address"*, `addressStored` *"states if the address has been stored for E911"*, and `addressVerificationDetails` | Dialpad: same article. Genesys: `LocationDefinition` |
| **Are there address-less endpoints?** | **Yes, admitted.** *"Can I enable E911 on my generic SIP device? No. We do not support E911 calling on generic SIP devices."* | `LocationEmergencyNumber.type` enum `["default", "elin"]` — an ELIN is the number substituted so the emergency operator gets a callable, locatable identity | Dialpad: same article. Genesys: `LocationEmergencyNumber` |
| **Does it follow the person?** | Yes — that is what *Dynamic E911* is for | **NOT DOCUMENTED** | **Dynamic E911**, https://help.dialpad.com/hc/en-us/articles/55898859451163-Dynamic-E911 |
| **Address on a messaging number?** | n/a | **Yes, separately.** `SmsPhoneNumberProvision.addressId` — *"Due to regulatory requirements in some countries, an address may be required"*; the search endpoint takes an `addressRequirement` filter; `SmsAddress` has `street, city, region, postalCode, countryCode` and `validated` | `SmsPhoneNumberProvision`, `SmsAddress`, `GET /api/v2/routing/sms/availablephonenumbers` |
| **Is it charged?** | Yes — a flat regulatory fee **per line able to place outbound calls**, not per number | **NOT DOCUMENTED** | **View Your Dialpad Billing Summary**, https://help.dialpad.com/hc/en-us/articles/54919594114075-View-Your-Dialpad-Billing-Summary |
| **Does it matter outside emergencies?** | **Yes, and this is easy to miss.** The registered emergency location is one of the five things a losing carrier validates on a port-out: *"**Service address**: The registered location as found in your Dialpad Settings"* | **NOT DOCUMENTED** | **Port Out Dialpad Numbers** (URL above) |

**The shared answer:** *neither product puts an emergency address on the number.*
Both bind it to a **place** (office / site) and Dialpad additionally to a
**person** and a **device**. The reason is physical: a number can be answered
anywhere, so it cannot know where the caller is standing. Our own 8 September
sheet records that our emergency address is *"recorded and never routed"* — so
this is an open safety question on our side, not a feature gap.

### 2.9 Porting, in and out

| | Dialpad | Genesys |
|---|---|---|
| **Port-in, self-service** | US local only, in-portal, with phone-call verification; batches up to 5,000 numbers; status chip; edit-and-resubmit after rejection | **NOT DOCUMENTED** |
| **Port-in, everything else** | Toll-free and all international: email, LOA, support queue, 1–3 months and sometimes 6 | **NOT DOCUMENTED** |
| **Does the old service keep working?** | **Yes**, throughout the port | **NOT DOCUMENTED** |
| **Port-out** | **Self-service.** Generate a PIN per number at `dialpad.com/portout`, or one shared PIN in bulk. Company and Office Admins | **NOT DOCUMENTED** |
| **What the losing side must supply** | Company name as on the invoice · account number (the Company ID) · service address (the registered emergency location) · an authorised admin username · the BTN | n/a |
| **The safety warning** | *"Do not cancel your Dialpad account until the port out is complete and your new service provider successfully ports in the number(s)."* | n/a |
| **Status visibility across the company** | ES portal *Port Requests* — batch ID, company, office, LNP ID, # of DIDs, port type, date modified, date requested | **NOT DOCUMENTED** |
| **How long it takes** | Local US *"3-5 business days IF there are no issues"*, *"upwards of 2 weeks"*, *"an average of 7 days"*. Toll-free *"5-10 business days"*. International *"1-3 months but we've seen some requests that have taken up to 6 months"*. A date is not real until *"we receive Firm Order Commitment from the losing service provider"* | **NOT DOCUMENTED** |
| **Named failure modes** | **13 rejection codes**, each with a resolution: PIN/Passcode Required or Invalid · Invalid Authorization Name · Pending Order · Invalid Account Number · Address Mismatch · TN not found on Account · TN Disconnected · TN Not Portable · Name Mismatch · Carrier/LSP Freeze · BTN Mismatch · Partial Port/Address Remaining Services · All Data Mismatch. International ports have a **separate** list of 8 | **NOT DOCUMENTED** |
| **Content** | ~46 country porting guides plus a rejection-code and resolution guide (indexed; not mirrored locally) | None found |

*Citations: **Port Out Dialpad Numbers** and **Use the Enterprise Support Portal**
(URLs above); **Porting FAQs**,
https://help.dialpad.com/hc/en-us/articles/54832794013467-Porting-FAQs;
**Porting Rejection Code and Resolution Guide**,
https://help.dialpad.com/hc/en-us/articles/54833181722267-Porting-Rejection-Code-and-Resolution-Guide.*

**Worth noticing:** Dialpad makes *leaving* easier than *arriving*. Port-out is
fully self-service with a button; port-in beyond US local is a support queue.
That is a deliberate trust signal, and it is cheap for us to copy.

---

## 3. What we should copy, and what we should not, and why

**Copy these eight.**

1. **One `status` field that holds both the state and the owner kind.** Dialpad's
   `NumberProto.status` makes "assigned but with no owner" and "unassigned but
   owned by a user" *unrepresentable*. Our own 8 Sep sheet records that we
   currently reconstruct ownership backwards out of the routing blob, and that
   three shipped features lose it when forwarding is removed. A single enum kills
   that whole class of bug. This is the decision everything else hangs off.

2. **Rows, not ranges — but accept a range as bulk input.** A range cannot carry
   per-number state, and per-number state is the thing the owner is asking for.
   Genesys proves the trade: because its DID rows are derived from
   `startPhoneNumber`→`endPhoneNumber`, they are read-only and have no lifecycle.
   Take the ergonomics of the range (paste a block, get 100 numbers) without the
   storage shape.

3. **A held/unassigned pool with a cool-off before reissue, and make the cool-off
   a support action.** Dialpad's is 7 days, support-only. The reason to copy it is
   not tidiness — it is that a released number **goes to a different customer**,
   and an accidental release is otherwise unrecoverable. Length is ours to choose;
   *having* the window is not really optional.

4. **Two consoles, not one screen with extra buttons.** Dialpad puts bulk,
   cross-customer, port-tracking and change-history work in a separate portal that
   is switched on per account. That is exactly the super-admin stock the owner is
   describing, and keeping it separate from the customer's own number list is what
   stops a customer-facing screen quietly acquiring operator powers.

5. **Ownership and routing as two different pointers.** Genesys's `NumberRouting`
   — `ownerOrganizationId` vs `activeOrganizationId` vs `pendingOrganizationId`,
   plus a one-call `reset` — is the cleanest idea in either product. It is how you
   move a block between customers, run a disaster-recovery redirect, or lend a
   number, without ever lying about who is billed for it.

6. **The structural impossibilities, not warning messages.** The main line cannot
   lose its last local number; the free main-line number cannot be removed; an
   admin cannot remove their own number; a toll-free number can never belong to a
   person. Each removes an entire class of support ticket by construction. They
   are cheap to add now and expensive to retrofit.

7. **Three holding states, not one "unassigned".** A number freed by deleting a
   person sits for 72 hours where *nobody* can take it, so the deletion can be
   undone whole — person, number and data together. Only then does it join the
   pool everyone can draw on. Most designs collapse this into one bucket and then
   cannot undo a mistaken deletion without also fighting over the number.

8. **Messaging registration that follows assignment by itself.** Dialpad adds and
   removes a number from its A2P registration automatically as it is assigned and
   unassigned, and an unregistered number has its outbound texts *blocked* while
   inbound still works. Making the operator remember this step by hand is how a
   customer silently loses outbound SMS. Note the scale cliff too: past about 49
   numbers a further registration step adds roughly four weeks.

**Do not copy these five.**

1. **"The customer can only acquire a number by assigning it."** It is coherent
   for Dialpad — a number pointing at nothing is pure cost, so they made it
   impossible for a *customer* to create one by accident. But note what sits
   behind that: Dialpad itself holds exactly the stock we are being asked to
   build, and says so — *"Dialpad does keep an inventory of numbers ready for use
   by our customers."* The rule is a customer-facing guard rail, not an
   architectural principle. **Build the operator stock; keep their guard rail on
   the customer side**, so idle numbers can only appear deliberately.

2. **Caller ID as free text.** `Campaign.callerAddress` and `Site.callerId` are
   plain strings in Genesys, with nothing tying them to owned inventory. Dialpad's
   `dynamic_caller` — a real state on a real number — is correct. Make a campaign's
   caller-ID pool point at inventory rows.

3. **Billing idle stock by default.** Dialpad charges for the reserve pool because
   of their carrier contracts. Whether *we* do is a pricing decision, not a
   modelling one — but the model must be able to answer "who is paying for this
   idle number", so carry the attribution even if the price is zero.

4. **The whole Office layer.** Office exists in Dialpad as a unit of separate
   billing, currency, regulatory address and admin scope — and once you have it
   you also need licence pools, office-scoped reserve pools and cross-office
   transfer rules. That is four features whose only job is to manage the first
   one. Our tenant boundary is the company; use `division`-style scoping only if
   and when a real customer needs it.

5. **Genesys's DID model, as a whole.** Read-only rows, no lifecycle, four
   assignment targets, caller ID unlinked, no porting, no quarantine, and no
   documented tie between a number and a charge. It is a *range allocator for a
   media tier*, not a number inventory. Its two genuinely good ideas — the
   ownership/routing split, and `division` scoping — are worth lifting on their
   own; the object is not.

**One thing neither product does, and we should.** Both push per-country
regulatory identity and document collection off-product into a support
organisation. Our 8 Sep sheet records that we are already ahead here — identity
objects, proof documents with a type taxonomy, per-country requirements, and a
verification state on the number row. Copying the reference model would mean
*deleting* working capability. Keep it, and hang it off the number row where it
already lives.

---

## 4. What could not be established, and why

| Question | Status | What was searched |
|---|---|---|
| Whether Genesys audits telephony changes | **NOT DOCUMENTED** | `AuditQueryRequest.serviceName` is a free string; service names come from `/api/v2/audits/query/servicemapping` at runtime. Neither confirmable nor refutable from the document |
| Whether Genesys quarantines a released number | **NOT DOCUMENTED** | Word-boundary `quarantine` (1 hit, DMARC), `cooling` (0), `aging` (0), `reservation` (6, all agent-related), with `didPoolId` and `startPhoneNumber` as working controls |
| Whether Genesys supports porting at all | **NOT DOCUMENTED** | `porting` word-boundary: 2 hits, both the `phoneNumberStatus` enum. `ported`, `port-in`, `LNP`: 0. The help site renders nothing to a fetch, so *behaviour* cannot be ruled out |
| What happens to recordings and call history on release | **ANSWERED during this research** — see §2.5. Tied to the *retention policy*, not to the number | An earlier draft of this note recorded it as NOT DOCUMENTED; **Analytics for Deleted Users** settles it |
| What happens to 10DLC messaging registration on release | **ANSWERED during this research** — it follows assignment automatically, both ways | Same; **A2P SMS Registration and Compliance FAQs** settles it |
| What happens to the **emergency address** when a number is released | **NOT DOCUMENTED** | Co-occurrence greps of `e911` with `reserved` / `removed` / `unassigned` across all 918 articles returned nothing. Inferable from the 933 *"Unprovisioned… no endpoint record exists"* status, but never stated |
| Whether Dialpad prorates the *number* charge on removal | **NOT DOCUMENTED** | Searched `prorat`, `refund`, `credit back`, `end of term`, `end of the billing cycle`. Every hit is about *licences*, Meetings or credits — never number removal. Licences prorate on purchase and drop at cycle end; the number is not stated to follow |
| What a ported-out number looks like on the Dialpad side afterwards | **NOT DOCUMENTED** | No port-out status view, no completion notification, and no statement of the residual record. Only `NumberProto.deleted` implies a tombstone |
| The legal values of Genesys `matchType` and `classification` | **NOT DOCUMENTED** | Both are bare `type: string` with no `enum` and no description. A scan of all 4,944 definitions for any property of those names carrying an `enum` returned zero. Values are runtime-only, via `GET .../numberplans/classifications`. **This corrects an implication in `docs/genesys-cloud-reference.md` §2.1**, which lists example classifications as though the spec enumerated them |
| Per-number pricing, either product | **NOT PUBLISHED** | Carried over from the 8 Sep sheet; unchanged |
| The ~46 country porting guides | **Indexed but not mirrored** | Listed in `index.txt`; the files were never fetched, and `help.dialpad.com` returns 403 to every request including its own root |
| Dialpad number labels | **Unresolved** | The UI documents a line nickname (*"From Line Nickname — The display name of the outbound line"*); the public schema has no label field on the number |

---

## 5. Citation index

**Dialpad help centre.** Local copies at
`/home/ucaas/UCAAS/research/dialpad-kb/articles/<slug>.md`; the live URLs below
were obtained by following the `301` from `help.dialpad.com/docs/<slug>` on
22 Sep 2026. Article bodies are Cloudflare-blocked to a fetch; the mirror is the
readable copy.

| Article | URL |
|---|---|
| Number Management | https://help.dialpad.com/hc/en-us/articles/55182271524891-Number-Management |
| Number Assignment FAQs | https://help.dialpad.com/hc/en-us/articles/55008291839771-Number-Assignment-FAQs |
| Add Local or Toll-Free Numbers | https://help.dialpad.com/hc/en-us/articles/55081748118683-Add-Local-or-Toll-Free-Numbers |
| Remove Local, Toll-Free or Secondary Numbers | https://help.dialpad.com/hc/en-us/articles/55189378036123-Remove-Local-Toll-Free-or-Secondary-Numbers |
| Swap & Reassign Numbers | https://help.dialpad.com/hc/en-us/articles/55190650091803-Swap-Reassign-Numbers |
| Automated Call Forwarding for Reserved Numbers | https://help.dialpad.com/hc/en-us/articles/55083862933403-Automated-Call-Forwarding-for-Reserved-Numbers |
| Use the Enterprise Support Portal | https://help.dialpad.com/hc/en-us/articles/54752813709083-Use-the-Enterprise-Support-Portal |
| Manage a Main Line | https://help.dialpad.com/hc/en-us/articles/55007679123227-Manage-a-Main-Line |
| Manage Your Users | https://help.dialpad.com/hc/en-us/articles/55034766552219-Manage-Your-Users |
| Relay Phone Numbers | https://help.dialpad.com/hc/en-us/articles/54854092864539-Relay-Phone-Numbers |
| Local Presence | https://help.dialpad.com/hc/en-us/articles/54707012551323-Local-Presence |
| Port Out Dialpad Numbers | https://help.dialpad.com/hc/en-us/articles/54832906456219-Port-Out-Dialpad-Numbers |
| Porting FAQs | https://help.dialpad.com/hc/en-us/articles/54832794013467-Porting-FAQs |
| Port In Your Local US Number | https://help.dialpad.com/hc/en-us/articles/54828720309019-Port-In-Your-Local-US-Number |
| Porting and Number Customization | https://help.dialpad.com/hc/en-us/articles/54886159402907-Porting-and-Number-Customization |
| International Porting Basics | https://help.dialpad.com/hc/en-us/articles/54826498070555-International-Porting-Basics |
| International Porting Requirements and Fees | https://help.dialpad.com/hc/en-us/articles/54828363387931-International-Porting-Requirements-and-Fees |
| Porting Rejection Code and Resolution Guide | https://help.dialpad.com/hc/en-us/articles/54833181722267-Porting-Rejection-Code-and-Resolution-Guide |
| E911 Emergency Services | https://help.dialpad.com/hc/en-us/articles/53073119778203-E911-Emergency-Services |
| Dynamic E911 | https://help.dialpad.com/hc/en-us/articles/55898859451163-Dynamic-E911 |
| Failover in Dialpad | https://help.dialpad.com/hc/en-us/articles/55086788961435-Failover-in-Dialpad |
| Forwarding Number FAQs | https://help.dialpad.com/hc/en-us/articles/54848056432155-Forwarding-Number-FAQs |
| Block a Number | https://help.dialpad.com/hc/en-us/articles/54613404207259-Block-a-Number |
| View Your Dialpad Billing Summary | https://help.dialpad.com/hc/en-us/articles/54919594114075-View-Your-Dialpad-Billing-Summary |
| Purchase and Assign Fax Licenses | https://help.dialpad.com/hc/en-us/articles/54862031990555-Purchase-and-Assign-Fax-Licenses |
| Add & Remove Team Members | https://help.dialpad.com/hc/en-us/articles/55207563459227-Add-Remove-Team-Members |
| Manage an Office | https://help.dialpad.com/hc/en-us/articles/55007948339227-Manage-an-Office |
| Manage Dialpad Licenses | https://help.dialpad.com/hc/en-us/articles/54927988386587-Manage-Dialpad-Licenses |
| Manage License Pool | https://help.dialpad.com/hc/en-us/articles/55272550000539-Manage-License-Pool |
| Manage a Room Phone | https://help.dialpad.com/hc/en-us/articles/52984764066075-Manage-a-Room-Phone |
| Analytics for Deleted Users | https://help.dialpad.com/hc/en-us/articles/54808886640283-Analytics-for-Deleted-Users |
| A2P SMS Registration and Compliance FAQs | https://help.dialpad.com/hc/en-us/articles/54915922645275-A2P-SMS-Registration-and-Compliance-FAQs |
| Text Message Campaign Registry FAQs | https://help.dialpad.com/hc/en-us/articles/54924066672027-Text-Message-Campaign-Registry-FAQs |
| Bulk User Settings | https://help.dialpad.com/hc/en-us/articles/54695851513115-Bulk-User-Settings |
| SCIM FAQs | https://help.dialpad.com/hc/en-us/articles/55089792390683-SCIM-FAQs |
| Contact Center FAQs | https://help.dialpad.com/hc/en-us/articles/54936560799771-Contact-Center-FAQs |
| Managing Numbers (section) | https://help.dialpad.com/hc/en-us/sections/51891203634587-Managing-Numbers |
| Number Porting (section) | https://help.dialpad.com/hc/en-us/sections/360004251891-Number-Porting |
| Office Setup (section) | https://help.dialpad.com/hc/en-us/sections/51890744207771-Office-Setup |
| SMS Registration (section) | https://help.dialpad.com/hc/en-us/sections/54800652937627-SMS-Registration |

> **Two defects in the mirror, so the next reader does not trip on them.**
> `number-management.md` is byte-identical to `add-local-or-toll-free-numbers.md`
> — both are *Add Local or Toll-Free Numbers*. The article describing the
> inventory screen is `number-management-page.md`. And no mirrored file carries
> frontmatter or a recorded source URL, so slugs had to be resolved to live URLs
> by following redirects, as described in §0.1.

**Dialpad public API schema** — `docs/numbers-reference/reference-number-api-schema.json`,
from `https://developers.dialpad.com/reference/`:
`protos.number.NumberProto` · `protos.number.Target` ·
`protos.number.AssignNumberMessage` · `protos.number.AssignNumberTargetGenericMessage` ·
`protos.number.SwapNumberMessage` · `protos.number.UnassignNumberMessage` ·
`protos.number.AreaCodeSwap` · `protos.number.AutoSwap` ·
`protos.number.ProvidedNumberSwap` · `protos.number_tags.TagsProto` ·
`protos.faxline.FaxNumberProto` · `protos.plan.PlanProto` ·
`protos.plan.AvailableLicensesProto`

**Genesys Cloud platform API spec** — `https://api.mypurecloud.com/api/v2/docs/swagger`,
re-fetched 22 Sep 2026:
`DID` · `DIDNumber` · `DIDPool` · `Extension` · `ExtensionPool` · `NumberPlan` ·
`OutboundRoute` · `Site` · `LocationDefinition` · `LocationEmergencyNumber` ·
`LocationAddress` · `SmsAvailablePhoneNumber` · `SmsPhoneNumber` ·
`SmsPhoneNumberProvision` · `SmsPhoneNumberImport` · `SmsProvisioningStatus` ·
`SmsAddress` · `SmsAddressProvision` · `NumberRouting` · `NumberRoutingRequest` ·
`NumberRoutingResetOrganizationRequest` · `Prefix` · `Campaign` ·
`AuditLogMessage` · `AuditQueryRequest` · `AuditQueryService` ·
`BillingUsage` · `BillingUsageResource` · `Division`
