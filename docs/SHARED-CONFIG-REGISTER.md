# Shared configuration register — 695

Everything 695 shares with another app (Unified, Acepeak): credentials, env
settings, third-party accounts, running services, and code that was built
elsewhere.

**The owner's rule (15 Oct 2026):** each app has its own APIs, installations,
configuration, credentials, databases and third-party accounts. What is already
shared may stay for now, but every item is listed here and none is switched
without the owner's go-ahead and a tested rollback. No new runtime calls
between apps. The CI step `scripts/ci/check-app-separation.sh` fails a build
whose bundle names another app's host that is not in
`ops/app-separation-allowlist.txt`.

**How to keep it:**

* Add a row the day a shared item is found or added. When one is replaced,
  set its Status to `Replaced <date>` (keep the row) and say what replaced it.
* **Never write a secret value here.** Names only: env variable keys, file
  paths, database columns, account labels. Run the secret scan before every
  commit (see the end of this file).
* Server: 695 = 45.58.113.194. "Unified" includes the MyCountryMobile (MCM)
  organisation and its hosts (`unified.`, `api2.`, `socket2.`, `ai2.`,
  `meet2.mycountrymobile.com`; servers 104.131.68.96, 142.93.121.121). The
  215 host is 134.119.214.215. Where the owner of a shared host or account
  could not be proven from 695's server, the row says "to confirm".

**Status words:** `In use` (shared and live), `Stale` (recorded but not
loaded by any live process), `Replaced <date>`.

Starting content: the separation audit of 15 Oct 2026 (SEPARATION-695-1015),
read-only, on 45.58.113.194. Secrets were compared only as SHA-256 hashes.

## Services and hosts 695 calls at runtime

