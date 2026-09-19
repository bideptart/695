# Sheet-driven remediation — 18 September 2026

Source: Google spreadsheet `19Li8C9z8TJAj8Yw3WTEsrW8DAcA6ECtfjG-8nNlskK0`, Comparison tab `901902141`, rows 10–58 (49 areas). The sheet is a reference and has not been edited. Some descriptions predate later deployments; do not rebuild already implemented features or mark their runtime verification complete without evidence.

## First implemented batch: reproducible regression gate

- Reproduced the catalogue test result: 54 assertions passed and the generated-bundle freshness assertion failed.
- Added `scripts/test-core-regressions.mjs`, which compiles current source into a unique temporary fixture, runs tests, propagates failure, and removes only its own temporary output.
- Added `npm run test:core`; normal `npm run build` and `npm test` now run it before their existing checks. Direct invocation of Vite or other bespoke deployment paths can still bypass this gate; universal deployment gating is not claimed.
- Included catalogue, live-plan mapping, plan comparison, pricing-card and DND/alert-selection regressions.
- Fresh compilation exposed a stale comparison-table expectation. The shared `tierBadge` implementation and existing pricing-card tests intentionally omit a tier already present at the end of the plan name. Corrected the comparison expectation and added assertions for preserved complete names and distinct tier labels. No prices or pricing implementation were changed.
- The completed gate passed 204 assertions (55 live catalogue, 43 catalogue, 35 comparison, 62 pricing cards, 9 DND/alerts); exact results are in `core-regressions.log` in the canonical patch package.
- This fixes test/build reliability, not the sheet's entire pricing, entitlement, or control-plane architecture.
- The first full production build completed successfully. Vite reported large-chunk warnings; these are not resolved by this batch.

## Second batch: accurate recording preference explanation

- Corrected the personal Preferences note that incorrectly grouped Recording with deferred Transcription and AI Monitoring.
- The current switch preserves company recording behavior until an office recording section is configured. After adoption, the effective resolver includes the personal setting subject to company/office locks. The UI now describes this condition and explicitly says saving a preference does not prove a call will be recorded.
- No recording settings, policies, or recording enablements were changed.
- Five read-only tests passed against an observed copy of the current live switch source: legacy behavior, adopted personal preference, resolved locked node, missing node, and lookup failure. Dependencies were mocked; these are branch tests, not real-call evidence.
- Source preimage and tests are retained in the canonical patch package. The second full frontend build passed, including the 204-assertion gate and TypeScript. Existing CSS import-order and large-chunk warnings remain.
- Source hashes were unchanged between the pre-Vite snapshot and deployment. The guarded deployment passed backend-origin and signup preflights, preserved old assets, and published `assets/index-CRu5Eo9S.js`; the public URL served that entry bundle.
- Deployment backup: `/home/mycountrymobile-web/dist.bak-deploy-20260918-155835`. Restore its `index.html` to the live dist for an entry-point rollback; no old assets were deleted.
- Browser verification after reload at `/admin-settings/account/preferences` showed the new conditional Recording explanation and a separate deferred Transcription/AI note. No settings were saved in this verification.

## Scope ledger

“Open” means not closed by this remediation batch, not necessarily absent or broken. Production writes require preimage checks and retained backups; existing customer roles and unrelated configuration remain untouched.

