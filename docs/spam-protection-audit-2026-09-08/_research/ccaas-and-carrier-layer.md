# SPAM / Robocall Protection — Vendor Research Report (8 Sep 2026)

Method notes: vendor doc pages were fetched directly where possible. Talkdesk KB is Cloudflare-gated (fetched via browser). Five9's docs portal (Zoomin, JS-only), Five9 Community (Salesforce, JS-only) and help.twilio.com articles (JS-only) could not be rendered; where a claim depends on those, it is marked NOT DOCUMENTED (unretrievable). The web-search budget ran out before NICE/Five9 inbound-verstat and Twilio add-on pricing could be re-queried.

---

## PART 1 — CCaaS vendors

### Five9

- **(a) Inbound spam detection / actions:** No native inbound spam-scoring or STIR/SHAKEN-verstat-based screening is documented. The only documented inbound block method is an IVR script condition on `Call.ANI` that hangs up on listed ANIs (Five9 Community article "Administrator | Block a Number from IVR" — page is JS-only; content known from search snippet: "configuring the Five9 IVR Script attached to the inbound campaign… changing the Variable to 'Call.ANI'… the IVR will automatically hang up"). Actions: block (hang-up) only; label/voicemail/screen NOT DOCUMENTED. — https://community.five9.com/s/article/Administrator-Block-a-Number-from-IVR?language=en_US ; https://www.five9.com/faq/what-is-a-spam-call (marketing FAQ: "call screening, ANI validation and CRM integration")
- **(b) Manual block list scope:** Scope = per inbound campaign IVR script (one script per campaign); editor = Administrator (IVR script permission); caps NOT DOCUMENTED. Five9's DNC list is outbound-only ("a list of phone numbers that the system is not allowed to dial"). — https://community.five9.com/s/article/Administrator-Block-a-Number-from-IVR?language=en_US ; https://documentation.five9.com/bundle/basic-admin/page/basic-admin/domain-settings/managing-do-not-call-lists.htm
- **(c) Outbound reputation tools:** "Five9 Number Reputation Management" (announced 20 Jun 2023): "safeguard the reputation of your phone numbers… protection against call blocking and automated remediation for labeled numbers", "continuous monitoring"; registration "with the major wireless carriers and analytics engines via Five9". Partner is Numeracle (Numeracle Entity Identity Management is on the Five9 CX Marketplace; Numeracle press release Jul 2022). Branded calling: via Numeracle marketplace app ("call blocking and labeling prevention and correction, plus branded calling"). Number rotation: NOT DOCUMENTED as a product feature. Dedicated docs bundle exists ("Understanding Number Reputation Management") but is JS-only. — https://www.five9.com/blog/five9-introduces-powerful-new-features-amplifying-digital-engagement-iva-experience-and ; https://www.five9.com/resources/five9-number-reputation-management ; https://www.numeracle.com/press-releases/numeracle-announces-partnership-with-five9-as-a-sponsor-at-five9-cx-summit ; https://documentation.five9.com/bundle/number-reputation/page/number-reputation/intro/_ch-overview.htm
- **(d) STIR/SHAKEN:** "Five9 Certified Caller" (Neustar): customers "using Five9-provided phone numbers and placing calls to the PSTN network will be automatically compliant… with no extra cost or action required to achieve A-level attestation". Attestation for customer-owned/BYOC numbers: NOT DOCUMENTED. Inbound verstat exposure: NOT DOCUMENTED. Verified-call indicator: only the generic statement in the Numeracle FAQ PDF hosted on the Five9 marketplace ("Attested calls currently do not show an attestation level"). — https://www.five9.com/news/news-releases/stirshaken ; https://www.five9.com/resources/five9_certified_caller ; https://marketplace.five9.com/s/sfsites/c/cms/delivery/media/MC2XTFJA5SMNG5RJRHGDOE5RHUOU?recordId=01t3r000008qe1s&buyerId=3K03r0000000001
- **(e) Plan tier / price:** Plans: Digital $119, Core $159 per concurrent user/month; Plus/Pro/Enterprise "Contact Sales"; all five include "Dialer" and "Blended Inbound/Outbound". Number Reputation Management price: NOT DOCUMENTED (quote-only; "Get a quote"). STIR/SHAKEN A-level: "no extra cost". — https://www.five9.com/pricing ; https://www.five9.com/resources/five9-number-reputation-management ; https://www.five9.com/news/news-releases/stirshaken
- **(f) Admin hierarchy:** Inbound block = Administrator app → IVR Scripts (per campaign). DNC = Administrator app → Contacts / Domain Settings. NRM console location: NOT DOCUMENTED (docs bundle unretrievable). — https://documentation.five9.com/bundle/basic-admin/page/basic-admin/domain-settings/managing-do-not-call-lists.htm

### Talkdesk

