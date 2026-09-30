All evidence is in. Nothing was modified or restarted; all server access was `cat`/`grep`/`ls`/`journalctl`/`kamcmd ...Dump`.

# Spam / unwanted-call protection audit — MyCountryMobile (8 Sep 2026)

**Source-of-truth note.** Two repo copies are *not* what runs and were not used for line numbers:
- `/root/mycountrymobile-web/backend-patches/switch-live/etc/kamailio/kamailio.cfg` is the stock Kamailio file. The live process runs `-f /etc/kamailio/main.cfg` (`/etc/default/kamailio` overrides `CFGFILE`), which only includes `include/{logging,ratelimit,config,modules,routing}.cfg` (`main.cfg:52-56`).
- `/root/mycountrymobile-web/backend-patches/fs-xml-api/running/dialplan_service.py` (2,683 lines, md5 `4b9e5cc0…`) lags the live router `/opt/fs-xml-api-1.2.5/dialplan_service.py` on mcm-new (3,875 lines, md5 `daaa6f78…`). All router line numbers below are the **live** file (copy saved at `/tmp/claude-0/-root-mycountrymobile-web/77aabb09-222b-40cb-9525-ab42d5e4d242/scratchpad/live_dialplan_service.py`).

---

## 1. Existing block / deny features

| # | Feature | Screen / route | Store | Acts on the call path? |
|---|---|---|---|---|
| 1a | **Contact tag "Blocked"** | `/contact` (`src/router/index.tsx:520`); Block/Unblock menu `src/pages/new-contact/all-contacts-list/index.tsx:597-678, 703-778`; drawer `contact-detail-drawer.tsx:36,46`; decision logic `src/lib/contact-blocking.ts` (`planBlock`, `tagRequest` → `POST /api/contact/tag`) | tenant Mongo `contacts`: `is_vip/is_blocked/is_dnc` `contact-api/src/models/tenant/ContactModel.ts:214-222`, `tag` `:238`, `companyId` `:175`; writer `contact-api/src/routes/api.ts:34` → `ContactController.ts:588` → `ContactRepository.ts:25-72` (one of STANDARD/VIP/BLOCK/DNC, exclusive) | **YES — ENFORCED on inbound DID calls.** Live router `caller_is_blocked()` `:3017-3049` queries `client[db_name]["contacts"]` for `tag=BLOCK` or `is_blocked=true` with `contact.phone` / `contact.phones.number` in `_number_variants()` (`:2898-2907`), 60 s cache (`:2994`), fail-open (`:3044-3046`). Called at `:3116-3120` in `build_inbound_dialplan`; action `blocked_caller_actions()` `:3052-3060` = `call_blocked=blocked-contact`, pre_answer, busy tone ×3, `respond 603 Decline`, `hangup CALL_REJECTED`. **Gaps:** not checked for transfers (`transfer=True`), the `campaign` context, or agent-dialled outbound (`build_user_dialplan :2561` has no contact check); SMS never consults it (`sms-api` has no `is_blocked` reference). UI mismatch: the picker defaults to *Send to voicemail* (`contact-blocking.ts` `DEFAULT_BLOCK_CHOICE.treatment='voicemail'`) but the switch always rejects with 603; the file itself declares scope/treatment/line as `notStored`. |
| 1b | **DNC list** | Auto-dialer → DNC (`src/router/index.tsx:1712`, pages `src/pages/auto-dialer/dnc/{index,addDnc,uploadDnc}.tsx`, in-call add `agent-running-campaign/add-to-dnc-control.tsx`); API `src/services/api/routes.tsx:713-731` | **main** Mongo `dnc_number` (`campaign-api/src/models/DncNumberModel.ts`: `company_uuid` nullable ⇒ global row, `phone`, `name`, `email`, `type SYSTEM|PERSONAL`, unique `(company_uuid, phone)`); FTC complaint sync via `DNC_URL`/`DNC_API_KEY` (`DncRepository.ts:44-48,142-144`; `default-api/src/routers/dncRoute.ts:8`) | **Outbound dialer only.** `campaign-api/src/services/dialer/DialerEngine.ts:547,558-564` (`DNC_SKIP`), `CampaignRepository.ts:65-67,315-355`. **Not** read by the switch for inbound, **not** applied to agent-dialled outbound. Second, tenant-scoped `dnc_number` model is also registered in `contact-api/src/config/tenantModelRegistry.ts:31` — two homes for the same list (which one the FTC sync writes is main DB, `DncRepository.ts:50-53`). |
| 1c | Contact tag "DNC" (`is_dnc`) | same screens as 1a | `contacts.is_dnc` | **Stored-only.** Dialer reads `dnc_number` + `campaign_numbers.isDnc`, never `contacts.is_dnc`. |
| 1d | **Number "Call Screening"** (If caller ID not present / If caller not in contact list / Always) | `src/pages/admin-settings/numbers/set-number-forwarding/constants.ts:176-189`, displayed only in `summary/index.tsx:11-40` as `condition.callScreening` | intended home `did_numbers.forward_call_actions` JSON (`default-api/src/models/DIDNumber.ts`) | **Dead UI.** No form writes `callScreening` (only those two files reference it), zero backend references, zero router references. |
| 1e | Person `display_number.show_number_if_blocked` (+ `masking`, `incoming`) | admin People → Call rules drawer `src/pages/admin-settings/people/update-forwarding/index.tsx:315,329,905` | `users.settings` JSON | **Stored-only.** Router never reads it (grep none). |
| 1f | Site caller-ID rule BLANK (outbound anonymity) | Admin → Locations | `sites.caller_id_type/caller_id_name` (`default-api/src/models/Site.ts`) | Enforced outbound: router `:260-300` exports `origination_privacy=hide_name:hide_number`, `sip_h_Privacy=id`, name "Anonymous". (Outbound, not protection.) |
| 1g | International/destination refusal | Company → Calling permissions `company-calling-permissions.tsx:75`; My Phone | `company_settings.company_calling_permissions.international_calling` + `users.settings.international_calling` | Enforced outbound: router `international_refusal :1251`, called `:2733`, `call_blocked=international :2738`, reads `:2483-2492`. |
| 1h | **Kamailio ingress controls** | — | permissions `address` table (sqlite `/etc/kamailio/kamailio.db`, `main.cfg:25`; 20 rows: DIDWW ×9 POPs, 46 Labs ×2, Telnyx ×4, test/self IPs — `kamcmd permissions.addressDump`); `user.allow`/`user.deny` domain regex | Enforced: `include/routing.cfg:84` `allow_source_address("1")` ⇒ `FLAG_INBOUND`; `:106` `allow_routing("user")` else drop; `:55-73` REQINIT = max-forwards, `sanity_check()`, scanner user-agent drop. **No** pike/antiflood, secfilter, or IP-ban htable in the running config (`modules.cfg:28-50` loads sanity, permissions, dispatcher, htable, uac, siptrace; htables at `:113-118` are auth/number/domain/dispatch caches only). The `WITH_ANTIFLOOD` pike block seen in the stock `kamailio.cfg:654-670` is not loaded. |
| 1i | security-api alert `call_outbound_velocity` → `actionType: "call_block"` | Admin alerts | `security-api/src/services/alerts/AlertRules.ts:395-407` (mode `signal`) | **Not on the call path.** `checkActionBlock` callers are SMS (`SmsController.ts:87`), admin (`Admin.ts:53`), login (`AuthController.ts:223`) only; nothing in esl-manager/fs-xml-api. |
| 1j | Campaign `require_consent` | campaign wizard | `campaigns.require_consent` `campaign-api/src/models/CampaignModel.ts:107` | Dialer gate (outbound compliance), not inbound. |
| 1k | Company IP allowlist | Company → Security `ip-list-panel.tsx` | `default-api/src/middlewares/IpAllowlistApiGuard.ts` | API/login only — not calls. |

