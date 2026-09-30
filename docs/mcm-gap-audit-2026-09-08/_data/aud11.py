# -*- coding: utf-8 -*-
SHEET = "11 Integrations & API"
M = "11. Integrations & extensibility"

ROWS = [
[M, "CRM & business-app integrations", "PRESENT",
 "Integration > CRM: HubSpot, Zoho, Pipedrive, Salesforce, MS Teams, Monday, EspoCRM, Odoo (comingSoon:false); Zendesk, Microsoft 365 (comingSoon:true). Google Workspace / M365 calendar via video-api.",
 "crmRoute (36: hubspot/zoho/pipedrive/monday/salesforce/zendesk/ms_teams auth + webhooks + call logs); crm-integration-api (11); contact-api CRM webhooks; espocrm-connector pm2 service online.",
 "n/a", "Unknown end-to-end.", "Native call logging + screen pop per CRM with per-object config (ref 11.1).",
 "Zendesk/M365 badged coming-soon while zenddesk webhook routes exist — consistent, fine.", "—", "Test one CRM round-trip.",
 "constant.ts + endpoint inventory today; not exercised.", "Code (today)", 3, "src/pages/integration/constant.ts; default-api crmRoute.ts"],

[M, "Screen pop", "PRESENT",
 "HubSpot dialer (/hubspot-dialer), CRM widget (/crm-widget), contact-info lookups; console resolves caller name from contacts/directory (use-caller-name).",
 "crmRoute hubspot/contact-info, search-contact.", "n/a", "Unknown.", "Six-step match/filter/sort pop with list fallback (ref 11.2).", "—", "—", "—",
 "Routes + code read today.", "Code (today)", 3, "src/pages/phone/console/use-caller-name.ts"],

[M, "REST API for customers", "PARTIAL",
 "686 internal endpoints across 40 routers; 'App Credentials' under Integration > General settings; no published spec for customers.",
 "default-api; /api-docs/ Swagger reachable without auth (3 Sep).", "n/a", "Internal yes; customer contract no.",
 "Published OpenAPI, scoped keys with expiry, per-endpoint rate limits (ref 11.3).", "Public Swagger exposure (security). Rate limiting middleware exists (RateLimit.js).", "Gap + security", "default-api.",
 "Endpoint inventory today; 3 Sep.", "Code (today)", 2, "docs/status-by-feature-2026-09-03.md"],

[M, "Webhooks / event subscriptions", "PRESENT",
 "Integration > Data reporting > Manage Webhook: 'Endpoints the console posts to when calls, messages or contacts change'.",
 "Webhook config screen; firing path NOT DETERMINED (no distinctive key grepped).", "n/a", "Unknown.",
 "Signed (JWT) payloads, per-subscription secrets, event families, subscription caps (ref 11.4).", "—", "—", "Fire one event to a request bin.",
 "Screen headings read today.", "Code (today)", 3, "src/pages/integration/data-reporting/manage-webhook"],

[M, "Websocket event delivery", "PRESENT",
 "socket-api drives the console (23 internal endpoints: transfer-call, publish-event, push-inbound-sms, push-voicemail-notification…). Not a customer-facing transport.",
 "socket-api; socket-presence-api.", "n/a", "Internal yes.", "Customer websocket subscriptions (ref 11.5).", "—", "Gap", "—", "Endpoint inventory today.", "Code (today)", 3, "default-api/socket-api"],

[M, "Call-control API", "BROKEN",
 "Internal only: esl-manager originates, transfers, parks; socket-api transfer-call; no customer-facing call control.",
 "esl-manager :5555 — registrationsAuthorised() fails OPEN when ESL_MANAGER_API_TOKEN is unset (it is unset on prod). WORSE (confirmed 10 Sep): /transfer-uuid, /start-trans, /testing have NO auth at all — anyone reaching :5555 (bound on * , only ufw in front) can transfer or hang up any call. Token fix is staged; the unauthenticated endpoints need a shared-secret guard the callers (socket-api, campaign-api, queue-agent-service) also send.",
 "esl-manager talks to the FreeSWITCH event socket.", "Internal yes.",
 "Initiate / transfer / add-participant / hang-up with per-user rate limits (ref 11.6).", "SECURITY: a missing setting must fail closed (same class as the captcha default).", "Defect (security) + gap",
 "esl-manager app.ts — one line + set the token.", "esl-manager-auth memory 4 Sep (code read + port test); not re-checked today.", "Prior audit (code)", 2, "memory esl-manager-auth-fails-open"],

[M, "Directory & contact sync", "PARTIAL",
 "Contacts (shared company list, groups, tags Standard/VIP/DNC/BLOCK, upload, export, quick-add from call history/voicemail/console, multiple phones per contact); Google sync (broken: origin mismatch); CRM webhook receivers.",
 "contact-api (31 endpoints; phones[] since 6 Sep); default-api contactRoute (30).", "Blocked tag enforced by the router (proven 6 Sep).", "Yes.",
 "Personal vs shared lists with 'share' action (owner decided 6 Sep; not built); LDAP to handsets; idempotent uid upsert (ref 11.7).", "Google sync origin mismatch is an owner fix.", "Gap",
 "contact-api visibility field + owner uuid.", "contacts-everywhere memory 6 Sep (proven live).", "Live (prior 6 Sep)", 3, "memory contacts-everywhere-plan"],

[M, "Marketplace & app publishing", "MISSING", "Zapier only; no marketplace, no OAuth app registration for third parties.", "ZapierRoute (5).", "n/a", "n/a",
 "Marketplace + publish-your-app route (ref 11.8).", "—", "Gap", "—", "Endpoint inventory today.", "Code (today)", 3, "—"],
]