- **(a) Inbound spam detection / actions:** Two mechanisms. (1) Admin **Blocklist**: "bots, spam callers, or any other unsolicited number on your list is blocked when it tries to call your company" (action: block). (2) **Talkdesk Identity – Phone Validation / Spoofing Detection** (paid): Studio "Validate Phone (Voice)" component returns a fraud score (0–100: "<75% Safe, 75–85% Suspicious, >=85% High-risk"), Line Type, Spammer ("recently been reported for spam or harassing calls/texts"), Risky, Recent Abuse, DNC, Leaked, VOIP, and a **Spoofing detection** status derived from STIR/SHAKEN attestation ("Safe = A, Suspicious = B, High risk = C, N/A = no attestation"; Talkdesk GCN adds "PASSED"/"FAILED" verification). Result is shown to the agent in the Conversations "Identity" tab and can drive Studio routing ("Fraud score can be used for routing or escalation"). — https://support.talkdesk.com/hc/en-us/articles/203219845-Compiling-a-Blocklist-of-Phone-Numbers ; https://support.talkdesk.com/hc/en-us/articles/6810476167963-Spoofing-detection-based-on-the-SHAKEN-STIR-protocol-Overview ; https://support.talkdesk.com/hc/en-us/articles/9258600813595-Phone-Validation-FAQ ; https://studio.talkdesk.com/docs/validate-phone-voice ; https://docs.talkdesk.com/docs/phone-validation-api
- **(b) Manual block list scope:** Account-wide (company). Edited by Administrator at Admin → Preferences → General Settings → "Blocklist" → "Add phone number"; remove with "x". Per-user or per-number/queue lists: NOT DOCUMENTED. Cap: NOT DOCUMENTED. — https://support.talkdesk.com/hc/en-us/articles/203219845-Compiling-a-Blocklist-of-Phone-Numbers
- **(c) Outbound reputation tools:** No Talkdesk-run registration/monitoring/remediation product. KB states "Talkdesk cannot: Remove spam labels assigned by carriers… Modify third-party spam databases" and tells customers to self-register with "Free Caller Registry, Hiya, First Orion, TNS". Recommended practices include "Multiple Caller IDs: Cycle through a set of valid caller IDs", local presence, CNAM, "Register your number with major caller ID reputation registries". Branded calling: mentioned only as a concept ("CNAM, Branded Calling, or Verified Caller IDs… may improve caller recognition"); no Talkdesk product page. Dashboards: NOT DOCUMENTED. — https://support.talkdesk.com/hc/en-us/articles/53477117627803-Understanding-Outbound-Spam-Labeling-and-Caller-Reputation ; https://support.talkdesk.com/hc/en-us/articles/7328431188891-How-to-Reduce-the-Likelihood-of-Outbound-Calls-Being-Flagged-as-SPAM
- **(d) STIR/SHAKEN:** "All purchased Talkdesk numbers… are automatically partially verified (B)". Full A: submit business_profile_info.xlsx + 1–2 representatives via Customer Care case; "usually takes between 24h to 48h"; then "all US-based phone numbers in your account… signed with full attestation". Verified Caller IDs (non-ported external numbers): "full attestation… is not possible. The highest classification… will be partial attestation (B)"; porting via LNP enables A. BYOC: "reach out to your originating carrier". Indicator: A "may be accompanied by a 'Verified' qualifier and/or… a green check mark". Inbound verification exposed via Identity Spoofing Detection (see a). — https://support.talkdesk.com/hc/en-us/articles/4403164259995-SHAKEN-STIR-US ; https://support.talkdesk.com/hc/en-us/articles/53003830256923-Understanding-Verified-Caller-IDs-VCIDs-Setup-Considerations-and-Permanent-Solutions ; https://www.talkdesk.com/blog/stir-shaken/
- **(e) Plan tier / price:** Digital Essentials $85, Voice Essentials $105, Elite $165, Industry Experience Clouds $225 per user/month. Blocklist and B/A attestation registration: no fee documented. Talkdesk Identity / Validate Phone is a paid add-on: "This component has associated usage costs… contact your Talkdesk representative"; USD price NOT DOCUMENTED. — https://www.talkdesk.com/pricing/ ; https://studio.talkdesk.com/docs/validate-phone-voice
- **(f) Admin hierarchy:** Blocklist: Admin → Preferences → General Settings → Blocklist. STIR/SHAKEN A: support case (no self-serve UI). Spoofing/fraud: Studio flow (Validate Phone component) + Conversations app → Identity tab. — https://support.talkdesk.com/hc/en-us/articles/203219845-Compiling-a-Blocklist-of-Phone-Numbers ; https://support.talkdesk.com/hc/en-us/articles/6810476167963-Spoofing-detection-based-on-the-SHAKEN-STIR-protocol-Overview

### NICE CXone