Prior docs: no spam audit exists; only mentions are Dialpad pricing rows "Automatic spam call detection" (`docs/campaign-feature-reference/_research/dialpad-pricing-2026-09-08.md:42`), the user-guide's *Mark as spam* row (`docs/user-guide-2026-09-04.md:3105`), and a note that answer-rate drop is the usual first spam-flag signal (`docs/performance-reporting-billing-reference/SUMMARY.md:235`).

---

## 2. Inbound carrier call path (DIDWW → agent)

1. **DIDWW SBC** (e.g. `46.19.209.14`, UA `DIDWW SBC node`) → Kamailio `142.93.121.121:5060` (`main.cfg:14`).
2. `request_route` `include/routing.cfg:5-52` → `REQINIT :55-73` → **`CHECK_SOURCE_TYPE :75-116`**: `allow_source_address("1")` `:84` → `append_hf("SIPXFROMPROVIDER:1")`, `setflag(FLAG_INBOUND)` `:91-92`. → `route[INVITE] :139-143`: `$du = "sip:127.0.0.1:4066"` → RELAY.
   - Header handling: Kamailio reads no caller headers on this branch and strips none (only `remove_hf("Route")` for outbound `:123`, `append_hf("X-Domain")` for users `:111`). grep of `include/*.cfg` for `Identity|verstat|P-Asserted|Privacy|stirshaken` = **0 hits**. So anything the carrier sends is relayed to FS untouched.
