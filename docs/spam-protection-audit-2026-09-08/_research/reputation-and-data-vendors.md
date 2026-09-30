# Call Reputation / Spam Analytics / Branded Calling Vendor Market — Research Report (8 Sep 2026)

Conventions: every claim carries a URL; "NOT DOCUMENTED" = not found on a vendor or primary page (never inferred). Pages that returned 403/404 to fetch are marked "(page blocked; claim from search-index summary of that URL)". Web-search budget was exhausted near the end; a few secondary confirmations were therefore not possible and are flagged.

## The US analytics-engine map (the thing a UCaaS provider must internalise)

Three engines decide what US mobile subscribers see; each carrier outsources to one:

| Carrier | Engine | Labels shown | Source |
|---|---|---|---|
| AT&T (ActiveArmor/Call Protect), Cricket, Samsung native dialer | Hiya | "Spam Risk", "Fraud Risk", "Scam" | https://lineshield.theidudes.com/blog/hiya-tns-firstorion-spam-labels ; Hiya names AT&T + Samsung as powered: https://www.hiya.com/newsroom/press-releases/hiya-launches-caller-reputation-the-first-credit-score-for-business-calls |
| Verizon (Call Filter), US Cellular, legacy Sprint | TNS Call Guardian | "Potential Spam", "Potential Scam", "Potential Fraud" | https://www.appalachianwireless.com/guardian ; https://www.fcc.gov/call-blocking (page blocked; search-index summary names Verizon Call Filter as TNS-provided) |
| T-Mobile/Metro (Scam Shield), Boost | First Orion | "Scam Likely", "Spam Likely" | https://www.fierce-network.com/wireless/first-orion-expands-carrier-support-beyond-t-mobile-and-us ; https://firstorion.com/products/carrier-call-protection |

Numeracle states the same mapping ("T-Mobile/First Orion, Verizon/TNS, AT&T/Hiya") — https://www.numeracle.com/product (search-index summary). Registering with all three at once is what freecallerregistry.com does.

---

## 1. Hiya

**Inbound (Hiya Protect).** "Adaptive AI spam protection", "self-learning", three components "Spam Threat Scanning", "Personal Call Filtering", "Enterprise Caller Scoring"; "configurable spam labeling, fraud auto-blocking"; "500+ Million users", "over 40 countries" — https://www.hiya.com/products/protect. Deployment: "Direct network integration", "Mobile phone app or dialer integration", SDK for OEMs — same URL. Network-level: Hiya Protect is embedded in Ericsson IMS as "Call Qualification" for any carrier on Ericsson IMS — https://www.businesswire.com/news/home/20220927005368/en/Hiya-and-Ericsson-Partner-to-Deliver-Network-Based-Call-Protection-to-Wireless-Carriers-Globally (page blocked; search-index summary).

**Who consumes it.** AT&T, British Telecom, EE, Virgin Media O2, Samsung, Ericsson, Rogers, Telenor — https://www.hiya.com/newsroom/press-releases/hiya-launches-caller-reputation-the-first-credit-score-for-business-calls. Samsung Smart Call "Powered by Hiya", partnership extended through 2028, "stopped 31 billion fraud and spam attempts in 2024" — https://www.hiya.com/samsung/products-smart-call ; https://www.hiya.com/newsroom/press-releases/hiya-and-samsung-extend-strategic-partnership-through-2028.

**Outbound (Hiya Connect).** Branded Call ("name, logo, and reason for calling"), Number Registration ("Register your business numbers to help mobile networks recognize your calls as legitimate"), Secure Branded Call (spoof protection), "No integration required", "40+ Countries covered" — https://www.hiya.com/products/connect. Display name up to 32 characters; logo and call reason "on select devices/carriers" — https://blog.hiya.com/choosing-the-right-hiya-connect-branded-call-plan-for-your-business.

**How a UCaaS provider integrates (developer.hiya.com).**
- Hiya Protect real-time: an incoming-call lookup API ("Hiya will respond with the reputation and/or caller name/ID information") then classify "SPAM, SCAM, or neutral"; a mandatory call-event API reporting "answered, declined, blocked, etc."; a cache-based alternative — https://developer.hiya.com/docs/guides/voice-protection/how-to-use-hiya-protect.
- Hiya Protect Cache API: ".tsv.gz file containing the spammer list", columns = phone number, reputation level (SPAM/FRAUD), category (e.g. "Telemarketer", "Robocaller"); ETag-based refresh — https://developer.hiya.com/docs/guides/call-performance/spam-and-fraud-detection-using-hiya-cache.
- Number Reputation / Business Registration APIs: REST, API key issued only after "a service agreement is signed"; "not a self-service API"; aimed at organisations that "provide registration and reputation monitoring as a service to their customer" (i.e. UCaaS resellers); "Number Registration is an independent service from Hiya's Branded Call service" — https://developer.hiya.com/docs/guides/voice-protection/number-reputation/get-started.
- Full API catalogue (AI Voice Detection, Voice Identity Verification, Number Reputation, Business Registration, Voice Scam Detection, Call Blocking, Call Branding, Call Spoofing Protection) — https://developer.hiya.com/.
- Access is KYC-gated/manual — https://developer.hiya.com/docs/guides/voice-protection/how-to-use-hiya-protect.