- **(a) Inbound spam detection / actions:** No native spam scoring documented. NICE's 2021 blog said it was "planning to be able to also consume STIR/SHAKEN information… to identify calls coming into the NiCE CXone platform as signed or unsigned" and "handle calls of a suspicious nature in scripting"; no help-center page confirming a Studio verstat variable was found → NOT DOCUMENTED. Blocking is done by custom Studio scripts on the point of contact (POC); the "Blocked Calls" report refers only to port exhaustion ("blocked due to a lack of available ports"), not spam. — https://www.nice.com/blog/caller-id-authentication-robocalls-spoofing-and-what-stir-shaken-has-to-do-with-it ; https://help.nice-incontact.com/content/studio/fundamentals/fundamentals.htm ; https://help.nice-incontact.com/Content/reporting/datadownloadreports/reports/blockedcallsreport.htm
- **(b) Manual block list:** No admin-level inbound block list documented → NOT DOCUMENTED (script-based only). Call Suppression is outbound (Personal Connection calling-list column). — https://help.incontact.com/Content/ACD/Channels/AdditionalChannelFeatures/CallSuppression/SetUpCallSuppression.htm
- **(c) Outbound reputation tools:** Guidance in Proactive Voice: "Register your phone number with the major caller ID reputation registries", "Rotate the caller ID you use for outbound ACD skills periodically", "Obtain a local phone number for each region", "Keep your dialer drop rate under 3%". Branded calling: **Universal Call Branding** — "up to 32 characters on the recipient's mobile phone display", "available in the United States and internationally", ordered via Customer Community → Technical Services → Orders → Caller ID ("process automatically without a case"); CNAM orders need a manual case. No NICE-run registration/monitoring/remediation dashboard documented → NOT DOCUMENTED. — https://help.nicecxone.com/content/acd/channels/personalconnection/proactivevoice/proactivevoice.htm ; https://help.nicecxone.com/content/acd/channels/voice/universalcallbranding.htm
- **(d) STIR/SHAKEN:** "All US and US-territory outbound calls originating from NiCE CXone are signed"; minimum B, "elevated to A-level if using a validated Caller ID" (purchased through NICE, ported to NICE, or LOA confirmed by third-party validator). "NiCE CXone phone numbers and Cloud Connect numbers are updated in the attestation database weekly"; other owned numbers: email account rep, "one to two weeks". If NICE cannot sign, "underlying carriers sign them, usually with A-level". Verified indicator / inbound verstat: NOT DOCUMENTED. — https://help.nicecxone.com/content/acd/channels/voice/stirshakenattestation.htm ; https://www.nice.com/blog/caller-id-authentication-robocalls-spoofing-and-what-stir-shaken-has-to-do-with-it
- **(e) Plan tier / price:** STIR/SHAKEN: "There is no cost for you". Universal Call Branding / CNAM: enable via account representative; price NOT DOCUMENTED. Personal Connection tier/price: NOT DOCUMENTED (NICE pricing page not retrievable). — https://www.nice.com/blog/caller-id-authentication-robocalls-spoofing-and-what-stir-shaken-has-to-do-with-it ; https://help.nicecxone.com/content/acd/channels/voice/universalcallbranding.htm
- **(f) Admin hierarchy:** STIR/SHAKEN permissions: Admin → Security Settings → Roles and Permissions → ACD Configuration → Attestations. Branding: Customer Community orders portal. Help-center TOC: ACD → ACD Channels → Voice → "Add-On Voice Solutions" (STIR/SHAKEN A-Level Attestation, Universal Call Branding). — https://help.nicecxone.com/content/acd/channels/voice/stirshakenattestation.htm ; https://help.nicecxone.com/content/acd/channels/voice/voice.htm

---

## PART 2 — CPaaS / carrier layer

### Twilio

