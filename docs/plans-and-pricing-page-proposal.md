# What the plans and pricing page should offer, tier by tier

Written 19 September 2026. **Status: OPEN — a proposal, not an agreed design.**
Nothing here has been built, merged or deployed, and no price here is set. It is
written to be argued with, and to be checked: every feature placed on a rung
names the file or the endpoint that makes it real.

Companion to `docs/plans-and-addons-structure.md`, which settles how plans,
add-ons and entitlements are *stored*. This one settles what is *sold*.

---

## 0. In plain English, before any of the detail

We sell seven plans on a public page. Four more are built but hidden, and four
older ones are hidden with almost every paying customer still sitting on them.

The page makes about a hundred promises. The system that decides what a customer
actually gets can express about sixty-five of them. The gap between those two
numbers is the whole subject of this document, because everything in the gap is
a promise nobody can keep on purpose — it is kept, or broken, by accident.

Five things in this document matter more than the rest:

1. **The cheapest plan is being charged at $1 a month while the page says $20.**
   Measured on the live records today. §7.1.
2. **Call transcription is running in production right now** — 368 transcript
   files on the switch, two of them written half an hour before this sentence —
   **and not one of the seven plans grants it.** §8.2.
3. **Six claims on the live page are false, and three of them are the kind a
   customer can disprove themselves**: picture messages that never leave our
   network, an "AI live coach" that is switched off, and post-call surveys that
   do not contact anybody. §9.
4. **Our annual price is the wrong shape, not the wrong number.** Our monthly
   prices beat the reference product; our annual prices lose to it, because our
   annual discount is a flat 15% against their 44% and 29%. §7.2.
5. **The contact centre is roughly 30% cheaper than the reference product while
   including two things they charge extra for**, and the page says so in a
   six-word bullet. §7.3.

**And one correction to my own work, stated up front because the rest of this
document asks to be trusted on evidence.** I concluded, with a search and a
control, that "AI live coach" existed nowhere. **It exists** — under the name
*copilot*, in `/root/captain-api-py/`, a directory outside both source trees this
project documents. The recommendation did not change (it is switched off, has no
running worker, and its endpoints 404) but my reasoning was wrong, and the lesson
generalises: **every NOT BUILT verdict in this document means "not found in the
places I looked".** The full correction is §9.1 and it is worth reading before
the rest.

---

## 1. How everything below was checked

I did my own verification rather than waiting on anyone else's. Three methods,
each with a control, because a search that finds nothing proves nothing unless
you can show it finds something.

**Method A — the live plan records.** `GET https://api2.mycountrymobile.com/api/plan/list`
answers unauthenticated and returns the seven plans the public page is built
from. This is not a copy of the shop window; it *is* the shop window —
`src/lib/product-plans-live.ts` states the rule as "facts from the database,
prose from the file". Everything in section 3 is read straight off that payload,
fetched 19 Sep 2026.

**Method B — endpoint probing, with a 404 control.** The API returns `401` for a
route that exists and `404` for one that does not, and it discriminates on the
method as well as the path. Proof that the probe is precise, all measured today:

| Probe | Result | What it proves |
|---|---|---|
| `POST /api/control-404-xyz` | **404** | the negative control |
| `GET /api/control-404-xyz` | **404** | the negative control, other method |
| `GET /api/campaign/calling-rules` | **401** | route exists on its declared method |
| `POST /api/campaign/calling-rules` | **404** | and only on that method |
| `GET /api/audit/log` | **401** | route exists |
| `POST /api/audit/log` | **404** | method discrimination again |

A `401` below therefore means "this route is deployed on the live API". It does
not mean the feature behind it is complete — only that something answers.

**Method C — source, and the live filesystem.** Frontend
`/home/ucaas/mcm-adnan/src`. Backend `/home/ucaas/UCAAS/mcm-repos/` — 29 service
repositories, confirmed as the real backend source on 19 Sep
(`docs/PLATFORM-MAP.md`). Plus the deployed bundles under `/var/www/prod/` and
the switch's own filesystem on 181. Where I searched for the absence of a thing,
I ran a positive control in the same command over the same trees.

**Method D — four commissioned audits, and I checked their corrections.** The
feature coverage here is wider than one person can verify in a session, so four
parallel audits were run — business phone, contact centre, dialer and AI, and
enterprise security — each required to return a verdict with a file path or an
endpoint. **Two of them corrected me**, and both corrections are written into the
document where they land rather than buried here: the Enterprise security set is
far more real than I had held (§5.1), and "AI live coach" exists after all
(§9.1). Where two audits disagreed I have said so and said what they agree on
(§5.2 on retention, §5.4 on Captain).

**Three limits on all of this, stated because they change how the rest should be
read.**

1. **There are at least four source locations, not two.** `PLATFORM-MAP.md`
   documents `mcm-repos` and `/var/www/prod`. The AI copilot lives in
   `/root/captain-api-py/` and the ACD in `/opt/queue-agent-service/`. Any audit
   scoped to the documented two — including most of mine — **under-reports what
   exists**.
2. **`mcm-repos` is behind production in places and ahead of it in others.**
   Answering-machine detection and voicemail drop are absent from the repo and
   present in the deployed bundle; a dozen `/api/campaign/lead/*` routes are in
   the repo and 404 on api2. A finding from source is not automatically a finding
   about the live platform.
3. **I did not read the databases.** Credential access is blocked in this session
   and I did not work around it. So every count of *customers* here is carried
   over from the brief I was given, is marked as such, and is **not** verified.

§11 lists all of that and everything else I could not close.

---

## 2. The reference, and what we are copying from it

Dialpad's shape, established before this document and not re-derived here:

| Product | Tiers | USD annual / monthly per user |
|---|---|---|
| Connect | Standard / Pro / Enterprise | 15 / 27 · 25 / 35 · price hidden |
| Support | Essentials / Advanced / Premium | 80 / 95 · 115 / 135 · 150 / 170 |
| Sell | Essentials / Advanced / Premium | 39 / 49 · 95 / 110 · 150 / 170 |
| AI Agent | none | credit-based, not published |

Seat minimums on Connect: 1 / 3 / 100. Their comparison table ships as
structured JSON, 114 feature rows, in a four-value vocabulary — `"+"` (262
cells), `"Optional Add-on"` (33), `""` rendered-but-blank (15), `"Add-on"` (9),
plus 18 quantities like `"150"` and `"3 max"`.

**We are copying three things and nothing else.**

1. **The ladder shape.** Three rungs, each a superset of the one below, top rung
   quoted. Our records already carry `tier` and `tier_rank`, so the shape is
   half-built.
2. **A quoted top rung that is loud in the table and quiet on the card.** Their
   Enterprise column has the *most* rows of the three — 70 against Pro's 68 and
   Standard's 57. Their reticence is confined to the price and the button. This
   is already being built on `feature/enterprise-comparison` (commit `aa0fbd0`)
   and I am not re-proposing it.
3. **The four-state cell vocabulary.** Section 6.

**We are not copying their feature set.** Every row below that we cannot
substantiate is absent, whatever they have in the same position.

---

## 3. What we actually sell today, measured

Read from `/api/plan/list`, 19 Sep 2026. Seven plans, all `status: A`, all
`show_on_pricing: 1`, all `billing_model: PER_SEAT`, all `sort_order: 0`.

| Plan | Line | Rung | Monthly | Year (charged) | Year ÷ 12 | Min seats | Seat cap | Trial |
|---|---|---|---|---|---|---|---|---|
| Business phone Standard | BUSINESS | 1 | **$20** (see 7.1) | $204 | $17.00 | 1 | 50 | 14 d, card |
| Business phone Pro | BUSINESS | 2 | $32 | $326 | $27.17 | 3 | 500 | 14 d, card |
| Contact centre Essentials | SUPPORT | 1 | $65 | $663 | $55.25 | 3 | 500 | 14 d, card |
| Contact centre Advanced | SUPPORT | 2 | $95 | $969 | $80.75 | 3 | 500 | 14 d, card |
| Contact centre Premium | SUPPORT | 3 | $125 | $1,275 | $106.25 | 5 | 500 | 14 d, card |
| AI voice agent | AI | 1 | $45 | $459 | $38.25 | 1 | 500 | none |
| AI chat agent | AI | 2 | $25 | $255 | $21.25 | 1 | 500 | none |

Allowances carried on the same records:

| Plan | Free calls | Texts | MMS | Storage | Numbers | AI minutes | AI replies |
|---|---|---|---|---|---|---|---|
| BP Standard | unlimited¹ | 100 | 50 | 5 GB | 1 local | 0 | 0 |
| BP Pro | unlimited¹ | 500 | 100 | 10 GB | 1 local | 0 | 0 |
| CC Essentials | unlimited¹ | 500 | 100 | 10 GB | 1 local | 0 | 0 |
| CC Advanced | unlimited¹ | 500 | 100 | 10 GB | 1 local | 0 | **1,000** |
| CC Premium | unlimited¹ | 500 | 100 | 10 GB | 1 local | 0 | **1,000** |
| AI voice agent | — | — | — | — | — | **100** | 0 |
| AI chat agent | — | — | — | — | — | 0 | **1,000** |

¹ `free_calls: 999999999`, the stored form of unlimited.

**Three facts from those records that the page contradicts or omits:**

- `call_countries`, `sms_countries` and `did_countries` are **Canada and the
  United States, on every one of the seven plans.** No third country appears
  anywhere in the payload — which is what settles the European-minutes claim
  (§9.2). And `did_number_type` is `["Local"]` with `tollfree_did_count: 0` on
  all seven, **while ten toll-free numbers sit in live inventory right now**
  (§8.7).
- `per_gb_price` is `0.50` on all seven; `free_storage` is 5 GB on Standard and
  10 GB everywhere else. **The 10 GB on Pro is never advertised.**
- `licenses` is **50 on Standard** and 500 elsewhere. That is a hard seat
  ceiling, rendered by `seatLine()` in `src/lib/pricing-cards.ts` as "Up to 50
  users", and it appears nowhere in the tier prose.

### 3.1 The entitlement system is much smaller than the page

Each plan carries `features.plan_features`, a blob of modules. Across all seven
plans there are **18 modules and 47 access flags** — and that is the entire
vocabulary the platform has for saying what a plan grants:

```
account_setting(2)  advance_call_management(6)  ai(2)  billing  calling_rates
campaign(3)  chat(4)  contact  integration(3)  messages(3)  monitoring
monitoring_features(5)  omni_channel(6)  phone_system_action(4)  reports
settings  video(9)  virtual_numbers
```

`src/lib/product-plans.ts` advertises **100 feature lines** across 11 tiers (93
marked live, 7 marked as being built). So roughly a third of what the page
promises can be switched on or off per plan. The rest is either on for everyone
or off for everyone, decided in code.

**There is no module for** workforce management, skills as distinct from queues,
recording retention, SSO, SCIM, IP allowlisting, departments-as-a-quantity, or
sites-as-a-quantity. Several of those are the *stated differentiators* of a rung
in the current copy. They cannot presently be gated to that rung at all.

### 3.2 What the flags actually say

Reading the seven records flag by flag. This is the ground truth for every
ladder in section 5.

| Flag | Std | Pro | CC-E | CC-A | CC-P | AI-v | AI-c |
|---|---|---|---|---|---|---|---|
| `advance_call_management.RECORDING` | ✓ | ✓ | ✓ | ✓ | ✓ | — | — |
| `advance_call_management.TRANSCRIPTION` | — | — | — | — | — | — | — |
| `video.TRANSCRIPTION` | — | — | — | — | — | — | — |
| `video.RECORDING` | — | ✓ | ✓ | ✓ | ✓ | — | — |
| `phone_system_action.IVR` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| `phone_system_action.DEPARTMENT` | ✓ | ✓ | ✓ | ✓ | ✓ | — | — |
| `phone_system_action.QUEUE` | — | ✓ | ✓ | ✓ | ✓ | — | — |
| `monitoring_features.*` (listen/whisper/barge/intercept/hangup) | — | **✓** | ✓ | ✓ | ✓ | — | — |
| `integration.HUBSPOT` / `.ZOHO` | — | ✓ | ✓ | ✓ | ✓ | — | — |
| `integration.ZAPIER.google_sheet` | — | — | — | — | — | — | — |
| `integration.ZAPIER.google_contact` | — | — | — | — | — | — | — |
| `messages.FAX` | — | — | — | — | — | — | — |
| `campaign.*` (power/progressive/predictive) | — | — | — | — | — | — | — |
| `campaign` module shown at all | — | — | — | — | — | — | — |
| `ai.CHAT` | — | — | — | **✓** | **✓** | — | ✓ |
| `ai.VOICE` | — | — | — | — | — | ✓ | — |
| `omni_channel` module shown at all | — | — | — | — | **✓** | — | — |

Four of those rows decide most of this document:

- **`campaign` is off on every plan.** The auto-dialer is granted to nobody.
- **`TRANSCRIPTION` is off on every plan**, call and video both.
- **`monitoring_features` is on for Business phone Pro** — so listen, whisper,
  barge and takeover are already granted to a $32 phone seat, while the page
  sells them as the reason to buy a $65 contact-centre seat.
