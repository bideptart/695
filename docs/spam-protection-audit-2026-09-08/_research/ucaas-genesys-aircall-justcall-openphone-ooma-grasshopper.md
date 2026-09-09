# SPAM / robocall protection — vendor comparison (inbound agent protection + outbound caller-ID reputation)

Research notes: help.genesys.cloud articles DID render via WebFetch this time (both `/articles/...` and `?p=` URLs); developer.genesys.cloud (forum + blueprints) never rendered, so those are cited from community threads and search snippets only. support.grasshopper.com is JS-rendered; only the "Block a phone number" article rendered (via a text proxy). Web-search budget was exhausted at 200 calls; everything below is from fetched pages or search snippets of vendor pages.

---

## 1. Genesys Cloud (Genesys Cloud Voice, BYOC Cloud/Premises)

**(a) Inbound spam detection + actions**
- No native spam detection, spam labelling, or "Suspected spam" tag. Genesys Community Rockstar Kaio Oliveira (04-03-2026): "Genesys Cloud itself does not currently expose the STIR/SHAKEN attestation level as a native attribute in Architect or interaction details"; spoofing detection "is typically handled by the carrier or SBC rather than by Genesys itself." Asked whether attested vs non-attested calls look different in the UI: "As far as I know, no." https://community.genesys.com/discussion/stirshaken-attestation-for-inbound-calls
- Blocking is DIY in Architect. Official method: inbound call flow → Update Data action creating a PhoneNumber Collection (one number per item) → Decision on `Call.Ani` → Disconnect (blocked) / Play Audio + Jump to Menu (others). No built-in blocklist object; per flow. https://help.genesys.cloud/articles/block-incoming-calls-from-specific-numbers/
- Community-preferred method: a Data Table holding blocked numbers, queried at the top of each flow with the Data Table Lookup action; optional message then disconnect, or route to a dummy queue; optionally key by DNIS too (Best Answer 19 Jan 2024 by Luke Murphy, Genesys). Carrier-level blocking advised for spoofed/anonymous callers. Third-party AppFoundry app "CallBlockerCX" (StratusCX) with robocall detection mentioned. https://community.genesys.com/discussion/blocking-numbers
- Anonymous callers: Decision on `Call.RemoteName == "Anonymous"` in the flow (Best Answer 07-04-2024). https://community.genesys.com/discussion/blocking-inbound-anonymous-callers ; built-in variables `Call.Ani`, `Call.RemoteName` documented, no attestation/verstat variable exists. https://help.genesys.cloud/articles/architect-default-variables/
- AppFoundry accelerator "Blacklisting Phone Numbers" (Community/blueprint): Data Table "Blacklist" + Workflow + Trigger on inbound call + Data Action "Disconnect Interaction" (Admin > Integrations) calling the Public API; cost not stated. https://appfoundry.genesys.com/filter/genesyscloud/listing/613d7237-d637-4917-a347-4ff6f58f7ff4 ; Genesys' Vishwa Mudigonda (08-05-2024) points to the ANI-blacklist blueprint at https://developer.genesys.cloud/blueprints/ani-blacklist/ (page did not render). https://community.genesys.com/discussion/how-to-block-a-number-to-a-agents-phone-number-directly
- Reading SIP identity headers: "Get SIP Headers" action (inbound/in-queue/secure call flows) returns BYOC Cloud SIP headers from the initial INVITE into a JSON variable; up to 10 named headers or "All SIP Headers"; max 5 successful invocations per flow. https://help.genesys.cloud/articles/get-sip-headers-action/ ; "Get Raw SIP Headers" returns a string, BYOC Cloud only, initial INVITE only, 3-invocation cap, errors ActionInvocationLimitExceeded / NoSipHeadersExist. https://help.genesys.cloud/?p=313899 . Whether `Identity` / `verstat` / `P-Asserted-Identity` are actually present depends on what the BYOC carrier forwards — NOT DOCUMENTED by Genesys; GCV (non-BYOC) has no header access documented.
- Available actions are therefore whatever the flow does: disconnect, play message, route elsewhere. No "label", no "press 1" screening documented natively.