- **Voice Integrity:** Trust Hub product; "Register your phone numbers in order to: Remediate spam labels" and "Monitor phone number reputation (coming soon)"; numbers "registered with analytic engines for T-Mobile, Verizon, and AT&T" = "Verizon (TNS), T-Mobile (First Orion), and AT&T (Hiya)". Prereqs: approved Business Profile with EIN/DUNS, US address, authorized rep, https website, numbers assigned to the profile ("Only these assigned phone numbers can be registered"). Vetting "24 to 48 hours"; remediation "24 to 48 hours". Public Beta since 6 Apr 2023; "Twilio phone numbers via Trust Hub"; US only. **Price: NOT DOCUMENTED** (no figure on docs or US voice pricing page). — https://www.twilio.com/docs/voice/spam-monitoring-with-voiceintegrity ; https://www.twilio.com/docs/trust-hub/registrations/voice-integrity ; https://www.twilio.com/docs/voice/spam-monitoring-with-voiceintegrity/voice-integrity-onboarding ; https://www.twilio.com/en-us/blog/products/launches/public-beta-voice-integrity ; https://www.twilio.com/en-us/changelog/voice-integrity-for-spam-remediation-is-now-in-public-beta
- **SHAKEN/STIR attestation:** A = approved Business Profile + approved SHAKEN/STIR Trust Product + Twilio numbers assigned; B = approved profile/product without number assignment — "the highest level of attestation possible if a customer is using non-Twilio phone numbers" (BYOC); C = no/rejected profile. Vetting 24 h (profile) / 72 h (trust product). "easy to enable—and free". Deployed "in United States and France". Outbound attestation returned in StatusCallback as `StirStatus` (A/B/C/null, "ringing" and "in-progress"). — https://www.twilio.com/docs/voice/trusted-calling-with-shakenstir/shakenstir-onboarding ; https://www.twilio.com/docs/voice/trusted-calling-with-shakenstir ; https://www.twilio.com/en-us/trust/shaken-stir ; https://www.twilio.com/docs/voice/api/call-resource ; https://www.twilio.com/en-us/changelog/outbound-shaken-stir-attestation-in-statuscallbacks
- **Inbound verstat passing:** Yes. Incoming-call webhook carries `StirVerstat` (values `TN-Validation-Passed-A/B/C`, `TN-Validation-Failed-A/B/C`, `No-TN-Validation`, plus Diverted/Passthrough variants), optional `StirPassportToken`, and `CallToken` (URL-encoded JSON with `parentCallInfoToken` + `identityHeaderTokens`). Elastic SIP Trunking gets header `X-Twilio-VerStat`. "only present for incoming calls with SHAKEN PASSporT identity headers"; local numbers, US only. `StirVerstat` is passed through to `<Dial><Client>`; JS/mobile SDKs expose `isVerified`. Forwarding with `CallToken` preserves caller ID/attestation (From must match token or call is rejected). — https://www.twilio.com/docs/voice/trusted-calling-with-shakenstir ; https://www.twilio.com/en-us/changelog/twilio-performs-shaken-stir-verification-on-incoming-calls-to-yo ; https://www.twilio.com/docs/voice/api/call-resource
- **Inbound spam filtering:** No native filter. Pattern = Marketplace add-ons on the incoming-call webhook: Marchex Clean Call (`marchex_cleancall.result.result.recommendation` = BLOCK/ALLOW) and Nomorobo Spam Score (`nomorobo_spamscore.result.score` = 0/1) then TwiML `<Reject>`. Add-on prices: NOT DOCUMENTED (marketplace listing not retrievable). Flex blocking article (help.twilio.com) is JS-only. — https://www.twilio.com/en-us/blog/developers/tutorials/product/block-spam-calls-twilio-voice-node-js ; https://www.twilio.com/docs/marketplace ; https://support.twilio.com/hc/en-us/articles/360010708854-Blocking-Inbound-Calls-or-SMS-Messages-Within-Twilio-Flex
- **Branded Calling:** US Enhanced (GA): "company name, logo, and call reason" on T-Mobile and Verizon; requires SHAKEN/STIR enabled, primary Business Profile with EIN, Voice Integrity recommended; logo "32-bit BMP… 256x256"; approval "up to seven days"; "bills you only when the brand information is successfully delivered". US Basic (Public Beta): name only, 15 chars (Verizon) / 32 (T-Mobile), requires approved Voice Integrity instance and numbers registered with it. Non-US Basic (Beta): CA/DE/UK. **Price: $0.12 / call** (US voice pricing page). — https://www.twilio.com/docs/voice/branded-calling ; https://www.twilio.com/docs/voice/branded-calling/us-enhanced ; https://www.twilio.com/docs/voice/branded-calling/us-basic ; https://www.twilio.com/en-us/voice/pricing/us
- **CNAM (outbound listing):** Trust Hub CNAM Trust Product; US long-code Twilio numbers on a Business Profile with EIN/DUNS; toll-free and CA excluded; 15 chars; "48-72 hours to propagate"; "CNAM lookups incur additional charges". — https://www.twilio.com/docs/voice/brand-your-calls-using-cnam
- **Lookup v2 prices:** Line Type Intelligence $0.008/request; Caller Name (inbound caller identification) $0.01/request (US only); Identity Match $0.10; Line Status $0.007→$0.00385 tiered; Reassigned Number $0.02→$0.0015 tiered; SMS Pumping Risk $0.025 (ROW) / free (NAMER); **SIM Swap and Call Forwarding: "Contact sales"**. — https://www.twilio.com/en-us/lookup/pricing

### Telnyx

