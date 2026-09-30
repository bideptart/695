I have enough to write the report. The only remaining dead ends are worth stating explicitly: the dedicated Call Blocking help article (10000060973) that the spam-prevention page links to returns 404 on both help centres, G2 and SoftwareSuggest block fetches (403), and CallHippo's pricing/features pages are JS-rendered so archived HTML cannot be grepped for a first-appearance date.

# CallHippo "Spam Watch" — competitor research

Conventions: **They say** = quoted or closely paraphrased from the cited page. **I infer** = my reading, not stated by the source. Dates are the "Modified on / Updated" stamps the pages show.

## 1. What Spam Watch does, and its data source

**They say**

- It is an outbound-reputation monitor for the customer's *own* numbers, not an inbound spam-call filter. The help article: "Spam Watch is a solution that detects whether users' phone numbers have been marked as spam." It "alerts you whenever one of your numbers is flagged, so you can take action to protect your call pickup ratio." — https://support.callhippo.com/support/solutions/articles/10000089978-what-is-spam-watch- (Modified 12 Jul 2025); mirror https://help.callhippo.com/spam-watch/ (Updated 1 Jul 2026)
- Marketing page H1: "Prevent Spam Labels from Impacting Your Business". Sub-features: "Monitor Spam Tags", "Weekly Monitoring — Your numbers are checked every week for spam or fraud flags", "Email Alerts — Receive clear and actionable email alerts if any number is flagged", "US & Canada Focus — Specifically designed to monitor US and Canada numbers." — https://callhippo.com/spam-watch/
- Scope: "Built specifically for numbers registered in the United States or Canada." Non-US/CA numbers show "NA". — https://help.callhippo.com/spam-watch/
- It checks for "spam or fraud flags" (marketing page) and reports a three-value status per number: "Yes", "Not Spam", "NA". — https://help.callhippo.com/spam-watch/
- The international-number page markets a "3-layer spam control system (Number Auto-Rotate + AI Spam Watch + Smart Replace)" where "AI Spam Watch" is "AI monitors 24/7 for spam patterns" and Smart Replace is "Instant replacement if flagged". — https://callhippo.com/international-phone-number/
- Related help article "Why Is My CallHippo Number Marked as Suspected Spam?" describes Spam Watch as "Alerts you in real time if any number gets flagged" and names the entities that apply labels: "Mobile manufacturers (Samsung, Xiaomi, OnePlus)", "Telecom providers (AT&T, Verizon, Vodafone)", "Third-party apps like Truecaller"; it notes "Truecaller recently started marking all unregistered numbers as 'Suspected Spam' by default." — https://support.callhippo.com/support/solutions/articles/10000099628-why-is-my-callhippo-number-marked-as-suspected-spam- (Modified 27 Jun 2026)
- CallHippo's blog names the US carrier analytics vendors as the scoring source in general (not specifically as Spam Watch's source): "Hiya (AT&T), First Orion (T-Mobile), TNS (Verizon)", scoring "call velocity, answer rates, call duration, user reports". — https://callhippo.com/blog/general/outbound-spam-flagging-revenue-impact (published 16 Apr 2026, updated 28 May 2026)
- No page discloses which data source Spam Watch queries. The marketing page, both help articles and the pricing page say nothing about Hiya/TrueCNAM/Nomorobo/STIR-SHAKEN as the mechanism.

**I infer**

- Spam Watch is a weekly batch lookup of each US/CA DID against some external reputation source, surfaced as a boolean. The "real time" wording in the suspected-spam article contradicts the "checked every week" wording on the product page; the product page is the more specific and I would treat weekly as the truth.
- The likely data source is a third-party reputation API rather than CallHippo crowd data: the three-value output ("Yes / Not Spam / NA") matches the shape of a single-vendor lookup, and CallHippo has no consumer app from which to crowdsource reports. Which vendor is undocumented. A hint that US numbers ride on Twilio: the CNAM help article instructs customers to "log into Twilio ... Account > Customer Profile > Create Secondary Profile" — https://support.callhippo.com/support/solutions/articles/10000071424-how-to-update-cnam- — so a Twilio-side or Twilio-partner lookup is plausible but unproven.
- "AI Spam Watch" on the international-number page is marketing gloss; nothing in the help centre describes any AI, pattern analysis or scoring beyond the boolean flag.