- **`ZAPIER.google_sheet` and `.google_contact` are off on every plan**, and the
  whole `integration` module is off on Standard. The page advertises "Google
  Contacts and Sheets" **on Standard**.

---

## 4. The rule I applied to every row below

> A feature goes on a rung only if I can name the file or the endpoint. If I
> cannot, it is not on the rung — however obviously true it seems, and however
> much the competitor has it in the same position.

Three refusals follow from that and are worth stating before the ladders, because
each one costs us a line the current page happily prints:

- **A screen is not a feature.** Where a React page exists and no endpoint
  answers, the row is out.
- **A capability is not an entitlement.** Where something is built but no flag
  can gate it to a rung, it may go in the tier prose but it must not go in the
  comparison table, because the table's ticks are generated from flags and would
  be inventing one.
- **A label is not two features.** Where two rows read off the same flag, they
  are one row. Our table currently lists "Automatic call distribution" and
  "Skills-based routing" as separate lines both keyed to
  `phone_system_action.QUEUE` (`src/lib/plan-parity.ts`), so a plan with queues
  claims skills automatically. One flag, one row.

---

## 5. The proposed ladders

Notation: **I** included · **A** add-on · **L** listed but locked · *(blank)*
hidden. Quantities go in their own column, never in the state — section 6.

### 5.1 Business phone — Standard / Pro / Enterprise

The existing rungs are right; the contents are wrong in both directions. Standard
promises three things we cannot deliver and Pro hides three things it already
has.

#### Standard

| Row | Evidence |
|---|---|
| Unlimited calling to the US and Canada | `free_calls: 999999999`, `call_countries` = CA + US, on the record |
| 1 local number per account | `did_count: 1`, `did_number_type: ["Local"]` |
| 100 texts, 50 picture messages a month | `free_sms: 100`, `free_outbound_mms: 50` |
| Multi-level auto attendant (IVR), hours and holidays | `phone_system_action.IVR` ✓ |
| Voicemail and greetings | `settings.action.greeting` add/edit/view/delete ✓ |
| Call recording, on demand | `advance_call_management.RECORDING` ✓ |
| 5 GB of recording storage, then $0.50 a GB | `free_storage: 5.00`, `per_gb_price: 0.50` |
| AI call recap after a call | `POST /api/ai/call/recap` → **401**; `default-api/src/services/ai/AiCallRecapService.ts`, table `ai_call_recaps`. **Caveat in §8.2 — read it before selling this.** |
| Video meetings, screen share, in-meeting chat | `video.CONFERENCING`, `.SCREEN_SHARING`, `.CHAT` ✓; Jitsi, `src/context/jitsi-context.tsx`, `video-api` at `/api/v1/meeting/*` |
| Departments | `phone_system_action.DEPARTMENT` ✓; table `ring_groups`, `POST /api/tenant/department/list`. **Say no number** — see below |
| Desk phones — Yealink, Poly, Poly OBi, Cisco, Grandstream | `SUPPORTED_VENDORS` at `default-api/src/lib/sipDeviceLogic.ts:17`. **Confirmed live**: `GET https://api2.mycountrymobile.com/prov/000000000000.cfg`, `/prov/cfg.xml`, `/prov/spa504g.cfg` each return real config, 200 |
| Company directory | `POST /api/user/list`; `POST /api/tenant/forwarding-action/type` with `type:"EXTENSION"` returns every person and extension |
| Call reports and call logs | `reports` module ✓; table `call_history`; ~18 routes at `/api/v1/report/*`, plus scheduled reports with server-side CSV |
| **Voicemail transcription** | `VoicemailProcess/index.ts` — Gemini, live on api2 since 5 Sep 2026. **Currently mis-marked `building` and should be promoted to a live line** (§8.4) |
| Up to 50 users | `licenses: 50` — **currently unstated on the page** |

**Out of Standard, and why:**

- *"2,000 landline minutes a month across 20 European countries"* — the record's
  `call_countries` is Canada and the United States. There is no third country in
  the payload. **Remove.** §9.2.
- *"Google Contacts and Sheets"* — Google Sheets has **zero code** in the
  frontend and all 29 backend repos; Google Contacts is a browser-side one-shot
  import with no backend and no stored token. Both flags are `false` on all seven
  plans. **Remove.** §9.3.
- *"Dial by name"* — the phrase occurs in **exactly one place in the entire
  codebase**: the marketing line itself. No `mod_directory`, no directory
  dialplan action, no route, table or screen. **Remove.** §9.7.
- *"Up to 3 departments"* — the cap is copy with nothing behind it.
  `default-api/src/models/Plan.ts` has no department cap field and no controller
  checks a count, so any plan can create unlimited departments today. Say
  **"Departments"** with no number until a quantity column exists (§6.3).

**Two copy caveats on rows that stay.**

- **Storage overage is prepaid, not metered.** Going over does not bill you — it
  returns HTTP 422 `"Storage limit exceeded"` and **blocks new uploads** until
  extra GB are bought (`MediaController.ts:60-128`; `POST
  /api/plan/buy-extra-storage`). So "5 GB, then $0.50 a GB" reads as
  pay-as-you-go and is not. Write **"5 GB included. More at $0.50 a GB, bought
  in advance."**
- **Holidays are capped at 10 per object** (`bussiness-hours-dialog.tsx:42`).
  A real quantity, currently unstated. §6.3.

#### Pro — everything in Standard, plus

| Row | Evidence |
|---|---|
| 500 texts a month | `free_sms: 500`. **Picture messages: see the MMS warning below** |
| 10 GB of recording storage | `free_storage: 10.00` — **currently unadvertised** |
| Call queues | `phone_system_action.QUEUE` ✓ (off on Standard). **Call it a queue, not a "hold queue"** — see below |
| Meeting recording | `video.RECORDING` ✓ (off on Standard) — **currently unadvertised** |
| Listen, whisper, barge and take over a call | `monitoring_features.LISTEN/WHISPER/BARGE/INTERCEPT/HANGUP` ✓ — **currently unadvertised on this rung; see the warning below** |
| Multiple sites | table `sites` (`default-api/src/models/Site.ts`); `POST /api/site/list` → **401 live**. Site propagates to users, numbers, IVRs, ring groups and queues. (Per-site business hours is *not* built — the fields are commented out) |
| Call quality on every call | real end to end: FreeSWITCH `rtp_audio_in_mos` → `cdr-ingest.py` → `call_history.mos/jitter_ms/packet_loss_pct` → `src/components/custom/call-quality-badge.tsx`. **Say "call quality on every call record", not "call quality reports"** — it is a badge inside call logs, not a report page, and the console's "Line Health" panel is explicitly fake (`copilot-adapter.ts:678`) |
| HubSpot, Salesforce, Zoho, Pipedrive and Monday | five real repositories in `crm-integration-api/src/repositories/` — `HubspotRepository`, `SalesforceRepository`, `ZohoRepository`, `PipeDriveRepository`, `MondayRepository`. **But only three have entitlement keys** — see below |
| Up to 500 users | `licenses: 500` |
| Extra local numbers, toll-free numbers | add-ons: `extra-number` $3/number, `toll-free` $12/number. Toll-free stock is real and live — `GET /api/did/inventory/options` returns 200 with 10 toll-free numbers in stock today |

**The ladder problem this exposes.** `monitoring_features` is granted to Business
phone Pro today. Supervisor listen/whisper/barge is currently sold as a reason to
buy Contact centre Essentials at $65. Either the flag is wrong or the ladder is.
This is a decision for the owner, not for me, and it is the single most
consequential thing in this document after the pricing:

- *If supervision belongs to the contact centre*, turn the flag off on Pro. A
  phone plan stops silently including a contact-centre differentiator.
- *If supervision belongs to Pro*, advertise it there and give the contact
  centre a different first reason to exist — queues with skills, wallboards and
  agent duty, which Pro genuinely does not have.

I lean to the second, because it is what the records already do and turning a
flag off takes something away from every existing Pro customer. But it is a
commercial call and I am not making it.

**The CRM line, corrected.** Five of the seven named CRMs are genuinely built,
with real repositories, contact sync and call logging. **EspoCRM and Odoo are
not** — and their tiles are live, `comingSoon: false`, and post to
`/api/crm/espocrm/connect` and `/api/crm/odoo/connect`, **neither of which
exists**. A customer can type their instance URL and API key into a form that
returns 404. Remove both names and disable both tiles.

That leaves a clean split which is exactly what §4's second rule is for:

- **Card prose may say** "HubSpot, Salesforce, Zoho, Pipedrive and Monday" —
  five working integrations, each with a named file.
- **The comparison table may tick only three** — `HUBSPOT`, `ZOHO`, `ZAPIER` are
  the only integration entitlement keys that exist. Salesforce and Pipedrive have
  no flag, so the table cannot gate them to a rung and must not invent one.

The fix is two new access keys, and it is the same work as the feature catalogue
in `plans-and-addons-structure.md`.

**Out of Pro, and these are not close calls:**

- ***"API and webhooks."*** On the live plan record's own `pricing_bullets`.
  There is **no keyed public API**: no `api_keys` table, no API-key middleware,
  no issuance, rotation or scoping. The "App Credentials" screen shows an API Key
  that is just `user.uuid` and a **Client Secret hard-coded in the JavaScript
  bundle, identical for every tenant**
  (`src/pages/integration/data-reporting/general-settings/index.tsx`). Webhooks
  amount to two fixed events with a URL field — no subscription API, no event
  catalogue, no signing, no retries. This is a false claim *and* a disclosure
  problem, and the second half should go to whoever owns security today.
- ***"Microsoft Teams"*** as written. What exists is Graph `/me/contacts` sync
  plus a softphone in a Teams personal tab, with "call logs" posted as chat
  messages (`crm-integration-api/src/repositories/MSRepository.ts`). There is **no
  Teams calling and no Direct Routing**, which is what a buyer reading "Microsoft
  Teams" on a phone system's pricing page will assume. Rewrite as **"A softphone
  inside Teams, and Teams contact sync"** or drop it.
- ***"Zapier"*** as a headline. Five GET endpoints, the API key is the user's
  UUID, and `validateContact` returns a hard-coded stub. It is thin enough that
  it should be a comparison-table row, not a card bullet.
- ***"Slack"***, ***"Microsoft 365"*** — zero backend references and an enum
  member respectively. ***"Zendesk"*** — targets Zendesk *Sell*, cannot log
  calls, and its proxy route is misspelled `/api/crm/zenddesk/webhook`. All three
  are marked `building` today; see §10 on whether a public page should carry
  `building` lines at all.
- ***"Hold queues"*** as a distinct thing. There is no lightweight hold-queue
  entity: there are ring groups (which do have hold music) and full ACD queues,
  and `plan-parity.ts:31` already maps "Hold queues" onto
  `phone_system_action.QUEUE`, the contact-centre queue. Saying "hold queues" on
  a phone tier and "automatic call distribution" on a contact-centre tier for the
  **same flag** is how a Pro customer concludes they already have a contact
  centre. Call it **"Call queues"** on Pro and let the contact centre differ on
  skills, wallboards and agent duty.

**The one that should worry somebody most: picture messages.** Standard sells 50
a month and Pro 100, and `free_outbound_mms` is enforced. But media is attached
only on an **unwired Telnyx path** (`sms-api/src/repositories/SmsRepository.ts:730`);
the live DIDWW payload is `MessageType: 1`, **text only**. The picture appears in
the sender's own inbox and never reaches the carrier — which is precisely why
this has survived: it looks like it works when you test it yourself. Inbound MMS
media is not built at all.

This is an allowance we *sell, count and decrement* for something that does not
arrive. Until the carrier path carries media, **take the picture-message
allowance off both cards.** Of everything in this document it is the claim most
likely to produce a refund, because the customer can prove it.

#### Enterprise — everything in Pro, plus (quoted)

The rule for this rung, and it is not negotiable: **a security feature may only
be listed if the API enforces it.** A setting the browser honours and the server
ignores is not a security feature, it is a preference — and selling one to a
company that is buying us *because of* its security review is the worst promise
on the whole page.

Applying that rule splits the current fifteen-line Enterprise card almost exactly
in half. The good news first: **most of it is real, and better than I expected.**

**In — enforced server-side, verified:**