- **Inbound Call Screening (spam):** Three factors — "Number Reputation Database" (Nomorobo, YouMail, CallerAPI), "Number Validation", and SHAKEN/STIR (targets "Attestation C" and "Attestation Invalid"). Actions per number: **Reject** ("blocked at the network level… will not reach your servers") or **Flag**. Flagged delivery: From and P-Asserted-Identity display-name = "SPAM LIKELY", plus `X-Telnyx-Call-Screening: SPAM LIKELY`; Call Control webhook `call.initiated` includes `call_screening_result` (`spam_likely`, reputation score, attestation). Configure: Mission Control → My Numbers → number → Voice tab, or Numbers API. **Free since 17 Mar 2026.** WebRTC SDK-specific field: NOT DOCUMENTED (SIP headers reach WebRTC via the same INVITE). — https://support.telnyx.com/en/articles/8037040-inbound-call-screening ; https://telnyx.com/release-notes/inbound-call-screening-free
- **STIR/SHAKEN:** Telnyx-purchased numbers = A; non-Telnyx caller IDs = B ("port their numbers over… to receive an A attestation"); "no action required"; "will not incur additional charges". Inbound: `verstat` on P-Asserted-Identity — `TN-Validation-Passed` (A), `TN-Validation-Passed-B`, `TN-Validation-Passed-C`, `TN-Validation-Failed`, `No-TN-Validation`; requires connection `shaken_stir_enabled=true` and TCP/TLS transport ("not sent over UDP"). CDR field "Stir Shaken" = A/B/C/Unavailable/Invalid (since 3 Sep 2021). — https://support.telnyx.com/en/articles/5402969-stir-shaken-with-telnyx ; https://support.telnyx.com/en/articles/7421223-shaken-stir-parameters ; https://telnyx.com/release-notes/shaken-stir-attestation-in-cdr
- **Number Reputation (outbound):** spam_risk low/medium/high + maturity/connection/engagement/sentiment scores (0–100) + spam_category; batch remediation "up to 2,000 per request"; registration needs `loa_status=approved`; US only. Price: enterprise registration free; monitoring **$100/month per Enterprise**; fresh check **$0.10**, cached free; remediation **$1.00 per check**. "Verified Calls" is not a Telnyx product name → NOT DOCUMENTED. — https://developers.telnyx.com/docs/number-reputation/overview ; https://developers.telnyx.com/docs/number-reputation/pricing ; https://telnyx.com/products/number-reputation
- **Branded Calling:** name/logo/call reason on T-Mobile and Verizon, US-to-US mobile; Display Identity Record vetted; "$50 one-time plus $50 per month per brand"; **$0.075 per call**; GA 26 Jun 2026. — https://telnyx.com/products/branded-calling ; https://telnyx.com/release-notes/branded-calling-now-available
- **CNAM:** outbound listing free (15 chars; 12–72 h Telnyx numbers, 3–5 days carrier numbers; not toll-free/international); inbound CNAM lookup **$0.40/number/month**; CNAM dip via Number Lookup **$0.003/query**. — https://support.telnyx.com/en/articles/1130720-caller-id-outbound-vs-cnam ; https://telnyx.com/pricing/id-services-and-data ; https://support.telnyx.com/en/articles/1130656-set-up-inbound-caller-id-name-incoming

### Bandwidth

- **STIR/SHAKEN outbound:** direct enterprise customers' "US phone numbers assigned to you in your Bandwidth App… automatically signed with full or 'A' attestation"; attestation for non-Bandwidth numbers: NOT DOCUMENTED (Bandwidth "will continue to sign unsigned outbound US call traffic as an Intermediate Provider"). Hosted Signing Service for resellers: own certificate, account-level default policy + per-call `P-Attestation-Indicator` override; requires OCN, FCC 499-A, RMD listing. — https://www.bandwidth.com/understanding-stir-shaken/ ; https://www.bandwidth.com/support/en/articles/12823017-stir-shaken-hosted-signing-service ; https://dev.bandwidth.com/docs/voice/stir-shaken/hosted-signing-service/
- **Inbound verification (verstat):** "Inbound Verification Results" toggle per Location (Account → Locations → Voice → STIR/SHAKEN), "at no additional charge". Standard: `P-Asserted-Identity: <sip:+1…;verstat=TN-Validation-Passed|TN-Validation-Failed|No-TN-Validation…>`; Enhanced adds `P-Origination-ID` and `P-Attestation-Indicator=A`. Separate "Transit identity header service" passes the raw Identity header (off by default, free). Pindrop study: verstat delivered on "86% inbound calls". — https://www.bandwidth.com/support/en/articles/12823011-stir-shaken-inbound-verification ; https://www.bandwidth.com/support/en/articles/12823012-stir-shaken-transit-identity-header-services ; https://www.bandwidth.com/products/contact-center-security/
- **Number Reputation Management (NRM):** dashboard in Bandwidth App — "daily monitoring, carrier remediation, and mislabeling alerts" across AT&T (Hiya), T-Mobile (First Orion), Verizon (TNS); call-answer-rate alerts; onboarding = support ticket + questionnaire + LOA; since 2 Feb 2026 covers "non-Bandwidth US phone numbers". Price: NOT DOCUMENTED. — https://www.bandwidth.com/products/number-reputation-management/ ; https://www.bandwidth.com/support/en/articles/12823066-number-reputation-management ; https://www.bandwidth.com/release-notes/number-reputation-management/
- **Branded calling / inbound fraud:** Identity Authentication API (Beta), "Authenticated Branded Calling (Coming soon)", Call Verification, Anomaly Detection for Voice, Pindrop partnership. Prices: NOT DOCUMENTED. CNAM: outbound LIDB write and any-number lookup, quote-only. — https://www.bandwidth.com/products/contact-center-security/ ; https://www.bandwidth.com/products/cnam-caller-id/

### DIDWW (current DID carrier)

