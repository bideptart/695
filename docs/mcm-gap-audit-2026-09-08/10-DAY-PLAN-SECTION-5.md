# Section 5. CRM, integrations & API — 10-day plan (14 Sep 2026)

The product as a citizen of the customer's other tools.

Five divisions, all running at the same time. Done for every row = its test script on the Cloud PBX Test Scripts page passes on production.

## The ten days

- **Day 1** — Prove. Run every test script for your rows; record pass/fail; agree hand-offs with the divisions named in your list.
- **Days 2–6** — Build. Smallest item first; one patch per change with anchors, backup and a test; daily merge in the shared services (router, call manager, campaign-api).
- **Day 7** — Ship what is ready to production with the zero-call gate; re-run your test scripts on production.
- **Days 8–9** — Regression. Run the whole module's scripts, not only your rows; fix what broke; update the audit row and its badge in the same change.
- **Day 10** — Hand over. Every row you own is WORKING with a passed script, or is on the after-day-10 list with a one-line reason.

## Division 5.1 — CRM connectors
Goal: A call shows up in the CRM and the CRM shows up on the call.

Audit rows:
- 11.1 CRM & business-app integrations [PRESENT] — Run test 11.1. Native call logging + screen pop per CRM with per-object config (ref 11.1).
- 11.2 Screen pop [PRESENT] — Run test 11.2. Six-step match/filter/sort pop with list fallback (ref 11.2).

Also build / prove:
- Prove HubSpot connect → call logged on the contact
- Native call logging + screen pop per CRM with per-object rules
- Zendesk / Microsoft 365 badged honestly until wired

## Division 5.2 — Public API & webhooks
Goal: A customer can build on the platform safely.

Audit rows:
- 11.3 REST API for customers [PARTIAL] — Public Swagger exposure (security). Rate limiting middleware exists (RateLimit.js). Published OpenAPI, scoped keys with expiry, per-endpoint rate limits (ref 11.3).
- 11.4 Webhooks / event subscriptions [PRESENT] — Run test 11.4. Signed (JWT) payloads, per-subscription secrets, event families, subscription caps (ref 11.4).
- 11.5 Websocket event delivery [PRESENT] — Run test 11.5. Customer websocket subscriptions (ref 11.5).

Also build / prove:
- API keys, scopes, rate limits, docs behind sign-in
- Signed webhook payloads, per-subscription secrets, event families
- Customer websocket subscriptions

Hand-offs:
- Docs-auth overlaps 1.4 — agree who ships it (suggest 1.4)

## Division 5.3 — Contacts & directory sync
Goal: Contacts come in clean and stay clean.

Audit rows:
- 11.7 Directory & contact sync [PARTIAL] — Google sync origin mismatch is an owner fix. Personal vs shared lists with 'share' action (owner decided 6 Sep; not built); LDAP to handsets; idempotent uid upsert (ref 11.7).

Also build / prove:
- Google contact sync origin mismatch (owner's Google console)
- Personal vs shared contacts
- Dedupe on re-upload

## Division 5.4 — Marketplace & automation
Goal: Zapier / Make style automation.

Audit rows:
- 11.8 Marketplace & app publishing [MISSING] — Marketplace + publish-your-app route (ref 11.8).

Also build / prove:
- Zapier app or generic automation hooks over the webhook layer

After day 10:
- 11.8: Marketplace listing: after day 10; ship the hooks

Hand-offs:
- Depends on 5.2

## Division 5.5 — Integration QA
Goal: Every integration path is run end to end before day 10.

Also build / prove:
- Run every script in modules 7 and 11 on the test page; file defects against the owning division
- Regression on days 8-9 for sections 1-5

Hand-offs:
- Reports to all divisions; no build work

## Working alongside the other sections

One integrator per shared service: router = division 2.1, call-manager bundle = 1.4 and 3.3 in agreed order, campaign-api = 3.1. Hand changes to the integrator as a patch script with anchors and a test. Every change updates its audit row and screen badge in the same commit. Nothing is done without its test script passing on production; tests that need a phone, a fax line or an account are booked on day 1.