| Row | Evidence |
|---|---|
| Directory provisioning, SCIM 2.0 | `GET /api/scim/v2/ServiceProviderConfig` → **200 live**; `/scim/v2/Users` → 401 with a SCIM error body. `default-api/src/routers/scimRoute.ts`, `src/services/ScimService.ts`. Full CRUD, PATCH, filter, deactivate |
| Single sign-on, SAML 2.0 | `@node-saml/node-saml` in `default-api/package.json`; `AuthController.samlLogin/samlAcs/samlMetadata` (`src/controllers/AuthController.ts:386-600`); `GET /api/auth/sso/saml/<uuid>/metadata` answers live. **But see the wording rule below** |
| Enforced multi-factor sign-in, with an exception list | `src/controllers/AuthController.ts:442-560`; rule in `src/lib/companySection.ts:69-96` (`mfa.required`, `mfa.exempt_user_uuids`). **Fails closed.** Admins cannot be exempted — the server ignores the attempt |
| Allowed e-mail domains | `src/controllers/UserController.ts:1311-1317`, rejected on add-person *and* CSV import; `allowedDomainsFor` in `ScimService.ts:41`, so it binds provisioned users too |
| Trusted device sign-in | `src/routers/trustedDeviceRoute.ts`, `src/services/trustedDeviceLogic.ts`; `POST /api/security/devices/list` → **401 live**. `TRUSTED_DEVICE_DAYS` default 30, with self-service revoke and revoke-all |
| Idle sign-out enforced at the gateway | `src/middlewares/AuthMiddleware.ts:162-178` — reads `company_security.idle_timeout`, destroys the session row, returns 401 `reason: "idle_timeout"`, **on every request** |
| Change log — who changed what, and when | `GET /api/audit/log` → **401** (`POST` → 404, so the route is precise); `src/routers/auditRoute.ts` |
| Priced on a quote | `billing_model: 'QUOTE'` is a live, handled value — `priceView()` (`src/lib/pricing-cards.ts:161`) returns `{kind:'quote'}` and the card prints no figure |
| The fullest comparison column | being built on `feature/enterprise-comparison`, commit `aa0fbd0` |

**Out — and each of these is currently on the card:**

| Claim | Why it comes off |
|---|---|
| **"Custom data retention"** | **Not running at all.** `/api/retention/policies` → **404 live** while `/api/audit/log` → 401 from the same app, so the app is up and the route is absent. `runRetentionSweep` appears **0 times** in the deployed `dist/app.js`; `RetentionSweepService.ts` exists in source only, and even there deletes nothing without `RETENTION_SWEEP_MODE=apply`. The admin screen collects a rule that nothing reads. **Nothing has ever been deleted by policy.** Selling this invites a compliance claim we cannot meet — it is the most dangerous line on the page, worse than the European minutes, because the buyer is specifically a company with a retention obligation |
| **"Priority routing"** | **Browser-only.** The admin picks Low/Normal/High/Urgent and it saves (`admin-settings/phone-systems/call-queue/add-edit-call-queue/ring-strategy/`), and `settings.routing.priority` has **zero readers** across `default-api`, `tenant-api`, `fs-callcenter` and `esl-manager`. The most sellable-looking hollow item in the set |
| **"Unlimited departments and sites"** | Not a tier feature. `default-api/src/models/Plan.ts:11-60` has **no** department or site cap field, and neither `SiteController` nor `TenantDepartmentController` checks a count. Every tier is unlimited already, so this differentiates nothing — and implying the lower tiers are capped is itself inaccurate (§6.3) |
| **"Uptime commitment and a named manager"** | No uptime tracking, no status page, no `account_manager` field anywhere. Purely contractual. It may go in a contract; it may not go in a comparison table, because there is nothing behind it to render |
| **"Invoicing and a signed agreement"** | `billing_model=QUOTE` genuinely flows end to end as *pricing presentation*, but collection is **Stripe card only** (`src/controllers/Stripe/PaymentController.ts`) — no PO field, no terms, no ACH or bank transfer. Say **"custom pricing on a quote"**. Do not say "pay by invoice" or "purchase order" |

**Three wording rules for the rows that stay.**

1. **Name no identity provider.** It is generic SAML 2.0 — config is `enabled`,
   `idp_sso_url`, `idp_certificate` and nothing else. There is no Okta, Entra or
   Google-specific work. `idp_entity_id` and `single_logout_uri` are stored and
   never read, so **there is no single logout**. Write "SAML 2.0 single sign-on
   with your identity provider", not three brand names.
2. **Never write "before and after" about the change log.**
   `src/middlewares/AuditTrail.ts` says in its own header that it cannot know the
   prior value and writes `from: null`. Company-settings saves do get versioned
   history (`POST /api/tenant/user/company-settings/history`, live), but the
   general audit trail does not. Write **"who changed what, and when"**.
3. **The IP allowlist is not ready to be a row.** It is enforced server-side
   (`AuthMiddleware.ts:179-200`) but triple-qualified: gated behind the env flag
   `IP_ALLOWLIST_ENFORCEMENT_ENABLED`; it **fails open** on any read error; its
   decision log `company_security_audit_logs` has **no read endpoint and no
   screen**, so what the Change log actually shows is a settings blob the same
   admin can edit; and the API-key guard is deliberately unmounted, so API keys
   bypass it. Hold it until at least the fail-open and the unreadable log are
   fixed.

**A separate escalation, not a pricing matter.** `GET /api/auth/sso/start`
currently 302s to `https://dev-emamzogndg1yg6jr.us.auth0.com/authorize?...`. A
`dev-` Auth0 tenant is serving production sign-in. That belongs in front of
whoever owns authentication, today, independently of anything on this page.

**Seat minimum.** Dialpad's Connect Enterprise floor is 100. Ours reads 25 in
`product-plans.ts` and nothing in a record sets it. Pick one and put it in
`min_seats`.

**One unresolved fact about this rung.** The brief I was given says a Business
phone Enterprise record exists, hidden, with `billing_model: QUOTE`. The feature
audit reports that `/api/plan/list` returns only Standard and Pro for
`product_line: BUSINESS` and concludes **no Enterprise record exists at all**.
I could not settle it — the public list only ever returns visible plans, so
absence from it proves nothing either way. Someone with database access should
say which it is before this rung is published, because "unhide the record" and
"create the record" are different pieces of work.

**And the free win nobody is taking.** Four genuinely enterprise-grade controls —
SCIM provisioning, server-enforced idle sign-out, allowed e-mail domains and
trusted devices — are deployed, enforced, and mentioned on no pricing surface at
all. Worse, `src/pages/admin-settings/company/company-security.tsx:61-63` still
tells admins *"the API never checks a session's age"*, which stopped being true
on 11 September. **The product is actively denying a feature it has.** Fixing
that sentence is a five-minute change that makes an Enterprise row true.

### 5.2 Contact centre — Essentials / Advanced / Premium

The rungs are right and the prices are strong (section 7.3). Two claims have to
come off and one advantage has to go on.

#### Essentials — everything in Business phone Pro, plus

| Row | Evidence |
|---|---|
| Automatic call distribution | `phone_system_action.QUEUE` ✓; `POST /api/call-queue/list` → **401**. Custom ACD: `/etc/freeswitch/scripts/callcenter-queue.lua` polling `/opt/queue-agent-service/queue_agent_service.py` (3,155 lines). **Do not claim `mod_callcenter`** — it is on disk and not loaded |
| Domestic calling stays included — no per-minute meter | `free_calls: 999999999` on the CC records, same as the phone records |
| **Skills-based routing with star ratings, and widening when nobody is free** | `queue_agent_service.py` — `queue_routing()` (required skills, min stars 1–5, ALL/ANY), `skill_stars_of()`, `skill_score()`, and **`skill_stages()`**, which is the widening: queue minimum → 1 star → no requirement. Caller-chosen skill via IVR (`cc_selected_skill`). Screens at `admin-settings/phone-systems/skills/`, per-person stars in `people/update-forwarding/skills-tab.tsx`, widening previewed in `add-edit-call-queue/ring-preview.tsx` |
| Call transfer and merge | `advance_call_management.TRANSFER`, `.MERGE` ✓ |
| Listen, whisper, barge and take over a call | `esl-manager/src/controllers/MonitorController.ts` — `eavesdrop` with `eavesdrop_whisper_aleg/bleg` for the first three, **`intercept -bleg`** for takeover. Star codes `*86`, `*88`, `*89`; dialplan `fs-xml-api/.../dialplan/supervision.go`. (Subject to the Pro question above) |
| Coaching teams | `default-api/src/routers/TenantRouter/tenantCoaching.ts` → tenant-api `CoachingTeamModel/Controller/Repository`; `/api/tenant/coaching-team/list` → **401** |
| Queue reports and wallboards | `/api/tenant/report/call-queue`, `/list`, `/series` → **401**. Full-screen wallboard at `src/pages/performance/wallboard.tsx` with SLA, waiting and longest-wait; plus `dashboard/live-dashboard/` and `performance/queues/` |
| Agent performance and occupancy | `/api/call-queue/agent-day/{summary,intervals,breaks,preview}` → **401**; `occupancy_pct`, `talk_time_sec`, `wrap_time_sec`, `aht_sec`, `handles`, with the definition stated in `agentReports/agent-day-tabs.tsx` |
| Blocked numbers — a number, a prefix, or anonymous callers | `contact-api/src/models/tenant/BlockedNumberModel.ts`, `kind` enum `["number","prefix","anonymous"]`, prefixes 1–8 digits. **Enforced in the dialplan**, not just listed: `fs-xml-api/.../dialplan/number.go:107` → `"BLOCKED_CONTACT"`. `/api/contact/blocked/list` → **401** |
| Blended agents | `queue_agent_service.py` reads the `RESERVATIONS` collection the dialer writes — `held_agent_names()`, `held_for_other_queue()` → `RESERVED`, and a lapsed hold is ignored, so the same agent takes queue calls between campaign calls |
| Routing by dialled number, opening hours and skill | hours enforced in the dialplan (`fs-xml-api/.../dialplan/schedule.go` `checkOperationalHours()`, applied in `queue.go`, `ivr.go`, `group.go`, `exten.go`); per-number handling at `admin-settings/numbers/set-number-forwarding/call-handling/hours/` |

**"Skills-based routing" is now substantiated and I had it wrong.** I held this
row because the comparison table keys it to `phone_system_action.QUEUE`, the same
flag as ACD, so the tick proved queues rather than skills. The table is still
wrong that way (§6.4) — but the *feature* is real, complete and better than the
card suggests: categories, per-person 1-to-5 stars, ALL/ANY matching, a
caller-chosen skill from the IVR, and automatic widening in three stages. It
needs its own entitlement key so the table can stop borrowing the queue flag.

**Two stale internal records will mislead the next person who looks**, and
someone should fix them: `src/pages/performance/reports/catalog.ts:173` says
*"There is no skills model in the platform"* and `:220` says *"No
workforce-management schedules exist"*. Both were true once and are false now.

**Out of Essentials:** *"Call transcription"*, marked `building`. See §8.2.

**Moved into Essentials as an add-on:** screen capture at $6 a seat, included
from Advanced up. See the contradiction below.

#### Advanced — everything in Essentials, plus

| Row | Evidence |
|---|---|
| AI chat agent on web chat, 1,000 replies a month included | `ai.CHAT` ✓ on this rung and above, `false` below; `ai_message_free_reply: 1000`; `POST /api/ai/chat-agent/list` → **401**. Handover to a person with the transcript: `/root/captain-api-py/app/services/tools/handoff_tool.py`, assignment via `assigned_agent_uuid`, transcript in `captain_conversations` / `captain_messages` |
| Further replies at $0.02, metered and enforced | `ai_message_rate: '0.020'`; the meter is real — `AIController.ts` refuses with 402 when the wallet cannot cover a reply (§5.4) |
| Chat widget builder | `src/pages/admin-settings/captain/widget-builder/`, colour config and embed snippet via `getChatWidgetScriptSrc()`; `/captain-api/widget.js` → **200** |
| In-queue callback — keep your place, we ring you back | `queue_agent_service.py:222-243` — `QUEUE_CALLBACKS`, position retained, `max_attempts` / `retry_after_minutes` / `expires_after_hours`, its own `_callback_scheduler()` thread. Offer threshold and DTMF key configurable in `call-queue/constant.ts`. `/api/call-queue/callbacks/list` → **401** |
| Agent duty, breaks with reasons, and wrap-up timers | `CompanyDutySettingsModel`, `AgentDayRollupModel`, `services/agentDay.ts`, `dutyIdleSweep.ts`; `/api/call-queue/agent/duty`, `/duty/list` → **401**. Break reasons configurable at `admin-settings/company/company-break-reasons.tsx`; `wrapup_time` set per queue and per campaign |
| Screen capture | `screen_recordings` table (`tenant-api/dist/models/ScreenRecordingModel.js`), real `video/webm` stored beside the audio, `source` = queue｜coaching; browser side `src/lib/screen-capture.ts`. Enabled per queue. **But see the contradiction below** |
| Call park, and call waiting | park: `fs-xml-api/.../dialplan/park.go` → `valet_park`, with `mod_valet_parking` loaded. Waiting: `dialplan/common.go:81` `call_waiting=true` |

**Out of Advanced, three of them.**

- ***"AI live coach."*** §9.1. It is built, switched off, has no worker, and its
  endpoints 404. What an agent sees is a local keyword fallback.
- ***"Post-call surveys."*** **Not built.** A search for `survey`, `nps` and
  `post_call` across the backends returned zero implementation hits, against a
  control of `voicemail` at 124 files. The only CSAT figure is AI-*estimated*,
  and the code says so in its own words —
  `default-api/src/helpers/liveKitSentimentHelper.ts:234`: *"CSAT is AI-estimated
  from the conversation, **not a real user survey score**."* The internal report
  catalogue agrees: *"Post-interaction surveys are not configured."* **We are
  telling buyers we survey their customers. We do not contact their customers at
  all.** Remove it.
- ***"Call pickup."*** Park and call waiting are real; a general group or
  directed pickup star code could not be found — only the supervisor
  `intercept`. Say **"Call park and call waiting"** until pickup is proven.