3. **FreeSWITCH profile `inbound`** (`/etc/freeswitch/autoload_configs/sofia.conf.xml:71-120`): port 4066, `context=public` `:91`, `apply-inbound-acl=sipcore` (127.0.0.1 only, `acl.conf.xml:3-5`), `caller-id-type=pid` `:111` (FS would take caller ID from P-Asserted/P-Preferred-Identity if present, else From). Live `sofia.conf.xml` md5 `999bcb07…` ≠ repo copy `3334f9c4…`.
4. `mod_xml_curl` dialplan binding → `http://localhost:9000/v1/dialplan`, timeout 10 s (`xml_curl.conf.xml:4-5`).
5. **Router** `DialplanHandler.do_POST` `:3771`: `cid_number` from `Hunt-Caller-ID-Number`/`Caller-Caller-ID-Number` `:3784-3785`; `context == "public"` → `lookup_did(dest)` `:3824` (MySQL `did_numbers JOIN companies`, `status='A'`, `:164-177`) → `build_inbound_dialplan` `:3063`: campaign-callback match on caller `:3068-3069` (Mongo `campaigns`), **contact-block check `:3116-3120`**, channel limit `:3134`, hours `:3153-3200`, then branches QUEUE `:3213/3448`, IVR `:3231/3434`, EXTENSION `:3259/3307/3330`, DEPARTMENT `:3345`, VOICEMAIL `:3411`, PHONE `:3492`, GREETING/MESSAGE `:3533`, HANGUP `:3550`. Static fallback `/etc/freeswitch/dialplan/public.xml:12-16` only logs "no dialplan".
6. Queue calls → `/etc/freeswitch/scripts/callcenter-queue.lua` (caller name/number read at `:11-12` from `effective_caller_id_*`).

**First point caller + DID are both known:** Kamailio `routing.cfg:91-93` (`$si`, `$fu`, `$rU`, raw `$hdr(...)`) — no tenant context. **First point with tenant context:** router `:3105-3106` (`company_uuid`, `db_name`) immediately before the existing block check at `:3118` — this is where a spam lookup belongs.