**(b) Manual block-list scope**
- Scope: per inbound flow (collection) or org-wide via a Data Table referenced by many flows; edited by anyone with Architect flow/Data Table permissions (Admin > Architect > Data Tables, or Menu > Orchestration > Orchestration Assets > Data Tables; permission "Architect > Datatable"). https://help.genesys.cloud/?p=159786
- No native per-user/per-DID block; blocking a number calling an agent's DID directly needs a custom workflow + data action (community, Aug 2024). https://community.genesys.com/discussion/how-to-block-a-number-to-a-agents-phone-number-directly
- Caps: NOT DOCUMENTED (no data-table row cap on the data-table page). Anonymous rejection: via `Call.RemoteName` decision only (see (a)).
- API: the blueprint uses Public API calls (trigger → workflow → data table → conversation disconnect) but exact paths did not render; NOT DOCUMENTED here.

**(c) Outbound reputation tools**
- None built in. STIR/SHAKEN article: customers should "Register their numbers with Free Caller Registry" and the key analytics vendors "First Orion, Hiya, and TNS"; labelling is done by terminating carriers' analytics. https://help.genesys.cloud/articles/genesys-cloud-support-of-the-stir-shaken-mandate/
- Genesys employee Jason Kleitz (08-06-2024): "Genesys does everything that they can to make sure that outgoing calls are valid"; remedy is freecallerregistry.com. https://community.genesys.com/discussion/a-customer-dialing-in-his-number-is-coming-as-potential-spam
- Genesys' Robert Wakefield-Carl (Feb 2022) suggests third parties dnc.com and calleridreputation.com; no Genesys-provided reputation dashboard. https://community.genesys.com/discussion/reputation-managementspam-flag-mitigation
- Jan–Feb 2026 thread: configuring caller ID in queue/campaign "is necessary but not sufficient"; Genesys only signals the ANI; number must be allowed on the Edge/trunk, registered with the carrier, signed by the provider, and registered with First Orion (T-Mobile), Hiya (AT&T), TNS (Verizon/US Cellular); Genesys does not register numbers for you. https://community.genesys.com/discussion/spam-mislabeling-on-outbound-calling
- CNAM: GCV passes Calling Name + Calling Address, but display needs LIDB entries; customer compiles list of GCV US/CA DIDs + names (15 chars max) and sends to GCV support, who load multiple LIDBs; toll-free "not widely supported". https://help.genesys.cloud/faqs/i-have-configured-genesys-cloud-voice-to-display-our-company-name-and-phone-number-as-the-caller-id-however-in-some-cases-only-the-phone-number-appears-is-there-somet/
- Caller ID config: Admin > Telephony > Trunks > (trunk) > Calling section, with prioritised sources and "Suppress User Name". https://help.genesys.cloud/articles/configure-caller-id/ ; Jan 26 2026 announcement: users pick outbound caller ID from admin-approved lists instead of trunk-precedence default. https://help.genesys.cloud/announcements/genesys-cloud/caller-id-improvements-for-outbound-calls/
- Trunk identity header: Admin > Telephony > Trunks > External Trunks > Protocol > "Asserted Identity Header" = P-Asserted-Identity / First Diversion Entry / Remote-Party-ID; Diversion Method + Max Diversion Entries. https://help.genesys.cloud/articles/configure-headerinvite-settings/
- Remediation: only via carrier/analytics vendors; no Genesys tool.

**(d) STIR/SHAKEN**
- GCV native numbers: Full Attestation (A). Third-party/BYOC numbers routed through GCV: Partial (B) "as GCV can authenticate the customer but cannot verify ownership of third-party numbers". BYOC customers "need to consult with their carrier about how their calls will be signed". Only SIP-originated calls are signed (TDM loses signatures). Labelling impact: "Potentially, but not likely initially." https://help.genesys.cloud/articles/genesys-cloud-support-of-the-stir-shaken-mandate/
- Verified-call indicator to agents: none ("As far as I know, no"). https://community.genesys.com/discussion/stirshaken-attestation-for-inbound-calls

**(e) Plan tier / price**
- CX 1 $75, CX 2 $115, CX 3 $155, CX 4 $240 per user/month (annual); Genesys Cloud Voice is a usage-based add-on or BYOC with a free monthly minute allotment; no spam/caller-ID feature listed on pricing. https://www.genesys.com/pricing
- Third-party per-minute figures (inbound DID $0.009, outbound $0.0119) are from an aggregator, not Genesys: https://www.platform28.com/blog/genesys-cloud-pricing-guide
- Blocking blueprint/accelerator: cost NOT DOCUMENTED.