**And qualify "AI sentiment".** It is **post-call, not real-time**, computed in
`/opt/call-transcribe.py` and only when call monitoring is switched on — and
`src/pages/performance/speech-text-tab.tsx:137-138` states that the sentiment
shown is for AI-handled calls because *"human-agent call sentiment isn't
aggregated yet"*. So on a contact-centre card, where the reader assumes it
applies to their agents, "AI sentiment" overstates it twice over. Write
**"Sentiment on AI-handled conversations, after the call"**, and note that
`plan-parity.ts` compounds this by labelling the row "Real-time sentiment".

**The screen-capture contradiction.** Screen capture is listed as an *included*
feature of Advanced in `product-plans.ts`, and simultaneously as a **$6 per seat
per month add-on** in `CATALOGUE_ADD_ONS` in the same file. The same capability
cannot be both, and a customer who finds both will believe the cheaper reading
and then be billed the other. Pick one. My recommendation: **add-on on
Essentials, included on Advanced** — which is precisely Dialpad's `"Optional
Add-on" → "+"` progression and exactly what the four-state vocabulary exists to
express.

#### Premium — everything in Advanced, plus

| Row | Evidence |
|---|---|
| Rosters — build and publish agent schedules | `campaign-api/src/models/AgentScheduleModel.ts`, `controllers/WorkforceController.ts`; blocks of `{start, end, code}` per person per date. `POST /api/call-queue/workforce/schedule/{list,save,publish}` → **401** |
| Schedule adherence, minute by minute | `campaign-api/src/services/workforce.ts` — `adherenceForDay()` compares scheduled against actual duty history and returns `adherence_pct`, **`conformance_pct`** and exception intervals of 60 s or more. UI `src/pages/reports/workforce/adherence.tsx` |
| Time off — request and approve | `models/TimeOffRequestModel.ts`, table `time_off_request`; `POST .../workforce/timeoff/{list,request,decide}` → **401** |
| Coverage — agents scheduled against agents needed | `coverageForDay()`, 48 half-hour buckets, `need = ceil(calls × handle_seconds / 1800 / occupancy_target)`. **Call it coverage, never forecasting** — see below |
| Web chat | `omni_channel.IS_SHOW` is `true` **only on this rung**. **But read the channels warning below before writing any channel line** |
| Priority support | not a product feature; a support commitment. Keep it on the card, never in the comparison table — it has no flag and never will |

**Out of Premium: "Custom data retention".** §5.1 has the detail. Both audits
agree on the outcome and disagree on the mechanism, and the disagreement is worth
recording: one found `runRetentionSweep` absent from the deployed `dist/app.js`
and `/api/retention/policies` returning 404; the other found
`/var/www/prod/default-api/dist/services/RetentionSweepService.js`, 304 lines,
running nightly, and quoted its live log — *"retentionSweep (dry-run): 71
companies, 0 file(s) past their limit, 0 removed"*. **Both conclude the same
thing: nothing has ever been deleted by a retention policy.** It is dry-run
unless `RETENTION_SWEEP_MODE=apply`. The admin screen collects a rule; the rule
runs; the rule deletes nothing. Do not sell it.

**Out of Premium: "Callback scheduling" as written.** What exists is an *agent*
booking a future callback on an *outbound campaign lead* — campaign-api's
`settleLabelledLead()` sets `callbackScheduledDate` and
`requestStatus: "CALLBACK_SCHEDULED"`, owned by the booking agent. There is no
inbound, caller-facing "book me a slot". On a contact-centre card, next to
in-queue callback, the phrase reads as the inbound thing. Either move it to the
dialer ladder where it belongs, or write **"Agents can book a callback for
later"**.

**The workforce advantage is real, and it is the best thing on this page.**
Three of its four parts are properly built — rosters, adherence with a
conformance figure and exception intervals, and a request-and-approve time-off
flow — wired end to end from `src/services/api/index.tsx:2512-2519` through
`CallQueueControllerNew.forwardToCampaignApi` to campaign-api, with all seven
endpoints answering 401 against a 404 control. Dialpad sells the same capability
as an **add-on on all three of their tiers**, including their $150 Premium. We
include it at $106.25 annual. That is the sharpest line this page could draw and
it currently appears as two-thirds of a six-word bullet nobody will read.

**Three caveats I will not smooth over.**

1. **It is coverage, not forecasting.** `coverageForDay()` averages *"the calls
   of the last four same weekdays"* and divides out a handle time and an
   occupancy target. There is no stored forecast, no multi-week horizon, no
   forecast-versus-actual, and no `/workforce/forecast` endpoint (it 404s).
   **"Workforce forecasting" would be false. "Coverage against required
   staffing" is exactly true** and is still a thing most competitors charge for.
2. **Adherence needs a published schedule.** Without one the screen says "Needs
   schedules", which is honest, and means a customer who never publishes a roster
   concludes the feature is broken. That belongs in onboarding, not on this page.
3. **There is no entitlement flag for workforce management at all** (§3.1). It
   cannot currently be withheld from Essentials or Advanced. Today this is a
   Premium feature in the copy and an everybody feature in the product. **A flag
   has to exist before the claim can be true** — and unlike most of §3.1's gaps,
   this one is costing us money right now.

**The channels warning, and it is now worse than I first thought.**
`omni_channel` carries `FACEBOOK`, `INSTAGRAM`, `TELEGRAM`, `VIBER` and
`WHATSAPP`, and **all five are `true` on all seven plans**, invisible only
because `IS_SHOW` is false on six of them. So the live comparison table already
renders **WhatsApp, Facebook Messenger and Instagram as included on Contact
centre Premium**.

They are not. **Only voice routes into a queue.** `queue_agent_service.py` has no
channel concept at all — every "channel" in it is a FreeSWITCH voice channel. Web
chat is a Captain *inbox with manual agent assignment*, not ACD. In Captain's own
`add-inbox-wizard.tsx`, only `website` is `live: true`; facebook, whatsapp, sms,
email, telegram and instagram are every one of them `live: false`. And the
inbound Meta path is `MetaWebhook.js`, **fifty lines that only `console.log`** —
no persistence, no routing. Telegram is not there at all.

So three claims are already on the page, rendered by the table, and one record
edit away from being four. **Turn those five access flags off**, and write the
true line: **"Web chat, answered by your agents or by the AI"**. Then, if
omnichannel queueing is wanted, build it — but "omnichannel routing into queues"
must not be written until `queue_agent_service.py` knows what a channel is.

### 5.3 Sales dialer — Essentials / Advanced / Premium (all quoted)

Hidden today. The naming was settled on `feature/sell-plans` (commit `40159ad`):
rungs are Essentials / Advanced / Premium, and preview/progressive/predictive
become feature lines inside them rather than plan names, because the dialling
mode is a per-campaign setting. I agree and am not re-proposing it.

This line is in much better shape than its invisibility suggests. The pacing
engine is real and careful.

#### Essentials

| Row | Evidence |
|---|---|
| Preview campaigns — the lead is shown first, the agent calls or skips | `campaign-api/src/services/dialer/pacing.ts:196` — `computeLinesToOpen` returns 0 for `PREVIEW`, so the server never dials; lead reservation with expiry in `repositories/CampaignRepository.ts:260-400` |
| Preview and wrap-up timers, set per campaign | `dialerSetting.preview_time`, `wrapup_time`, `wrapup_mode`, `ringing_agent_time`, `max_ring_time` — `models/CampaignModel.ts:139-146`. Defaults are 30s; they are **not** hard-coded. Company-wide defaults at `admin-settings/company/company-campaign-timers.tsx` |
| Lead lists, groups and CSV import | `POST /api/contact/group/list`, `/api/contact/upload` → **401** — see the routing warning below |
| Call scripts | `campaign-api/src/controllers/CallScriptController.ts`; `POST /api/campaign/call-script/list` → **401** |
| Dispositions and disposition logs | `DispositionController.ts`, `CallNotesWithDispositionController.ts`; `/api/campaign/disposition/list`, `/notes-disposition/save` → **401** |
| Campaign reports, call logs and change history | `CallStatisticsController.ts`; `/api/campaign/call/statistics`, `/retry/call-log`, `/analytics`, `/change-history` → all **401** |

#### Advanced — everything in Essentials, plus

| Row | Evidence |
|---|---|
| Progressive campaigns — one line per free agent | `pacing.ts:200` — `wanted = idleAgents`; `services/dialer/DialerEngine.ts:236-260` |
| Answering-machine detection | `mcm-backend/freeswitch-scripts/campaign-amd.lua` (basic and "improved" modes, `mod_avmd` beep detection); dialplan hook at `fs-xml-api-python/dialplan_service.py:5682` |
| **Voicemail drop** | `campaign-amd.lua:187-221` — waits for the beep or 1.5s of post-greeting silence, streams the file, stamps `mcm_amd_message=left`; outcome persisted as `VOICEMAIL_LEFT` at `DialerEngine.ts:762,787`. **Currently marked `building` on the page and it is finished** — promote it (§8.4) |
| Do-not-call lists, with FTC complaint-API sync | `DncController.ts`, `DncRepository.ts` (global and per-company scope, CSV upload); just-in-time check at `DialerEngine.ts:566`. `/api/campaign/dnc/{list,add,upload,remove}` → **401** |
| Consent-only dialling | `require_consent` on `models/CampaignModel.ts:109`; server path parks non-consented leads as `NO_CONSENT` (`DialerEngine.ts:577-586`); preview path filters `"consent.status": "GIVEN"` (`CampaignRepository.ts:301`) |
| Attempt limits and daily caps | `max_attempt_per_record`, `ATTEMPT_LIMIT_EXHAUSTED`; daily cap `max_attempts_per_day` at `DialerEngine.ts:601-607`. **Say "attempt limits", not "retry rules"** — see the bug below |
| Calling-hour compliance | campaign window (timezone, per-day hours, holidays) at `pacing.ts:283-330`, applied to **both** server-dialled and preview paths. **Read the qualification below before writing this line** |

#### Premium — everything in Advanced, plus

| Row | Evidence |
|---|---|
| Predictive campaigns that pace to the answer rate | `pacing.ts:145-178` — `computeCallsPerAgent`, adjustment 0.3–1.0, backs off on an abandon breach, `max_calls_per_agent` clamped 1–15 |
| Abandon-rate control, capped at 3% | `pacing.ts:67` — `MAX_ABANDON_RATE_PERCENT = 3` is a **hard clamp**: a stored value above 3 is forced down to 3. Counters are reseeded from the last 30 days on restart (`DialerEngine.ts:405-445`), so a restart cannot launder the rate. This is a genuinely good compliance story and it is currently advertised as one bullet |
| A regulator-ready compliance report | `ComplianceRepository.ts`; `/api/campaign/compliance/report` → **401**. Abandon rate against the cap, per campaign per day and per outbound number per day. **Completely unadvertised** |
| Live campaign monitor | `services/dialer/CampaignLiveState.ts:441-487` — agents by duty, calls by state, lead burn-down with `progressPct`, plus a health state and reason; pushed every 5 s on socket `campaign-live-stats`. `/api/campaign/live/snapshot` → **401** |
| Local-presence caller ID | `DialerEngine.ts:663-680` — prefers the DID sharing the lead's area code. **Unadvertised** |
| Campaign priority 1–10 across a shared agent pool | `DialerEngine.ts:150`. **Unadvertised** |

**Three things that must come off this ladder before it is published.**

1. ***"A floor predictive will not run below — under five agents on duty it paces
   one call per agent instead."*** **There is no such floor.** `pacing.ts:196`
   gates only on `idleAgents <= 0`, and a grep for `minAgent` / `min_agents` /
   `minimumAgents` across `campaign-api` returns nothing. So predictive will
   over-dial at up to 15 calls per agent **with a single agent logged in**. This
   is the most legally exposed line in the entire document: we are advertising an
   abandon-rate safeguard we do not have, to buyers whose regulator cares. Remove
   the claim, and consider whether the floor should be built before the rung is
   sold at all.
2. ***"Power dialer."*** Not a dialling mode. The enum is
   `PREDICTIVE | PROGRESSIVE | PREVIEW | INBOUND` (`schemas/Campaign.ts:160`), and
   the frontend maps "power" onto Progressive — `consts.ts:122`,
   `NORMAL: 'PROGRESSIVE'`. There is a `POWER_DIALER` plan access key on all seven
   records and **nothing checks it**. A customer selecting Power Dialer silently
   gets a Progressive campaign. Remove the key, the tab and the word.
3. ***"Screen capture"* on dialer Premium.** The recorder, the
   `screen_recordings` table and the $6/seat add-on all exist, but
   `captureSourceFor` (`src/lib/screen-capture.ts:34-42`) fires only on a **call
   queue's** `settings.screen_capture` or a coaching team. `grep screen_capture`
   across all of `campaign-api` returns **nothing**, and preview calls carry no
   queue metadata at all. **No campaign can turn it on.** Remove it from this
   ladder; it stays on the contact centre.

**And one qualification that belongs on the card, not in a footnote.**
Calling-hour compliance has two layers, and only one covers both dialling modes.
The campaign-level window applies everywhere. The **per-lead local-time window**
(8am–9pm from the NANP area code, 9am–8pm across split time zones —
`services/dialer/areaCodeTimezone.ts`) is consulted **only** at
`DialerEngine.ts:592`, the server-dialled path. **Preview leads never get it.**
So an agent working a preview list can legally mis-dial in a way a progressive
campaign cannot. Either extend it to the preview path or say plainly which modes
it protects.