**Published pricing.**
- Branded Call self-service (US; read from the pricing-calculator script embedded in the page): 250 calls $29/mo, 1,000 $99, 3,000 $275, 5,000 $449, 10,000 $799, 20,000 $1,500, 30,000 $2,000, 50,000 $3,175; overage per additional branded call $0.13 (250–3k tiers), $0.10 (5k), $0.09 (10k), $0.085 (20k), $0.08 (30k), $0.075 (50k); "one-time, non-refundable platform setup fee of $25 USD"; "You are only charged for calls that display your branding"; "In the U.S., U.K., Canada, and Australia, self-service plans start at 250 calls per month. For businesses in other regions… smaller packages typically starting around $550 per month"; "All custom plans come with a 12-month contract" — https://www.hiya.com/products/connect/pricing (same figures listed by https://softwarefinder.com/call-center/hiya-connect).
- Monthly plans "Ideal for companies with 1-25 callers"; Enterprise "12-month minimum commitment… more than 25 callers" — https://blog.hiya.com/choosing-the-right-hiya-connect-branded-call-plan-for-your-business.
- Hiya Protect API / Number Reputation API: "a premium service… Service fees may apply for each registered business and for each use of the reputation endpoint"; amounts NOT DOCUMENTED — https://developer.hiya.com/docs/guides/voice-protection/number-reputation/get-started.

**Free tier.** "Caller Reputation" report card (Maturity, Connection, Engagement, Sentiment) "available free today to businesses worldwide" (30 Sep 2025) — https://www.hiya.com/newsroom/press-releases/hiya-launches-caller-reputation-the-first-credit-score-for-business-calls ; requires a free account and uploading numbers via the Number Registration console; shows "Spam status" — https://www.hiya.com/lp/caller-reputation. Also free registration through freecallerregistry.com (§9).

---

## 2. TrueCNAM / TrueSpam

**Inbound.** "real-time spam scoring for telephone calls, utilizing multiple datasources"; customers shown: Twilio, Metaswitch, Transnexus, Movius — https://www.truecnam.com/. TrueSpam "based on anonymous and aggregated community data, updated in real-time… automated algorithms, as well as manual reviews"; "Anytime you request CNAM data for a number, we also provide a TrueSpam score for free"; "TrueCNAM never intercepts calls or makes decisions for you" — https://www.truecnam.com/truespam_scores.

**API.** `https://api.truecnam.net/api/v1` over HTTPS; params `calling_number` (E.164, required), `called_number` (optional), `resp_format` csv/json/xml, `resp_type` simple/basic/extended; response `name` ("CNAM short… 15 char or less"), `spam_score` ("TrueSpam score (0-100)"), `spam_score_match` — https://support.truecnam.com/support/solutions/articles/5000592299-cnam-query-api-call. `call_party=terminating` (inbound CNAM+spam), `orig_call_start` / `orig_call_end` (TrueCLID, outbound; end-call is carrier-account only and returns the called party's CNAM free) — https://support.truecnam.com/support/solutions/articles/5000557307-the-api-in-depth ; https://support.truecnam.com/support/solutions/articles/5000591852-what-can-i-do-with-the-api-. Published threshold guidance: NOT DOCUMENTED by TrueCNAM.

**Outbound.** TrueCLID (push your own outbound CLID so the far end resolves it correctly); "free CNAM storage" for providers — https://www.truecnam.com/service_providers. No spam-label registration/branding product.

**FreePBX / Asterisk / FreeSWITCH.** FreePBX CallerID Superfecta has a "TrueCNAM" source module (jfinstrom) that calls the API with `resp_type=extended` and sets spam when `spam_score > TrueSpam_Threshold` — https://gist.github.com/jfinstrom/d0ac832e9c46e6f8c2e9 ; default threshold 80 ("leave TrueSPAM checked with the Threshold set at 80"), then enable Superfecta "SPAM Interception" — https://nerdvittles.com/truecnam-a-breath-of-fresh-air-for-cnam-lookups-and-callerid-superfecta/ (2016). FreeSWITCH: NOT DOCUMENTED (it is a plain HTTPS GET, so a `curl`/`mod_curl` or lua dialplan step is the integration; that is our inference, not vendor documentation).

**Pricing.** "End-user accounts are no longer available. If you're a carrier, service provider, or enterprise - please Contact Us" — https://www.truecnam.com/products. Carrier/SP: "based on the capacity you use… rather than charging per query", 95th-percentile query-minute billing, "month-to-month", "TrueSpam scores and TrueCLID indication on every CNAM query response, for free", "No setup fees" — https://www.truecnam.com/service_providers_pricing ; https://www.truecnam.com/service_providers. Dollar figures NOT DOCUMENTED.

**Consumers of it.** Carriers/SPs listed on homepage (above); no handset/carrier labelling programme.

**Free tier.** Historic free end-user account is gone (products page). TrueSpam is "free" only as a rider on paid CNAM capacity.

---

## 3. Nomorobo

**Inbound.** Honeypot-driven reputation. Enterprise API v2.1 (`https://api.nomorobo.com/v2`, header `X-API-Key`): `GET /check?From=&To=` returns `phone_number_reputation_details` {`number_of_calls`, `last_call`, `stir_shaken` (A/B/C), `reported_name` (CNAM), `reported_category`, `block_status`, `transcription`, `recording_url`, `violations` [internal, ftc, dno], `risk_score`}; risk bands: 1-20 SAFE "Always Allow", 21-40 LOW_RISK "Allow with Monitoring", 41-60 NEUTRAL "Allow but Flag", 61-80 HIGH_RISK "Block with Override", 81-100 BLOCK "Always Block"; `POST /report` (Blacklist/Whitelist); `GET /sms` (score 0/1); `GET /download` (blocklist with 2-week decay) and `/download-all` (full + add/rem CSVs); `risk_score`/`violations` added 11 Sep 2025 — https://assets.nomorobo.com/enterprise/Nomorobo%20Enterprise%20API%20Documentation%20v2.1.pdf. Marketing: "Thousands of requests per second with low latency", "Built for enterprises and carriers, handling millions of daily lookups", "Remediation tools for false flags" — https://www.nomorobo.com/api/.

