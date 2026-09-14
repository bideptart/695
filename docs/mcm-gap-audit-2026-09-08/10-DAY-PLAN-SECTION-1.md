# Section 1. Company, people, roles & locations — 10-day plan (14 Sep 2026)

The admin side: who exists, what they may do, where they sit, what the company owns.

Five divisions, all running at the same time. Done for every row = its test script on the Cloud PBX Test Scripts page passes on production.

## The ten days

- **Day 1** — Prove. Run every test script for your rows; record pass/fail; agree hand-offs with the divisions named in your list.
- **Days 2–6** — Build. Smallest item first; one patch per change with anchors, backup and a test; daily merge in the shared services (router, call manager, campaign-api).
- **Day 7** — Ship what is ready to production with the zero-call gate; re-run your test scripts on production.
- **Days 8–9** — Regression. Run the whole module's scripts, not only your rows; fix what broke; update the audit row and its badge in the same change.
- **Day 10** — Hand over. Every row you own is WORKING with a passed script, or is on the after-day-10 list with a one-line reason.

## Division 1.1 — People & roles
Goal: Every person, role and permission behaves as the screen says and as the market expects.

Audit rows:
- 9.3 Admin types & scope [PRESENT] — Run test 9.3. Regional admin over N sites; supervisor as promoted agent; IdP-admin inheritance rules (ref 9.3).
- 9.4 Role-based access control [PARTIAL] — P4 FIXED (verified on production 14 Sep): helpers/roleGuard.js is in the running build and UserController.updateUser calls decidePersonEdit + decideRoleChange (2 call sites) — an unresolvable caller… Permission per operation across the API; per-division grants (ref 9.4).
- 9.5 Per-user feature permissions [PRESENT] — Run test 9.5. Filter users by permission; proxy login (ref 9.5).
- 9.6 Templates & global group settings [PRESENT] — Run test 9.6. Picking a role applies its template; per-site / per-person policy scopes with inwards precedence (ref 9.6; roles-templates doc).

Also build / prove:
- Per-operation permission checks on the routers beyond the four guarded ones (from 9.4)
- Role → template link: picking a role applies its template (from 9.6)
- Template lock on the phone-settings screen (the last leaking screen)

After day 10:
- 9.8: SCIM: design only, build after day 10

Hand-offs:
- Hands the settings/phone screen change to 2.2 (user calling) if they touch it the same day

## Division 1.2 — Sites & company hours
Goal: Locations are real objects: their own hours, their own clock, one table to run them from.