**What actually arrives (verified on a real DIDWW call, fs-xml-api debug dump, 8 Sep):** 153 params including `Caller-Caller-ID-Number`, `Caller-ANI`, `Caller-Caller-ID-Name` (= the number, no CNAM), `Caller-Privacy-Hide-Name/Number=false`, `Caller-Screen-Bit=true`, `variable_sip_from_host=46.19.209.14`, `variable_sip_user_agent=DIDWW SBC node`, `variable_sip_contact_user=nobody`. **Absent:** any `P-Asserted-Identity`, `Identity`, `verstat`, `Privacy` variable. Corpus check of 2,046 XML CDRs in `/opt/call-recordings/cdr/processed`: `sip_P-Asserted-Identity` 0, `sip_h_Identity` 0, `verstat` 0; the 40 `sip_h_Privacy` files are all JsSIP browser legs of our own BLANK-rule outbound calls. **Conclusion: no STIR/SHAKEN or PAI signal reaches the platform today.**
- *Unverified:* whether DIDWW sends `Identity`/`verstat` on this trunk and it is lost, or does not send it (no pcap taken). Kamailio does not strip it; mod_sofia exposes unknown headers as `sip_h_*` only for `X-`/`P-` prefixes, so a bare `Identity` header would need Kamailio to copy it into an `X-` header (`append_hf("X-Identity: $hdr(Identity)")` in the `:91` branch) — sofia behaviour stated from source knowledge, not tested here.

---

## 3. Caller-ID name (CNAM) and the CDR

- **No CNAM lookup service anywhere.** Inbound name = number as delivered by DIDWW. esl-manager/socket-api only copy `caller_id_name` event fields (`esl-manager/src/controllers/CallController.ts:1103-1112, 2837-2840`). All naming is client-side: `src/pages/phone/console/use-caller-name.ts` (extension → `useUsersDirectory`; outside number → contact book, last-10-digit match via `src/hooks/use-contact-suggestions.ts:163` `useNameForNumber` → `POST /api/contact/list`); call log rows `call-record.tsx:119-129` use `log.contact_name` then `caller_id_name`; `call-list-column.tsx:201-290`. Dialpad screen-pop lookups: `PHONE_INFO*` `src/services/api/routes.tsx:334-344` → `default-api/src/routers/contactRoute.ts:39` (`/contact/dialer-phone-info`), `tenant-api/src/routers/api.ts:397` (`/contact/info/:phone`).
- **CDR write:** `/opt/cdr-ingest.py --apply` (`cdr-ingest.service` ExecStart) reads `/opt/call-recordings/cdr/*.cdr.xml` → tenant MySQL **`call_history`**, columns written at `:269-273`: `xml_cdr_uuid, domain_name, accountcode, context, direction, caller_id_number (varchar16), destination_number, extension, start/answer/end_stamp, duration, billsec, hangup_cause, sipcall_id, is_missed, is_voicemail, recording_file, recording_duration, status, bridge_uuid, display_caller_number, contact_name (= caller_id_name cut to 30, :251), b_leg_uuid`. Full model `tenant-api/src/models/CallHistoryModel.ts` also has `keywords, sentiment, sentiment_score, type, call_flow, context_path, contact_type, forward_type/name/value, campaign_type, csat, crm, transcript_file …`.
- **No spam score/label column.** The router's `call_blocked` channel variable is not in `COLS`, so a 603-rejected caller appears only as `hangup_cause=CALL_REJECTED`, `status=CALL_REJECTED` (`:218/:324`). Candidate: add `spam_score`/`spam_label` to `call_history` + `COLS`, and persist `call_blocked`. (*Unverified:* that a solo rejected leg is inserted — ingest comments `:23-27` say solo legs are, but no example row was found.)

---

## 4. Outbound caller ID, STIR/SHAKEN, reputation