**Outbound.** Only "number remediation" for false flags (API page above); no branded-calling product. NOT DOCUMENTED beyond that.

**Integration paths for a UCaaS.** (a) REST API above; (b) Twilio Lookup add-on `nomorobo_spamscore` returning `score` 0 or 1 — https://www.twilio.com/en-us/blog/detect-robocalls-with-twilio-lookup-and-nomorobo ; Asterisk dialplan example using the Twilio add-on at "$0.003, or 0.3 cents per incoming call lookup" — https://dale.botkin.org/2023/07/29/using-nomorobo-to-block-calls-in-asterisk/ ; (c) the legacy SIP simultaneous-ring integration (Nomorobo's number in the sim-ring list) is being discontinued: "VoIP/landline spam call protection… Discontinued January 1, 2026… Rising infrastructure costs and provider agreements have made it impossible to continue offering this service for free" — https://www.nomorobo.com/landline-discontinued/. White-label apps, "Nomorobo Teams" for enterprises — https://www.nomorobo.com/business/.

**Pricing.** Consumer: Standard "$2.99/month or $19.99/year", Max "$59.99/year", Family "$79.99/year (up to 4 devices)", free trial on mobile plans — https://www.nomorobo.com/pricing/. API: "Prepaid query packages available… No custom contract required" — per-query price NOT DOCUMENTED — https://www.nomorobo.com/api/. Teams/per-user: NOT DOCUMENTED — https://www.nomorobo.com/business/.

**Who consumes it.** Historically offered by CenturyLink, Cox, Comcast — https://www.fcc.gov/call-blocking (page blocked; search-index summary); current status after the Jan 2026 landline shutdown NOT DOCUMENTED.

**Free tier.** Mobile free trial only (pricing page). Free landline service ended 1 Jan 2026.

---

## 4. YouMail / YouMail Protective Services (YPS)

**Inbound.** "YouMail Sensor Network… powered by millions of users and tens of millions of honeypots that answer billions of calls annually"; AI/ML + behavioural analytics; "Fastlanes program for rapidly shutting down bad actors"; "Over 40 service providers and major enterprises already rely on us" — https://www.youmailps.com/. Watch 2.0 (14 May 2024) for CSPs: "Watch Shaken" (call records with STIR/SHAKEN attestation for illegal calls), "Watch Fraud", "Watch Complete"; delivered "through an API, a dashboard, or through e-mailed reports" — https://blog.youmailps.com/youmail-protective-services-releases-watch-2.0-service-for-stronger-industry-network-controls. Brand Defender = managed detection/response for brand-impersonation vishing — https://www.prnewswire.com/news-releases/youmail-protective-services-releases-smishing-protection-solution-301878748.html (search-index summary). Robocall Index: extrapolated from calls to YouMail users; "answer over a billion live calls per year from well over 20 million phone numbers" — https://robocallindex.com/ ; https://www.prnewswire.com/news-releases/us-consumers-received-just-over-4-1-billion-robocalls-in-may-according-to-youmail-robocall-index-302794864.html.

**Outbound.** Brand protection (detect spoofing of your numbers); no registration/branding product. NOT DOCUMENTED beyond that.

**API.** Public docs at https://data.youmail.com/docs (returned 403 to fetch; endpoint/field detail NOT DOCUMENTED here).