**Two bugs worth naming here because they will reach a customer through this
page.** Neither is mine to fix, and both should be raised separately:

- **Retry units are ignored on one of two paths.** The UI offers
  `min | hour | sec`, and `CampaignRepository.ts:4783` hardcodes
  `moment().add(retryPeriod, "minutes")` on the CDR write-back path, while the
  other path (`getNextStartExecutionDate`, `:481`) is unit-aware. So **"retry in
  4 hours" retries in 4 minutes.** Do not advertise "retry rules" until this is
  fixed; advertise "attempt limits", which work.
- **The documented lead routes 404 in production.** Every `/api/campaign/lead/*`
  and `/api/campaign/group/*` gateway path exists in source and returns 404 on
  api2 today; only the `contact-api` paths answer. So the source and production
  disagree about how leads are managed.

**The blocker for the whole line.** `campaign.IS_SHOW` is `false` and
`POWER_DIALER`, `PROGRESSIVE_DIALER` and `PREDICTIVE_DIALER` are all `false` on
**every one of the seven live plans**. No plan in the system grants the dialer to
anybody. Publishing a SELL ladder while that is true sells a product the
entitlement system refuses to hand over. §8.3.

**Pricing.** Every rung stays quoted, which is defensible while the per-minute
economics are volume-dependent. Dialpad publishes Sell at 39/95/150 annual. We
should know *why* we are not publishing before we decide not to — "quoted" is a
reasonable answer for a dialer and a poor answer for a page whose whole job is to
be compared.

### 5.4 AI agents — not a ladder, and should not be made into one

Two plans, `AI voice agent` at $45 and `AI chat agent` at $25, both `tier_rank`
1 and 2 of the same `AI` product line. They are **not** rungs: the voice agent is
not a superset of the chat agent, and `ai.VOICE` and `ai.CHAT` are independent
flags. Presenting them as a ladder tells a customer that buying the dearer one
gets them the cheaper one's capability, which is false.

Dialpad also declines to tier their AI Agent product. Follow that: **two
products side by side, each with its own allowance, each metered.**

| Plan | Included | Then | Evidence |
|---|---|---|---|
| AI voice agent | 100 voice minutes | $0.25 a minute | `ai_call_free_minutes: 100`, `ai_call_rate: '0.250'`, `ai.VOICE` ✓ |
| AI chat agent | 1,000 replies | $0.02 a reply | `ai_message_free_reply: 1000`, `ai_message_rate: '0.020'`, `ai.CHAT` ✓ |

**The allowances are real and the meter is enforced**, which is worth saying
because on most platforms it is not. `default-api/src/controllers/Ai/AIController.ts`
draws `ai_message_free_reply` down one reply at a time, then charges
`plan.ai_message_rate` against `companies.amount`, and refuses with **402
`ai_chat_balance_unavailable`** when the wallet cannot cover it — idempotently,
via `charged_reply_ids`. Voice has both a pre-call gate (402
`ai_call_balance_unavailable`) and a post-call charge inside a `LOCK.UPDATE`
transaction. A tenant that exhausts its free allowance **is** charged, and **is**
cut off when the balance empties. Every number on these two cards is enforced by
a named file.

**What else these two plans can substantiate:**

| Row | Evidence |
|---|---|
| Answers from your own documents, FAQs and website | `models/AiKnowledgeBase.ts` (`text｜url｜pdf｜website`), `AiKnowledgeChunk.ts`; sitemap crawl at `AIController.ts:6396-6445`; `/api/ai/chat-agent/site-crawl` → **401** |
| No-code builder | assistants, playground, scenarios, actions and a widget builder under `src/pages/admin-settings/captain/`; `POST /api/captain/assistants/{id}/playground` |
| Conversation analytics | `models/LiveKitAgentDailyAnalytics.ts` — sessions, resolved, handoffs, sentiment, intents, FAQ usage, language, CSAT, confidence, response time, tokens and cost, in hourly buckets |
| Connector library | **verified live and unauthenticated today**: `GET /captain-api/api/captain/composio/categories` → 20 categories; `?search=slack` → Slack, 159 tools; `?category=crm` → HubSpot (262 tools), Salesforce; `?search=gmail` → Gmail (60 tools) |

**A correction to my own earlier reading.** I initially judged *"connector library
for hundreds of business apps"* to be the most confidently wrong sentence on the
page, reasoning from the entitlement blob: there are only three integration keys
and `integration.IS_SHOW` is `false` on both AI plans. **That reasoning was
wrong, and it is worth saying why**, because the same mistake is available to
anyone auditing from the records alone: the connector library is not served by
the `integration` module at all. It is Composio, behind `captain-api`, on its own
routes. The claim is **true**.

Two caveats that should still shape the wording. An unfiltered `toolkits` call
returns `total_items: 0` — the catalogue only answers a search or a category — and
each app still needs a per-assistant OAuth connection before it does anything. So
write **"Connect hundreds of business apps, each with your own account"**, not
"works with hundreds of apps out of the box".

**Out of the AI chat agent: "Telegram".** Telegram exists **only as a human
omni-channel inbox** (`sms-api/src/repositories/SmsRepository.ts:1018-1988`,
`pages/messenger/sidebar/telegram-chats/`). No AI assistant binds to it, and
Captain's `inbox_channel` set has no Telegram in it. The card should say **"Web
chat"** and stop there. This also reaches Contact centre Premium, whose card says
"Web chat and Telegram together" — and there it is false for a different reason:
Telegram exists as a messenger inbox, but **nothing routes it into a queue**, so
"together" with web chat in a contact centre is not what happens (§5.2). The same
word is doing two different jobs on two cards and is wrong on both. §9.8.

**Qualify "Handoff to a person with the transcript" on the AI voice agent.** It is
true on the Captain stack — `POST /internal/captain/voice/handoff`, plus
`widget-conversations/{id}/transcript` and `hand-back-to-ai`. It is **not** true
on the other one: `default-api`'s `aiTransferCall` (`AIController.ts:5220-5235`)
is fire-and-forget to a socket with **no transcript attached**. There are two AI
voice stacks behind one plan. Until they agree, the honest card line is
**"Handoff to a person"**, with the transcript claim held.

**Guardrails are Captain-only.** `PUT /api/captain/assistants/{id}` takes a
`guardrails[]` array and there are real screens for it. But `default-api`'s own
`models/AiAgent.ts` carries only `systemPrompt` / `additionalSystemPrompt`, and
grep for `guardrail` across `default-api` returns nothing. Same two-stack
problem. Say which stack a customer gets, or fix the asymmetry.

**Do not price anything against `unified3-ai-service`.** It is not deployed —
no DNS for its hostnames, and its own `src/app.ts:46-48` says the knowledge-base
routes are written but not mounted because *"its tables don't exist in the DB and
there's no admin UI for it."* Separately, `ai2.mycountrymobile.com:8443` returns
Cloudflare **521** and `/embed/widget.js` on `ai2:443` returns **502**, which the
environment file already documents as deliberate. Neither is a basis for a
pricing claim.

**A conflict between two of my own audits, left open.** The security review found
the Captain *console* in `src/pages/admin-settings/captain/` to be largely
mock — only 3 of 62 files touch the network, and one is a literal "coming soon"
panel. The AI review found the Captain *API* thoroughly alive: `/captain-api/health`
→ 200, an OpenAPI declaring 132 routes, and dozens of endpoints answering 401.
Both are probably right about different halves — a real backend with a
part-wired frontend — but I did not prove that, and it matters, because the AI
plans are sold on screens a customer will use. §11.

**A structural oddity worth the owner's attention.** The two AI plans carry
`advance_call_management.IS_SHOW: true` and `video.IS_SHOW: false`, while the
comparison table has no AI row-set of its own — `sectionsForProduct()` in
`src/lib/plan-parity.ts:219` returns the SUPPORT rows for `SUPPORT` and the
**business-phone rows for everything else**. So the AI tab compares two AI agents
on "Unlimited calling", "HD voice", "Internet fax", "Hold queues" and "Maximum
meeting length". The SELL line, when it is published, will inherit the same
wrong rows. Two new row-sets are needed before either tab is honest.

---

## 6. A four-state vocabulary for the comparison table

`docs/plans-and-addons-structure.md` §3.2 settles the four states for the
*catalogue*. This section is the narrower question: how they render in the
public comparison table, and what the table does today.

### 6.1 What the table does today

`src/lib/plan-compare.ts` defines exactly three cell kinds:

```ts
export type CompareCell =
  | { kind: 'check' }
  | { kind: 'none' }
  | { kind: 'text'; text: string };
```

and `compare-table.tsx` renders them as a tick, an en-dash, or the raw string —
with one special case, `cell.text === 'Add-on'`, which gets the `pp-addon` class.
So "add-on" is a **magic string**, not a state. Four consequences:

1. **One glyph, two meanings.** A dash means both *"a higher plan has this"* and
   *"nobody has this"*. `plan-parity.ts` marks the second with `gap: true` and
   then renders it identically. A visitor cannot tell an upgrade path from a
   capability we lack — and the upgrade path is the only reason the row is there.
2. **Hidden is achieved by deletion.** The only way to hide a row is to remove it
   from the source file, which hides it from every plan at once. There is no
   per-plan hidden.
3. **Quantities are already a fourth thing and are already strings.** `field:
   'min_seats'` produces `text('3')`; storage produces `text('10 GB')`; seats
   produce `text('Unlimited')` or `text('up to 500')`. They are handled, but as
   prose in the same slot as "Add-on", so every consumer parses strings.
4. **There is an `always: true` escape hatch and it is being used to make an
   unbacked claim.** `src/lib/plan-parity.ts` line 209 region:
   `{ label: 'Single sign-on (SAML)', always: true }` in the contact-centre
   section. `always` renders a tick on **every** column with no record behind it.
   The live comparison table therefore states that SAML single sign-on is
   included in Contact centre Essentials at $65, on the authority of a hard-coded
   boolean. Whatever the SSO audit concludes, **`always: true` should not exist**:
   it is a mechanism for putting a tick on a page that no record can contradict.

### 6.2 The four states, and how each renders

| State | Meaning to a stranger | Cell | Accessible text | Colour |
|---|---|---|---|---|
| `INCLUDED` | comes with this plan | ✓ | "Included" | foreground |
| `ADD_ON` | not in this plan, buyable now | the price, e.g. "$6 / seat" | "Available as an add-on, $6 per seat per month" | muted, with the existing `pp-addon` treatment |
| `LOCKED` | this plan does not have it, a named plan does | blank cell | "Not in Standard — included in Pro" | blank |
| `HIDDEN` | not offered to this audience | *row absent for this column set* | nothing | — |

Three rules that make the difference between this and what we have:

- **`ADD_ON` shows the price.** Dialpad's cell says "Optional Add-on" and makes
  you hunt. Ours already knows the price — `CATALOGUE_ADD_ONS` carries `price`
  and `per` — so print it. It is the cheapest upsell on the page and it costs one
  string.
- **`LOCKED` is blank, exactly as Dialpad's is, and is never a dash.** A dash
  reads as a refusal. A blank reads as an absence, and the row label plus the
  tick to its right does the persuading. Keep the screen-reader sentence, because
  a blank cell announces nothing.
- **A capability we do not have is not a state.** Today `gap: true` rows render
  as a dash in every column. Under this vocabulary they simply are not rows. If
  we want to show a competitor's feature we lack, that is a comparison page
  against a competitor, not our own plan table. **Delete `gap` and delete
  `always`.**

### 6.3 Quantities are a column, not a state

This is the part most likely to be got wrong, so it is worth being blunt: a
quantity is **not** a fifth state. It is an attribute of a cell that is already
`INCLUDED`.

```
state ∈ {INCLUDED, ADD_ON, LOCKED, HIDDEN}   -- can you have it
limit ∈ integer | null                        -- how much of it
unit  ∈ string | null                         -- what it is measured in
```

with the house convention already in use elsewhere: **`0` means unlimited**,
matching `plans.licenses`, and `null` means the feature is not a quantity
feature. The cell renders as `✓` when `limit` is null, `✓ 500` when it is not,
and `Unlimited` when it is zero. The state and the number never share a slot, so
"Add-on" and "150" are never the same field, and nothing downstream parses
strings to find out which it got.

Rows that need this immediately, all of them currently prose:

| Row | Source field | Today |
|---|---|---|
| Users | `licenses` | 50 / 500 — rendered, but never on the cards |
| Seat minimum | `min_seats` | 1 / 3 / 5 — rendered |
| Texts a month | `free_sms` | 100 / 500 — on the cards as prose |
| Picture messages | `free_outbound_mms` | 50 / 100 — prose |
| Recording storage | `free_storage` | 5 GB / 10 GB — prose, and Pro's is unsaid |
| AI replies | `ai_message_free_reply` | 1,000 — prose |
| AI voice minutes | `ai_call_free_minutes` | 100 — prose |
| Departments | **no field exists** | "Up to 3" / "Up to 25" — prose with nothing behind it |
| Sites | **no field exists** | "Multiple" / "Unlimited" — prose with nothing behind it |