- **Inbound STIR/SHAKEN on the Voice IN trunk: YES, documented.** Two modes on the SIP trunk ("STIR SHAKEN Mode" under Additional Services): (1) Transit Identity Header — raw `Identity` passed as-is (disabled by default, "contains private data… Contact our sales team"); (2) DIDWW validates and inserts `P-Stir-Verstat` (`TN-Validation-Passed` / `TN-Validation-Failed` / `No-TN-Validation`), `P-Attestation-Indicator` (A/B/C, "added when a valid Identity signature is received"), `P-Origination-ID` (origid). Page updated 8 Sep 2026. — https://doc.didww.com/voice/inbound-trunks/technical-data/stir-shaken.html ; https://doc.didww.com/voice/inbound-trunks/creating-a-new-sip-trunk.html
- **P-Asserted-Identity on inbound:** the SIP-trunk page's STIR/SHAKEN mode option mentions "adding PAI and P-Attestation-Indicator headers"; no standalone PAI spec page → format NOT DOCUMENTED. Caller ID formats RAW/E.164/LOCAL + CLI Prefix per trunk. — https://doc.didww.com/voice/inbound-trunks/creating-a-new-sip-trunk.html ; https://doc.didww.com/voice/inbound-trunks/technical-data/caller-id-formats.html
- **Inbound spam score: NOT DOCUMENTED** (no reputation/spam header exists in the docs).
- **Inbound CNAM lookup:** "Enable CNAM Lookup" per trunk, US numbers, name placed in SIP From display-name ("Unavailable" on failure). Outbound CNAM OUT: up to 15 chars per DID. Price: NOT DOCUMENTED. — https://doc.didww.com/voice/inbound-trunks/creating-a-new-sip-trunk.html ; https://doc.didww.com/voice/cnam/index.html
- **Outbound signing: YES.** "DIDWW signs outbound calls by default"; customer Identity header "is not preserved"; **attestation level "assigned according to DIDWW policy and applicable regulatory requirements" — A/B/C not stated → level NOT DOCUMENTED.** Optional per-trunk relay of a customer-signed Identity header (sales request, compliance review). — https://doc.didww.com/voice/outbound-trunks/stir-shaken-outbound.html
- **Robocall / labels:** DIDWW offers no registration/remediation service; it points to TNS Call Guardian, First Orion Free Number Registration, Free Caller Registry, T-Mobile call reporting; "Labels are generally assigned by the terminating carrier… not by DIDWW". RMD: DIDWW may require a customer RMD filing when the customer resells to end users calling the US; "RMD registration is separate from STIR/SHAKEN attestation". — https://doc.didww.com/voice/outbound-trunks/robocall-mitigation/spam-scam-likely.html ; https://doc.didww.com/voice/outbound-trunks/robocall-mitigation/robocall-mitigation-database.html

### 46 Labs

- **STIR/SHAKEN:** marketing only — "STIR/SHAKEN compliance integrated, not bolted on"; "integrated attestation tools"; attestation level policy, verstat passing, header names: NOT DOCUMENTED. — https://www.46labs.com/carrier ; https://www.46labs.com/
- **Reputation / branded calling (contact-center page):** monitors numbers "across carriers and call-blocking apps (First Orion, Hiya, TNS…)", "Alerts when numbers are flagged as 'Scam Likely'", "Automated remediation"; branded calling with "Rich call data support (RCD via STIR/SHAKEN A-level attestation)". — https://www.46labs.com/contact-center ; https://www.46labs.com/blogs/protecting-election-integrity-through-trustworthy-compliant-political-call-center-operations
- **Robocall mitigation / fraud:** PeerEdge "machine learning based fraud prevention capable of blocking in-stream bad actors"; covers "robocall spam, domestic call spoofing, international call spoofing, access stimulation"; Somos "RealNumber Intelligence" partner listing. RMD registration guidance and pricing: NOT DOCUMENTED. — https://www.46labs.com/blogs/supporting-carriers-in-routing-rating-and-fraud-prevention-with-deep-network-intelligence ; https://www.46labs.com/

---

## Pricing table — CPaaS published prices (USD)