- **Agent calls** (router `build_user_dialplan :2561`): `users.caller_id` → `get_caller_did(company)` → extension (`:2571`); campaign override from `X-CallerId` only if `did_numbers` shows the company owns it (`company_owns_did :206-227`, `campaign_caller_id_override :229`, applied `:2573`); site rule MAIN/CUSTOM/BLANK (`:216-300`); then `effective_caller_id_*`, `sip_from_uri=<cid>@SERVER_IP`, bridge to provider (local copy `:2192`).
- **Campaigns:** `campaign-api/src/services/dialer/DialerEngine.ts:616-636` — `campaign.callerId[]` (`CampaignModel.ts:82-85`), `rotateCallerId` default true (`:102-105`): pick the pool number matching the lead's area code, else random. → NATS → `esl-manager/src/controllers/CampaignController.ts:41-89` originate vars (`effective_caller_id_number`, `origination_caller_id_number`, `sip_h_X-DID`).
- **STIR/SHAKEN:** nothing generates or forwards an `Identity` header (grep `identity|stir|shaken|attest` in esl-manager/campaign-api → only transcript `speakerIdentity`). Attestation is left to the carrier (*unverified* what DIDWW/46 Labs sign). Kamailio outbound = `FLAG_OUTBOUND` via `X-Outbound` header (`routing.cfg:77-79,85-89`), failover `:286-307`.
- **Reputation / health:** none. The only "rotation" is the area-code pool above; no per-number answer-rate tracking, no flagged-number quarantine.

---

## 5. Settings mechanisms to reuse

- **Company:** per-tenant `company_settings` (`id, section VARCHAR(64) UNIQUE, settings JSON, version, updated_at/by`) + `company_settings_history` (`backend-patches/company-settings/README.md:57-59,136-145`). Routes `/api/tenant/user/company-settings/{list,get,save,history,policy}` (`README:107-111`; `tenant-api/src/controllers/CompanySettingsController.ts:73-74,99,132`; save ADMIN-only, optimistic `version`). Section-name rule `^[a-z][a-z0-9_]{1,63}$` (`tenant-api/src/helpers/companySettingsSections.ts:25`). Web: `routes.tsx:953-959`; keys in use: `company_ring_time` (`company-ring-time.tsx:62`), `company_calling_permissions` (`company-calling-permissions.tsx:75`), `operational_hours`, `recording`, `display_number`, `transcription`, `ai_call_monitoring` (`company-rules-form.tsx:150`), `greetings`, `company_holidays`. Router reads via `company_section(db_name, "<key>")` `:1371` (cached): `company_ring_time :1446`, `operational_hours :1693`, `company_holidays :1699`, `recording :2387/2419`, `company_calling_permissions :2483`. → A `call_screening` section is a new row + one `company_section()` call, no schema work.
- **Person:** `users.settings` JSON (router reads `settings.international_calling` `:2490-2492`), `users.call_forwarding` JSON incl. presence `status` (`person_record :1870-1899` SELECTs `settings, call_forwarding, greetings`; used in `person_call_plan :2012`), `users.status` for active/suspended (`person_switch_state :1843-1855`). Screens: My Phone `src/pages/settings/phone/index.tsx`, admin drawer `update-forwarding/index.tsx`. A per-person "screen unknown callers" flag fits in `users.settings` and is already fetched on the PHONE/EXTENSION branches.

---

## 6. External-key pattern

- Per-service `.env`, outside the repo: `/var/www/prod/default-api/.env` has `DID_WW_URL, DID_WW_KEY, DNC_URL, DNC_API_KEY, AZURE_GLOBAL_SPEECH_KEY, CAPTCHA_SECRET_KEY, AI_API_URL, AI_API_INTERNAL_TOKEN, FS_ESL_PASSWORD …`; `/var/www/prod/campaign-api/.env` `DNC_URL/DNC_API_KEY`; `/opt/esl-manager/.env` `DEEPGRAM_API_KEY, AZURE_SPEECH_KEY`; `/opt/fs-xml-api-1.2.5/.env` `MONGODB_URI, MYSQL_DSN, NATS_URL, SERVER_IP`.
- Code pattern: wrapper module `default-api/src/config/wwConfig.ts:6-7` (`DID_WW_URL/DID_WW_KEY`) consumed as an `Api-Key` header in `helpers/didHelper.ts:12`; `sms-api/src/config/secret.ts:57-59` (Telnyx); DNC uses `process.env` inline (`DncRepository.ts:45,142-144`); the router uses `os.environ` (`:2993`). DB-stored per-organisation secrets exist too: `organisations.google_details` (`default-api/src/models/Admin/Organisation.ts:112,231`; written `OrganisationController.ts:791-799`; read `CommonHelper.ts:967-1002`).
- For a reputation API: key belongs in the `.env` of the caller — `/opt/fs-xml-api-1.2.5/.env` if the router calls it inline (bounded timeout + cache like `_blocked_cache`), or a `wwConfig`-style module if proxied through default-api. Each clone (695, ucaas.in, acepeak) carries its own env.