## 2. Actions it takes

**They say**

- Detect and notify only: "it alerts you about spam status but does not remove the spam tag." "You will be notified whenever one of your numbers is spammed through an email notification." — https://help.callhippo.com/spam-watch/
- Display: a "Spam" column against each number under Numbers and DID → Numbers, showing Yes / Not Spam / NA. — https://help.callhippo.com/spam-watch/
- Recommended follow-up when flagged: "adding more numbers to your account and activating CallHippo's Auto Rotate", which "automatically rotates your 'From Number' on every call". — https://support.callhippo.com/support/solutions/articles/10000089978-what-is-spam-watch-
- Paid fix: "Remediation Service — $100 per number for CallHippo's help if a carrier labels your number as spam." — https://www.quo.com/blog/callhippo-pricing/ ; the add-ons help article lists "Remediation Service: $100/number" — https://support.callhippo.com/support/solutions/articles/10000099519-how-to-check-add-or-remove-add-ons
- Self-serve remediation guidance from the blog: "Submit a remediation request to Hiya, First Orion, and TNS through their free portals. Retire the number from active calling for 2-4 weeks while the flag clears." — https://callhippo.com/blog/general/calling-from-the-same-number-every-time-is-getting-you-flagged
- Suspected-spam article's five fixes: register in the FCC Free Caller Registry (US only), unlist/update on Truecaller, have contacts save your number, "Avoid rapid, repeated calls" and "Keep a consistent caller ID", and use Auto Rotate / Spam Watch. — https://support.callhippo.com/support/solutions/articles/10000099628-why-is-my-callhippo-number-marked-as-suspected-spam-
- Number replacement is done by people, not the product: a G2 reviewer says "the onboarding team is quick to help when numbers get flagged as spam, assisting with changing to new numbers" (G2 blocks direct fetch; quoted from the search summary of https://www.g2.com/products/callhippo/reviews).
- Inbound blocking is a separate feature (see §5). Nothing documents a manual "mark this call as spam" control, a per-number allow/deny list tied to Spam Watch, quarantine, agent warning, or a shared crowd list.

**I infer**

- Spam Watch has no enforcement path at all — no auto-retire, no auto-swap, no routing change. "Smart Replace / Number Auto Replace" appears only on marketing pages (features page: "Automatically replace phone numbers to keep your calls from being flagged as spam" — https://callhippo.com/features/) and has no help article, no settings path, and no price. I read it as either a manual support workflow or a not-yet-shipped promise.
- Absence of any manual mark-as-spam or shared list is an absence across two help centres, a support search for "blacklist" ("No results found" — https://support.callhippo.com/support/search/solutions?term=blacklist) and the pricing page, so it is a real gap, not a search miss.

## 3. Where it lives in the product

**They say**

- Purchase/enable: "Dashboard → Profile dropdown → Plan and Billing → Plan tab → select Spam Watch checkbox → Change Plan → confirm purchase." "Admin-level access is required." — https://support.callhippo.com/support/solutions/articles/10000089978-what-is-spam-watch- ; the add-ons article gives the path as Settings (gear) → "Plan, Billing & Credits", pick add-ons, click "Change Plan", confirm the price popup — https://support.callhippo.com/support/solutions/articles/10000099519-how-to-check-add-or-remove-add-ons
- Billing scope: one checkbox for the account, charged per number: "You will only be charged for the US and Canada numbers linked to your CallHippo account." — https://callhippo.com/spam-watch/ ; the add-ons article designates Remediation Service and Spam Watch as "per-number" add-ons.
- Readout: Numbers and DID → Numbers → "Spam" column. — https://help.callhippo.com/spam-watch/
- Auto Rotate (the companion) is at Settings > Call & SMS Settings > Advanced Routing > toggle, and is account-wide: "Once enabled, it applies to all users on the account. You cannot enable it for specific users"; users "do not get the option to choose the numbers." — https://support.callhippo.com/support/solutions/articles/10000083506-what-is-auto-rotate-and-how-does-it-work- (Modified 7 Jul 2026); screenshot captions on the mirror: "Call and SMS Settings page with the Advanced Routing tab and Auto-Rotate section", "Auto-Rotate toggle highlighted on the Advanced Routing page" — https://help.callhippo.com/auto-rotate/

**I infer**

- Workspace-level, admin-only, all-or-nothing: you cannot pick which numbers to watch; enabling it watches (and bills) every US/CA number on the account. Per-user or per-number opt-in is not offered.

## 4. Pricing

**They say — Spam Watch itself**

- "$3 per number/month. You will only be charged for the US and Canada numbers linked to your CallHippo account." — https://callhippo.com/spam-watch/ ; the add-ons article agrees: "Spam Watch: $3/number/month Applicable for USA/Canada" — https://support.callhippo.com/support/solutions/articles/10000099519-how-to-check-add-or-remove-add-ons (Modified 26 May 2026)
- "$2 per number/month" — https://support.callhippo.com/support/solutions/articles/10000089978-what-is-spam-watch- and https://help.callhippo.com/spam-watch/ ; every third-party pricing write-up also says $2 (Quo, JustCall "$2 per number monthly plus setup", CloudTalk, Emitrr, Hackceleration "~$2").
- On the pricing page, fetched from this server, the add-on table rendered in INR: "Spam Watch: ₹1200/number/month (US/CA) — Monitor numbers to reduce spam flagging and maintain dialing reputation"; "Remediation Service: ₹1200/number"; "CNAM (one-time): ₹8000". — https://callhippo.com/pricing
- Not included in any plan; it is a paid add-on on every tier. — https://www.quo.com/blog/callhippo-pricing/ (16 Mar 2026, updated 19 May 2026)

**I infer**

- The price rose from $2 to $3 in 2025–26: the two pages showing $3 carry the newer dates (May–Jun 2026) while the $2 pages are older or are third-party copies. The INR figures on the geo-localised pricing page do not reconcile with USD (₹1200 for both Spam Watch and the $100 remediation), so treat the INR table as unreliable.

**Plan table (they say)**

Office Phone System / "Essential" family, per user per month:

| Plan | Annual | Monthly | Notes |
|---|---|---|---|
| Basic | Free | Free | pay for numbers; includes "Smart Failover System" |
| Starter | $18 | $25 | 1,000 US/CA min; "Country Blocking" |
| Professional | $30 | $40 | unlimited US/CA; recordings, IVR |
| Ultimate | $42 | $55 | adds "Call Blocking: Block unwanted callers and spam numbers", Smart DID Routing, SSO |
| Enterprise | custom | custom | 50-user minimum, 48-country calling, SLA |

Sources: https://callhippo.com/pricing (feature quotes), https://hackceleration.com/labs/callhippo-pricing and https://github.com/gttshv8/callhippo (annual/monthly USD). Quo quotes Starter $19 / Professional $29 / Ultimate $45 annual — https://www.quo.com/blog/callhippo-pricing/.

Pro Suite / call-centre family, per user per month:

| Plan | Annual | Monthly | Notes |
|---|---|---|---|
| Bronze | $32 (Quo: $35) | $40 | recording $0.005/min, skill routing, Smart Failover |
| Silver | $39 | $49 | free recording, live listen, dispositions, ACW |
| Platinum | $48–49 | not published | compliance recording, barge, whisper, CSAT, SSO, Smart DID Routing |
| Enterprise | custom | custom | 50-user minimum |

Sources: search summary of https://www.cloudtalk.io/blog/callhippo-pricing/ (Bronze $40/$32, Silver $49/$39, Platinum ~$48), https://www.quo.com/blog/callhippo-pricing/ (Bronze $35, Silver $39, Platinum $49 annual). The live pricing page showed these in INR: Bronze ₹1300, Silver ₹1900, Platinum ₹3200, Enterprise ₹3200+ — https://callhippo.com/pricing.

Add-ons (they say): AI/AI Coaching $10/user/mo; Call Scribe $15/user/mo; Dashboard User $15/user/mo; CNAM $100 one-time (US only); SMS $3/mo + $15 setup; Remediation $100/number; Spam Watch $2–3/number/mo; Branded Calling $0.12/call; AI Copilot $0.12/user/mo. — https://support.callhippo.com/support/solutions/articles/10000099519-how-to-check-add-or-remove-add-ons , https://emitrr.com/blog/callhippo-pricing/ , https://callhippo.com/pricing

Fair-use rule that interacts with reputation (they say): "Outgoing calls to the same number may not exceed 10 calls per hour. Exceeding this limit may result in automatic number blocking." — https://callhippo.com/pricing

## 5. Related features

**They say**

- **Call Blocking (inbound)**: Ultimate-plan feature, "Block unwanted callers and spam numbers to keep your team focused on quality conversations" — https://callhippo.com/pricing. Help article: "Call blocking lets you stop calls from specific numbers, private numbers, or area codes"; "Blocked calls will not be routed to agents or call queues, and recording will not start for those calls." — https://support.callhippo.com/support/solutions/articles/10000080920-what-callhippo-feature-defines-spam-prevention- (Modified 24 Oct 2023; mirror updated 6 Jul 2026). The detailed article it links to (articles/10000060973) returns 404.
- **Country Blocking (outbound)**: Starter and up, "Restrict outbound calls to specific countries to prevent unauthorized international dialing" — https://callhippo.com/pricing. Also a "Price Cap / Outgoing Call Price Limit" feature — https://support.callhippo.com/support/solutions/articles/10000062237--price-cap-or-outgoing-call-price-limit-feature
- **Auto Rotate (caller-ID rotation)**: "Present customers with a different number every time to evade spam markings" — https://callhippo.com/auto-rotate/ ; all plans including free Basic (same page); account-wide toggle (see §3). Announced on LinkedIn about two years ago — https://www.linkedin.com/posts/callhippo.com_auto-rotate-activity-7236684488347398144-umO8
- **DID Group (dialer rotation)**: "a collection of multiple DID numbers that can be assigned to the Auto Dialer for auto-switching"; "The dialer automatically rotates through the assigned numbers in the DID Group"; "typically requires a Platinum Plan"; path Dashboard → Numbers & DID → DID Group. — https://support.callhippo.com/support/solutions/articles/10000075660-what-is-did-group-and-how-to-use-it-in-auto-dialer- (Modified 26 Mar 2025)
- **Smart Failover System**: Basic plan, "Automatically retries calls with an alternate caller ID when a provider rejection is received" — https://callhippo.com/pricing
- **Smart Switch**: "enables agents to toggle between multiple telephony providers"; "automatically shifts your calls to an alternative provider" — https://callhippo.com/smart-switch/. Not reputation-related.
- **Number Auto Replace / Smart Replace**: marketing only — "Automatically replace phone numbers to keep your calls from being flagged as spam" — https://callhippo.com/features/ ; "Instant replacement if flagged" — https://callhippo.com/international-phone-number/
- **STIR/SHAKEN**: "SHAKEN/STIR registration ... mandatory for all users using phone numbers in the US region"; business profile plus "proof of ownership of the number"; "The review process may take up to 7 business days"; explains A/B/C attestation; reduces "the chances of your CallHippo numbers getting marked as spam" — https://support.callhippo.com/support/solutions/articles/10000083484-shaken-stir-registration-on-callhippo (Modified 20 Apr 2026). US number page: "Your number shows up as verified, not flagged." — https://callhippo.com/signup/united-states-phone-number/
- **CNAM**: $100 one-time, US/PR/CA, 15 characters, done through a Twilio secondary customer profile, 24–48 h verification — https://support.callhippo.com/support/solutions/articles/10000071424-how-to-update-cnam-
- **Branded Calling**: $0.12 per call add-on — https://callhippo.com/pricing
- **DNC lists**: predictive dialer page: "Every dial scrubs against federal, state, and internal DNC lists automatically" — https://callhippo.com/predictive-dialer/. The Power Dialer help article contains no DNC content — https://support.callhippo.com/support/solutions/articles/10000051004
- **Local presence**: "Local presence matches your caller ID to the prospect's area code. Pickup rates lift 2-3x, and rotation avoids spam flags." — https://callhippo.com/predictive-dialer/
- **AI Voice Agent** plan lists "Call blocking & spam filtering" — https://callhippo.com/pricing
- **Number masking** (privacy, not spam) — https://support.callhippo.com/support/solutions/articles/10000099597--hide-customer-s-number-or-number-masking-feature
- **India TRAI NDNC / DND scrubbing**: nothing found on any CallHippo page or help centre; the only DND article is ControlHippo chat "Mark a Chat as DND".
- **Inbound anonymous callers**: the help centre only explains why calls show as "Anonymous"; no inbound spam labelling — https://support.callhippo.com/support/solutions/articles/10000099595-understanding-anonymous-caller-ids-in-incoming-calls

**I infer**

- The whole stack is outbound-reputation oriented: rotate (Auto Rotate / DID Group), monitor (Spam Watch), then pay to fix (Remediation $100) or swap via support. Inbound protection is a static block list gated to the top Office tier.
- The DNC-scrubbing claim on the predictive-dialer page is not backed by any help article; the dialer articles describe caller ID, dispositions, AMD and retries but no DNC upload. Treat as marketing until seen.

## 6. Metrics, launch date, screenshots

**They say**

- No efficacy metric is published for Spam Watch. The only customer proof is a testimonial: "CallHippo went an extra mile and suggested a perfect solution. As of now, all of our numbers are clean and have the highest attestation score." — Rostyslav Khanyk, Head of Sales, Brighterly — https://callhippo.com/spam-watch/
- Blog figures (general, not Spam Watch): 50 reps × 100 dials/day, connect rate 8%→5% is "a 37.5% decline", "$1.5M monthly pipeline loss" — https://callhippo.com/blog/general/outbound-spam-flagging-revenue-impact ; "100+ unique-recipient calls a day starts triggering flags"; "one outbound number per 25 to 30 dials per day"; flags appear "within 48-72 hours"; new numbers "10 to 20 calls per day for the first week" — https://callhippo.com/blog/general/calling-from-the-same-number-every-time-is-getting-you-flagged (updated 28 May 2026)
- Auto Rotate: "From buying a number to setting up the auto-rotate feature, all it takes is 3 minutes!" — https://callhippo.com/auto-rotate/
- Screenshots: the Spam Watch pages describe a Numbers list with a "Spam" column and the Plan tab checkbox; Auto Rotate mirror has three captioned screenshots (settings icon top-right; Call & SMS Settings → Advanced Routing; toggle). — https://help.callhippo.com/spam-watch/ , https://help.callhippo.com/auto-rotate/

**I infer — launch window**

- Earliest Wayback capture of https://callhippo.com/spam-watch/ is 14 Feb 2025 (CDX index; later captures Apr 2025, Aug 2025, Jan 2026, Jun 2026). The Oct-2023 "spam prevention" help article lists only Call Blocking and Auto-Rotate, and the Freshdesk article IDs run Auto-Rotate (…83506) < Spam Watch (…89978) < add-ons (…99519). Auto Rotate was promoted on LinkedIn around Sep 2024. Best estimate: Spam Watch shipped between late 2024 and early Feb 2025. No launch post, changelog or press release exists; archived pricing/features HTML could not be grepped because those pages are client-rendered.

## 7. Limitations reviewers and third parties mention

**They say**

- "CallHippo's numbers are mostly treated as SPAM, no direct calls are answered." — Ganesh Iyer, 1 star, 7 Jan 2026 — https://www.trustpilot.com/review/callhippo.com
- "the line I purchased does not receive a single call because it was reported as SPAM nevertheless I NEVER used it." — Mario Ruiz, 1 star, 21 Feb 2024 — https://uk.trustpilot.com/review/callhippo.com?page=5
- Reddit threads "explicitly name CallHippo as a provider whose outbound numbers get flagged as 'Spam Likely,' with at least one team describing a month of remediation and no measurable improvement." — https://www.cloudtalk.io/blog/callhippo-pricing/
- "CallHippo lacks integrated spam protections and requires users to purchase monitoring separately" — https://www.quo.com/blog/callhippo-pricing/ ; JustCall: rivals include "number reputation safeguards ... in its plan tiers" while CallHippo's "total per-seat cost trends higher" once spam monitoring and remediation are added — https://justcall.io/hub/cost/callhippo-pricing/
- "the real all-in cost with AI transcription, AI reports, and Spam Watch can approach 2x the base plan price" — https://github.com/gttshv8/callhippo
- Complaint about "penalties for rotating outbound campaign numbers more than once every six months" and "Rigid Rules and Slow Support" — https://www.cloudtalk.io/callhippo-alternative/
- Positive counterpoint: G2 users say onboarding "is quick to help when numbers get flagged as spam, assisting with changing to new numbers" — search summary of https://www.g2.com/products/callhippo/reviews (G2 returns 403 to direct fetch; Capterra and GetApp review pages contained no spam-related excerpts).
- Product Owl rates CallHippo's local-presence/reputation set as "Best-in-class", citing "automated spam detection, number reputation management, and dynamic rotation" — https://www.productowl.io/sales-engagement/callhippo

**I infer**

- Concrete product limits, from CallHippo's own docs: US/CA only; weekly cadence; boolean output with no per-carrier breakdown, no score, no history; email-only alerting; no action taken on a flag; no per-number opt-in; billed per number on top of every plan; the fix is a $100/number human service. Nothing serves the customer's inbound spam problem beyond a static block list on the $42 tier.
- Reviewer complaints are about the underlying number pool being pre-flagged, which Spam Watch would surface but not solve; that matches the product's monitor-only design.

## Sources

CallHippo (primary)
- https://callhippo.com/spam-watch/
- https://support.callhippo.com/support/solutions/articles/10000089978-what-is-spam-watch-
- https://help.callhippo.com/spam-watch/
- https://support.callhippo.com/support/solutions/articles/10000099628-why-is-my-callhippo-number-marked-as-suspected-spam-
- https://help.callhippo.com/number-marked-as-spam/
- https://support.callhippo.com/support/solutions/articles/10000083506-what-is-auto-rotate-and-how-does-it-work-
- https://help.callhippo.com/auto-rotate/
- https://support.callhippo.com/support/solutions/articles/10000080920-what-callhippo-feature-defines-spam-prevention-
- https://help.callhippo.com/spam-prevention/
- https://support.callhippo.com/support/solutions/articles/10000099519-how-to-check-add-or-remove-add-ons
- https://support.callhippo.com/support/solutions/articles/10000083484-shaken-stir-registration-on-callhippo
- https://support.callhippo.com/support/solutions/articles/10000075660-what-is-did-group-and-how-to-use-it-in-auto-dialer-
- https://support.callhippo.com/support/solutions/articles/10000071424-how-to-update-cnam-
- https://support.callhippo.com/support/solutions/articles/10000099595-understanding-anonymous-caller-ids-in-incoming-calls
- https://support.callhippo.com/support/solutions/articles/10000051004 (Power Dialer)
- https://support.callhippo.com/support/solutions/articles/10000062237--price-cap-or-outgoing-call-price-limit-feature
- https://support.callhippo.com/support/search/solutions?term=spam ; ?term=blacklist ; ?term=rotate ; ?term=CNAM
- https://callhippo.com/pricing
- https://callhippo.com/features/
- https://callhippo.com/auto-rotate/
- https://callhippo.com/smart-switch/
- https://callhippo.com/international-phone-number/
- https://callhippo.com/predictive-dialer/
- https://callhippo.com/power-dialer/
- https://callhippo.com/signup/united-states-phone-number/
- https://callhippo.com/blog/general/outbound-spam-flagging-revenue-impact
- https://callhippo.com/blog/general/calling-from-the-same-number-every-time-is-getting-you-flagged
- https://www.linkedin.com/posts/callhippo.com_auto-rotate-activity-7236684488347398144-umO8

Third party
- https://www.quo.com/blog/callhippo-pricing/
- https://justcall.io/hub/cost/callhippo-pricing/
- https://www.cloudtalk.io/blog/callhippo-pricing/
- https://www.cloudtalk.io/callhippo-alternative/
- https://emitrr.com/blog/callhippo-pricing/
- https://hackceleration.com/labs/callhippo-pricing
- https://github.com/gttshv8/callhippo
- https://www.productowl.io/sales-engagement/callhippo
- https://ecommerceparadise.com/callhippo-review-2026/
- https://www.trustpilot.com/review/callhippo.com
- https://uk.trustpilot.com/review/callhippo.com?page=5
- https://www.g2.com/products/callhippo/reviews (403 on fetch; quoted via search summary)
- https://www.capterra.com/p/159578/CallHippo/reviews/ (no spam excerpts)
- https://www.getapp.com/it-communications-software/a/callhippo/reviews/ (no spam excerpts)
- Wayback CDX: http://web.archive.org/cdx/search/cdx?url=callhippo.com/spam-watch* (first capture 20250214182005)

Not reachable or empty: https://callhippo.com/stir-shaken/ (404), https://callhippo.com/call-blocking/ (404), support article 10000060973 Call Blocking (404), https://help.callhippo.com/call-blocking/ (404), https://www.softwaresuggest.com/callhippo (403), https://bestguide.com/review/callhippo/ (403).