Audit rows:
- 9.1 Company / site hierarchy (multi-site) [PRESENT] — Run test 9.1. Per-site billing, office maximums, transfer a person between sites (Pro+ in ref) — 'Move someone to another site: gap' (people sheet).
- 9.2 Centralized site management [PRESENT] — Run test 9.2. Per-location opening hours (today 'Right now' applies the COMPANY hours and holidays on the location's clock, and the card says so); inline toggles per site (r…
- 2.4 Business hours routing [WORKING] — Split hours (several open periods per day, e.g. a lunch break) LIVE on the production router since 10 Sep (patch_split_hours; `periods` list per weekday, single start/end days unchanged; verified on production 14 Sep). EDITOR BUILT 14 Sep: the shared business…
- 2.5 Holiday hours routing [WORKING] — REDUCED-HOURS HOLIDAYS BUILT 14 Sep: Company › Holidays gets 'Open with reduced hours' + Opens/Closes on a holiday (stored as open_from/open_until on the entry; Holiday apply carries them onto lines; the line save keeps them); the locations table's 'Right now…

Also build / prove:
- Hours editor that accepts several open periods per day (the router already honours them)
- Per-location opening hours stored on the site and read by the router
- Holiday list reusable across lines; reduced-hours holidays

Hand-offs:
- Router change for per-location hours goes through 2.1 (inbound routing) as one patch

## Division 1.3 — Numbers & ownership
Goal: A number knows what it belongs to; the pool, labels and main number all hold.

Audit rows:
- 1.1 Company main number (Main Line) [PRESENT] — Run test 1.1. A main line as a routing object (operators, own hours/greeting, hold queue, fallback) — ref rows 1.1, 2.16 (2.16 on hold).
- 1.2 DID assignment (direct number per user) [WORKING] — SWAP + CAP BUILT 14 Sep: Numbers › In use row action 'Swap Number' (assigns the spare number first, then takes the old one off the person; old number goes to Unused, not released); server refuses the 31st number per person (assignDid counts first, nothing cha…
- 1.3 Additional / secondary numbers on a line [WORKING] — Per-line cap (30), labels that survive re-forwarding, list-by-owner.
- 1.11 Number assignment target (user / dept / queue / room / main line) [PARTIAL] — ROOM PHONES FIXED (router read 14 Sep): the inbound EXTENSION branch bridges a room extension to the room handset's desk legs (room_phone_by_extension at the bridge), and an internal call to a room w… OWNER COLUMNS BUILT 14 Sep: did_numbers.owner_type (person/group/queue/menu/ai/outside/voicemail/none) + owner_uuid, derived from the routing blob and the assi…
- 1.12 Reserved / unassigned number pool [PARTIAL] — 14 Sep: ROOT CAUSE of 'release does not release at the carrier' (N1 / ledger D-4): DidwwControllerOwn.releaseNumber() POSTs the old wholesale `release` path against the v3 base URL -> 404 -> throws;… Reassign from the pool, cooling-off period, forwarding for a departed person's number (ref 1.12; routing-parity A 'Reserved-number forwarding: missing').
- 1.14 Number labels [PRESENT] — Run test 1.14. 
- 1.6 Toll-free numbers [NOT DETERMINED] — Toll-free billing per minute, credit dependency, shared-line-only rule (ref 1.6).
- 1.7 International numbers [PARTIAL] — PRICE FIXED 14 Sep (lib/number-price.ts, 4/4 unit: unknown price is said, never $0). SOURCE ABSORBED 14 Sep (mcm-repos/default-api a2d5252): every DID patch AND the whole DIDWW v3 migration that live… High-cost destination gating is a router rule (see 9.11).

Also build / prove:
- Owner type on a number (person / group / queue / menu / room / main) as a column, not derived from routing
- Swap and reassign-from-pool flows; cooling-off period
- Fold the five DID dist-only patches into default-api source so a rebuild cannot lose them

Hand-offs:
- Carrier release for the pool (1.12) needs the wholesale API contact — raise on day 1

## Division 1.4 — Security, sign-in & audit
Goal: Nobody gets in or changes something without it being controlled and recorded.

Audit rows:
- 9.9 SSO / SAML, MFA & sign-in security [PARTIAL] — A fixed shared master OTP code remains a live second-factor bypass from 17 addresses (policy, not code). Session timeout 30 days-class: not determined here. SAML with named IdPs, non-phishable MFA, session policy (ref 9.9).
- 9.10 Audit log (admin changes) [PARTIAL] — READER BUILT 14 Sep: Company Rules › Change log (src/pages/admin-settings/company/company-change-log.tsx, admin-only) lists every company_settings_history row for every section as one line per change… CSV/API audit of config changes and recording access (ref 9.10).
- 10.10 Data export & reporting API [PARTIAL] — API DOCS GATE LIVE on 104 (verified 14 Sep): nginx maps /api-docs through 00-apidocs-allow.conf (CF-Connecting-IP allowlist, same addresses as the master-OTP list) and returns 404 to everyone else; p… Stats API with report_type, cursor pagination, rate limits, published OpenAPI (ref 10.10).

Also build / prove:
- Retire the shared master OTP as a live second factor (policy decision + code)
- Admin change log screen over company_settings_history plus a generic write hook
- Auth on the API docs and a key/rate-limit story for the public API
- Put authentication on the call manager's transfer / hang-up / transcription endpoints (found 10 Sep, no auth at all)

After day 10:
- SAML IdPs: SAML is built and switched off; enabling it with named IdPs is after day 10

Hand-offs:
- Call-manager auth touches the same bundle as 3.3 (supervision) — coordinate patch order

## Division 1.5 — People lifecycle & bulk
Goal: Adding, removing and restoring people is safe and can be done in bulk.

Audit rows:
- 9.7 Bulk provisioning & bulk user actions [PARTIAL] — P10 FIXED and in the running build (verified 14 Sep: helpers/removalRouting.js present, 4 references in dist UserController.js): removing a person strips only that extension from numbers' routing and… Bulk delete / bulk admin access and the 72 h Removed-tab restore: BUILT (notes). Remaining vs reference: reserved numbers tab (ref 9.7; people sheet).
- 6.2 BYOD vs vendor-supplied handsets [PRESENT] — Run test 6.2. Purchase-from-us path and a per-device flag (ref 6.2).

Also build / prove:
- Removing a person must not wipe numbers' routing or repoint colleagues' forwards (P10)
- Deleted-people tab with 72-hour restore (two endpoints; data already kept)
- Bulk admin access, bulk delete
- BYOD flag on a device and the self-setup refusal server-side

Hand-offs:
- Removal routing fix interacts with 1.3 (number ownership) — agree the rule on day 1

## Working alongside the other sections

One integrator per shared service: router = division 2.1, call-manager bundle = 1.4 and 3.3 in agreed order, campaign-api = 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its audit row and screen badge in the same commit. Nothing is done without its test script passing on production; tests that need a phone, a fax line or an account are booked on day 1.