| Sheet row | Area | Current disposition |
|---:|---|---|
| 10 | Immutable user identity | Open: audit remaining joins and assignment invariants |
| 11 | First/last name | Central owner exists; audit all writers and prove downstream change |
| 12 | Profile photo | Open: audit command ownership and unrelated-field preservation |
| 13 | Job title, pronouns, language | Open: verify current tenant schema coverage and fallback paths |
| 14 | Email/sign-in ownership | Open: requires explicit provider/identity ownership contract |
| 15 | External Google identity | Open: external authority and sync contract; do not promise provider rename |
| 16 | Presence/status | Open: reconnection/TTL and separation from profile changes |
| 17 | Extension assignment | Open: immutable assignment, uniqueness and PBX reconciliation |
| 18 | Caller ID | Open: effective policy and real-call/carrier proof |
| 19 | Video participant identity | Consumer exists; active-meeting rename proof remains |
| 20 | Meeting history | Open: current identity versus historical snapshot semantics |
| 21 | Company identity | Central service exists; safe write/history/downstream proof remains |
| 22 | Company & Locations UI | Prior audit opened route successfully; old crash description needs current regression coverage |
| 23 | Branding | Open: versioned ownership and consumer verification |
| 24 | Locations/time zones | Open: canonical references and change-impact proof |
| 25 | Emergency address | Open: provider workflow and controlled emergency-routing evidence required |
| 26 | Company phone policies | Resolver exists for governed keys; all-path adoption not proven |
| 27 | Personal preferences | Open: reconcile live/deferred controls and effective-setting metadata |
| 28 | Greetings/media | Open: asset dependencies, in-use deletion safeguards and device tests |
| 29 | People directory | Prior audit loaded real people; canonical query/API coverage remains |
| 30 | Invitations/provisioning | Open: current SCIM/invite implementation versus lifecycle requirements |
| 31 | Roles/permissions | Open: enforce action coverage without changing users' roles |
| 32 | Admin scope/divisions | Open: resource/list scope and cross-scope negative tests |
| 33 | Licences/seats | Open: entitlement/permission/seat separation and reconciliation |
| 34 | Number lifecycle | Open: registry, idempotent provider callbacks and assignment evidence |
| 35 | Call coverage | Open: dependency and impact validation |
| 36 | Queues | Open: versioned owner, policy consumption and real-call behavior |
| 37 | Skills | Open: assignment atomicity and routing reconciliation |
| 38 | Groups/departments | Open: resource meanings and scope boundaries |
| 39 | IVR | Open: publication, dependencies, rollback and runtime version evidence |
| 40 | Schedules/holidays | Open: shared references and open/closed/holiday runtime tests |
| 41 | Recording policy | Open: effective policy and recorded version evidence |
| 42 | Chat/agent chat | Open: identity, membership and permission propagation |
| 43 | Cross-channel customer identity | Open: identifiers, merge/unmerge, consent and audit model |
| 44 | Contacts/CRM | Open: canonical schema, deduplication and source ownership |
| 45 | Campaigns | Open: versioned central references and controlled execution tests |
| 46 | Compliance/10DLC | Open: provider state and messaging enforcement; no real submission made |
| 47 | AI/Captain | Open: registry, entitlements, usage and actual service connectivity |
| 48 | AI knowledge/documents | Open: tenant isolation, source versioning and retention |
| 49 | Integration registry | Open: credentials/scopes/health/webhooks and ownership |
| 50 | Current subscription display | Open: verify current versus next-renewal presentation without changing subscription |
| 51 | Plan catalogue/pricing | Fresh-source test gate implemented; versioned catalogue/charging ownership still open |
| 52 | Wallet/credits | Open: authoritative balance/ledger and transaction idempotency |
| 53 | Invoices/statements | Open: immutable issued snapshots; never rewrite historical invoices |
| 54 | Add-ons/allowances | Open: usage/rating/projection and reconciliation proof |
| 55 | Audit trail | Central history exists; universal mutation/outcome coverage not proven |
| 56 | Event propagation | Consumers now exist; retry/replay and runtime behavior still need proof |
| 57 | Cache/read-after-write | DND save regression now in normal build gate; platform-wide guarantee still open |
| 58 | All-customer rollout | Open: migration registry, cohorts, rollback and completion gates |

## Safety and completion gates

- Full call/device testing needs an isolated company, two controlled extensions and available endpoints. These have not yet been designated in the conversation.
- Billing enforcement/charging changes must be reconciled against the product/contract data; do not enable them merely to clear a sheet status.
- Security enforcement must be tested against correct scope/entitlement data without silently widening access or changing role assignments.
- External provider work cannot be certified by a UI or unit test alone. Emergency routing, identity-provider ownership, carrier propagation and regulatory workflows need provider-specific evidence.
- Keep software implementation, automated tests, deployment, public UI observations and real downstream behavior as separate statuses.

Canonical changes and logs: `/home/ucaas/mycountrymobile-web/backend-patches/sheet-remediation-20260918` on server 215. Application source remains in `/home/ucaas/mycountrymobile-web`.