**(f) Admin hierarchy**
- Admin > Architect (flows) and Admin > Architect > Data Tables (Menu > Orchestration > Orchestration Assets > Data Tables). https://help.genesys.cloud/?p=159786 ; Admin > Integrations (Disconnect Interaction data action) https://appfoundry.genesys.com/filter/genesyscloud/listing/613d7237-d637-4917-a347-4ff6f58f7ff4 ; Admin > Telephony > Trunks (caller ID, identity headers). https://help.genesys.cloud/articles/configure-caller-id/

---

## 2. Aircall

**(a) Inbound spam detection + actions**
- No automatic spam detection or "suspected spam" label documented in the help center; the only inbound tool is the manual Blocklist. When a blocklisted number calls any Aircall line, "an automated message will notify the caller that the number is unavailable." https://support.aircall.io/hc/en-gb/articles/10375395538077
- Marketing page describes blocklisted numbers as "an agent-controlled list of spam or otherwise unwanted numbers"; no detection engine named. https://aircall.io/call-center-software-features/blacklist-numbers/
- Detection method (analytics/verstat/third party): NOT DOCUMENTED. Actions: block only (no label, no voicemail, no press-1 screening documented).

**(b) Manual block-list scope**
- Company-wide: applies to all Aircall lines. Dashboard > Call settings > Blocked numbers > Add a blocked number (country code + number). One number at a time; no bulk add; no ranges (city/country); anonymous numbers "cannot be blocked through the Aircall Dashboard, and Aircall Support cannot block them either"; unsupported formats (e.g. +808) only via a support ticket. https://support.aircall.io/hc/en-gb/articles/10375395538077 ; https://support.aircall.io/hc/en-gb/articles/16333329060381-Why-can-I-not-block-a-certain-number
- Who edits: "Admins can add or delete blocklisted numbers at any time directly from the Aircall dashboard." https://aircall.io/call-center-software-features/blacklist-numbers/
- Cap: NOT DOCUMENTED. Anonymous-call rejection: not possible (above).
- API: Public API v1 reference lists User/Team/Call/Number/Contact/Tag/Webhook/etc. — no blocked-numbers endpoint. https://developers.aircall.io/api-references

**(c) Outbound reputation tools**
- Aircall "has no direct control over spam databases or the removal of spam labels"; advisory only (review patterns, split volume across numbers, avoid repeated daily calls, leave voicemails, opted-in contacts, DNC). Recommends registering with Free Caller Registry, First Orion (T-Mobile), TNS (Verizon/Sprint/US Cellular), Hiya (AT&T). https://support.aircall.io/hc/en-gb/articles/10375395455261
- CNAM: US numbers only; request via Customer Support with business details; Porting Team submits to carriers; no cost; trial accounts ineligible; 15 chars incl. spaces, must start with a letter; display not guaranteed and no post-approval troubleshooting. https://support.aircall.io/en-gb/articles/10375395828253
- Reputation dashboard / branded calling / remediation: NOT DOCUMENTED.