The last two are the point. Two caps are advertised, neither is expressible, and
both are the stated difference between two rungs.

### 6.4 One flag, one row

Named here because it is a vocabulary problem, not a content problem. These pairs
currently read off one flag and print as two rows:

| Rows | Shared flag |
|---|---|
| "Automatic call distribution" + "Skills-based routing" | `phone_system_action.QUEUE` |
| "Listen in" + "Whisper" + "Barge" + "Take over" | four distinct flags — **correct**, keep |
| "Unlimited calling" + "HD voice" + "Visual voicemail" + "Call forwarding" + "Number forwarding" | `advance_call_management` module, no access key |
| "Real-time sentiment" + "Workflow automation" | `ai` module, no access key |

Five rows off one module switch is five claims from one fact. Either add the
access keys or merge the rows. Adding the keys is better — it is the same work as
the feature catalogue in `plans-and-addons-structure.md` §3.3 and it is what lets
the table stop lying by construction.

---

## 7. Where our pricing is wrong relative to what we deliver

**I am not authorised to set prices and I have not set any.** What follows is an
observation, an arithmetic consequence, and a recommendation with its reasoning.

### 7.1 The one that needs answering today, before anything else

The live `Business phone Standard` record carries this MONTHLY cost row:

```json
{ "type": "MONTHLY", "original_price": 20, "discount": 95,
  "discount_price": 1, "discount_enabled": true }
```

`updated_at` on that record is **2026-09-19T07:50:26Z** — the day this was
written. Its YEARLY row is the ordinary 15%.

The two halves of our own product disagree about what that means:

- **The public pricing card prints $20.** `priceView()` in
  `src/lib/pricing-cards.ts` reads `discount_enabled` **only on the YEARLY row**
  (line 169); the monthly branch returns `original_price` unchanged (lines
  164, 199).
- **Sign-up, the get-started flow and the biller all charge $1.**
  `seatPricePerMonth()` in `src/lib/get-started-flow.ts:137` applies the discount
  on **every** cycle. `src/pages/signup/plan-summary.tsx:26` does the same. And
  server-side, `CommonHelper.getPlanCost()` at
  `/home/ucaas/UCAAS/mcm-repos/default-api/src/helpers/CommonHelper.ts:3050` is
  the single function that turns a cost row into a charge, and it honours the
  discount unconditionally:

  ```ts
  plan_cost_obj = plan_cost_obj?.discount_enabled === true
      ? plan_cost_obj?.discount_price
      : plan_cost_obj?.original_price;
  ```

  `CompanyController.ts:1432` repeats the same expression when it builds the
  payment intent.

So the page advertises $20 a seat and the checkout takes $1 a seat, a 95%
difference on the entry plan, today.

**What I am not saying.** I do not know whether this is a deliberate promotion, a
test left switched on, or a typo. The record changed this morning and other
agents hold live branches on the plans module. I have changed nothing.

**What needs to happen, in order:**

1. **Someone establishes intent.** One question to the owner: is $1 a month
   meant? Nothing else can be decided before that answer.
2. **If it is meant, the page must say so.** A promotional price that only the
   checkout knows about is not a promotion, it is a discrepancy that reads as a
   pricing error to anyone who compares the two screens.
3. **If it is not meant, the record is corrected** — and someone checks whether
   any account signed up on it since 07:50 this morning.
4. **Either way, `priceView` and `seatPricePerMonth` should not disagree.** Two
   functions in one repository answering "what does a seat cost" differently is
   the defect underneath the incident. One of them should call the other.

### 7.2 The annual discount is the wrong shape

Set section 7.1 aside and take the list prices as $20 and $32.

| | Ours monthly | Dialpad monthly | Ours annual ÷12 | Dialpad annual | Our annual discount | Theirs |
|---|---|---|---|---|---|---|
| Standard | **$20** | $27 | $17.00 | **$15** | 15% | **44%** |
| Pro | **$32** | $35 | $27.17 | **$25** | 15% | **29%** |

**We win every monthly comparison and lose every annual one.** Standard is 26%
cheaper than Dialpad month to month and 13% dearer year to year. Pro is 9%
cheaper monthly and 9% dearer annually. The cause is not our price — it is that
`ANNUAL_DISCOUNT = 0.15` is a flat house rule applied identically to every rung,
while Dialpad prices each annual rung to a target.

This matters more than the size of the gap, because **the annual figure is the
one that gets compared.** Every pricing page in this category defaults to the
annual toggle, every comparison article quotes the annual number, and ours is the
higher one on both rungs of the product a stranger meets first.

**Recommendation — for the owner to accept, amend or reject.** Stop deriving
annual from monthly by a flat percentage; set an annual price per rung, which the
records already support (`YEARLY.discount_price` is its own field). To land level
with Dialpad:

| Rung | Year today | Year to match | Implied discount | Monthly unchanged |
|---|---|---|---|---|
| Standard | $204 ($17.00/mo) | **$180** ($15.00/mo) | 25% | $20 |
| Pro | $326 ($27.17/mo) | **$300** ($25.00/mo) | 22% | $32 |

That gives up $24 and $26 a seat a year and buys the headline figure. Whether it
is worth it depends on the annual/monthly mix, which I do not have.

**What I would need to know before recommending a number rather than a shape:**

1. The **annual/monthly split of existing subscriptions.** A 25% annual discount
   is cheap if 10% of customers take it and expensive if 80% do. This is the one
   fact that decides the whole question and I could not read it.
2. **Gross margin per seat**, particularly the carrier cost of "unlimited"
   US/Canada calling. Unlimited is `999999999` on the record; what it costs is
   not in the record.
3. **Whether the 14-day trial converts.** Ours requires a card
   (`trial_requires_card: 'Y'`); if conversion is strong, price is not the
   constraint and this whole section is an optimisation of the wrong variable.
4. **Whether anyone has ever bought the quarterly or six-month cycles.** Every
   plan carries both, priced at a flat multiple with no discount — 4 rows per
   plan, 2 of which may be dead weight that still has to be kept correct.

### 7.3 The contact centre is underpriced, and nobody has noticed

The brief asked about business phone. The contact centre is the more interesting
number and it runs the other way.

| | Ours monthly | Dialpad | Ours annual ÷12 | Dialpad annual | We are cheaper by |
|---|---|---|---|---|---|
| Essentials | $65 | $95 | $55.25 | $80 | **31% annual** |
| Advanced | $95 | $135 | $80.75 | $115 | **30% annual** |
| Premium | $125 | $170 | $106.25 | $150 | **29% annual** |

Roughly 30% under the reference product on every rung — **while including two
things they charge extra for**:

- **Workforce management.** Included in our Premium. Dialpad sells theirs as an
  add-on on all three tiers, including their $150 Premium. (§5.2)
- **An AI chat agent.** Included in our Advanced seat with 1,000 replies.
  Dialpad's Digital Virtual Agent starts at $200 a month for 500 sessions.

**Be careful with the second comparison and say so on the page.** Their unit is a
*session*; ours is a *reply*. A session is many replies. At our own rate card
(`ai_message_rate: 0.020`) the 1,000 replies we bundle are worth **$20 a seat a
month** — which is the defensible claim, and it is defensible because it is our
own price for the same thing. "We include what they charge $200 for" is not
defensible without knowing their session-to-reply ratio, and on a pricing page an
indefensible comparison is a refund waiting to happen.

**Recommendation.** Do not raise the contact-centre prices as a first move. Raise
the *advertised value* first — put workforce management and the included AI chat
agent on the card in their own words rather than as two-thirds of a six-word
bullet — and see whether the line sells at 30% under with the advantages stated.
Price is the last lever, not the first, and the current bullets are not selling
what we already give away.

---

## 8. What to do about the features we have and never sell

**Ranked by revenue earned per unit of work**, highest first — which is not the
same as ranked by how little work each takes. 8.4 is the least work of all (it is
deleting a word) and sits fourth because it brings in no new money on its own.
1, 2 and 7 are ranked above it because each one puts something *purchasable* in
front of a customer for roughly the same effort.

Each entry says what the blocker actually is, because in every case the blocker
turns out to be far smaller than the feature.

### 8.1 Fax — a per-number add-on that is one missing number from being on sale

**Evidence.** `POST /api/fax/list` → **401**. `POST /api/fax/send` → **401**.
Routes exist for country list, available numbers, reserve, buy, assign and
to-number list. Four frontend modules are written: `src/lib/fax-billing.ts`,
`fax-pricing.ts`, `fax-offer.ts`, `fax-provisioning-watch.ts`. Every one of the
seven live plans carries a `fax_rate_card_uuid`, a `fax_countries` array and a
`free_outbound_fax` allowance. And the catalogue entry says it in plain words:

> `price: null, available: false` — *"Approved as a per-number add-on on every
> plan. Not on sale until its price is set. The arithmetic that will consume it
> is already written and tested in lib/fax-billing.ts."*

**The blocker is a price.** Not a build, not a migration — a number in one field.
`messages.FAX` is `false` on all seven plans and would need switching on, and the
comparison table already renders fax as "Add-on" on every business-phone plan, so
the page is *already advertising* something that cannot be bought.

**Rank 1** because the work is: decide a price, set two fields.

### 8.2 Call transcription — running in production, granted to nobody

**Evidence, and this is the one I checked hardest.**

- `advance_call_management.TRANSCRIPTION` is `false` on **all seven** plans.
  `video.TRANSCRIPTION` likewise.
- Transcripts are nonetheless being produced. On the live switch (181),
  `/opt/call-json-cdr/transcript` holds **368 files**, **184 with `.linked`
  markers**, the two newest written **2026-09-19 11:13 and 11:14** — within the
  hour this was written. (Control: `/opt/call-recordings` in the same listing,
  3 entries, so the shell was reading the real filesystem.)
- The mechanism is documented in
  `/home/ucaas/UCAAS/mcm-repos/default-api/src/services/ai/AiCallRecapService.ts`:
  *"esl-manager writes `<call-uuid>_transcript.json` when a call hangs up, and
  `call_history.transcript_file` points at it."*
- And it carries its own warning, verbatim from the same file: the upload
  callback *"POSTs a callback to upload-update-asr to push it to object storage
  and set call_history.transcript_file — and that endpoint returns 404, because
  it does not exist on the service the callback points at… recent transcripts
  exist ONLY on the switch's local disk."* The 184 `.linked` markers suggest
  linking is working now; the comment may predate a fix. **This needs one check
  by someone who can read `call_history` before transcription is sold.**
- Transcription is already priced: the `ai-copilot` add-on, **$10 per seat per
  month**, "Transcripts, summaries and sentiment on your own calls",
  `available: true`.

**So the position is:** the feature runs, the price exists, the add-on is marked
available, the flag is off everywhere, and the public comparison table already
prints "Add-on" in the transcription row of every contact-centre plan.

**Rank 2**, with a condition: the durability question above must be answered
first. Selling a transcript that lives only on a switch's local disk is selling
something a disk failure deletes.

### 8.3 The sales dialer — a whole product line, hidden, with a hard blocker

**Evidence.** A dedicated `campaign-api` service. `POST /api/campaign/list`,
`/live/snapshot`, `/dnc/list`, `/call-script/list` all → **401**. `GET
/api/campaign/calling-rules` → **401**. Lead, group, disposition, analytics and
summary routes all declared.

**The blocker is not the price, it is the entitlement.** `campaign.IS_SHOW` is
`false` and `POWER_DIALER`, `PROGRESSIVE_DIALER` and `PREDICTIVE_DIALER` are all
`false` on **every one of the seven live plans**. There is no plan in the system
that grants the dialer to anybody. The SELL records exist but are hidden and
quoted.

**Rank 3** — the largest prize and the most work: three flags per plan, three
records unhidden, a SELL row-set for the comparison table (§5.4), and the pricing
decision about whether to publish a figure at all.

### 8.4 Two finished features labelled "coming soon"

Both are marked `building` on the page — the readiness flag that tells a customer
"not yet" — and both shipped.

**Voicemail transcription.** Fully working, running on api2 since **5 September
2026**, using Gemini, inside
`/home/ucaas/UCAAS/mcm-repos/default-api/src/controllers/VoicemailProcess/index.ts`.
It is gated by `voicemailToTextDecision()` on a per-company/per-user setting
(`settings.voicemail_pin.voicemail_to_text`), **not** by a plan field — so it is
not even a plan feature today, it is on for anyone who switches it on.
`product-plans.ts:224` still marks it `building(...)` and `plan-parity.ts` marks
it `gap: true`, i.e. *we do not have this*. Two internal records say we lack a
feature we shipped a fortnight ago.

**Voicemail drop on the dialer.** `campaign-amd.lua:187-221` — waits for the beep
via `mod_avmd`, or 1.5 seconds of post-greeting silence, streams the file, stamps
`mcm_amd_message=left`, and the outcome persists as `VOICEMAIL_LEFT`
(`DialerEngine.ts:762,787`). The UI to configure it exists at
`campaign/add-edit-campaign/settings/index.tsx:802-860`. Marked `building`.