| # | Item | Type | Shared with | Where used (service, file or env var name) | Why it must change | Replacement needed | Who provides it | Priority | Status |
|---|---|---|---|---|---|---|---|---|---|
| S1 | Meeting server `meet2.mycountrymobile.com` (104.131.68.96) | service | Unified | Portal: `src/services/jitsi/config.ts` fallback when `VITE_JITSI_DOMAIN` is unset in `/etc/mycountrymobile-web/.env`; listed in `ops/app-separation-allowlist.txt` | brand safety; own resources & cost; compliance & security (695 meeting media passes through Unified's server) | 695 Jitsi server and host name, set in `VITE_JITSI_DOMAIN`; then remove the fallback and the allowlist line | Owner (server, DNS); 695 team (build) | P1 | In use |
| S2 | Captain API on the 215 host (`134.119.214.215:4502`) | service | 215 host (Unified/Acepeak, to confirm) | livekit-agent-695: `CAPTAIN_API_URL` in `/root/livekit-service/.env.695` | compliance & security; own resources | 695's own captain-api-695 at `127.0.0.1:4502` | 695 team, owner go-ahead | P1 | In use |
| S3 | Unified API, socket and LiveKit hosts (`api2.`, `socket2.`, `ai2.mycountrymobile.com`) | service | Unified | chat-agent: `MCM_API_BASE_URL`, `AGENT_API_BASE_URL`, `MCM_SOCKET_IO_URL`, `MCM_NOTIFICATION_SOCKET_URL`, `LIVEKIT_PUBLIC_URL`, `MCM_PUBLIC_DOMAIN` in `/opt/mcm-livekit/secrets/.env` | compliance & security; brand safety | 695 hosts (`695api.`, `695socket.`, `695ai.`) | 695 team, owner go-ahead | P1 | In use |
| S4 | AI service `ai.mycountrymobile.com:8443` (147.224.202.138) | service | Unified (to confirm) | sms-api and campaign-api: `AI_API_URL` hard-coded in `dist/src/index.js` (env ignored); default-api CORS list | own resources & cost; compliance & security | Read `AI_API_URL` from env and point it at `695ai.` (source fix) | 695 team (backend change, owner approval) | P1 | In use |
| S5 | SMS gateway `smsapi.mycountrymobile.com/SendSmsV2` | service | Unified (to confirm) | sms-api `SMS_SERVICE_API_URL`; captain-api-695 `SMS_SERVICE_API_URL` | own resources & cost; compliance (sign-in codes for 695 users leave 695) | Sending through 695's own carrier account or its own gateway | Owner | P2 | In use |
| S6 | Inbox API `inbox-api.mycountrymobile.com` | service | Unified (to confirm) | default-api `INBOX_API_URL` (InboxApiService, SMPP gateway, RCS compliance) | compliance & security; own resources | 695's own inbox (`inbox-695` container) | Owner go-ahead; 695 team | P2 | In use |
| S7 | Unified portal links `unified.mycountrymobile.com` | service | Unified | default-api: `PORTAL_URL` unset, so missed-call, voicemail and SMS notices fall back to the Unified portal (`dist/controllers/MissedCallProcess`, `VoicemailProcess`, `SmsController`) | brand safety | `PORTAL_URL` = 695 portal (env only) | Owner go-ahead; 695 team | P1 | In use |
| S8 | Composio callback `unified.mycountrymobile.com/integration` | service | Unified | composio-connector `index.js` fallback when `COMPOSIO_CALLBACK_URL` is unset | brand safety | `COMPOSIO_CALLBACK_URL` = 695 host | 695 team | P3 | In use |
| S9 | QA API `api-qa.mycountrymobile.com` as webhook target | service | Unified (to confirm) | sms-api 10DLC brand/campaign `webhookEndpoint` (hard-coded); crm-integration-api Monday and Pipedrive fallbacks; default-api `DEV_API_URL` | compliance & security (10DLC status goes to another app's QA API) | Webhook URLs built from 695's API host via env | 695 team | P2 | In use |
| S10 | Wholesale DID API `wholesale-api.mycountrymobile.com` (5.161.242.22) | service | Shared MCM service (owner to confirm whose) | default-api `dist/helpers/DidwwHelper.js` L24 `callDidwwRequestWholeSaleApi` (hard-coded URL, `WW_HEADER2`), called from `controllers/DID/DidController.js` and `controllers/Identity/IdentityController.js` (number purchase, identity/address proofs); env `DIDWW_VOICE_TRUNK_WHOLESALE`, `DIDWW_SMS_TRUNK_WHOLESALE` | compliance & security; own resources | 695 calls DIDWW directly with its own trunk ids, or the owner confirms this service is shared infrastructure | Owner; 695 team | P2 | In use (found 15 Oct) |

## Access 695 grants to other apps' hosts

| # | Item | Type | Shared with | Where used (service, file or env var name) | Why it must change | Replacement needed | Who provides it | Priority | Status |
|---|---|---|---|---|---|---|---|---|---|
| A1 | Acepeak and MCM sites allowed by CORS | env | Acepeak; Unified | default-api `dist/app.js` allowed origins (`qa.acepeak.com`, `portal.acepeak.com`, `ai.mycountrymobile.com`); socket-api, socket-presence-api and chat-api allow `api-qa.` / `qa.mycountrymobile.com` | compliance & security | Remove from the allowed origins | 695 team | P2 | In use |
| A2 | 215 host allowed to use the master sign-in code | env | 215 host | default-api `MASTER_OTP_ALLOWED_IPS` | compliance & security | Remove the address | Owner | P2 | In use |
| A3 | 215 build server allowed into the super-admin | env | 215 host | nginx allowlist for admin-695 (IPv6 /64 commented "build server 215") | compliance & security | Remove after the split | Owner | P3 | In use |

## Credentials and third-party accounts

| # | Item | Type | Shared with | Where used (service, file or env var name) | Why it must change | Replacement needed | Who provides it | Priority | Status |
|---|---|---|---|---|---|---|---|---|---|
| C1 | Internal service secret | credential | Unified | `PRIVATE_CALL_SECRET` in default-api, tenant-api, campaign-api, chat-api, security-api, sms-api, esl-manager, captain-api-695; same value as `AGENT_API_SECRET` / `MCM_PRIVATE_CALL_SECRET` in Unified's call-agent config; `INTERNAL_SERVICE_SECRET` in `/root/livekit-service/.env.695` (same as Unified's) | compliance & security (holders of Unified's config can call 695's private APIs) | New 695-only secrets, rolled to every service in one change | 695 team, owner go-ahead | P1 | In use |
| C2 | LiveKit server API key and secret | credential | Unified | livekit-agent-695 `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` (`.env.695`, same as Unified's `.env.104`); chat-agent `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `CHAT_AGENT_SECRET`, `REDIS_PASSWORD` (same as Unified's call-agent config) | compliance & security | New keys for 695's own LiveKit server | 695 team, owner go-ahead | P1 | In use |
| C3 | LiveKit Cloud project "mcm-unified-ucaas" | account | Unified | livekit-agent-695 `LIVEKIT_INFERENCE_API_KEY` / `LIVEKIT_INFERENCE_API_SECRET` | own resources & cost | 695 LiveKit Cloud project, or no cloud inference | Owner | P2 | In use |
| C4 | Telnyx account (fax, SMS), account label "callmama"; Unified register B19/B20 | account | Unified | `website_settings.telnyx_details` → `telnyx_api_key` (same as the MCM organisation's); env `TELNYX_API_KEY`, `TELNYX_SEND_SMS_API_KEY` | own resources & cost; compliance (numbers, billing and webhooks mixed) | 695 Telnyx account, API key and Fax Application | Owner | P1 | In use — sharing ALLOWED by owner policy (15 Oct 2026): only DIDWW and Telnyx may be shared, each platform with its own trunks/number stock. Same `TELNYX_API_KEY` fingerprint on 695, Unified and Acepeak. |
| C5 | Google OAuth client (project label "mycountrymobile-qa") | account | Unified | `website_settings.google_details` (redirect URIs and origins include Unified hosts); default-api `GOOGLE_CLIENT_ID` | brand safety (consent screen); compliance & security. The client secret was also shown in an audit's working output on 15 Oct 2026, so rotate it. | 695 Google Cloud project and OAuth client | Owner | P1 | In use |
| C6 | Azure AD app registration (Microsoft sign-in, calendar) | account | Unified, Acepeak | `website_settings.azure_details` (`clientId`, `clientSecret`, `authority`); calendar-api `CLIENT_ID` | compliance & security; brand safety | 695 Azure app registration | Owner | P1 | In use |
| C7 | AI provider keys: Azure OpenAI, Gemini, Deepgram, Azure Speech | account | Unified | `website_settings.ai_details`, `website_settings.azure_ai_details` (same as the MCM organisation's) | own resources & cost; compliance (customer data path) | 695 keys per provider | Owner | P1 | In use |
| C8 | Meta app (WhatsApp, Instagram, Messenger) | account | Unified | `website_settings.omni_details` (app, secret, system token, verify token) | brand safety; compliance | 695 Meta app and business | Owner | P2 | In use |
| C9 | HubSpot app | account | Unified | `website_settings.hubspot_details` (client, secret, developer key) | brand safety; compliance | 695 HubSpot app | Owner | P3 | In use |
| C10 | Zoho client | account | Unified | `website_settings.zoho_details` | brand safety; compliance | 695 Zoho client | Owner | P3 | In use |
| C11 | SendGrid key | account | Unified | `website_settings.sendgrid_api_key` | brand safety; own cost | 695 SendGrid key and sender | Owner | P3 | In use |
| C12 | Wasabi bucket "mcm-live" (us-east-2) | account | Unified (to confirm) | media and recording services `WASABI_BUCKET`, `WASABI_KEYS`, `WASABI_SECRETS`, `WASABI_ENDPOINT` | compliance & security (recordings and files of 695 customers); own cost | 695 bucket and keys, data copied across | Owner; Unified team to confirm | P1 | In use |
| C13 | Firebase project "ucaas-f36a6" (push), admin service-account key | account / credential | Unified (to confirm: compare private-key fingerprint 46c4aa7a73) | notification-api: env `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_FILE_NAME`; key file `/var/www/prod/notification-api/public/ucaas-f36a6-firebase-adminsdk-…json` (also `public/fcm_token.json`). The folder is served by `express.static("public")` on port 3002 (listening on all addresses; not opened in ufw and not proxied by nginx, so not reachable from outside today) | brand safety; compliance & security (an admin key inside a statically served folder: one firewall or proxy change would publish it) | 695 Firebase project + its own key, stored outside `public/` (root-only path) | Owner (Firebase); 695 team (move the file) | P1 | In use |
| C14 | Mail senders `notifications@mycountrymobile.com` and the callmama support mailbox | account | Unified (to confirm) | notification-api `SMTP_USERNAME_UCASS`, `SMTP_FROM_UCASS`, `SMTP_USERNAME`, `SMTP_FROM`, `SMTP_HOST` | brand safety | 695 sender domain or mailbox | Owner | P2 | In use |
| C15 | Cloudflare Turnstile site (captcha) | account | Unified | default-api `CAPTCHA_SITE_KEY`; portal `VITE_TURNSTILE_SITE_KEY` (same as Unified's admin portal) | brand safety; compliance | 695 Turnstile site | Owner | P3 | In use |
| C16 | DIDWW account: API key `DID_WW_KEY` and SMS login `DIDWW_SMS_USER_NAME` (Unified register B12/B13) | account | Unified (same key fingerprint); Acepeak uses another key | default-api `DID_WW_KEY`, `DID_WW_URL`; sms-api `DIDWW_SMS_USER_NAME` / `DIDWW_SMS_PASSWORD` (same SMS user on all three) | own resources & cost (number stock and billing mixed) | Optional: a 695-only API key on the same account | Owner | P3 | In use — sharing ALLOWED by owner policy (15 Oct 2026) |
| C18 | DIDWW voice trunk "unified" (30842888…) used by 695 (Unified register B12) | account | Unified | default-api `DIDWW_VOICE_TRUNK` (bound to every number 695 buys, `dist/helpers/didHelper.js` `addTrunk`). That trunk points at 104.131.68.96 (Unified's server); 695's own trunk "695" (c3402737…, pointing at 45.58.113.194) has 0 numbers. 39 of 695's 47 live numbers sit on the "unified" trunk, 5 on "captain" (167.71.242.252), 3 are not on this DIDWW account | compliance & security (695 customers' inbound calls reach Unified's server); likely root cause of "no inbound carrier calls on 695" | `DIDWW_VOICE_TRUNK` = 695 trunk, and the numbers moved to it (plan: docs/DIDWW-695-PLAN.md) | Owner (DIDWW portal); 695 team | P1 | In use — owner decision 15 Oct: keep as it is for now |
| C19 | OpenAI / Deepgram env keys | account | Unknown (no copy to compare) | default-api, captain-api-695 `OPENAI_API_KEY`, `DEEPGRAM_API_KEY` | own resources & cost | Each team compares key fingerprints on its own server | Unified and Acepeak teams | P3 | To confirm |
| C20 | Database passwords held in plain text in service config files | credential | 695 only (not shared) | `/opt/fs-directory-manager/config.yaml` (MySQL + Mongo), `/opt/fs-configuration-manager/.env` and 4 `.env.bak-*` (DSN), `/opt/fs-xml-api-1.2.5/.env` (`MYSQL_DSN`, `MONGODB_URI`); the `.env` files of /var/www/prod/* services. Since 16 Oct the fs-configuration-manager and fs-directory-manager files are root:root 600 (they were world-readable and group ghrunner, the CI runner). The fs-configuration-manager DB user has full privileges. Two of these passwords appeared in an audit agent's working output on 16 Oct | compliance & security | Rotate the MySQL/Mongo passwords (T3), give each service a least-privilege DB user, and keep secrets in root-only files | Owner (T3); 695 team | P2 | In use |
| C17 | Other apps' credentials stored in 695's database | credential | Unified, Acepeak | MySQL `mycountrymobile_db.website_settings_preunified_backup`: the MCM and Acepeak organisation rows, including their Stripe, Telnyx, Azure, HubSpot, Zoho, Google and SendGrid columns | compliance & security | Hand the rows to their owners securely, then drop the table | Owner | P1 | In use (stored) |
| — | Stripe | account | none: differs from both the MCM and Acepeak rows | `website_settings.stripe_*` | — | — | — | — | Not shared |

## Build origin and leftover configuration

| # | Item | Type | Shared with | Where used (service, file or env var name) | Why it must change | Replacement needed | Who provides it | Priority | Status |
|---|---|---|---|---|---|---|---|---|---|
| B1 | Backend services built from Unified's source | build origin | Unified | All `/var/www/prod/*` services run `dist` builds from Unified's backend (104.131.68.96), with no source in 695's repo | compliance & security; own release flow | Port the source into 695's own repo and build from it | 695 team; owner decides the repo | P2 | In use |
| B2 | unified3-ai-service run from a copy of another app's repo | build origin | Unified | pm2 `unified3-ai-service`, `/opt/mcm-repos/unified3-ai-service` (its database is local) | own release flow | Port into 695's repo | 695 team | P3 | In use |
| B3 | Unified voice-agent config kept in 695's folder | env | Unified | `/root/livekit-service/.env` (Unified's LiveKit Cloud agent), `/root/livekit-service/.env.104` | compliance & security | Remove once nothing reads them | 695 team, owner go-ahead | P3 | Stale |
| B4 | Unified call-agent config kept on 695's server | env | Unified | `/opt/mcm-livekit/services/call-agent/.env.local` (points at Unified's `api.` / `socket.` / `ai.` hosts) | compliance & security | Remove once nothing reads it | 695 team, owner go-ahead | P3 | Stale |
| B5 | Old Unified backend address in the dialplan env file | env | Unified | `/opt/fs-xml-api-1.2.5/.env` `SERVER_IP` (the live process takes 45.58.113.194 from pm2) | brand safety (misleading) | Correct the file | 695 team | P3 | Stale |

## Before every commit: secret scan

Run from the repository root. It must print nothing (its last step skips the
scan's own line in this file).

```bash
git diff --cached -U0 | grep -nE '(sk|pk|rk)_(live|test)_[0-9A-Za-z]{8,}|whsec_[0-9A-Za-z]{8,}|GOCSPX-|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|xox[abp]-|SG\.[0-9A-Za-z_-]{16,}|-----BEGIN [A-Z ]*PRIVATE KEY|[0-9]+-[0-9a-z]{20,}\.apps\.googleusercontent\.com|[A-Za-z0-9+/]{40,}={0,2}' | grep -v "grep -nE"
```