**Pricing.** NOT DOCUMENTED (https://www.youmailps.com/, https://www.youmailps.com/about).

**Consumers.** "AT&T, T-Mobile, Verizon, and virtually every major carrier" appear only as traffic analysed, not as customers — https://www.youmailps.com/about. Named carrier customers NOT DOCUMENTED.

**Free tier.** Consumer app (not for providers). Robocall Index is public.

---

## 5. TNS Call Guardian (Transaction Network Services)

**Inbound.** "uses real-time call events combined with crowd-sourced data to create accurate and comprehensive reputation profiles"; "1B Call events analyzed every day", "500 Operators", "1B Telephone numbers with reputation profiles", "3 Of the top five wireless carriers deployed"; layered: Do Not Originate, invalid/unallocated/unassigned, ML, STIR/SHAKEN — http://communications.tnsi.com/communications-market/solutions/robocall-protection. Product sheet: "Supports multiple network protocols (SIP, AIN, ENUM, Wireless) and integrates with major Telecom Application Servers"; "Doesn't require simultaneous ring or honeypots"; "Doesn't require access to subscriber contacts"; crowd feedback via reportarobocall.com — https://tnsi.com/wp-content/uploads/2022/09/CM_CallGuardian_GBL_APR2022.pdf. Labels: "Potential Spam", "Potential Scam", "Potential Fraud" — https://www.appalachianwireless.com/guardian. "available to all types of service providers, including wireless, VoIP and TDM wireline" — https://tnsi.com/wp-content/uploads/2022/09/CM_TelNumberReputation_GBL_APR2022.pdf.

**Who consumes it.** Verizon Call Filter (via TNS) and US Cellular Call Guardian app — https://www.fcc.gov/call-blocking (page blocked; search-index summary); Inland Cellular, Appalachian Wireless, Chariton Valley — https://tnsi.com/customer-success/communications/ ; https://www.appalachianwireless.com/guardian ; https://www.cvalley.net/faqs-call-guardian-service-provided-by-tns/. "serves four of the top seven US carriers and two of the top four wireless providers" — https://tnsi.com/customer-success/communications/. Landline/cable names beyond these: NOT DOCUMENTED.

**Outbound.**
- Telephone Number Reputation Monitoring: "alerts when the telephone number becomes classified as a spammer, spoofer, scammer or robocaller", "Registration process - For new telephone numbers for calling campaigns", "API - Integration available", crowd-sourced detail per number — https://tnsi.com/wp-content/uploads/2022/09/CM_TelNumberReputation_GBL_APR2022.pdf (Mar 2022). TN Insights: "over 1.5 billion daily calling events", "more than 500 operators" — https://communications.tnsi.com/calling-insights.
- Enterprise Branded Calling: "verified name and logo on outgoing calls", "300M+ Android and iOS devices without an app" — https://communications.tnsi.com/communications-market/solutions/branding-call-authentication/enterprise-branded-calling ; Verizon's own call centre got "25% jump… sales line answer rates" — https://tnsi.com/resource/com/how-verizon-protected-its-reputation-with-branded-calling/.
- Enterprise Authentication (14 Nov 2023): "Call Event API, allowing a business to notify TNS when a call is 'in progress' for instant branded call verification"; branding only on authenticated calls — https://tnsi.com/resource/com/next-phase-of-branded-calling-enterprise-authentication-launch-blog/.
- Registration/dispute: free via Free Caller Registry — https://www.cvalley.net/faqs-call-guardian-service-provided-by-tns/ ; https://tnsi.com/resource/com/tns-first-orion-hiya-launch-freecallerregistry-com-blog/. A separate "TNS Call Guardian Enterprise Registration" form on tnsi.com: NOT DOCUMENTED (search points only to FCR).

**Integration for a UCaaS.** Carrier-side SIP/AIN/ENUM (product sheet); enterprise-side portal + API (reputation PDF) + Call Event API (Enterprise Authentication). Also listed on Talkdesk AppConnect — https://appconnect.talkdesk.com/apps/tns-enterprise-branded-calling.

**Pricing.** TNS publishes none ("custom pricing" — https://softwarefinder.com/call-center/tns-enterprise-branded-calling). Reseller AMD Technology: "Branded Name" "$0.05 per impression", "Branded Name + Logo" "$0.09 per impression", "No hidden fees. No long-term contracts", Verizon/AT&T/T-Mobile — https://amdtech.com/providers/tns-branded-calling.

**Free tier.** Registration via FCR only.

---

## 6. First Orion

**Inbound (carrier).** "Protection happens inside the carrier network"; "130+ billion calls analyzed and 30+ billion scam calls labeled yearly"; carriers: "T-Mobile, Verizon, Boost Mobile, and AT&T" plus "Rogers Communications and Bell Canada"; integration "Typically days using our REST API or SIP configuration"; example label "Spam Likely" — https://firstorion.com/products/carrier-call-protection. Produces T-Mobile's "Scam Likely"; also Deutsche Telekom — https://www.fierce-network.com/wireless/first-orion-expands-carrier-support-beyond-t-mobile-and-us. (Note the carrier page's "T-Mobile, Verizon, Boost, AT&T" list is display reach for INFORM; the engine mapping in the table at top is what matters for labels.)

**Outbound.** Product names today are INFORM (branded calling), ENRICH (RCS branded messaging), AFFIRM (number monitoring), SENTRY (spoof blocking), PROTECT+ (inbound risk), and "Free Number Registration: Verify your business identity at no cost" — https://firstorion.com/. "ENGAGE": NOT DOCUMENTED on the current site (the name does not appear; INFORM is the branded-calling SKU). INFORM: name up to 32 chars, optional logo ("requires integration"), call reason; "nearly 400 million phones in the U.S."; enrol via portal / "REST APIs (documentation at developers.firstorion.com)" / "SIP configuration" / partners; Mobile-Originated Branded Calling with T-Mobile announced July 2026 — https://firstorion.com/products/inform-branded-calling ; https://firstorion.com/press-releases/first-orion-mobc-t-mobile-2026 (search-index). developers.firstorion.com did not resolve at fetch time.

**Pricing (published).** 250 branded calls "$31/mo" (1 name, 6 phones); 500 "$52/mo" (2 names, 8 phones); 1,000 "$104/mo" (4 names, 18 phones); 20,000+ "$1,200/mo minimum", annual agreement, overage $0.0600 (20,001–25k), $0.0550 (25,001–50k), $0.0450 (50,001–200k), $0.0400 (200,001–500k), $0.0350 (500,001+); "All INFORM® branded calls display on all major networks" — https://firstorion.com/inform-pricing ; https://firstorion.com/pricing/. AFFIRM/SENTRY prices: NOT DOCUMENTED.

**Free tier.** Free Number Registration (homepage) and FCR.

---

## 7. Neustar / TransUnion TruContact

All transunion.com pages returned 403 (Cloudflare); claims below are search-index summaries of those URLs plus one fetched news item.

**Outbound.** Branded Call Display "integrated with the top three US mobile providers, as well as landline, cable and VoIP carriers, Google Verified Calls, and leading mobile app providers"; STIR/SHAKEN-verified — https://www.transunion.com/solution/trucontact/branded-communications/trusted-call-solutions/branded-call-display. AT&T in-network BCD with logos, no app, STIR/SHAKEN (30 Jan 2024) — https://www.tipranks.com/news/the-fly/transunion-att-launch-in-network-branded-call-display-with-logos (fetched). Caller Name Optimization: "standardizes 15-character name display on landline devices", centralized portal, "decrease call blocking and spam tagging by up to 98%", "850 carriers" — https://www.transunion.com/solution/trucontact/branded-communications/trusted-call-solutions/caller-name-optimization. Certified Caller = STIR/SHAKEN signing; Neustar was a Google Verified Calls partner — https://www.businesswire.com/news/home/20200908005802/en/Neustar-Integrates-with-Google-Verified-Calls-to-Help-Restore-Trust-in-the-Phone-Channel (blocked; search-index).

**Inbound.** Caller Identification / CNAM data. OpenCNAM now 301-redirects to https://www.home.neustar/trusted-call-solutions/caller-name-services (verified redirect from https://www.opencnam.com/; target page 403). Twilio's Caller Name lookup is a CNAM dip (see §12) — provider of the underlying data NOT DOCUMENTED.

**Integration.** Portal + STIR/SHAKEN signing; API detail NOT DOCUMENTED. **Pricing.** NOT DOCUMENTED (all pages; softwarefinder lists custom). **Free tier.** NOT DOCUMENTED.

---

## 8. Numeracle

**What it does.** Number Reputation Management ("Caller ID Reputation & Spam Label Remediation"), Smart Branding ("Branded Caller ID, Your Way"), sVIP (CTIA Branded Calling ID), KYC as a Service; portal.numeracle.com; API and partner integrations mentioned — https://www.numeracle.com/product. Distributes verified identity + numbers to "T-Mobile/First Orion, Verizon/TNS, AT&T/Hiya" — same URL (search-index summary). NumeraList distributes registrations to "analytics companies, carriers and the developers of call blocking and labeling apps" after Numeracle "validates all organizations for legal identity and call compliance" — https://www.numeracle.com/press-releases/number-registration-across-network. Google Verified Calls partner (Sep 2021) — https://www.numeracle.com/press-releases/numeracle-avantive-brand-recognition-google-verified-calls.

**Integration (as seen through a UCaaS partner).** CloudTalk add-on: "initial registration process typically takes about 3 weeks", "Onboarding typically takes 15-21 days", "regularly scan[s]… automatically submits numbers for remediation when they are flagged" — https://help.cloudtalk.io/en/articles/11461699-numeracle-add-on-usa-number-reputation-and-spam-management.

**Pricing.** NOT DOCUMENTED ("No pricing info" — https://www.getapp.com/all-software/a/numeracle/). Their own market framing: "Branded calls cost 10-100x more than standard calls ($0.02-$0.10 vs $0.001)"; logos display on "less than 30% of devices" — https://www.numeracle.com/faq/what-is-branded-calling.

**Free tier.** NOT DOCUMENTED.

---

## 9. Free Caller Registry (freecallerregistry.com)

"Brought to you by: FirstOrion, Hiya, TNSI"; "Register outbound business phone numbers for free"; you submit business name/address/website, contact, calling purpose, monthly volume, "up to 20 phone numbers individually or upload a file" ("xlsx or txt file less than 100 KB"); "You will receive a message from each call protection provider acknowledging their receipt"; limits: "for businesses that make calls on their own behalf", "not a replacement for caller reputation monitoring services", "registration of phone numbers does not guarantee redress" — https://www.freecallerregistry.com/fcr/. Launched Feb 2021, covers "more than 200M mobile subscribers", data "immediately distributed to First Orion, Hiya and TNS" — https://tnsi.com/resource/com/tns-first-orion-hiya-launch-freecallerregistry-com-blog/. Turnaround: NOT DOCUMENTED. Implication for a UCaaS: it is per-business, not a reseller bulk channel; the reseller channel is Hiya Business Registration API / Numeracle / TNS API.

---

## 10. Truecaller Business (India)

**Reach.** "more than 500 million users, of which 350 million are from India" (2026) — https://en.wikipedia.org/wiki/Truecaller.

**Inbound (how Indian spam labelling works).** Truecaller: crowdsourced — uploads users' contact books, plus user spam reports and ML — https://en.wikipedia.org/wiki/Truecaller. Network-level: Airtel (Sept 2024) "free of cost… auto-activated for all Airtel customers", label "Suspected SPAM", dual-layer network + IT, processes "1.5 billion messages and 2.5 billion calls every day" in "2 milliseconds", flags "100 million potential spam calls… every day" — https://www.airtel.in/press-release/09-2024/airtel-cracks-down-on-spam-launches-indias-first-ai-powered-network-solution-for-spam-detection/. Jio: built-in network "Spam Alert", "still in its testing stage" (Oct 2025), criticised for false positives on couriers/banks — https://telecomtalk.info/the-problem-with-jios-spam-alert-that-nobody-is-talking-about/1000687/. Neither Airtel nor Jio documents a business registration/dispute path (NOT DOCUMENTED).

**Outbound (Verified Business Caller ID).** Green verified badge, brand name, logo, call reason, category, "Get your business protected by restricting business name, tag edits and logo", Video Caller ID, dashboard reporting — https://www.pulse.in/truecaller-verified-business-caller-id/ ; https://routemobile.com/products/identity-and-verification/truecaller-verified-business-identity-solutions/. Plans "Growth" and "Enterprise" from 6 May 2024; Enterprise adds "Call Personalization APIs" — https://www.prnewswire.com/news-releases/truecaller-updates-subscription-packages-for-its-verified-business-caller-id-solution-within-truecaller-for-business-302139661.html. Sign-up at business.truecaller.com (JS app; content not fetchable).

**Integration.** Sold direct and via partners (Route Mobile, Pulse, asttecs); API/SDK detail NOT DOCUMENTED publicly.

**Pricing.** Official INR pricing NOT DOCUMENTED. Model: "priced based on number of calls landing on smartphones that utilize Truecaller app" — https://www.pulse.in/truecaller-verified-business-caller-id/. Unofficial reseller listing ₹1,000/piece — https://www.indiamart.com/proddetail/truecaller-verified-business-caller-id-2855615106597.html (not vendor pricing).

**Free tier.** NOT DOCUMENTED.

---

## 11. Google Verified Calls — sunset

Launched 8 Sep 2020 (US, Mexico, Brazil, Spain, India) via partners "Neustar, Five9, Vonage, Aspect, Bandwidth, Prestus, Telecall, and JustCall"; business sends number/name/logo/reason to Google via partner; shown in Phone by Google with a verification badge — https://blog.google/products-and-platforms/platforms/android/say-hello-safer-phone-calls/. Numeracle and Hiya also partnered (https://www.numeracle.com/press-releases/numeracle-avantive-brand-recognition-google-verified-calls). Status: "Google Verified Calls is no longer offered by Telnyx. This product was sunset by Google." (26 Sep 2023) — https://support.telnyx.com/en/articles/5941652-google-verified-calls-faq ; the former partner page https://developers.google.com/business-communications/verified-calls/partners now serves "RCS for Business" content with no Verified Calls material. Cost: NOT DOCUMENTED. Treat as dead; Android branded display today comes via the carrier engines (Hiya/TNS/First Orion) and Samsung's dialer.

---

## 12. CNAM basics and lookup pricing

**Mechanics.** "the terminating carrier performs a database lookup using the caller's phone number to obtain the name information"; records "typically up to 15 characters"; "Wholesale rates for the fee are on the order of $0.002 to $0.006 per database dip" — https://en.wikipedia.org/wiki/Calling_Name_Presentation. The number owner's carrier publishes into LIDB/CNAM databases ("Twilio keeps its CNAM Line Information Databases (LIDB) up to date… not all carriers subscribe to every CNAM database"); propagation "48-72 hours"; US only; mobile carriers treat CNAM as opt-in; toll-free CNAM not settable via API — https://www.twilio.com/docs/voice/brand-your-calls-using-cnam. Bandwidth: "When you receive a call, your carrier queries a CNAM database"; entries in LIDB managed via portal/API — https://www.bandwidth.com/products/cnam-caller-id/.

**Lookup providers.**
- Twilio Lookup v2 `caller_name`: fields `caller_name`, `caller_type` (BUSINESS/CONSUMER), US only, "billed per request, even if no data is returned" — https://www.twilio.com/docs/lookup/v2-api/caller-name ; "$0.01 per request" — https://www.twilio.com/en-us/lookup/pricing.
- Telnyx: CNAM "$0.003 per query"; LRN $0.0015; MCC/MNC $0.0025; inbound CNAM "$0.40 per number per month"; outbound CNAM listing "Free" — https://telnyx.com/pricing/number-lookup.
- Bandwidth CNAM per dip: HTTPS GET or "SIP Subscribe/Notify", US+Canada, "low-cost per-query", enabled by account manager — https://dev.bandwidth.com/docs/voice/cnam-per-dip/ ; price NOT DOCUMENTED (https://www.bandwidth.com/pricing/ lists no CNAM rate).
- Bulk Solutions (bulkvs/bulkcnam): "$0.002 per DIP", HTTP/HTTPS, ENUM, SIP SUBSCRIBE/NOTIFY, SIP INVITE/3XX, SOAP — https://www.bulkvs.com/cnam-lookup-service.
- OpenCNAM: redirects to Neustar Caller Name Services (301 from https://www.opencnam.com/ to https://www.home.neustar/trusted-call-solutions/caller-name-services); pricing NOT DOCUMENTED.
- Other list prices: SignalWire $0.008/dip — https://signalwire.com/pricing/lookup (search-index); multitel $0.003-$0.004, CallerIDservice $0.006 — https://www.voip-info.org/cnam/.

---

## Pricing table

| Vendor | Product | Unit | Price | Source |
|---|---|---|---|---|
| Hiya | Branded Call self-service (US) | 250 / 1k / 3k / 5k / 10k / 20k / 30k / 50k calls per month | $29 / $99 / $275 / $449 / $799 / $1,500 / $2,000 / $3,175 per month | https://www.hiya.com/products/connect/pricing |
| Hiya | Branded Call overage | per additional branded call | $0.13 (≤3k tiers) → $0.075 (50k tier) | https://www.hiya.com/products/connect/pricing |
| Hiya | Branded Call setup | one-time | $25 | https://www.hiya.com/products/connect/pricing |
| Hiya | Branded Call, non-US/UK/CA/AU regions | month | "starting around $550 per month" | https://www.hiya.com/products/connect/pricing |
| Hiya | Enterprise Branded Call | contract | custom, 12-month | https://www.hiya.com/products/connect/pricing |
| Hiya | Protect / Number Reputation / Business Registration API | per registered business + per reputation-endpoint call | NOT DOCUMENTED ("premium… fees may apply") | https://developer.hiya.com/docs/guides/voice-protection/number-reputation/get-started |
| Hiya | Caller Reputation report | — | Free | https://www.hiya.com/newsroom/press-releases/hiya-launches-caller-reputation-the-first-credit-score-for-business-calls |
| TrueCNAM | CNAM + TrueSpam + TrueCLID (carrier/SP) | 95th-percentile query capacity, monthly | NOT DOCUMENTED (no per-query fee) | https://www.truecnam.com/service_providers_pricing |
| TrueCNAM | End-user account | — | discontinued | https://www.truecnam.com/products |
| Nomorobo | Enterprise API | prepaid query packs / custom | NOT DOCUMENTED | https://www.nomorobo.com/api/ |
| Nomorobo (via Twilio add-on) | nomorobo_spamscore | per lookup | $0.003 (2023 figure) | https://dale.botkin.org/2023/07/29/using-nomorobo-to-block-calls-in-asterisk/ |
| Nomorobo | Consumer Standard / Max / Family | per device | $2.99/mo or $19.99/yr; $59.99/yr; $79.99/yr | https://www.nomorobo.com/pricing/ |
| Nomorobo | Teams / white-label | — | NOT DOCUMENTED | https://www.nomorobo.com/business/ |
| Nomorobo | Landline/VoIP sim-ring | — | discontinued 1 Jan 2026 | https://www.nomorobo.com/landline-discontinued/ |
| YouMail PS | Watch 2.0 / Brand Defender / API | — | NOT DOCUMENTED | https://www.youmailps.com/ |
| TNS | Call Guardian (carrier) | — | NOT DOCUMENTED | http://communications.tnsi.com/communications-market/solutions/robocall-protection |
| TNS | Enterprise Branded Calling (direct) | — | NOT DOCUMENTED (custom) | https://softwarefinder.com/call-center/tns-enterprise-branded-calling |
| TNS via AMD Technology | Branded Name / Name + Logo | per impression | $0.05 / $0.09 | https://amdtech.com/providers/tns-branded-calling |
| First Orion | INFORM 250 / 500 / 1,000 calls | per month | $31 / $52 / $104 | https://firstorion.com/inform-pricing |
| First Orion | INFORM 20,000+ | per month min + per call | $1,200 min; $0.060 → $0.035 per call by volume | https://firstorion.com/inform-pricing |
| First Orion | Number Registration | — | Free | https://firstorion.com/ |
| TransUnion | BCD / CNO / Certified Caller | — | NOT DOCUMENTED | https://www.transunion.com/solution/trucontact/branded-communications/trusted-call-solutions/branded-call-display |
| Numeracle | Number Reputation Mgmt / Smart Branding | — | NOT DOCUMENTED (custom) | https://www.getapp.com/all-software/a/numeracle/ |
| Free Caller Registry | Registration | — | Free | https://www.freecallerregistry.com/fcr/ |
| Truecaller | Verified Business Caller ID (Growth/Enterprise) | per calls landing on Truecaller phones | NOT DOCUMENTED officially | https://www.pulse.in/truecaller-verified-business-caller-id/ |
| Google | Verified Calls | — | sunset; cost NOT DOCUMENTED | https://support.telnyx.com/en/articles/5941652-google-verified-calls-faq |
| Twilio | Lookup Caller Name | per request | $0.01 | https://www.twilio.com/en-us/lookup/pricing |
| Telnyx | CNAM lookup | per query | $0.003 | https://telnyx.com/pricing/number-lookup |
| Telnyx | Inbound CNAM on your number | per number/month | $0.40 | https://telnyx.com/pricing/number-lookup |
| Telnyx | Outbound CNAM listing | — | Free | https://telnyx.com/pricing/number-lookup |
| Bandwidth | CNAM per dip | per dip | NOT DOCUMENTED | https://dev.bandwidth.com/docs/voice/cnam-per-dip/ |
| Bulk Solutions | CNAM lookup | per dip | $0.002 | https://www.bulkvs.com/cnam-lookup-service |
| SignalWire | CNAM lookup | per dip | $0.008 | https://signalwire.com/pricing/lookup |
| OpenCNAM/Neustar | Caller Name Services | — | NOT DOCUMENTED | https://www.home.neustar/trusted-call-solutions/caller-name-services |

## Practical read for our product

- Inbound scoring with a real, documented, self-serve-ish API: Nomorobo v2 (`risk_score` 1-100 with published action bands, plus blocklist download for local caching) and TrueCNAM (`spam_score` 0-100 riding on CNAM, threshold 80 by FreePBX convention). Hiya Protect API is the strongest signal but contract-gated.
- Outbound: there is no single registration API for all three US engines except through an aggregator (Numeracle) or Hiya's contract-only Business Registration API; per-customer self-service is FCR (20 numbers/submission, no SLA).
- Branded display is billed per branded impression everywhere (~$0.035–$0.13 vendor-direct, $0.05–$0.09 reseller); Numeracle's own FAQ puts the market at $0.02–$0.10 and notes logos reach <30% of devices.
- India: Truecaller is the only registrable identity layer; Airtel/Jio labelling is network-side with no documented business registration path.

## Sources

Hiya: https://www.hiya.com/products/protect ; https://www.hiya.com/products/connect ; https://www.hiya.com/products/connect/pricing ; https://blog.hiya.com/choosing-the-right-hiya-connect-branded-call-plan-for-your-business ; https://blog.hiya.com/hiya-expands-self-service-pricing-for-branded-call ; https://developer.hiya.com/ ; https://developer.hiya.com/docs/guides/voice-protection/number-reputation/get-started ; https://developer.hiya.com/docs/guides/voice-protection/how-to-use-hiya-protect ; https://developer.hiya.com/docs/guides/call-performance/spam-and-fraud-detection-using-hiya-cache ; https://www.hiya.com/newsroom/press-releases/hiya-launches-caller-reputation-the-first-credit-score-for-business-calls ; https://www.hiya.com/lp/caller-reputation ; https://www.hiya.com/samsung/products-smart-call ; https://www.hiya.com/newsroom/press-releases/hiya-and-samsung-extend-strategic-partnership-through-2028 ; https://www.businesswire.com/news/home/20220927005368/en/Hiya-and-Ericsson-Partner-to-Deliver-Network-Based-Call-Protection-to-Wireless-Carriers-Globally ; https://softwarefinder.com/call-center/hiya-connect
TrueCNAM: https://www.truecnam.com/ ; https://www.truecnam.com/products ; https://www.truecnam.com/truespam_scores ; https://www.truecnam.com/service_providers ; https://www.truecnam.com/service_providers_pricing ; https://www.truecnam.com/developers_api ; https://support.truecnam.com/support/solutions/articles/5000592299-cnam-query-api-call ; https://support.truecnam.com/support/solutions/articles/5000557307-the-api-in-depth ; https://support.truecnam.com/support/solutions/articles/5000591852-what-can-i-do-with-the-api- ; https://gist.github.com/jfinstrom/d0ac832e9c46e6f8c2e9 ; https://nerdvittles.com/truecnam-a-breath-of-fresh-air-for-cnam-lookups-and-callerid-superfecta/
Nomorobo: https://assets.nomorobo.com/enterprise/Nomorobo%20Enterprise%20API%20Documentation%20v2.1.pdf ; https://www.nomorobo.com/api/ ; https://www.nomorobo.com/business/ ; https://www.nomorobo.com/pricing/ ; https://www.nomorobo.com/landline-discontinued/ ; https://www.twilio.com/en-us/blog/detect-robocalls-with-twilio-lookup-and-nomorobo ; https://dale.botkin.org/2023/07/29/using-nomorobo-to-block-calls-in-asterisk/ ; https://www.fcc.gov/call-blocking
YouMail: https://www.youmailps.com/ ; https://www.youmailps.com/about ; https://blog.youmailps.com/youmail-protective-services-releases-watch-2.0-service-for-stronger-industry-network-controls ; https://robocallindex.com/ ; https://www.prnewswire.com/news-releases/us-consumers-received-just-over-4-1-billion-robocalls-in-may-according-to-youmail-robocall-index-302794864.html ; https://data.youmail.com/docs
TNS: http://communications.tnsi.com/communications-market/solutions/robocall-protection ; https://tnsi.com/wp-content/uploads/2022/09/CM_CallGuardian_GBL_APR2022.pdf ; https://tnsi.com/wp-content/uploads/2022/09/CM_TelNumberReputation_GBL_APR2022.pdf ; https://communications.tnsi.com/calling-insights ; https://communications.tnsi.com/communications-market/solutions/branding-call-authentication/enterprise-branded-calling ; https://tnsi.com/resource/com/how-verizon-protected-its-reputation-with-branded-calling/ ; https://tnsi.com/resource/com/next-phase-of-branded-calling-enterprise-authentication-launch-blog/ ; https://tnsi.com/customer-success/communications/ ; https://www.appalachianwireless.com/guardian ; https://www.cvalley.net/faqs-call-guardian-service-provided-by-tns/ ; https://amdtech.com/providers/tns-branded-calling ; https://softwarefinder.com/call-center/tns-enterprise-branded-calling ; https://appconnect.talkdesk.com/apps/tns-enterprise-branded-calling
First Orion: https://firstorion.com/ ; https://firstorion.com/inform-pricing ; https://firstorion.com/pricing/ ; https://firstorion.com/products/inform-branded-calling ; https://firstorion.com/products/carrier-call-protection ; https://www.fierce-network.com/wireless/first-orion-expands-carrier-support-beyond-t-mobile-and-us ; https://firstorion.com/press-releases/first-orion-mobc-t-mobile-2026
TransUnion/Neustar: https://www.transunion.com/solution/trucontact/branded-communications/trusted-call-solutions/branded-call-display ; https://www.transunion.com/solution/trucontact/branded-communications/trusted-call-solutions/caller-name-optimization ; https://www.tipranks.com/news/the-fly/transunion-att-launch-in-network-branded-call-display-with-logos ; https://www.businesswire.com/news/home/20200908005802/en/Neustar-Integrates-with-Google-Verified-Calls-to-Help-Restore-Trust-in-the-Phone-Channel ; https://www.home.neustar/trusted-call-solutions/caller-name-services
Numeracle: https://www.numeracle.com/product ; https://www.numeracle.com/press-releases/number-registration-across-network ; https://www.numeracle.com/faq/what-is-branded-calling ; https://www.numeracle.com/press-releases/numeracle-avantive-brand-recognition-google-verified-calls ; https://help.cloudtalk.io/en/articles/11461699-numeracle-add-on-usa-number-reputation-and-spam-management ; https://www.getapp.com/all-software/a/numeracle/
FCR: https://www.freecallerregistry.com/fcr/ ; https://tnsi.com/resource/com/tns-first-orion-hiya-launch-freecallerregistry-com-blog/
Truecaller / India: https://en.wikipedia.org/wiki/Truecaller ; https://www.prnewswire.com/news-releases/truecaller-updates-subscription-packages-for-its-verified-business-caller-id-solution-within-truecaller-for-business-302139661.html ; https://www.pulse.in/truecaller-verified-business-caller-id/ ; https://routemobile.com/products/identity-and-verification/truecaller-verified-business-identity-solutions/ ; https://www.indiamart.com/proddetail/truecaller-verified-business-caller-id-2855615106597.html ; https://www.airtel.in/press-release/09-2024/airtel-cracks-down-on-spam-launches-indias-first-ai-powered-network-solution-for-spam-detection/ ; https://telecomtalk.info/the-problem-with-jios-spam-alert-that-nobody-is-talking-about/1000687/
Google Verified Calls: https://blog.google/products-and-platforms/platforms/android/say-hello-safer-phone-calls/ ; https://support.telnyx.com/en/articles/5941652-google-verified-calls-faq ; https://developers.google.com/business-communications/verified-calls/partners
CNAM: https://en.wikipedia.org/wiki/Calling_Name_Presentation ; https://www.twilio.com/docs/voice/brand-your-calls-using-cnam ; https://www.twilio.com/docs/lookup/v2-api/caller-name ; https://www.twilio.com/en-us/lookup/pricing ; https://telnyx.com/pricing/number-lookup ; https://dev.bandwidth.com/docs/voice/cnam-per-dip/ ; https://www.bandwidth.com/products/cnam-caller-id/ ; https://www.bandwidth.com/pricing/ ; https://www.bulkvs.com/cnam-lookup-service ; https://www.opencnam.com/ ; https://signalwire.com/pricing/lookup ; https://www.voip-info.org/cnam/
Engine-to-carrier mapping: https://lineshield.theidudes.com/blog/hiya-tns-firstorion-spam-labels