**Rank 4**, and it is the single cheapest item here: the work is deleting the
word `building` twice and fixing one `gap: true`. Zero engineering, zero risk,
and it stops the product telling customers it is less finished than it is.

### 8.5 Supervision on Business phone Pro — already granted, never mentioned

**Evidence.** `monitoring_features.LISTEN/WHISPER/BARGE/INTERCEPT/HANGUP` are all
`true` on the Business phone Pro record. The Pro card does not mention any of
them.

**Rank 5** if the answer to §5.1's ladder question is "supervision belongs to
Pro": it is pure copy, zero engineering, on a rung we already sell. **Rank
nowhere** if the answer is "it belongs to the contact centre", in which case this
is a flag to switch off, not a feature to sell. Cheapest possible revenue or
cheapest possible leak, and one decision separates them.

### 8.6 The add-on catalogue — twelve products a stranger cannot see

**Evidence.** `CATALOGUE_ADD_ONS` in `src/lib/product-plans.ts` holds twelve
add-ons, **ten of them `available: true`** — toll-free number $12, extra local
number $3, extra storage $0.50/GB, AI copilot $10/seat, screen capture $6/seat,
spam monitoring $15/number, messaging compliance $10/brand, conference room
device $8, large meeting $25/host, extra international minutes $20/seat. The two
unavailable ones are fax and porting.

They are rendered on exactly two screens, both **inside** the product:
`src/pages/admin-settings/billing/plans-pricing/index.tsx` and
`.../billing/plan/plan-comparison.tsx`. The public pricing page
(`src/pages/pricing/index.tsx`) is header → cards → comparison table. **No
add-ons section exists on it.**

Dialpad puts 42 add-on cells in their public table. We have ten purchasable
add-ons and show a prospect none of them.

**Rank 6** — it is a page section, not a feature, and §6.2's priced `ADD_ON` cell
does most of the work on its own. One caution: the `international` add-on's copy
repeats the European-minutes claim that §9 removes, so it needs rewriting before
it is shown to anybody.

### 8.7 Toll-free numbers — in stock, working, and switched off on every plan

**Evidence.** `GET https://api2.mycountrymobile.com/api/did/inventory/options`
returns **200 with real stock today: 11 US local numbers across CA, FL, IN and
TX, and 10 toll-free.** The inventory machinery is complete — table
`did_inventory`, routes `/api/did/inventory/{options,available,hold,release,claim}`
— and the add-on exists at **$12 a number a month with `available: true`**.

And yet **every one of the seven plans carries `tollfree_did_count: 0`,
`tollfree_rates: '0.0000'` and `did_number_type: ["Local"]`.** The comparison
table's "Toll-free number support" row therefore reads "Add-on" on every plan —
which is at least honest — while the cards never mention toll-free at all.

**Rank 7.** The stock is bought, the routes answer, the price is set. This is
inventory sitting on a shelf in a shop with no sign on it.

### 8.8 The contact centre's unadvertised half

Not one feature but a list, and it belongs here because the contact-centre line
is already priced ~30% under the reference product (§7.3) — so every one of these
is value we are giving away *and* not getting credit for. All verified:

| Feature | Evidence | Why it sells |
|---|---|---|
| Skills-based routing with 1–5 star ratings and three-stage widening | `queue_agent_service.py` — `queue_routing()`, `skill_stars_of()`, `skill_stages()` | This is a genuine ACD differentiator and our own report catalogue still says we do not have it |
| In-queue callback with position retention | `queue_agent_service.py:222-243`, its own scheduler thread, configurable offer threshold and DTMF key | The single most requested contact-centre feature in this market |
| Call **takeover** as distinct from barge | `intercept -bleg`, star code `*89` | Rarer than monitor/whisper/barge; most competitors stop at barge |
| Blended agents across queue and campaign | the `RESERVATIONS` handshake between the dialer and the ACD | Sells the contact centre and the dialer to the same floor |
| Blocking by prefix, and blocking anonymous callers | `BlockedNumberModel` `kind` enum, enforced in the dialplan at `number.go:107` | Enforced at the switch, not a list somebody has to read |
| Legal hold on retention policies, with a `retention_sweep_log` audit trail | `RetentionSweepService.js` | The one genuinely compliance-grade thing in that subsystem — and it works even though the sweep is dry-run |
| A regulator-ready compliance report for the dialer | `ComplianceRepository.ts`, `/api/campaign/compliance/report` → 401 | Abandon rate against the cap, per campaign and per number, per day |
| Local-presence caller ID | `DialerEngine.ts:663-680` | Measurably raises answer rates; usually a paid add-on elsewhere |

**Rank 8** — pure copy, no engineering, but it needs the feature catalogue from
§6.4 first if any of it is to appear in the comparison table rather than only on
the cards.

---

## 9. What to remove from the page, and what replaces it

Every removal below says what is wrong, how I know, and **what the line should
say instead** — because a deleted row leaves a hole and somebody will fill it
badly.

**The whole list at a glance**, worst first. "Worst" means: how easily a customer
can prove it themselves, multiplied by how much they were relying on it.

| # | Claim | Where | Severity |
|---|---|---|---|
| 9.1 | "AI live coach" | CC Advanced card | Built but switched off; agent sees a lookalike |
| 9.2 | "2,000 landline minutes across 20 European countries" | BP Standard card + an add-on | Contradicted by the record's own `call_countries` |
| 9.3 | "Google Contacts and Sheets" | BP Standard card | Sheets has zero code; Contacts is a browser-side one-shot |
| 9.4 | "Call transcription" | Pro, CC Essentials, comparison table | Produced but granted to nobody; fragile storage |
| 9.5 | "Screen capture" as included | CC Advanced, dialer Premium | Also sold as a $6 add-on; and no campaign can enable it |
| 9.6 | "Post-call surveys" | CC Advanced card | **Not built.** We contact nobody's customers |
| 9.7 | Eight more, in one table | various | Including picture messages and the predictive floor |

**Three of these a customer can disprove without our help**, and those are the
ones that turn into refunds rather than complaints: picture messages that never
leave our network (§9.7), an AI live coach that produces keyword cards (§9.1),
and post-call surveys their customers never receive (§9.6).

### 9.1 "AI live coach" — Contact centre Advanced

**Where.** The live `Contact centre Advanced` record's `pricing_bullets`: *"AI
live coach and AI sentiment"*. Rendered on the public card today.

**This is the row I got wrong first, and the correction is more useful than the
original finding, so it is written out in full.**

**What I concluded, and how.** I searched the frontend and five backends —
`default-api/src`, `fs-callcenter`, `unified3-ai-service`, `asr-manager`,
`call-manager-api` — for `live coach`, `livecoach`, `realtime coach` and
`coaching suggestion` across `.ts`, `.tsx`, `.js`, `.lua` and `.sql`. Two files
matched and both were the pricing machinery itself: `src/lib/plan-compare.ts:209`
(`monitoring_features: 'Live coaching'`, the *label* we give listen/whisper/barge)
and `src/lib/pricing-cards.ts:36` (the SUPPORT blurb). My positive control,
`whisper`, returned ten-plus real implementation files, so the method worked. I
concluded the feature existed only in the two files that sell it.

**That conclusion was wrong. The feature exists.** A deeper audit found it under
a different name and in a directory neither of my searches covered:

- `/root/captain-api-py/app/services/copilot/suggestion_service.py` — system
  prompt: *"You are a copilot for a human contact-centre agent who is **ON A CALL
  RIGHT NOW**… produce short cards that help them in the next few seconds"*, with
  a `sayNext` field of words to speak aloud, capped at three cards, kinds
  context / lookup / billing / risk / compliance.
- Alongside it `suggestion_publisher.py`, `transcript_ingest_service.py`,
  `recap_service.py`; the worker `app/workers/copilot_transcript_worker.py`; the
  router `app/routers/copilot_assist.py`; and models `CopilotCall`,
  `CopilotSuggestion`, `CopilotTurn` (migration `010_create_copilot_tables.py`).
- On our side: `src/pages/phone/console/copilot-client.ts`, `copilot-adapter.ts`,
  `panel-column.tsx`.

**Two lessons, and the second is the one that matters for this whole document.**

1. **Search the product's word, not the market's word.** We call it *copilot*;
   the pricing page calls it *AI live coach*. A feature named differently in
   engineering and in sales is invisible to exactly the audit that is meant to
   connect them — which is the same one-name-per-feature rule §9.7 asks for,
   arriving from the other direction.
2. **Two source trees are not all the source trees.** This lives in `/root/`,
   outside both `/home/ucaas/UCAAS/mcm-repos/` and `/var/www/prod/`. So does the
   ACD (`/opt/queue-agent-service/`). Any audit scoped to the two documented
   trees — including most of mine — **will under-report what exists**. Treat
   every NOT BUILT verdict in this document as "not found in the places I
   looked".

**The recommendation does not change, and the evidence for it is now much
stronger.** It still must not be advertised, for four independent reasons:

1. **The master switch defaults off.** `copilot-client.ts:57` gates on
   `VITE_COPILOT_BACKEND_ENABLED === 'true'`, and its own header says *"OFF
   (current) — the console runs entirely on its own derived output. The socket
   listener is not attached and no copilot request is made."*
2. **That flag is absent from every deployed SPA bundle** — `/var/www/web-portal`,
   `/var/www/admin-unified`, `/var/www/html`.
3. **The worker is not running.** No copilot process in pm2 or systemd.
4. **The endpoints are not routed.** `/api/ai/copilot/context`, `/recap` and
   `/feedback` all return **404**, against 401 for real routes — and
   `copilotContext` / `copilotFeedback` do not exist in `src/services/api/` at
   all.

So what an agent sees today is the local keyword-derived fallback —
`buildCards()` and `buildSayNext()` in `copilot-adapter.ts` — not AI. **We are
selling a switched-off feature and shipping a lookalike in its place.** That is
worse than selling a feature that was never built, because a customer who
complains can be shown something that looks like the thing and is not.

Our own internal record already knows: `src/lib/plan-parity.ts:183` carries
`{ label: 'AI live assist for agents', gap: true }`.

**Replace with** the thing that is there and is genuinely good: **"Listen,
whisper, barge and take over a live call"** — `eavesdrop` with
`eavesdrop_whisper_aleg/bleg` for the first three and `intercept -bleg` for
takeover, in `esl-manager/src/controllers/MonitorController.ts`, with star codes
`*86`, `*88`, `*89` and the dialplan in
`fs-xml-api/.../dialplan/supervision.go`. Five entitlement flags, half a dozen
screens, and it is what a contact-centre buyer is shopping for.

**And fix the near-miss.** Our table calls `monitoring_features` "Live coaching",
which a visitor who has just read "AI live coach" on the card will take for the
AI feature. Rename the group **"Supervising a live call"**.

**Then put copilot on the roadmap properly.** There is substantial real code on
both sides of it. It is four things away from being a feature: a flag in the
build, a worker, a route, and two client functions. That is a much better
position than the page implies, and it is worth someone's week.

### 9.2 "2,000 landline minutes a month across 20 European countries" — Standard

**Where.** The live `Business phone Standard` record's second pricing bullet,
and again in the `international` add-on's summary in `src/lib/product-plans.ts`
("2,000 more landline minutes across the same 20 countries your plan covers").

**How I know.** The record's own `call_countries` is a two-element array: Canada
and the United States. So are `sms_countries` and `did_countries`. On all seven
plans. There is no European country anywhere in the payload, and no field that
could hold a European minute allowance.

**Replace with** the true and still-attractive version: **"Unlimited calling
across the United States and Canada."** That is `free_calls: 999999999` against
`call_countries` = CA + US, and it is a real claim.

**Then delete the `international` add-on**, or re-price it against countries we
actually serve. An add-on selling more of something that does not exist is worse
than the bullet, because somebody can buy it.

### 9.3 "Google Contacts and Sheets" — Standard

**Where.** A `live()` feature line on Business phone Standard in
`src/lib/product-plans.ts`.

**How I know.** `integration.ZAPIER` is an object —
`{mms, sms, google_sheet, google_contact}` — and **`google_sheet` and
`google_contact` are `false` on all seven plans**. Additionally
`integration.IS_SHOW` is `false` on Standard, so that plan has no integrations
module at all.

This one is doubly wrong: the feature is granted to nobody, *and* it is
advertised on the one plan whose integrations are switched off entirely.

**Replace with** nothing on Standard. Move integrations wholesale to Pro, where
`integration.IS_SHOW` is `true`, and say **"HubSpot, Zoho and Zapier"** —
three keys, three flags, all `true` on that record.

### 9.4 "Call transcription", on every plan that mentions it

**Where.** A `building` line on Business phone Pro ("Live call transcription") and
on Contact centre Essentials ("Call transcription"); a `live` claim of
"Voicemail transcription" as `building` on Standard; and an **"Add-on"** cell in
the transcription row of every contact-centre column of the live comparison
table.

**How I know.** `advance_call_management.TRANSCRIPTION` and
`video.TRANSCRIPTION` are `false` on all seven plans (§3.2), so no plan grants
it; and the pipeline that produces it writes to a switch's local disk with a
documented broken upload callback (§8.2).