**(d) STIR/SHAKEN**
- Applied to all US and Canada domestic calls since 1 July 2021; every call gets at least B attestation, "many" get A; also France MAN (ARCEP-assigned ranges in Aircall's name). Verified-call indicator in Aircall UI: NOT DOCUMENTED. https://support.aircall.io/hc/en-gb/articles/10375354006173-STIR-SHAKEN-attestation-U-S-only

**(e) Plan tier / price**
- Plans: Essentials, Professional, Custom; USD prices not rendered; blocklist/CNAM not listed against any tier → tier NOT DOCUMENTED. https://aircall.io/pricing/

**(f) Admin hierarchy**
- Dashboard > Call settings > Blocked numbers (admin). https://support.aircall.io/hc/en-gb/articles/10375395538077 ; CNAM via support ticket, not self-serve. https://support.aircall.io/en-gb/articles/10375395828253

---

## 3. JustCall

**(a) Inbound spam detection + actions**
- No automatic inbound spam detection/labelling in the help center; inbound protection = Restricted Contacts "Blacklist: Blocks all incoming communication (calls and messages)". https://help.justcall.io/en/articles/1553068-how-to-block-blacklist-a-contact
- Block from Call Logs: Call Logs > entry > Call Details > kebab > "Block Contact"; "Going forward, you will not be able to make or receive calls from this number." What the caller hears: NOT DOCUMENTED. https://help.justcall.io/en/articles/5290705-blacklist-a-number-from-the-call-logs-section
- Detection vendors / verstat / labels: NOT DOCUMENTED.

**(b) Manual block-list scope**
- Restricted Contacts (Blacklist / Do Not Dial / Do Not Message) at Dashboard > Contacts > Restricted Contacts > Add Restricted Contact; export button. Roles that can edit: NOT DOCUMENTED. https://help.justcall.io/en/articles/1553068-how-to-block-blacklist-a-contact
- Bulk: Contacts > Add Blacklist contacts > CSV upload with column mapping; add to DNM/DNC/Blacklist. Caps: NOT DOCUMENTED. https://help.justcall.io/en/articles/6886208-how-to-add-contacts-to-blacklist-in-bulk
- API: `POST /v2.1/contacts/blacklist/bulk` ("Add one or more contact(s) to DND, DNM, and/or Blacklist"; skips invalid/duplicates), `GET /v2.1/contacts/blacklist`, `POST /v2.1/sales-dialer/contacts/dnca/bulk`. https://developer.justcall.io/llms.txt ; the API describes it as a "global blacklist" (account-wide). https://developer.justcall.io/changelog/api-updates-february-2025
- Anonymous-call rejection: NOT DOCUMENTED.

**(c) Outbound reputation tools**
- Compliance Center (profile icon > Compliance Center; app.justcall.io/app/compliance-center) handles STIR/SHAKEN, A2P 10DLC, CNAM, toll-free verification; one Business Profile per account; STIR/SHAKEN auto-submitted on profile approval (3–4 days); CNAM 2–3 days. https://help.justcall.io/en/articles/7003262-compliance-center-in-justcall
- CNAM: US local numbers only (no toll-free/Canada); 15 chars, starts with letter; approval 2–3 business days, propagation 2–4 weeks; no additional cost; one CNAM per number. https://help.justcall.io/en/articles/15516658-how-to-successfully-register-and-manage-cnam-caller-id-name-for-your-justcall-phone-numbers ; https://help.justcall.io/en/articles/6741133-cnam-for-your-justcall-number
- Branded Calling: limited beta, not self-serve, via CSM; brand name + call reason up to 32 chars on US mobiles. Number Health (Sales Dialer users) statuses Healthy / At Risk / Learning on Phone Numbers page; replace numbers as last resort; bundled numbers get one free replacement/month. Third-party registries listed: Free Caller Registry, calltransparency.com (First Orion/T-Mobile), reportarobocall.com/trf (TNS), Hiya, Truecaller. https://help.justcall.io/en/articles/6427459-avoid-spam-on-your-justcall-numbers-calls-and-sms
- Product page adds "Mitigating Risk" status, SalesPro-only Number Health, recommended ceiling 70–100 calls/day/number, 45+ day gaps between campaign changes. https://justcall.io/product/caller-id/

**(d) STIR/SHAKEN**
- Without registration, US calls get "B-level (Partial) Attestation"; registration "improves attestation strength". https://help.justcall.io/en/articles/6427459-avoid-spam-on-your-justcall-numbers-calls-and-sms
- Blog claims A-level attestation for numbers provisioned to the account after Compliance Center registration. https://justcall.io/blog/stir-shaken-compliance.html
- Verified-call indicator in JustCall UI: NOT DOCUMENTED (product page only says authenticated numbers "carry a verified status that carriers and call-screening apps recognize"). https://justcall.io/product/caller-id/

**(e) Plan tier / price**
- Team $29, Pro $49, Pro Plus $89 /user/month (annual); Business (custom, min 10); SalesPro (custom, min 2) — "Number Health" listed under SalesPro only; blacklist/CNAM/STIR-SHAKEN not itemised by tier. https://justcall.io/pricing/ ; CNAM "available across all JustCall plans". https://justcall.io/product/caller-id/

**(f) Admin hierarchy**
- Contacts > Restricted Contacts; Call Logs > Call Details > Block Contact; profile menu > Compliance Center; Sales Dialer > Phone Numbers (Number Health). (URLs as above.)

---

## 4. OpenPhone (now "Quo")

**(a) Inbound spam detection + actions**
- Spam detection (open beta, all plans, web/desktop/iOS/Android): "automatic spam labeling" flags calls as "potential spam" before pickup, shown as an indicator in the conversation list and header; toggle on/off per phone number in the number's settings; user then answers, ignores, or blocks. https://support.quo.com/core-concepts/calling/receiving-calls
- Search-snippet of the same support site: "Filter spam calls" toggle — filtered calls stay in call history, no missed-call/voicemail notifications. (snippet source page: https://support.quo.com/core-concepts/calling/receiving-calls)
- Detection method / vendor: NOT DOCUMENTED. Marketing: Caller ID "flags calls marked as 'Spam Likely'", auto-attendant "blocks robocallers", Sona AI receptionist screens calls. https://www.quo.com/product/call-management/call-screening
- Actions: label, block, IVR; "send to voicemail"/"press 1" not documented.

**(b) Manual block-list scope**
- Workspace-wide: "Numbers blocked by any team member protect the entire workspace"; "Workspace admins can manage the blocklist for all team members." Block from a conversation (… > Block; mobile long-press > Block sender) or Settings > Blocklist > Add number. "There's no limit to the number of contacts you can block." Blocked callers get no notification; calls "may go to voicemail or seem to ring", but cannot reach voicemail. Unblock via Settings > Blocklist > … > Unblock number. https://support.quo.com/core-concepts/contacts/blocking
- Anonymous-call rejection: NOT DOCUMENTED. API: endpoint groups are Calls, Contacts, Conversations, Messages, Phone Numbers, Tasks, Users, Webhooks, Organization — no blocklist endpoint. https://www.quo.com/docs/llms.txt

**(c) Outbound reputation tools**
- Trust Center: Settings > Trust Center > "Clear Scam Likely labeling" — submit business number(s), legal name, address, provider (Quo), Tax ID; pushed to T-Mobile, Verizon, AT&T, Sprint, US Cellular; also Free Caller Registry; Canadian numbers via Hiya support portal; labels clear in days–weeks; annual renewal, monthly reputation monitoring, best-practice calling patterns. CNAM: NOT DOCUMENTED in this article. https://support.quo.com/core-concepts/calling/clear-spam-labels
- Accounts created after 16 Jul 2025 get a streamlined carrier-registration guide; approved profiles auto-associate newly purchased numbers. https://www.quo.com/blog/stir-shaken/
- Reputation dashboard / branded calling: NOT DOCUMENTED.

**(d) STIR/SHAKEN**
- "Any Quo (formerly OpenPhone) customers that register their business phone number(s) with the FCC receive A-level attestation"; recipient's carrier "may even present a trust indicator like 'Caller Verified'". Attestation for unregistered numbers: NOT DOCUMENTED. Indicator inside Quo: NOT DOCUMENTED. https://www.quo.com/blog/stir-shaken/ ; https://support.quo.com/core-concepts/calling/clear-spam-labels

**(e) Plan tier / price**
- Starter $15 (annual)/$19 (monthly), Business $23/$33, Scale $35/$47 per user/month; Sona AI on all plans; TCR messaging registration $19.50 one-time + $1.50–$3/mo; spam detection available on all plans (beta); Trust Center/carrier registration cost: NOT DOCUMENTED. https://www.quo.com/pricing ; https://support.quo.com/core-concepts/calling/receiving-calls

**(f) Admin hierarchy**
- Settings > Blocklist (workspace); per-number settings > spam detection toggle; Settings > Trust Center > Clear Scam Likely labeling. (URLs above.)

---

## 5. Ooma Office

**(a) Inbound spam detection + actions**
- "Block suspected spammers" (Ooma Office Pro): list "Powered by Nomorobo … widely reported as being sources of spam and robocalls"; Settings > System > Call Blocking tab; handling options: play busy tone, continuous ringing, or send to voicemail. https://www.ooma.com/small-business-phone-systems/how-to/how-to-block-calls-from-suspected-spammers/
- Marketing "Enhanced Call Blocking": screens against "more than 2 million known and verified robocall numbers", blocked calls never ring; Private Number calls can be blocked or sent to voicemail; call screening (caller records name) as extra layer. https://www.ooma.com/small-business-phone-systems/enhanced-call-blocking/
- "Suspected spam" label on the phone display: NOT DOCUMENTED. Community Blacklist / Known-spammer list is documented only for Ooma Home (Telo): https://support.ooma.com/home/known-spammer-call-blocking/ — for Office: NOT DOCUMENTED.
- Virtual Receptionist recommended as robocall defence (bots can't navigate the menu). https://www.ooma.com/small-business-phone-systems/faqs/how-can-i-block-unwanted-calls/

**(b) Manual block-list scope**
- Account-wide admin block list: "block specific phone numbers from reaching any extension", up to 1,000 numbers; caller hears a fast busy and the call is not logged. Add from Settings > System > Call Blocking or from Call Logs. https://www.ooma.com/small-business-phone-systems/features-support/call-blocking-overview/ ; https://www.ooma.com/small-business-phone-systems/faqs/how-can-i-block-unwanted-calls/
- Enable: Settings > System > Call Blocking > "Block numbers from Block List and play a busy tone". https://www.ooma.com/small-business-phone-systems/how-to/how-to-enable-the-call-block-list/
- Bulk: BULK ACTIONS > CSV template import (add-to or overwrite). https://www.ooma.com/small-business-phone-systems/how-to/how-to-add-numbers-to-the-call-block-list-in-bulk/
- User contribution (Early Access): Settings > System > General > "Allow users to modify shared lists" lets users add to the shared speed dial and block list. https://www.ooma.com/small-business-phone-systems/how-to/how-to-let-users-add-numbers-to-shared-lists/
- Anonymous rejection: Settings > System > Call Blocking > "Block anonymous calls and play a busy tone" (admin). https://www.ooma.com/small-business-phone-systems/how-to/how-to-block-anonymous-calls/
- Per-user personal blacklist for Office: NOT DOCUMENTED. API: NOT DOCUMENTED.

**(c) Outbound reputation tools**
- CNAM: Ooma provisions CNAM from the account name through several carrier/CNAM providers (~5 business days + 2 weeks propagation); custom caller-ID name change is a one-time $19.99 charge (documented on the Home support page). https://support.ooma.com/home/outbound-caller-id-name-cnam-display/ ; Office Manager > Account > "Caller-ID Name" (15 chars) only changes what other Ooma subscribers see; external change via Customer Care (search snippet of the retired WeWork support page, not fetchable): http://wework-support.ooma.com/us/en/changing-your-caller-id-name
- Free Caller Registry / analytics registration / reputation dashboard / remediation: NOT DOCUMENTED.

**(d) STIR/SHAKEN**
- NOT DOCUMENTED on Ooma Office support pages. Forum thread contains no Ooma staff statement; only an SEC 10-K reference and a Feb 2022 user report that "STIR/shaken is not working". https://forums.ooma.com/viewtopic.php?t=22011&start=20

**(e) Plan tier / price**
- Essentials $19.95 (no Enhanced Call Blocking), Pro $24.95, Pro Plus $29.95, Enterprise custom (per user/month). https://www.ooma.com/small-business-phone-systems/enhanced-call-blocking/ ; suspected-spammer blocking carries the PRO badge. https://www.ooma.com/small-business-phone-systems/how-to/how-to-block-calls-from-suspected-spammers/ ; basic block list + anonymous block show no tier badge. https://www.ooma.com/small-business-phone-systems/how-to/how-to-enable-the-call-block-list/

**(f) Admin hierarchy**
- office.ooma.com (admin) > Settings > System > Call Blocking tab (block list, anonymous, suspected spammers, bulk); Settings > System > General ("Allow users to modify shared lists"); Dashboard > Call Logs (quick block). (URLs above.)

---

## 6. Grasshopper (GoTo)

**(a) Inbound spam detection + actions**
- No automatic spam detection; Grasshopper's own blog tells customers to "use the call blocking tools provided by your phone carrier, such as Verizon's Call Filter or AT&T's Call Protect", and that its security team "work[s] directly with our customers who report spam calls and assist[s] in blocking these numbers". https://grasshopper.com/blog/spam-calls-how-why-theyre-happening
- Anonymous callers: support article says callers with blocked caller ID can be asked to identify themselves first; "once they say their name, the call will go through" (search snippet; page is JS-only). https://support.grasshopper.com/help/can-i-stop-unknown-phone-numbers-from-calling-me
- Call Screening / Call Announce per forwarding number: "Press 1 to accept the call, press 2 to send the caller to voicemail". Path: Extensions > Edit > Edit forwarding number > "How should Grasshopper handle this number". https://docs.smith.ai/article/804vwxy9zv-how-to-disable-call-screening-on-grasshopper

**(b) Manual block-list scope**
- Block from call history/messages: legacy admin portal (Messages & Calls > More > Block Number), new admin portal (Blocked Numbers area), mobile app (info icon > Add to Blocked Numbers, or swipe), desktop app (Block this Number); account-wide; unblock via Unblock/Delete. Caps, caller experience, anonymous handling: NOT DOCUMENTED. https://support.grasshopper.com/help/block-a-phone-number
- Feature page: "Prevent spam and unwanted callers by blocking numbers from your call history." https://grasshopper.com/features/incoming-call-management
- API: NOT DOCUMENTED.

**(c) Outbound reputation tools**
- Only advice: register legitimate outbound calling scenarios in the Free Caller Registry to prevent spoofing. https://grasshopper.com/blog/spam-calls-how-why-theyre-happening
- CNAM management, reputation dashboard, remediation: NOT DOCUMENTED (GoTo Community thread on spam flagging exists but its content is shadow-DOM and did not render: https://community.goto.com/discussion/315324/how-can-i-prevent-my-grasshopper-calls-being-flagged-as-spam-or-robo-calls).

**(d) STIR/SHAKEN**
- NOT DOCUMENTED for Grasshopper.

**(e) Plan tier / price**
- True Solo $14, Solo Plus $25, Small Business $55 per month (annual); blocking/screening not itemised by plan. https://grasshopper.com/pricing (US-only page; fetched via text proxy). Add-ons on features page: extra numbers $9/mo, extensions $3/mo. https://grasshopper.com/features/incoming-call-management

**(f) Admin hierarchy**
- Admin portal > Blocked Numbers; Extensions > (extension) > forwarding number > handling (call screening). (URLs above.)

---

## Cross-vendor takeaways for MCM
- Only Ooma Office (Nomorobo list, Pro tier) and OpenPhone/Quo (beta "potential spam" label, per-number toggle) have an automatic inbound spam layer; Genesys, Aircall, JustCall, Grasshopper are manual-blocklist only.
- Nobody surfaces STIR/SHAKEN verstat to agents; Genesys only lets BYOC Cloud flows read raw INVITE headers.
- Block-list scope is company/workspace-wide everywhere; caps published only by Ooma (1,000); APIs only from JustCall (`/v2.1/contacts/blacklist`) and Genesys (DIY via data tables + disconnect).
- Outbound: attestation documented as A for provider-owned numbers by Genesys (GCV), JustCall (after registration), OpenPhone (after registration), "≥B, many A" for Aircall; every vendor punts reputation to Free Caller Registry / First Orion / Hiya / TNS; only JustCall has a reputation dashboard (Number Health, SalesPro) and branded calling (beta).

## Sources
- https://help.genesys.cloud/articles/genesys-cloud-support-of-the-stir-shaken-mandate/
- https://help.genesys.cloud/?p=248274
- https://community.genesys.com/discussion/stirshaken-attestation-for-inbound-calls
- https://help.genesys.cloud/articles/block-incoming-calls-from-specific-numbers/
- https://community.genesys.com/discussion/blocking-numbers
- https://community.genesys.com/discussion/blocking-inbound-anonymous-callers
- https://community.genesys.com/discussion/how-to-block-a-number-to-a-agents-phone-number-directly
- https://help.genesys.cloud/articles/architect-default-variables/
- https://appfoundry.genesys.com/filter/genesyscloud/listing/613d7237-d637-4917-a347-4ff6f58f7ff4
- https://developer.genesys.cloud/blueprints/ani-blacklist/ (did not render)
- https://help.genesys.cloud/articles/get-sip-headers-action/
- https://help.genesys.cloud/?p=313899
- https://help.genesys.cloud/?p=159786
- https://help.genesys.cloud/articles/configure-headerinvite-settings/
- https://help.genesys.cloud/articles/configure-caller-id/
- https://help.genesys.cloud/announcements/genesys-cloud/caller-id-improvements-for-outbound-calls/
- https://help.genesys.cloud/faqs/i-have-configured-genesys-cloud-voice-to-display-our-company-name-and-phone-number-as-the-caller-id-however-in-some-cases-only-the-phone-number-appears-is-there-somet/
- https://community.genesys.com/discussion/reputation-managementspam-flag-mitigation
- https://community.genesys.com/discussion/spam-mislabeling-on-outbound-calling
- https://community.genesys.com/discussion/a-customer-dialing-in-his-number-is-coming-as-potential-spam
- https://community.genesys.com/digestviewer29/viewthread?GroupId=19&MessageKey=cf0ed0e9-f76c-4672-8600-8c6d00fcb8a7&CommunityKey=bab95e9c-6bbe-4a13-8ade-8ec0faf733d4&tab=digestviewer
- https://www.genesys.com/pricing
- https://www.platform28.com/blog/genesys-cloud-pricing-guide
- https://support.aircall.io/hc/en-gb/articles/10375395538077
- https://support.aircall.io/hc/en-gb/articles/16333329060381-Why-can-I-not-block-a-certain-number
- https://aircall.io/call-center-software-features/blacklist-numbers/
- https://support.aircall.io/hc/en-gb/articles/10375395455261
- https://support.aircall.io/en-gb/articles/10375395828253
- https://support.aircall.io/hc/en-gb/articles/10375354006173-STIR-SHAKEN-attestation-U-S-only
- https://developers.aircall.io/api-references
- https://aircall.io/pricing/
- https://help.justcall.io/en/articles/1553068-how-to-block-blacklist-a-contact
- https://help.justcall.io/en/articles/5290705-blacklist-a-number-from-the-call-logs-section
- https://help.justcall.io/en/articles/6886208-how-to-add-contacts-to-blacklist-in-bulk
- https://developer.justcall.io/llms.txt
- https://developer.justcall.io/changelog/api-updates-february-2025
- https://help.justcall.io/en/articles/7003262-compliance-center-in-justcall
- https://help.justcall.io/en/articles/6427459-avoid-spam-on-your-justcall-numbers-calls-and-sms
- https://help.justcall.io/en/articles/15516658-how-to-successfully-register-and-manage-cnam-caller-id-name-for-your-justcall-phone-numbers
- https://help.justcall.io/en/articles/6741133-cnam-for-your-justcall-number
- https://justcall.io/product/caller-id/
- https://justcall.io/blog/stir-shaken-compliance.html
- https://justcall.io/pricing/
- https://support.quo.com/core-concepts/calling/receiving-calls
- https://support.quo.com/core-concepts/contacts/blocking
- https://support.quo.com/core-concepts/calling/clear-spam-labels
- https://www.quo.com/blog/stir-shaken/
- https://www.quo.com/product/call-management/call-screening
- https://www.quo.com/pricing
- https://www.quo.com/docs/llms.txt
- https://www.ooma.com/small-business-phone-systems/how-to/how-to-block-calls-from-suspected-spammers/
- https://www.ooma.com/small-business-phone-systems/enhanced-call-blocking/
- https://www.ooma.com/small-business-phone-systems/features-support/call-blocking-overview/
- https://www.ooma.com/small-business-phone-systems/faqs/how-can-i-block-unwanted-calls/
- https://www.ooma.com/small-business-phone-systems/how-to/how-to-enable-the-call-block-list/
- https://www.ooma.com/small-business-phone-systems/how-to/how-to-add-numbers-to-the-call-block-list-in-bulk/
- https://www.ooma.com/small-business-phone-systems/how-to/how-to-let-users-add-numbers-to-shared-lists/
- https://www.ooma.com/small-business-phone-systems/how-to/how-to-block-anonymous-calls/
- https://www.ooma.com/blog/business/how-to-block-spam-calls-unwanted-numbers/
- https://support.ooma.com/home/known-spammer-call-blocking/
- https://support.ooma.com/home/outbound-caller-id-name-cnam-display/
- http://wework-support.ooma.com/us/en/changing-your-caller-id-name (snippet only; host no longer resolves)
- https://forums.ooma.com/viewtopic.php?t=22011&start=20
- https://support.grasshopper.com/help/block-a-phone-number
- https://support.grasshopper.com/help/can-i-stop-unknown-phone-numbers-from-calling-me (snippet only)
- https://grasshopper.com/features/incoming-call-management
- https://grasshopper.com/blog/spam-calls-how-why-theyre-happening
- https://docs.smith.ai/article/804vwxy9zv-how-to-disable-call-screening-on-grasshopper
- https://grasshopper.com/pricing
- https://community.goto.com/discussion/315324/how-can-i-prevent-my-grasshopper-calls-being-flagged-as-spam-or-robo-calls (did not render)
