# Current-state UI/backend audit — 18 September 2026

## Decision

**Not yet approved as “all UI and backend working.”** This pass expanded coverage but did not execute every business workflow. A successful page load, unit test, or delivery receipt is not an end-to-end feature pass.

No application code or production configuration was changed by this audit pass. Verification scripts were retained in the canonical project. Customer role assignments, billing, queue configuration and notification preferences were not changed.

## Browser coverage

Opened and inspected all **63 screens** linked by this administrator's live Admin Hub, using a separate tab. This is route/rendering coverage for one account/role, not coverage of every app screen, role, tenant, control, dialog or save action.

| Area | Screens opened | Coverage limits |
|---|---:|---|
| Captain | 12 | Playground, assistants, documents, FAQs, scenarios, actions, widgets, activity, inboxes, voice calls, conversations, settings; no assistant created or external action executed |
| Company | 4 | Company/locations, company rules, PIN rollout, desk phones; no company-wide policy changed |
| My Account | 6 | Profile, preferences, phone, notifications, greetings, security; DND was still Saved · On in an independently loaded page |
| People | 4 | People, roles, admin scope, authentication; no access changes |
| Numbers | 7 | All, identities/addresses, in use, by line, inventory, released, coverage; no number purchase, release or assignment |
| Phone System | 6 | Queues, skills, groups, coaching teams, IVR, media; no routing changes |
| AI Tools | 5 | Receptionists, chat agents, playground, sessions, settings; no real AI conversation or live-call Copilot test |
| Integration | 2 | CRM and general settings; no third-party connection or write |
| Social Media | 1 | Channel page; no account connected or message sent |
| Rates | 2 | Rates and destinations; no paid call |
| Billing | 11 | Summary, usage, plan, pricing, resources, purchase, invoices, statement, modules, add-ons, cost centres; strictly read-only |
| Compliance | 3 | Brands, campaigns, reseller; no regulatory submission |

Some snapshots were taken while data was loading. People, roles, groups and desk phones were explicitly revisited and reached populated or empty data states. Identities and reseller initially exceeded a 15-second shell wait but rendered on follow-up. Actions was still displaying a loading state on its focused follow-up. AI Sessions was observed loading and was not subsequently signed off. These are not all confirmed defects, but neither are they functional passes.

## Verified behavior in this pass

- DND appeared **Saved · On** when loaded independently, consistent with the prior save/reload and live routing checks. No DND toggle was changed in this pass.
- An existing voicemail's storage object returned HTTP 200, 58,604 bytes, `audio/wav`, a RIFF/WAVE header, PCM format 1, one channel, 8 kHz, and an `Access-Control-Allow-Origin: *` header. This establishes that this object is present and readable; it does not independently verify browser authorization.
- The current public Phone UI listed the three recent voicemail calls and their transcript availability.
- In the separate browser tab, the latest voicemail's player progressed from “Preparing voicemail” to loaded audio and playback completed: `readyState=4`, `error=null`, `currentTime=duration=3.66s`. This supersedes the earlier playback failure for this recording/build. Human-perceived audio quality was not assessed.
- **33 targeted automated checks passed this run:** Preferences payload preservation (6), profile-photo error messaging (4), DND save/alert visibility (9), direct-call decision matrix (14). The last two repeat earlier coverage; do not add them again as new unique tests. Their scope is logic/contracts, not full browser/telephony integration.

## Confirmed incomplete or explicitly deferred behavior

1. **Personal Preferences:** the live screen says personal Recording, Transcription and AI Monitoring are saved but not applied, with company rules governing behavior. These controls cannot be advertised as fully effective personal overrides without reconciling that UI claim with the current runtime and testing enforcement.
2. **Live call AI:** the Phone screen says live transcription is not connected. Successful central AI event delivery is a different feature and is not proof of live Copilot/transcription.
3. **Cost centres:** the live page explicitly says codes are stored, but no report or invoice currently splits spend by them. That is an incomplete workflow, not a passed billing feature.
4. **Integrations/plans/add-ons:** some visible items are labelled Coming soon. No unsupported item was counted as working.
5. **Setup-dependent pages:** Documents/FAQs reported no AI assistant for this company. An empty/setup-required screen is not automatically a backend fault, but the complete create/use workflow remains untested.

## Release consistency

The live build changed during this audit. The later recording UI included a preparation state that was absent in the previous pass; canonical `call-record.tsx` was modified by work outside this audit. The observed later live index SHA-256 was `fe0147f1184739febea20d61eecbc3975bff4bca39527b6317dd665d8d5c823b`.

Do not combine the entire sweep into a claim that one frozen release passed. A final regression run needs an identified build and a stable test fixture.

## Gate for every interactive control

For an end-to-end pass, record evidence for:

1. Starting state and authorized test scope.
2. Change in UI; an unsaved edit must not be presented as an active rule.
3. API response and independently read persisted state.
4. Reload/navigation and a second relevant surface showing the same state.
5. Actual downstream behavior (call routing/media/consumer/report), followed by restoration of the test fixture.
6. Failure paths: denied write, invalid input, network/server failure, rapid repeated clicks and concurrent edits; no false success and no silent loss of unrelated settings.

## Remaining gate and required test scope

Use an isolated test company and two controlled extensions for state-changing tests: forwarding, second call/call waiting, transfers, queue and IVR delivery, after-hours, voicemail, greetings, devices, office-policy save/propagation, identity rename across products, bulk operations, retry/replay and tenant isolation. A test-company choice was requested; real customer settings must not be altered to obtain coverage.

Billing transactions, regulatory submissions and third-party messages/connections are not authorized by a general verification request. Use sandbox/test integrations for those workflows with explicit scope.

The older routing-suite failures and other unresolved checks remain documented in `TEST-REPORT.md`; this audit does not clear them.