**Replace with**, and this is the one place I would keep a claim rather than
remove it: **transcription becomes an `ADD_ON` cell showing "$10 / seat"**, which
is the `ai-copilot` price that already exists and is already marked available.
That is honest, it is buyable, and it converts a broken promise into revenue —
**provided** the durability question in §8.2 is answered first. If it is not
answered, remove the row entirely until it is.

### 9.5 "Screen capture" as an included feature — Contact centre Advanced, dialer Premium

**Where.** A `live()` feature line on both, and simultaneously a **$6 per seat
per month add-on** in `CATALOGUE_ADD_ONS` in the same file.

**How I know.** Both are in `src/lib/product-plans.ts`. The capability itself is
real — `POST /api/tenant/screen-recording/list` → 401, table `screen_recordings`
storing genuine `video/webm` beside the audio.

**But on the dialer it is worse than a contradiction — it is impossible.**
`captureSourceFor` (`src/lib/screen-capture.ts:34-42`) fires only on a **call
queue's** `settings.screen_capture` or a coaching team; `source` is a two-value
enum, `queue｜coaching`. A grep for `screen_capture` across the whole of
`campaign-api` returns **nothing**, the campaign builder never exposes it, and
preview calls carry no queue metadata at all. **No campaign can switch it on.**

**Replace with** two different things on two different ladders:

- **Contact centre** — the progression the four-state vocabulary exists to
  express: `ADD_ON` on Essentials at $6 a seat, `INCLUDED` on Advanced and above.
  One capability, two states, no contradiction.
- **Dialer Premium** — remove the line entirely. It is not a pricing problem,
  it is a missing feature, and until `campaign-api` knows what
  `settings.screen_capture` is, there is nothing to sell.

### 9.6 "Post-call surveys" — Contact centre Advanced

**Where.** A `live()` feature line on Contact centre Advanced.

**How I know.** A search across the backends for `survey`, `nps` and `post_call`
returned **zero implementation hits**, against a positive control of `voicemail`
at 124 files. The only satisfaction figure anywhere is AI-*estimated*, and the
code volunteers this itself —
`default-api/src/helpers/liveKitSentimentHelper.ts:234`: *"CSAT is AI-estimated
from the conversation, **not a real user survey score**."* The internal report
catalogue agrees: *"Post-interaction surveys are not configured."*

This one deserves singling out because of who it misleads. A contact-centre buyer
reading "post-call surveys" believes we will **contact their customers**. We do
not contact their customers at all. They may go on to report a CSAT number to
their own board.

**Replace with** the honest and still-useful version: **"A satisfaction estimate
on AI-handled conversations, scored from the conversation itself."** And if real
surveys are wanted, that is a build, not a copy change.

### 9.7 Eight more, in one table

Each of these is covered with its evidence in §5; they are collected here so the
page edit is one list.

| Claim | Where | Why it goes | What to say instead |
|---|---|---|---|
| **"50 / 100 picture messages a month"** | BP Standard, BP Pro | Media is attached only on an unwired Telnyx path; the live DIDWW payload is `MessageType: 1`, **text only**. The picture reaches the sender's own inbox and no further — which is why it has survived testing. Inbound MMS media is not built. **We sell, count and decrement an allowance for something that does not arrive** | Nothing. Remove the allowance until the carrier path carries media |
| **"API and webhooks"** | BP Pro record's own bullets | No `api_keys` table, no API-key middleware, no issuance or scoping. The "API Key" shown is `user.uuid`; the "Client Secret" is **hard-coded in the JavaScript bundle and identical for every tenant**. Webhooks are two fixed events with a URL field | Nothing on the page. Send the Client Secret half to whoever owns security, today |
| **"A floor predictive will not run below"** | Dialer Premium | No such floor exists; `pacing.ts:196` gates only on `idleAgents <= 0`. Predictive will dial up to 15 lines with one agent | Nothing — and consider building the floor before selling the rung |
| **"Power dialer"** | Dialer UI + a plan access key | Not a dialling mode. The enum is `PREDICTIVE｜PROGRESSIVE｜PREVIEW｜INBOUND`; the UI maps "power" to Progressive and nothing checks the key | Remove the word, the tab and the `POWER_DIALER` key |
| **"Dial by name"** | BP Standard | The phrase occurs in exactly one place in the entire codebase — the marketing line. No `mod_directory`, no directory dialplan action, no route, table or screen | "Extensions", which is real |
| **"Custom data retention"** | BP Enterprise, CC Premium | The sweep runs nightly in **dry-run** and has never deleted a file. Its own live log: *"71 companies, 0 file(s) past their limit, 0 removed"* | Nothing. This is the one that invites a compliance claim |
| **WhatsApp / Facebook Messenger / Instagram** | comparison table, CC Premium column | Only voice routes into a queue. Inbound Meta is 50 lines that `console.log`. Rendered as included today because five access flags are `true` on all seven plans | Turn the five flags off. Say "Web chat" |
| **EspoCRM and Odoo** | Pro card + two live integration tiles | Neither route exists. The tiles are `comingSoon: false`, so a customer can submit credentials to a 404 | Remove both names; disable both tiles |

**And three things to remove that are not claims at all:**

- **`{ label: 'Single sign-on (SAML)', always: true }`** in
  `src/lib/plan-parity.ts`. It ticks SAML on every contact-centre column from a
  hard-coded boolean (§6.1). SAML *is* real (§5.1) — which makes this worse, not
  better, because the tick is accidentally right and would stay right-looking if
  it ever became wrong. Remove the row **and the `always` mechanism**.
- **`gap: true` rows.** They render as a dash in every column, identical to
  "a higher plan has this" (§6.2). Under the proposed vocabulary they are simply
  not rows.
- **The AI tab's business-phone comparison rows.** Not a false claim exactly, but
  a table comparing two AI agents on hold queues, fax and maximum meeting length
  is worse than no table (§5.4). The SELL line will inherit the same rows the day
  it is published.

### 9.8 One rule for whatever replaces them

`docs/plans-and-addons-structure.md` quotes The Good on this and it is the rule I
would hold the rewrite to: *"the messaging should match what they'll see on
upgrade pages."* **One feature, one name, everywhere** — the super-admin
catalogue, the public card, the comparison row, the in-app lock, and the
directory the code lives in.

This is not a tidiness rule. Three of the failures in this document are the same
naming failure wearing different clothes:

- **"Live coaching"** labels listen/whisper/barge in the comparison table, while
  **"AI live coach"** on the card means something else entirely — and the thing
  it means is called **`copilot`** in the source. Three names, two features, one
  page. It took a third audit to find the feature because nobody searching the
  sales word would ever have found the engineering word (§9.1).
- **"Telegram"** means a staffed messenger inbox on one card and an AI channel on
  another. It is true in neither place, for two different reasons (§5.4).
- **"Hold queues"** on Business phone and **"automatic call distribution"** on
  the contact centre are the *same entitlement flag* (§5.1), so a Pro customer
  reasonably concludes they already own a contact centre.

Pick the name once, put it in `feature_catalogue.name` as
`plans-and-addons-structure.md` §3.3 proposes, and let every surface read it from
there — including, where it can be arranged, the directory the code lives in.

---

## 10. Two smaller things the owner should decide

**`build` lines on a public pricing page.** `product-plans.ts` carries a
deliberate two-state readiness flag — `live` or `build` — and seven of the 100
feature lines are marked `build`. The file's own reasoning is sound: *"A tier may
advertise a feature that developers are still landing, but it has to say so on
the line."* I would go further: a **public** pricing page has one audience,
strangers deciding whether to trust us, and "coming soon" on a paid tier is a
promise with no date. Keep the flag — it is the honest part of that file — but
render `build` lines on the **in-app** plan screen only, where the reader is
already a customer, and keep them off `/pricing`. That removes four lines from
Pro and one each from Standard, Essentials and the dialer.

**Three "most popular" badges.** `is_popular: 1` on Business phone Pro, Contact
centre Advanced and AI chat agent. That is correct per-product and reads oddly if
the tabs are ever shown together. Worth a decision, not a change.

---

## 11. What I could not verify

Listed plainly, because an unsubstantiated row on a pricing page is a refund
waiting to happen, and an unsubstantiated row in *this document* is worse — it
would get copied onto the page with my name behind it.

**The biggest one first: my own search method under-reports.** §9.1 is the
worked example — I proved with a control that "AI live coach" did not exist, and
it did, in `/root/captain-api-py/`. So does the ACD, in
`/opt/queue-agent-service/`. `docs/PLATFORM-MAP.md` documents two source
locations; there are at least four. **Every NOT BUILT verdict in this document
should be read as "not found in the places I looked",** and before any of them is
used to justify building something, somebody should look in `/opt` and `/root` on
181 as well.

A second, related caveat: `/home/ucaas/UCAAS/mcm-repos/` is **behind
production** in at least two places I can name — answering-machine detection and
voicemail drop are absent from `mcm-repos/esl-manager` and present in the
deployed bundle — and **ahead of production** in others: a dozen
`/api/campaign/lead/*` routes exist in the source and 404 on api2 today. So a
finding from the repository is not automatically a finding about the live
platform, in either direction.

**Still genuinely unknown, feature by feature:**

- **Group or directed call pickup.** Only the supervisor `intercept` could be
  found; no general pickup star code. Left off the ladder.
- **Whether the two AI voice stacks behave the same.** Captain and the LiveKit
  path in `default-api` differ on guardrails and on whether a handoff carries the
  transcript. A plan sells one seat; a customer gets one of two products, and I
  do not know which decides it.
- **How much of the Captain console is wired.** Two of my own audits disagree —
  one found 3 of 62 frontend files touching the network and a literal "coming
  soon" panel; the other found the Captain API alive with 132 declared routes and
  dozens answering. The likeliest reading is a real backend behind a part-wired
  frontend, but I did not prove it, and the AI plans are sold on those screens.
- **Whether transcript linking is fixed.** 184 of 368 files carry `.linked`
  markers, which suggests the upload path now works; `AiCallRecapService.ts`
  still documents the callback returning 404. One is out of date and settling it
  needs a read of `call_history` (§8.2).
- **Whether `RetentionSweepService` is deployed.** My two audits disagree on
  that too — one found it absent from `dist/app.js` with the routes 404, the
  other found it at `/var/www/prod/default-api/dist/services/` and quoted its
  live dry-run log. **They agree on the only thing the page depends on**: nothing
  has ever been deleted by a retention policy.
- **The real seat economics of the "unlimited" claim.** Unlimited is
  `999999999` on the record; what those minutes cost us is not in any record I
  could read.

**Things I could not check because access was refused, and I did not work
around it.**

- **The four hidden plan records** — Business phone Enterprise, AI agent Scale,
  and the three SELL rungs. `/api/plan/list` returns only the seven visible
  plans; I tried `status`, `show_on_pricing` and `all` parameters and every one
  returned the same seven. Everything I say about the hidden plans comes from the
  brief I was given, not from the records.
- **The four legacy plans and their customers.** The brief says 79 customers sit
  on Ultimate, Basic, Starter and Professional. **I did not verify that number**,
  and nothing in this document should be read as confirming it. What I could read
  is their shape, from `src/lib/plan-catalogue.ts`: Basic $0 pay-as-you-go,
  Starter $18, Professional $30, Ultimate $42. Which raises a migration problem
  nobody has stated: **the new ladder has no $0 rung, so a Basic customer has
  nowhere to go.** Standard at $20 is not a migration for somebody paying
  nothing. Someone should count the Basic customers before the legacy plans are
  retired.
- **The annual/monthly subscription split**, gross margin per seat, and trial
  conversion — the three facts §7.2 needs before a price can be recommended
  rather than a shape.

**Things that are genuinely ambiguous and should not be resolved by guessing.**

- **Whether the $1 monthly price is intended** (§7.1). The record changed the
  morning this was written and other agents hold live branches on the plans
  module. This needs a person, not an inference.
- **Whether transcript linking is fixed** (§8.2). 184 of 368 files carry
  `.linked` markers, which suggests the upload path now works; the source comment
  says it returns 404. One of them is out of date and I cannot tell which without
  reading `call_history`.
- **Dialpad's session-to-reply ratio** (§7.3), without which "we include what
  they charge $200 for" cannot be said on a public page.
- **Whether the $1 price, the dev-Auth0 sign-in redirect, and the bundled Client
  Secret are known to anyone.** Three separate findings in this document are not
  pricing questions at all (§7.1, §5.1, §9.7). I have raised them here because
  that is where I found them; somebody should carry them to whoever owns
  authentication and billing rather than leaving them in a pricing document.

**Three things this document deliberately does not do.**

- It does not re-propose the **SELL rung naming** (settled on
  `feature/sell-plans`, commit `40159ad`) or the **quoted Enterprise comparison
  column** (`feature/enterprise-comparison`, `aa0fbd0`). Other agents hold those
  branches and both decisions are right.
- It does not re-derive **Dialpad's pricing or their four-state cell
  vocabulary**. Both were established before this document and are used as given.
- It does not **set a single price**. §7 recommends a shape and names the four
  facts that would be needed to recommend a number.

**Finally: nothing in this document is CONFIRMED.** Per
`docs/WORKING-AGREEMENT.md`, a builder never marks their own work confirmed.
This is at most CLAIMED, with the evidence attached so that somebody else can
knock it down.