| Vendor | Item | Price | Source |
|---|---|---|---|
| Twilio | Branded Calling (per delivered call) | $0.12 | https://www.twilio.com/en-us/voice/pricing/us |
| Twilio | Voice Integrity | NOT DOCUMENTED | https://www.twilio.com/docs/voice/spam-monitoring-with-voiceintegrity |
| Twilio | SHAKEN/STIR | free | https://www.twilio.com/en-us/trust/shaken-stir |
| Twilio | Lookup line_type_intelligence | $0.008/req | https://www.twilio.com/en-us/lookup/pricing |
| Twilio | Lookup caller_name | $0.01/req | https://www.twilio.com/en-us/lookup/pricing |
| Twilio | Lookup identity_match | $0.10/req | https://www.twilio.com/en-us/lookup/pricing |
| Twilio | Lookup line_status | $0.007 → $0.00385 tiered | https://www.twilio.com/en-us/lookup/pricing |
| Twilio | Lookup reassigned_number | $0.02 → $0.0015 tiered | https://www.twilio.com/en-us/lookup/pricing |
| Twilio | Lookup sim_swap / call_forwarding | Contact sales | https://www.twilio.com/en-us/lookup/pricing |
| Twilio | Nomorobo / Marchex add-ons | NOT DOCUMENTED | https://www.twilio.com/docs/marketplace |
| Telnyx | Inbound Call Screening | free (since 17 Mar 2026) | https://telnyx.com/release-notes/inbound-call-screening-free |
| Telnyx | STIR/SHAKEN signing + verstat | free | https://support.telnyx.com/en/articles/5402969-stir-shaken-with-telnyx |
| Telnyx | Number Reputation monitoring | $100/mo per Enterprise | https://developers.telnyx.com/docs/number-reputation/pricing |
| Telnyx | Number Reputation fresh check / remediation | $0.10 / $1.00 per check | https://developers.telnyx.com/docs/number-reputation/pricing |
| Telnyx | Branded Calling | $50 setup + $50/mo per brand; $0.075/call | https://telnyx.com/products/branded-calling |
| Telnyx | Inbound CNAM lookup | $0.40/number/mo | https://telnyx.com/pricing/id-services-and-data |
| Telnyx | CNAM dip (Number Lookup) | $0.003/query | https://telnyx.com/pricing/id-services-and-data |
| Telnyx | Outbound CNAM listing | free | https://support.telnyx.com/en/articles/1130720-caller-id-outbound-vs-cnam |
| Bandwidth | Inbound Verification (verstat) / Transit Identity | no additional charge | https://www.bandwidth.com/support/en/articles/12823011-stir-shaken-inbound-verification |
| Bandwidth | NRM, branded calling, CNAM | NOT DOCUMENTED (quote) | https://www.bandwidth.com/products/number-reputation-management/ |
| DIDWW | STIR/SHAKEN in/out, CNAM | NOT DOCUMENTED | https://doc.didww.com/voice/outbound-trunks/stir-shaken-outbound.html |
| 46 Labs | all | NOT DOCUMENTED | https://www.46labs.com/ |

Key takeaways for the team: (1) DIDWW already gives you inbound verstat/attestation headers — enabling the `P-Stir-Verstat` mode on the Voice IN trunk is a config change, not a carrier switch; but DIDWW has no spam score and does not publish its outbound attestation level, so A-attestation on our DIDs is unproven. (2) The only carriers documenting network-level inbound spam blocking are Telnyx (free) and, via add-ons, Twilio. (3) Among CCaaS, only Talkdesk documents a company-wide admin block list; Five9 and NICE rely on IVR/Studio scripting. (4) Every CCaaS vendor delegates label remediation to the carrier analytics engines (Numeracle for Five9; self-service registries for Talkdesk/NICE).