---

## 7. Contacts model

- Tenant Mongo `contacts` (`contact-api/src/models/tenant/ContactModel.ts`): `companyId :175`, `contact.phone :39`, `contact.phones[{label,number}] :45-56`, `is_vip/is_blocked/is_dnc :214-222`, `tag :238`; indexes only on `companyId` (`:276-279`) — **no phone index**; the router's `$in` query `:3030-3040` scans within the company (mitigated by the 60 s cache).
- The switch consults contacts **only** for the block check (`:3017-3049`); not for names, not in the queue script (`callcenter-queue.lua:11-12` uses channel vars only), not for SMS.

---

## Hook points

| Layer | File:line | Data available there | Latency / risk |
|---|---|---|---|
| Kamailio carrier branch | `mcm-new:/etc/kamailio/include/routing.cfg:91-93` | `$si` carrier IP, `$fu` From, `$rU` DID, every raw header (`$hdr(Identity)`, `$hdr(P-Asserted-Identity)`, `Privacy`) — no tenant | 2 workers (`main.cfg:22`); keep to header copy (`append_hf("X-Identity…")`, `X-Verstat`) or static htable blocklists; no HTTP calls |
| FS sofia `inbound` profile | `sofia.conf.xml:71-120` | caller-id-type `pid` already prefers PAI when present | Config only; no code hook |
| **Router, inbound, tenant known** | `dialplan_service.py:3105-3120` (right beside `caller_is_blocked`) | caller (`Caller-Caller-ID-Number`/`ANI`), DID, `company_uuid`, `db_name`, `Caller-Privacy-Hide-*`, `sip_from_host`, `sip_user_agent`, any `X-` header Kamailio adds; action helper `:3052-3060` reusable; VOICEMAIL branch `:3411` reusable for a "send to voicemail" treatment | xml_curl timeout 10 s; router is synchronous per request — external lookup must be ≤ ~300-500 ms with cache; Mongo/MySQL already inline (*unverified:* threading model of `main()` not read) |
| Router, per-person branches | `:3259` (EXTENSION), `:3492` (PHONE), using `person_record :1870-1899` | `users.settings` / `call_forwarding` already loaded | Free — "unknown caller → voicemail" per person |
| Router, outbound / campaign | `:2571-2573`; `DialerEngine.ts:616-636` | chosen caller ID, pool | Number-reputation rotation point |
| Queue script | `callcenter-queue.lua:11-12` | caller name/number, after answer | Too late to reject; ok for tagging |
| Event/CDR | `esl-manager CallController.ts:98` (CHANNEL_CREATE); `/opt/cdr-ingest.py:269-273` (`COLS`) | full channel vars incl. `call_blocked` (currently dropped) | Async; add `spam_label/score` column to `call_history` and persist `call_blocked` |
| Web | `contact-blocking.ts` (treatment model), `call-record.tsx:119-129`, `call-list-column.tsx:201-290` | contact flags; CDR row | Display "Suspected spam"; align default treatment with the switch's 603 |
| Settings | `company_settings` section (new key, `company_section()` `:1371`); `users.settings` | — | No schema change |
| Key storage | `/opt/fs-xml-api-1.2.5/.env` (router) or `default-api/src/config/wwConfig.ts` pattern | — | Clone envs must be updated separately |

**Could not verify:** DIDWW's actual outbound header set (no pcap); mod_sofia's handling of a bare `Identity` header; router HTTP server concurrency; a rejected-call row in `call_history`; 46 Labs inbound headers (no sample in the last 1,500 CDRs).