## Sources
- https://www.five9.com/resources/five9-number-reputation-management
- https://www.five9.com/blog/five9-introduces-powerful-new-features-amplifying-digital-engagement-iva-experience-and
- https://www.five9.com/news/news-releases/stirshaken
- https://www.five9.com/resources/five9_certified_caller
- https://www.five9.com/pricing
- https://www.five9.com/faq/what-is-a-spam-call
- https://community.five9.com/s/article/Administrator-Block-a-Number-from-IVR?language=en_US
- https://documentation.five9.com/bundle/basic-admin/page/basic-admin/domain-settings/managing-do-not-call-lists.htm
- https://documentation.five9.com/bundle/number-reputation/page/number-reputation/intro/_ch-overview.htm
- https://marketplace.five9.com/s/sfsites/c/cms/delivery/media/MC2XTFJA5SMNG5RJRHGDOE5RHUOU?recordId=01t3r000008qe1s&buyerId=3K03r0000000001
- https://www.numeracle.com/press-releases/numeracle-announces-partnership-with-five9-as-a-sponsor-at-five9-cx-summit
- https://support.talkdesk.com/hc/en-us/articles/4403164259995-SHAKEN-STIR-US
- https://support.talkdesk.com/hc/en-us/articles/203219845-Compiling-a-Blocklist-of-Phone-Numbers
- https://support.talkdesk.com/hc/en-us/articles/53477117627803-Understanding-Outbound-Spam-Labeling-and-Caller-Reputation
- https://support.talkdesk.com/hc/en-us/articles/7328431188891-How-to-Reduce-the-Likelihood-of-Outbound-Calls-Being-Flagged-as-SPAM
- https://support.talkdesk.com/hc/en-us/articles/6810476167963-Spoofing-detection-based-on-the-SHAKEN-STIR-protocol-Overview
- https://support.talkdesk.com/hc/en-us/articles/53003830256923-Understanding-Verified-Caller-IDs-VCIDs-Setup-Considerations-and-Permanent-Solutions
- https://support.talkdesk.com/hc/en-us/articles/9258600813595-Phone-Validation-FAQ
- https://studio.talkdesk.com/docs/validate-phone-voice
- https://docs.talkdesk.com/docs/phone-validation-api
- https://www.talkdesk.com/blog/stir-shaken/
- https://www.talkdesk.com/pricing/
- https://help.nicecxone.com/content/acd/channels/voice/stirshakenattestation.htm
- https://help.nicecxone.com/content/acd/channels/voice/universalcallbranding.htm
- https://help.nicecxone.com/content/acd/channels/personalconnection/proactivevoice/proactivevoice.htm
- https://help.nicecxone.com/content/acd/channels/voice/voice.htm
- https://help.nice-incontact.com/content/studio/fundamentals/fundamentals.htm
- https://help.nice-incontact.com/Content/reporting/datadownloadreports/reports/blockedcallsreport.htm
- https://help.incontact.com/Content/ACD/Channels/AdditionalChannelFeatures/CallSuppression/SetUpCallSuppression.htm
- https://www.nice.com/blog/caller-id-authentication-robocalls-spoofing-and-what-stir-shaken-has-to-do-with-it
- https://www.twilio.com/docs/voice/spam-monitoring-with-voiceintegrity
- https://www.twilio.com/docs/trust-hub/registrations/voice-integrity
- https://www.twilio.com/docs/voice/spam-monitoring-with-voiceintegrity/voice-integrity-onboarding
- https://www.twilio.com/en-us/blog/products/launches/public-beta-voice-integrity
- https://www.twilio.com/en-us/changelog/voice-integrity-for-spam-remediation-is-now-in-public-beta
- https://www.twilio.com/docs/voice/trusted-calling-with-shakenstir
- https://www.twilio.com/docs/voice/trusted-calling-with-shakenstir/shakenstir-onboarding
- https://www.twilio.com/en-us/trust/shaken-stir
- https://www.twilio.com/en-us/changelog/twilio-performs-shaken-stir-verification-on-incoming-calls-to-yo
- https://www.twilio.com/en-us/changelog/outbound-shaken-stir-attestation-in-statuscallbacks
- https://www.twilio.com/docs/voice/api/call-resource
- https://www.twilio.com/docs/voice/branded-calling
- https://www.twilio.com/docs/voice/branded-calling/us-enhanced
- https://www.twilio.com/docs/voice/branded-calling/us-basic
- https://www.twilio.com/en-us/voice/pricing/us
- https://www.twilio.com/docs/voice/brand-your-calls-using-cnam
- https://www.twilio.com/en-us/lookup/pricing
- https://www.twilio.com/en-us/blog/developers/tutorials/product/block-spam-calls-twilio-voice-node-js
- https://www.twilio.com/docs/marketplace
- https://support.twilio.com/hc/en-us/articles/360010708854-Blocking-Inbound-Calls-or-SMS-Messages-Within-Twilio-Flex
- https://support.telnyx.com/en/articles/8037040-inbound-call-screening
- https://telnyx.com/release-notes/inbound-call-screening-free
- https://support.telnyx.com/en/articles/5402969-stir-shaken-with-telnyx
- https://support.telnyx.com/en/articles/7421223-shaken-stir-parameters
- https://telnyx.com/release-notes/shaken-stir-attestation-in-cdr
- https://developers.telnyx.com/docs/number-reputation/overview
- https://developers.telnyx.com/docs/number-reputation/pricing
- https://telnyx.com/products/number-reputation
- https://telnyx.com/products/branded-calling
- https://telnyx.com/release-notes/branded-calling-now-available
- https://support.telnyx.com/en/articles/1130720-caller-id-outbound-vs-cnam
- https://support.telnyx.com/en/articles/1130656-set-up-inbound-caller-id-name-incoming
- https://telnyx.com/pricing/id-services-and-data
- https://www.bandwidth.com/understanding-stir-shaken/
- https://www.bandwidth.com/support/en/articles/12823011-stir-shaken-inbound-verification
- https://www.bandwidth.com/support/en/articles/12823012-stir-shaken-transit-identity-header-services
- https://www.bandwidth.com/support/en/articles/12823017-stir-shaken-hosted-signing-service
- https://dev.bandwidth.com/docs/voice/stir-shaken/hosted-signing-service/
- https://www.bandwidth.com/support/en/articles/12823066-number-reputation-management
- https://www.bandwidth.com/products/number-reputation-management/
- https://www.bandwidth.com/release-notes/number-reputation-management/
- https://www.bandwidth.com/products/contact-center-security/
- https://www.bandwidth.com/products/cnam-caller-id/
- https://www.bandwidth.com/blog/abcs-of-attestation-and-analytics/
- https://doc.didww.com/voice/inbound-trunks/technical-data/stir-shaken.html
- https://doc.didww.com/voice/inbound-trunks/creating-a-new-sip-trunk.html
- https://doc.didww.com/voice/inbound-trunks/technical-data/caller-id-formats.html
- https://doc.didww.com/voice/cnam/index.html
- https://doc.didww.com/voice/outbound-trunks/stir-shaken-outbound.html
- https://doc.didww.com/voice/outbound-trunks/robocall-mitigation/spam-scam-likely.html
- https://doc.didww.com/voice/outbound-trunks/robocall-mitigation/robocall-mitigation-database.html
- https://www.46labs.com/
- https://www.46labs.com/carrier
- https://www.46labs.com/contact-center
- https://www.46labs.com/blogs/protecting-election-integrity-through-trustworthy-compliant-political-call-center-operations
- https://www.46labs.com/blogs/supporting-carriers-in-routing-rating-and-fraud-prevention-with-deep-network-intelligence
