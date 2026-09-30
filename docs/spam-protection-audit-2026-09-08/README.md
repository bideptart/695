# Spam protection audit — 8 September 2026

Question asked: *How does CallHippo do "Spam Watch"? What does the rest of the market do about spam calls? How would we add spam filtering to our UCaaS/CCaaS?*

Written in plain English. Every claim about another vendor has a link in the Sources section. Where I could not find something, it says **NOT DOCUMENTED**. Where I am guessing, it says **I infer**.

---

## 1. The one-minute answer

**Spam Watch is not a spam filter.** It does not stop spam calls reaching the customer's agents. It watches the customer's *own* phone numbers and tells them when a US or Canadian carrier has labelled one of those numbers as "spam". It runs once a week, sends an email, and does nothing else. CallHippo sells it as an add-on at about $2–3 per number per month, and sells a $100-per-number "remediation" service to get a label removed.

So there are **two different problems** hiding in the phrase "spam filter":

| Problem | Direction | Who suffers | What the market calls it |
|---|---|---|---|
| **A. Our customer's numbers get labelled "Spam Likely"** on other people's phones, so nobody answers their calls | Outbound | Sales and dialer customers | Number reputation, Spam Watch, Number Health, Voice Integrity |
| **B. Spam and robocalls ring our customer's agents** and waste their time | Inbound | Support, reception, every seat | Spam blocking, call screening, blocklist, Suspected spam |

CallHippo only does A (and does it thinly). Dialpad does B well and pushes A to a partner. The large UCaaS vendors (RingCentral, Zoom, Vonage) score every inbound call automatically; the smaller ones (Aircall, JustCall, Grasshopper, 8x8) only offer a manual block list. For A, only Zoom, GoTo, JustCall and Five9 do the registration and monitoring for the customer; everyone else sends the customer to a free registry.

**Where we stand today:** we have one working piece of B (a per-contact "Blocked" tag that the switch really enforces) and nothing for A. We have no spam score, no label in the call log, no anonymous-call rejection, no company-wide block list, no reputation monitoring, and no STIR/SHAKEN signal reaching the platform even though our carrier can send one.

**What I recommend:** build B first because it is cheap, mostly config and code we already have, and every seat benefits. Then build A as a "Number reputation" column on the Numbers screen, using a reputation API we already pay for or can buy per check. Details and a phased plan are in section 8.

---

## 2. CallHippo Spam Watch, in detail

Everything below is from CallHippo's own pages unless marked.

**What it is.** "Spam Watch is a solution that detects whether users' phone numbers have been marked as spam." It "alerts you whenever one of your numbers is flagged, so you can take action to protect your call pickup ratio."

**How it works.**
- Checks the customer's numbers **once a week** ("Your numbers are checked every week for spam or fraud flags"). One help page says "real time"; the product page says weekly. Weekly is the more specific claim, so treat weekly as the truth.
- **US and Canada numbers only.** Any other number shows "NA".
- Output is a three-value **"Spam" column** on the Numbers screen: Yes / Not Spam / NA.
- Sends an **email alert** when a number flips to Yes.
- **Takes no action.** "It alerts you about spam status but does not remove the spam tag." No auto-retire, no auto-swap, no routing change.
- The data source is **NOT DOCUMENTED**. **I infer** it is a single third-party reputation lookup (the boolean output matches that shape, and CallHippo has no consumer app to crowdsource from). CallHippo's own blog names the three US engines (Hiya for AT&T, First Orion for T-Mobile, TNS for Verizon) as the ones that decide labels.

**Where it lives.** Admin only. Profile → Plan and Billing → tick "Spam Watch" → Change Plan. One checkbox for the whole account, billed per US/CA number. You cannot pick which numbers to watch.

**Price.** $3 per number per month on the newest pages (May–June 2026), $2 on older pages. It is an add-on on every plan, never included. Related add-ons: Remediation Service $100 per number, CNAM $100 one-time, Branded Calling $0.12 per call.

**What CallHippo tells you to do when a number is flagged.** Buy more numbers and turn on **Auto Rotate** (changes the "From" number on every call, account-wide, cannot be per-user), register with the Free Caller Registry, fix your Truecaller listing, "avoid rapid, repeated calls", or pay the $100 remediation.

**The rest of CallHippo's spam story.**
- **Call Blocking** (inbound): a static list of numbers, private numbers, or area codes. Only on the top Office plan ($42/user/month). "Blocked calls will not be routed to agents or call queues."
- **Country Blocking**, **Price Cap**: outbound spend controls, not spam.
- **STIR/SHAKEN registration**: mandatory for US numbers, business profile plus proof of ownership, up to 7 business days.
- **DID Group**: dialer rotates through a pool of numbers (Platinum plan).
- **"Number Auto Replace / Smart Replace"**: appears only on marketing pages. No help article, no settings path, no price. **I infer** it is either a manual support workflow or not shipped.
- **DNC scrubbing**: claimed on the predictive-dialer page, not backed by any help article.
- **Manual "mark this call as spam"**: does not exist. Shared crowd list: does not exist. Anonymous-call rejection: does not exist.

**What reviewers say.** Trustpilot reviewers report numbers that arrived already flagged ("the line I purchased does not receive a single call because it was reported as SPAM"). Competitor write-ups say CallHippo "lacks integrated spam protections and requires users to purchase monitoring separately" and that the all-in price with add-ons "can approach 2x the base plan price". Positive note: G2 users say support helps swap flagged numbers quickly.

**Launch.** No announcement exists. Earliest archive capture of the product page is 14 Feb 2025. **I infer** it shipped between late 2024 and Feb 2025.

**Verdict.** Spam Watch is a weekly boolean lookup, sold per number, with a $100 human fix behind it. It is a reasonable thing to offer, but it is the *thinnest* version of the idea in the market. Bandwidth, Telnyx, Five9 and JustCall all monitor daily or continuously and either auto-remediate or show a health score.

---

## 3. How spam labels actually get decided (plain English)

When a US mobile phone shows "Spam Likely", the label was **not** chosen by the caller's phone company. It was chosen by an **analytics engine** that the receiving carrier has hired. There are three engines, and each big carrier uses one:

| The phone that rings is on… | The engine that decides | The label it shows |
|---|---|---|
| AT&T, Cricket, and Samsung's built-in dialer | Hiya | "Spam Risk", "Fraud Risk" |
| Verizon, US Cellular | TNS Call Guardian | "Potential Spam", "Potential Fraud" |
| T-Mobile, Metro, Boost | First Orion | "Scam Likely", "Spam Likely" |

The engines score a number on: how many calls it makes, how many get answered, how long calls last, how many people press "report spam", whether the number is new or recently ported, and whether the call carries a valid STIR/SHAKEN signature. None of the algorithms are published.

Three practical consequences:

1. **A number can be clean on Verizon and flagged on T-Mobile.** Monitoring needs to ask all three, or ask a vendor who aggregates them.
2. **You cannot "fix" a label from your own switch.** You can only register the number (to say "this is a real business"), stop the behaviour that caused it, or ask the engine to review. Registration with all three at once is free at freecallerregistry.com, but it accepts 20 numbers per submission and gives no guarantee.
3. **India is different.** Airtel and Jio label calls inside their own networks ("Suspected SPAM") with no documented way for a business to register or dispute. The only registrable identity layer in India is Truecaller's Verified Business Caller ID (green badge, name, logo, call reason), sold direct or through Route Mobile and similar partners, priced per call that lands on a Truecaller phone. No official INR price is published.

**STIR/SHAKEN in one paragraph.** It is a digital signature added to a call by the carrier that starts it. Level **A** means "we know this customer and we know they own this number". **B** means "we know the customer but can't confirm they own the number". **C** means "we're just passing it along". The receiving side checks the signature and writes the result into a SIP header parameter called `verstat` (values like `TN-Validation-Passed`, `TN-Validation-Failed`, `No-TN-Validation`). Calls with A attestation are less likely to be labelled spam. Calls with no signature or C are treated with suspicion. It only applies to US and Canadian traffic today, and only over IP (a call that crosses an old TDM link loses its signature).

---

## 4. What the market does — vendor by vendor

Six questions per vendor: (a) inbound spam detection and what it does, (b) manual block list and its scope, (c) outbound reputation tools, (d) STIR/SHAKEN, (e) which plan and price, (f) where it sits in the admin.

### 4.1 UCaaS vendors

**Dialpad** (our reference product, from the local help-centre mirror)
- (a) Automatic: "Reliable third-party sources feed information to Dialpad on each inbound call, declaring the spam score." Score 100 is blocked before it reaches anyone. Below that, each *user* chooses three policies: block anonymous numbers, block numbers not in my contacts, block high-score numbers. Each policy has three treatments: **send to voicemail and the Spam folder with no notification**, **send to voicemail but show me a live transcript**, or **"Play caller's name when I pick up"** (caller records their name, the user hears it and presses 1 to accept; contacts skip this). Incoming call screen shows a "potential spam" flag. A **Spam** folder in the inbox holds flagged calls, texts and faxes, with a "Not spam" action that stops the number being flagged again. Adding a caller as a contact exempts them from automatic blocking.
- (b) Two levels in the app. A user blocks a number for themselves only. An admin blocks it for a shared line (department, contact centre) only. There is no screen to see all blocked numbers across an office. A **company-wide** block exists only through the public API (`blockednumbers/add`, "rejected for every user in the company"). Blocking covers calls, SMS and fax. Three block modes: voicemail, "mark as spam" (voicemail plus Spam folder), or "block all" (number appears out of service). Shortcodes and emergency numbers cannot be blocked.
- (c) Dialpad does **not** run reputation monitoring. It tells customers to register with Hiya's free business portal themselves, and explains why it cannot do this on their behalf (Hiya wants the business to own the login). Branded calling is via TNS (US) or Hiya (rest of world), paid, customer contracts directly.
- (d) A-level attestation on all Dialpad numbers. Verified inbound calls show a check mark on the incoming-call screen and the active-call screen.
- (e) Spam blocking is on every plan. Branded calling is a paid partner service.
- (f) User: Your Settings → Call Handling & Voicemail → Call Blocking & Spam Prevention. Admin: shared-line inbox → Block.

**RingCentral (RingEX)**
- (a) Automatic. "RingCentral adds spam risk scores to eligible phone numbers" (US and Canada). Admin picks a sensitivity: **High risk only** (default), **High and medium**, or **All risk levels**, plus a "potential spam threshold" (how many user reports before a number is auto-marked). Company-level handling: **Play announcement** or **Allow to ring**; per-extension adds **Send to voicemail**. Separate toggle to block robocalls to toll-free numbers. A "Reported numbers" review screen with statuses *Marked spam by threshold / by admin / Reported by user*. Unauthenticated STIR/SHAKEN calls show **"Suspected Robocall"** as the caller name. Third-party vendor: NOT DOCUMENTED ("proprietary AI-trained algorithms" plus industry tracebacks).
- (b) Per extension, or account-wide via the company extension (Super Admin only). Full numbers or prefixes, "Block all numbers" allow-list mode with **Trusted numbers**, "Block calls with no caller ID". Blocked callers hear an announcement or go to voicemail. Also blocks fax and text. App: Calls → More → **Block only** or **Block & report spam**. Public API for the list and settings.
- (c) None. "RingCentral cannot control how numbers are tagged by other carriers." Points to carrier forms.
- (d) Signs all outbound, verifies all inbound. Level NOT DOCUMENTED. No positive verified indicator, only the negative label.
- (e) No edition requirement stated. (f) Admin Portal → Phone System → Company → Spam and Blocked Numbers; per user under Users → Phone.

**8x8**
- (a) No automatic scoring. 8x8's own advice is an Auto Attendant as a press-1 screen ("Robocallers typically can't respond to prompts"), block lists, anonymous-caller block.
- (b) Per extension via call-forwarding rules ("Blocked-caller-…"); **does not block calls that arrive through an Auto Attendant, Ring Group or Call Queue**. PBX-wide only via a separate App Store app ("Geo Routing & Call Blocking") with regex, CSV upload, user block requests with admin approval, and a plan-limited entry cap ("for example, five"). Contact Center: a custom field plus a script step.
- (c) None ("8x8 has no control"). CNAM set in Admin Console.
- (d) Implemented and in the FCC database. Level NOT DOCUMENTED. Indicator NOT DOCUMENTED.
- (e) User blocking needs X Series editions; cap depends on plan. (f) Admin Console → Users → Call Forwarding Rules; App Store → Call Blocking.

**Nextiva**
- (a) Label only. Caller name is prefixed or replaced with **"Robo?", "Spam?", or "Fraudulent Call"** when the number is in a national robocaller database (vendor NOT DOCUMENTED). Call Pop shows a **green checkmark** on STIR/SHAKEN pass and a warning on fail. No automatic block or voicemail action documented.
- (b) User: block from call history, direct calls only, not team or queue calls, not texts. Admin: **Selective call rejection** per user with criteria (specific numbers, private, unavailable, forwarded) and schedule, **12 numbers per rule**. Account-wide or per-queue blocking: "contact Nextiva Support". Contact Center has its own Blocked Numbers tool per campaign.
- (c) None. Sends customers to Free Caller Registry with the exact vendor emails. "Nextiva is not able to directly resolve this situation for you."
- (d) Authenticates outbound; non-Nextiva caller-ID numbers need a bill or LOA (about a week). Level NOT DOCUMENTED.
- (e) NOT DOCUMENTED (quote only). (f) Users → Voice Settings → Call Routing → Selective call rejection.

**Zoom Phone** (the most complete UCaaS implementation found)
- (a) **Spam Protection** at account level only ("cannot be enabled at the site and user levels"), off by default except Enterprise. Auto-mark uses "a third-party spam database" (vendor unnamed) with sensitivity **Low / Medium / High**; manual thresholds from user reports (**Maybe SPAM / SPAM / NOT SPAM**); US and Canada only. Handling: **Block this number / Mark without block / Forward to voicemail**; SMS block or mark. **Call Screening** "requires external callers to press a button to connect." Users see Spam / Maybe Spam in history and can auto-delete spam voicemail. A **Spam dashboard**: counts, top-100 impacted numbers, top-100 spam callers, wrongly-marked list.
- (b) Three levels: **account**, **site**, and **user / room / common phone**. Entries: number, prefix, "block calls without caller ID", "block external calls", SMS short codes. Direction inbound or outbound. Blocked caller hears "not available"; blocked calls are logged. Public API (`/phone/blocked_list`). Contact Center has its own list with IP blocking.
- (c) **Enterprise Spam Registration** add-on: **$50 per month per account, regardless of number count**; registers the business and every number with the carriers' analytics providers through a vetting vendor; a **Number Reputation** dashboard scoring maturity, connection, engagement, sentiment, CSV export, populates in 2–4 weeks; **Spam Tag Remediation** for dialer numbers (needs the Auto Dialer add-on or a Contact Center SKU). **Branded Calling** via TransUnion and First Orion. CNAM set by admin.
- (d) **A-level attestation on every outbound call, no setting.** Inbound: a **checkmark icon** on calls with A-level attestation, shown in history, recordings, voicemail, SMS logs and the incoming-call notification.
- (e) Spam Protection on any plan; user-side spam features on Business or Enterprise; dashboard on Business and up; registration $50/month; remediation SKU and branded-calling price NOT DOCUMENTED.
- (f) Admin Center → Settings → Zoom Phone → Spam Protection; Company Info → Account Settings → Block List; Dashboard → Phone → Spam; Number Management → Number Reputation.

**Vonage Business Communications**
- (a) Score-based: "registration mandates, blacklists, and customer/carrier reports" (FTC and FCC sources). Labels: **"Spam Likely" / "Verified Caller" / "Neutral"**, caller-ID prefix "SPAM?". Account-wide actions: **RoboCall Possible / Probable → No action or Send to voicemail**; **Illegal calls → No action, Voicemail, or Block**. Vonage's recommended setting: robo-probable to voicemail, illegal blocked. On the Enterprise product it is on by default, no charge, cannot be disabled.
- (b) Account-wide rules by admins (Phone System → Number Blocking) and per-extension rules by users (Desktop App → Call Blocking, "cannot override account-wide rules"). Rules by country, area code or number; Blocked or Exempt; direction both, inbound, outbound. Quick rules: international, 411, no caller ID. Blocked callers hear a fast busy.
- (c) None ("Vonage cannot submit requests to remove Spam labels on your behalf"). Best-practice article: at most 3 calls per number per day, 4-hour spacing, spread volume.
- (d) Signs A/B/C by ownership; VBC customers "already verified and attested". Inbound shows **"Verified Caller"**.
- (e) Mobile $19.99, Premium $29.99, Advanced $39.99 per line; spam features not in the plan table. (f) Admin Portal → Account → PBX Settings (robo settings); Phone System → Number Blocking.

**GoTo Connect**
- (a) A "suspected SPAM" label appears only if the number is on an FCC list GoTo checks (community staff answer; not in official help). Actions come from admin **call filters**: hang up, play "you have been deny listed", play a sound, send to an extension or dial plan, or send to a voicemail box.
- (b) Call filters are system-wide, admin-only. Ten-digit numbers, `*` wildcards, blank for anonymous. Users can block only from the mobile app.
- (c) **Phone number reputation management** paid add-on (US only): entity verification by GoTo (about 2 weeks), then register 50–1,000 GoTo numbers with one declared intent each; dashboard statuses **Clean / Pending / Flagged / In remediation / Remediation denied / Not rated**, per-carrier ratings for AT&T, Verizon and T-Mobile, refreshed weekly; remediation requested from the dashboard. Price NOT DOCUMENTED.
- (d) Signs outbound; warns intermediaries may strip it. Level NOT DOCUMENTED.
- (e) All plans "Contact Sales". (f) GoTo Admin → Phone system → Utilities → Call filters; Phone numbers → Phone number reputation.

**Genesys Cloud** (CCaaS reference)
- (a) No native spam detection. No attestation shown to agents ("As far as I know, no", Genesys community). Blocking is do-it-yourself in Architect: a Data Table of blocked numbers, looked up at the top of each call flow, then Disconnect or route elsewhere. Anonymous callers: a Decision on `Call.RemoteName == "Anonymous"`. BYOC Cloud flows can read raw SIP headers from the INVITE ("Get SIP Headers" action), so a customer could read `verstat` if their carrier forwards it.
- (b) Per flow, or org-wide via a shared Data Table. No per-user block.
- (c) None. Points customers to Free Caller Registry, Hiya, First Orion, TNS. CNAM via a support ticket.
- (d) A on Genesys Cloud Voice numbers, B on BYOC numbers.
- (e) Nothing itemised on the pricing page. Third-party blocking apps exist on AppFoundry.
- (f) Admin → Architect → Data Tables; Admin → Telephony → Trunks for identity headers.

**Aircall**: manual company-wide blocklist only (Dashboard → Call settings → Blocked numbers), one number at a time, no bulk, no ranges, anonymous numbers cannot be blocked at all. No detection. Attestation "at least B, many A". No reputation tools; advisory article only.

**JustCall**: "Restricted Contacts" (Blacklist / Do Not Dial / Do Not Message), account-wide, CSV bulk upload, and a public API (`/v2.1/contacts/blacklist`). No automatic detection. Outbound: a **Compliance Center** that submits STIR/SHAKEN, CNAM and toll-free verification from one business profile, and a **Number Health** status (Healthy / At Risk / Learning) on the Phone Numbers page for Sales Dialer users, with one free replacement number per month. Branded calling in beta. Attestation B by default, A after registration.

**OpenPhone (now Quo)**: automatic **"potential spam" label** in beta on every plan, toggled per phone number, with a "filter spam calls" option that keeps the call in history but sends no notification. Workspace-wide blocklist with no limit, editable by anyone, managed by admins. **Trust Center** self-service form that pushes the business identity to the US carriers and Free Caller Registry. A-level attestation for registered numbers.

**Ooma Office**: the only mid-market vendor with a named third-party inbound list. "Block suspected spammers" (Pro tier, $24.95) is "Powered by Nomorobo"; handling options: busy tone, keep ringing, or voicemail. Admin block list up to 1,000 numbers, CSV import, anonymous-call block, and a user-contribution toggle. STIR/SHAKEN: NOT DOCUMENTED.

**Grasshopper**: block from call history, account-wide. Per-forwarding-number call screening ("press 1 to accept"). Callers with blocked caller ID are asked to say their name. No detection, no reputation tools, STIR/SHAKEN NOT DOCUMENTED.

### Summary matrix

Read across: what each vendor does on the six questions. "Manual" means a block list only. "Auto" means the platform scores calls without the user doing anything.

| Vendor | Inbound detection | Actions on a spam call | Block-list scope | Outbound reputation | STIR/SHAKEN out / in | Tier / price |
|---|---|---|---|---|---|---|
| CallHippo | None (manual block list on top plan) | Block | Account (numbers, private, area codes) | **Spam Watch**: weekly boolean, email, US/CA | Registration required; level not stated / none | Block list: $42 plan. Spam Watch $2–3/number/mo. Remediation $100/number |
| Dialpad | **Auto** (third-party score; 100 = platform block) | Voicemail silent, voicemail + transcript, say-your-name | Person, or shared line (admin) | None; sends customer to Hiya portal | A / checkmark on verified calls | All plans |
| RingCentral | **Auto** (score, 3 sensitivity levels, user-report threshold) | Announcement, ring anyway, voicemail | Extension, or account (Super Admin) | None | Signs + verifies / "Suspected Robocall" label | All plans |
| Zoom Phone | **Auto** (third-party database, Low/Med/High, user-report thresholds) | Block, mark only, voicemail; press-a-button screening | Account, site, user | **$50/mo/account** registration + reputation dashboard + remediation SKU + branded calling | **A always** / checkmark | Spam Protection any plan; dashboard Business+ |
| Vonage | **Auto** (score from FTC/FCC lists and reports) | No action, voicemail, block, by category | Account and extension | None | A/B/C by ownership / "Verified Caller" | Not itemised |
| Nextiva | Label only ("Robo?", "Spam?") | None automatic | User (12 per rule); account via support | None | Signs / checkmark or warning in Call Pop | Quote only |
| 8x8 | None | Busy, per forwarding rule | Extension; PBX-wide via paid app (plan-capped) | None | Implemented / not stated | X Series editions |
| GoTo Connect | FCC-list label only | Hang up, message, sound, extension, voicemail | System-wide admin filters | **Paid add-on**: register 50–1,000 numbers, weekly per-carrier ratings, remediation | Signs / not stated | Contact sales |
| OpenPhone (Quo) | **Auto** ("potential spam", beta, per number) | Label; optional silent filter | Workspace, unlimited | Trust Center self-service form to carriers | A after registration / not stated | All plans |
| Ooma Office | **Auto** (Nomorobo list) | Busy, keep ringing, voicemail; say-your-name | Account, 1,000 cap, CSV | None | Not documented | Pro $24.95 |
| Aircall | None | Block | Company, one at a time | None; advisory | ≥B, many A / not stated | Not itemised |
| JustCall | None | Block | Account, CSV, API | **Number Health** (Healthy/At risk), Compliance Center does STIR + CNAM, free replacement number monthly | B, A after registration / not stated | Number Health on SalesPro |
| Grasshopper | None | Say-your-name; press 1 to accept | Account | None | Not documented | Not itemised |
| Genesys Cloud | None (DIY in flows) | Whatever the flow does | Per flow or org data table | None | A on GCV numbers, B on BYOC / none shown | Not itemised |
| Talkdesk | **Paid add-on**: fraud score 0–100, spammer flag, spoofing status from attestation | Route on score; agent sees Identity tab | Account | None; advisory | B, A after support case / via add-on | Identity usage-billed |
| Five9 | None (IVR script) | Hang up | Per campaign script | **Number Reputation Management** (Numeracle), continuous, auto-remediation | A free / not stated | Quote |
| NICE CXone | None (Studio script) | Script | Script | Universal Call Branding; weekly attestation updates | B min, A validated / not stated | Not documented |
| **MCM today** | None | Reject (603) for blocked contacts only | Contact tag only; nothing company-wide | None | Unknown level (carrier signs) / nothing reaches the platform | — |

### 4.2 CCaaS vendors

**Talkdesk**: the most complete CCaaS story. (a) Admin **Blocklist** plus a paid **Talkdesk Identity** add-on: a Studio "Validate Phone" step returns a fraud score 0–100, line type, "Spammer" flag, and a **spoofing status derived from STIR/SHAKEN attestation** (Safe = A, Suspicious = B, High risk = C). Agents see it in an "Identity" tab; flows can route on it. (b) Account-wide blocklist at Admin → Preferences → General Settings. (c) No monitoring product; tells customers to self-register. (d) B automatically, A after a support case with a business profile. (e) Plans $85–$225; Identity is usage-billed, price on request.

**Five9**: inbound block only via an IVR script condition on the caller's number (hang up). Outbound: **Number Reputation Management** (partner: Numeracle) with "continuous monitoring" and "automated remediation for labeled numbers", quote-only price. A-level attestation on Five9 numbers at no cost ("Five9 Certified Caller").

**NICE CXone**: no native inbound spam scoring; blocking via Studio scripts. Outbound: all US calls signed at B minimum, A for validated caller IDs, updated weekly; **Universal Call Branding** (32 characters on the recipient's phone) ordered through the customer portal. Price NOT DOCUMENTED.

### 4.3 Carrier and CPaaS layer (what we could buy underneath)

| Carrier | Inbound spam signal | STIR/SHAKEN in | STIR/SHAKEN out | Outbound reputation product | Price |
|---|---|---|---|---|---|
| **DIDWW** (our voice carrier) | **None.** No spam score header exists in the docs. Optional inbound CNAM lookup per trunk (US numbers). | **Yes.** A per-trunk "STIR SHAKEN Mode" that either passes the raw `Identity` header (sales request) or validates the call and adds `P-Stir-Verstat`, `P-Attestation-Indicator` (A/B/C) and `P-Origination-ID`. | Signs by default. **Attestation level NOT DOCUMENTED** ("assigned according to DIDWW policy"). Customer-signed Identity can be relayed on request. | None. Points to TNS, First Orion, Free Caller Registry. | NOT DOCUMENTED |
| **Telnyx** | **Inbound Call Screening**, free since 17 Mar 2026: reputation databases (Nomorobo, YouMail, CallerAPI) + validation + attestation. Per number: **Reject** at the network or **Flag** (display name becomes "SPAM LIKELY", header `X-Telnyx-Call-Screening`). | `verstat` on P-Asserted-Identity, TCP/TLS only, free. | A on Telnyx numbers, B on others. | **Number Reputation API**: spam risk low/medium/high plus four 0–100 scores, batch remediation. | Monitoring $100/month per enterprise; fresh check $0.10; remediation $1.00 per check. Branded calling $50 setup + $50/month + $0.075 per call. |
| **Twilio** | No native filter; Marketplace add-ons (Nomorobo score 0/1, Marchex) on the incoming webhook then `<Reject>`. | `StirVerstat` parameter on the incoming-call webhook, free. | A with an approved Business Profile, B for non-Twilio numbers. | **Voice Integrity**: registers numbers with all three US engines, remediation in 24–48 h. | Voice Integrity price NOT DOCUMENTED. Branded calling $0.12 per call. Lookup caller-name $0.01, line-type $0.008. |
| **Bandwidth** | Anomaly detection / Pindrop products, quote-only. | `verstat` on PAI per location, free; raw Identity pass-through, free. | A on Bandwidth numbers. | **Number Reputation Management** dashboard, daily monitoring, remediation, alerts; covers non-Bandwidth numbers since Feb 2026. | NOT DOCUMENTED |
| **46 Labs** | Marketing only ("machine-learning fraud prevention"). | NOT DOCUMENTED | NOT DOCUMENTED | Marketing claims monitoring across Hiya/TNS/First Orion. | NOT DOCUMENTED |

### 4.4 Reputation and data vendors (what a filter would call)

| Vendor | What you get | How you integrate | Published price |
|---|---|---|---|
| **Nomorobo Enterprise API** | `risk_score` 1–100 with published action bands (1–20 always allow, 41–60 allow but flag, 61–80 block with override, 81–100 always block), STIR/SHAKEN level, reported name, category, plus a downloadable blocklist for local caching | REST `GET /check?From=&To=` with an API key; or via Twilio Lookup add-on | Prepaid query packs, per-query price NOT DOCUMENTED. Via Twilio about $0.003 per lookup (2023 figure). Free landline service ended 1 Jan 2026. |
| **TrueCNAM / TrueSpam** | CNAM name plus a `spam_score` 0–100 on every query; FreePBX convention blocks at 80 | REST `GET api.truecnam.net/api/v1` | Carrier/SP only, billed on query capacity not per query; TrueSpam free on top of CNAM. Dollar figures NOT DOCUMENTED. |
| **Hiya Protect / Number Reputation API** | Strongest signal (powers AT&T and Samsung). Real-time lookup returns SPAM / SCAM / neutral; a cached spammer list as a downloadable file; a Number Reputation / Business Registration API aimed at UCaaS resellers | REST, **contract-gated**, "not a self-service API" | NOT DOCUMENTED ("premium… fees may apply"). Free: the "Caller Reputation" report card per number after registering. |
| **Telnyx Number Reputation** | See carrier table | REST | $100/month + $0.10 per fresh check |
| **TNS** | Call Guardian (carrier side); enterprise reputation monitoring with alerts and an API; branded calling | Portal + API, custom | Custom. Reseller price $0.05–$0.09 per branded impression. |
| **First Orion** | INFORM branded calling (T-Mobile's engine); AFFIRM number monitoring; free number registration | Portal, REST, SIP | Branded: 250 calls $31/mo, 1,000 calls $104/mo, 20,000+ from $1,200/mo. AFFIRM price NOT DOCUMENTED. |
| **Numeracle** | Registers a verified identity with all three engines, monitors, auto-submits remediation; the aggregator Five9 and CloudTalk resell | Portal + API, onboarding 15–21 days | NOT DOCUMENTED |
| **Free Caller Registry** | Free registration with Hiya, TNS and First Orion in one form | Web form, 20 numbers per submission or a file under 100 KB | Free. No SLA, "does not guarantee redress". |
| **Truecaller for Business** (India) | Verified green badge, name, logo, call reason on Truecaller phones; Growth and Enterprise plans | Direct or through partners (Route Mobile, Pulse) | NOT DOCUMENTED officially; priced per call landing on a Truecaller phone |
| **Google Verified Calls** | **Dead.** Sunset by Google (Telnyx FAQ, Sep 2023). | — | — |
| **CNAM dips** (inbound caller name) | 15-character name for a US number | HTTPS GET | Bulk Solutions $0.002, Telnyx $0.003, Twilio $0.01 per dip |

---

## 5. The rules behind the reference design

Reading Dialpad's four spam articles side by side gives five rules. They decide every open question about where a feature should sit in our product.

1. **Score at the edge, policy at the person.** The platform blocks only the certain cases (score 100) for everyone. Everything below that is the *user's* choice, because the cost of a false block falls on the user, not the platform.
2. **Three treatments, never just "block".** Voicemail-and-hide, voicemail-and-show-me, or make-the-caller-say-their-name. A hard reject is reserved for numbers a person explicitly blocked. This keeps false positives recoverable.
3. **Contacts are the allow list.** If a number is in your contacts it is never treated as spam. That is the whole allow-list model; there is no separate allow-list screen.
4. **Block scope follows line ownership.** A person blocks for their own line. A shared-line admin blocks for that shared line. The company-wide list is deliberately kept off the screens and offered only through the API, because a company-wide block is an administrative act that should leave a trail. (Most other vendors put the company list on a screen; Ooma caps it at 1,000, RingCentral restricts it to the Super Admin. We should ship the screen but keep the audit trail.)
5. **Reputation of your own numbers is the customer's job, with the vendor pointing the way.** Dialpad explicitly refuses to register numbers on the customer's behalf. JustCall, Five9 and OpenPhone go further and do it. The market is moving toward "we do it for you".

Two structural guarantees worth copying: shortcodes and emergency numbers can never be blocked, and "unmark as spam" from the Spam folder must both restore the call and stop the number being flagged again.

**Vocabulary mapping (ours on the right; never write the competitor's word into the product):**

| Their word | Ours |
|---|---|
| Spam Watch, Number Health, Voice Integrity | **Number reputation** (a column and a status on the Numbers screen) |
| Auto Rotate, DID Group | **Caller ID pool** (campaign `callerId[]`, already exists) |
| Call Blocking, Blocklist, Restricted Contacts | **Blocked numbers** (company list) and the **Blocked** contact tag (already exists) |
| Call Blocking & Spam Prevention (per-user settings) | **Call screening** (My Phone → Call screening) |
| Spam folder | **Spam** filter on the call log |
| Suspected spam / Spam Likely / potential spam | **Suspected spam** label on the incoming-call card and the call log |
| Play caller's name / Call Announce | **Ask callers to say their name** |

---

## 6. What we have today (audited on the live switch, 8 Sep 2026)

The audit read the *live* router on the production switch (3,875 lines; the repo copy in backend-patches is 1,200 lines behind), the live Kamailio config, the live FreeSWITCH profiles, a real inbound DIDWW call dump, and 2,046 stored CDRs. Nothing was changed.

| Capability | What exists | Does anything act on it? | What is missing | Buildable now? |
|---|---|---|---|---|
| Block a specific number | Contact tag **Blocked** (`is_blocked` / `tag=BLOCK`) on the contact record; Block/Unblock menu on the Contacts list | **Yes.** The live router checks it on every inbound DID call (`caller_is_blocked`, 60-second cache, fails open) and rejects with SIP 603 plus a busy tone. | Not checked on transfers, campaign calls, agent-dialled outbound, or SMS. Must be a contact; no plain number list. The picker offers "Send to voicemail" but the switch always hard-rejects, and the treatment is not stored. No phone index on the contacts collection (the query scans the company's contacts; the cache hides this). | Yes |
| Company-wide blocked-numbers list | Nothing | — | A list of numbers/ranges not tied to a contact, with who added it and why | Yes |
| Anonymous-call rejection | `display_number.show_number_if_blocked` on the person; "Call Screening" dropdown on the number-forwarding summary | **No.** Both are stored-only or dead UI. The router never reads them. | Router already sees `Caller-Privacy-Hide-Number` on every call | Yes |
| Treat callers not in contacts differently | Same dead dropdown ("If caller not in contact list") | **No.** | A per-person setting and a treatment | Yes (router already queries contacts) |
| Spam score, automatic block | Nothing. No vendor key, no lookup. | — | A reputation lookup in the router with a cache and a hard timeout | Yes with a vendor key |
| "Suspected spam" label on screen and in the call log | Nothing. `call_history` has no score/label column; the router's `call_blocked` variable is dropped by the CDR ingest, so a rejected call shows only as `CALL_REJECTED`. | — | Two columns and one ingest change; a filter on the call log; a badge on the incoming-call card | Yes |
| Ask callers to say their name | Nothing | — | A small FreeSWITCH script: record 3 seconds, ring the person, play "X is calling, press 1" | Yes |
| STIR/SHAKEN result on inbound | Nothing reaches the platform. On a real DIDWW call there was no `Identity`, no `verstat`, no `P-Asserted-Identity`. Kamailio does not strip them; DIDWW simply is not sending them on our trunk. | — | Turn on DIDWW's "STIR SHAKEN Mode" on the inbound trunk; copy the headers through Kamailio; read them in the router | Yes (config + small code) |
| Edge rate limiting | None. Kamailio loads no pike/antiflood; the stock config's antiflood block is not in the running config. | — | Per-source-IP and per-caller rate limit | Yes |
| Outbound attestation level | Unknown. Nothing on our side signs calls; DIDWW signs but does not document the level. | — | One question to DIDWW: "what attestation do our DIDs get?" | Ask |
| Number reputation monitoring (the Spam Watch equivalent) | Nothing | — | Weekly job, a "Reputation" column on the Numbers screen, an email alert, and a way to pull a flagged number out of the campaign pool | Yes with a vendor |
| Caller ID rotation | Campaign `callerId[]` pool with `rotateCallerId` (picks the number matching the lead's area code, else random) | **Yes** in the dialer | Not health-aware: a flagged number keeps being used | Yes |
| Outbound CNAM | DIDWW supports CNAM OUT per DID at the carrier | — | No screen in our product to set it | Yes (carrier API) |
| DNC | `dnc_number` list, FTC sync, in-call "add to DNC" | **Yes**, dialer only | Not applied to agent-dialled calls; the contact `is_dnc` flag is stored-only; the list has two homes (main DB and tenant DB) | Yes |
| SMS spam / STOP | Nothing reacts to STOP; blocked contacts still get SMS through | — | Separate item, already in memory as an open hole | Yes |

**Where a filter plugs in.** The router is the right place. At line 3105 of the live `dialplan_service.py` the caller number, the dialled number, the tenant and its database are all known, and the existing contact-block check sits at 3116. A spam decision belongs right beside it. The router answers FreeSWITCH synchronously inside a 10-second `mod_xml_curl` timeout, so any external lookup must be capped at about 300–500 ms with a local cache in front of it, exactly like the existing 60-second block cache. Kamailio (2 workers, carrier branch at `routing.cfg:91`) should only copy headers into `X-` headers and never make HTTP calls.

---

## 7. Gap or regression?

Every item in the table above is a **gap**, not a regression. Nothing in the older router copy, the older frontend, or the CDR corpus shows spam handling that once worked. There is no old build to restore from. The two dead UI pieces (the number-level "Call Screening" dropdown and the person-level "show number if blocked" flag) were designed and never wired, which is the "worse than absent" case: the screen promises what the switch does not do.

---

## 8. How we would add it: a phased plan

Ordering principle: everything that is config or code we already own goes first, because it costs nothing per call and protects every seat. Vendor lookups come second. Outbound reputation, which needs a paid data source, comes third.

### Phase 0 — turn on the signals we already pay for (days)

1. **Ask DIDWW to enable "STIR SHAKEN Mode" (validate and add headers) on our inbound trunk.** Result: every US/CA call arrives with `P-Stir-Verstat` and `P-Attestation-Indicator`. Free according to the docs; confirm.
2. **Make the headers visible to the router.** DIDWW's headers are `P-` prefixed, so FreeSWITCH already exposes them as `sip_h_P-Stir-Verstat` and `sip_h_P-Attestation-Indicator` without any Kamailio change. If DIDWW is asked to pass the raw `Identity` header instead, FreeSWITCH can verify it itself (`sofia_stir_shaken_vs` sets `sip_verstat`), or Kamailio can copy it into an `X-` header. Set `p-asserted-id-parse=verbatim` on the inbound profile so a `verstat` parameter on P-Asserted-Identity survives. All config, no HTTP.
3. **Ask DIDWW what attestation level our outbound calls receive.** If it is B, ask what is needed for A (usually a letter of authorisation per number range).
4. **CDR:** add `spam_label` (text) and `spam_score` (small int) to `call_history`, persist the router's existing `call_blocked` variable, and extend the ingest column list.
5. **Fix the honesty problem in the Block picker:** either store and enforce the chosen treatment (voicemail vs reject) or remove the voicemail option until the switch supports it.
6. **Add a phone index on the contacts collection** (the block lookup currently scans).
7. **Enable Kamailio's antiflood (pike) on the carrier and user branches.** It is in the stock config, just not loaded.

### Phase 1 — inbound protection with no vendor (one to two weeks)

Build the four things Dialpad gives every user, using data the router already has:

1. **Blocked numbers (company list).** New `company_settings` section `blocked_numbers` (number or prefix, note, who, when; cap 1,000 like Ooma). Router reads it through the existing `company_section()` cache right beside the contact-block check. Enforce it on transfers and campaign inbound too, and on SMS in `sms-api`. Screen: Admin → Company → Blocked numbers; also "Block this number" from the call log row.
2. **Call screening per person.** New keys in `users.settings` (already loaded on the PHONE and EXTENSION branches): `screen_anonymous`, `screen_unknown`, `screen_suspected_spam`, each with a treatment: `voicemail_silent`, `voicemail_notify`, or `ask_name`. Screen: My Phone → Call screening, and the same block in the admin People drawer.
3. **Ask callers to say their name.** A FreeSWITCH Lua step: play "please say your name after the tone", record 3 seconds, then bridge to the person with a pre-answer prompt "X is calling, press 1 to accept". Contacts skip it. This is the treatment that makes false positives harmless.
4. **Spam on screen.** Incoming-call card shows "Suspected spam" or "Anonymous" from the channel variables; the call log gets a **Spam** filter; a row action "Not spam" clears the label and, if the number is in the company list, removes it.
5. **Rule module with tests.** One function `screening_decision(caller, tenant_policy, person_policy, contact_match, verstat, score)` returning `allow | voicemail_silent | voicemail_notify | ask_name | reject`, with the precedence written as comments: contact match wins over everything; person block beats company policy only in the more restrictive direction; shortcodes and emergency numbers are never blocked.

### Phase 2 — a real spam score (two to three weeks, per-call cost)

1. **Pick one lookup vendor.** Recommendation: **Nomorobo Enterprise API** first, because it is self-serve (prepaid packs), returns a 1–100 score with published action bands, and ships a downloadable blocklist we can cache locally so most calls never make a network request. **Hiya** is the stronger signal but is contract-gated; revisit at volume. **TrueCNAM** is a good second choice if we also want CNAM names, since the spam score rides free on the CNAM query.
2. **Router hook:** cache-first lookup, 300 ms timeout, fail-open. Score ≥ 81 → platform block (the Dialpad "score 100" rule); 61–80 → treated as "suspected spam" and handed to the person's policy; below that, allow.
3. **Key storage:** `/opt/fs-xml-api-1.2.5/.env` on the switch box, following the existing `DID_WW_KEY` pattern. Each clone (695, ucaas.in, acepeak) needs its own entry.
4. **Inbound caller name.** If we choose TrueCNAM or turn on DIDWW's per-trunk CNAM lookup, the incoming-call card finally shows a name for non-contacts. Today it shows the number twice.

### Phase 3 — number reputation, the Spam Watch equivalent (two to three weeks)

1. **Data source.** Options in order of ease: **Telnyx Number Reputation API** ($100/month plus $0.10 per fresh check, covers all three US engines' output as spam-risk plus four sub-scores, works for numbers we did not buy from Telnyx); **Hiya Caller Reputation** (free but manual, per business login, no API without contract); **Numeracle** (does registration and remediation for you, quote-only, 3-week onboarding).
2. **Job:** daily (not weekly; Bandwidth and Five9 are daily/continuous, and CallHippo's weekly cadence is what reviewers complain about). Store the result per DID in `did_numbers` (`reputation_status`, `reputation_score`, `reputation_checked_at`).
3. **Screen:** a **Reputation** column on Admin → Numbers (Healthy / At risk / Flagged / Not checked), with a detail drawer showing the sub-scores and history.
4. **Alert:** email the company admins when a number flips to Flagged. Reuse the existing alert rules in security-api.
5. **Act on it:** the campaign dialer skips Flagged numbers when picking from the caller ID pool (`DialerEngine.ts`, the area-code pick). That is the one thing CallHippo does not do and every reviewer wishes it did.
6. **Registration guidance:** a help panel on the Numbers screen linking to Free Caller Registry and the Hiya business portal, and a "Register this number" checklist. Later: Numeracle or Hiya's Business Registration API to do it on the customer's behalf.
7. **Outbound CNAM screen:** set the 15-character name per DID through DIDWW's CNAM OUT.

### Phase 4 — India and SMS (later)

- **India:** Truecaller Verified Business Caller ID through a partner; TRAI's telemarketing numbering rules for campaign callers (see regulatory section).
- **SMS:** handle STOP, and make the blocked-numbers list apply to inbound SMS. Already tracked separately.

---

## 9. Pricing shape (evidence, not our prices)

| What | What the market does | Suggested shape for us |
|---|---|---|
| Inbound spam blocking and screening | Dialpad: every plan. OpenPhone: every plan (beta). Ooma: Pro tier. CallHippo: top Office tier only. Telnyx: free at the carrier. | **Include on every plan.** It is a by-product once the router has the data, and charging for it loses deals. The per-call lookup cost is under a cent; treat it like transcription and absorb it. |
| Number reputation monitoring | CallHippo $2–3 per number per month, add-on. JustCall: included for Sales Dialer seats. Telnyx wholesale: $100/month plus $0.10 per check. | **Included for campaign/dialer plans, per-number add-on for others.** The underlying cost is roughly $0.10 per check per number per day at Telnyx list price, so $3/number/month at a daily cadence is break-even at best; weekly is cheap. Decide cadence before price. |
| Remediation | CallHippo $100 per number (human). Telnyx $1 per check (API). Numeracle: bundled. | **Do not sell a $100 human service.** Offer "request review" as a button that calls the API, and register numbers on the customer's behalf. |
| Branded calling | Twilio $0.12/call, Telnyx $0.075/call, First Orion $31–$104/month tiers, Hiya from $29/month. Dialpad: partner contract. | **Pass-through with margin, later.** Not a phase-1 item. |

---

## 10. Decisions for the owner

1. **Company-wide block list or line-scoped only?** Dialpad has no company list; Ooma, Aircall, Talkdesk and OpenPhone do. I recommend company list plus per-person screening. Say if you want the Dialpad shape instead.
2. **Which lookup vendor for inbound?** Nomorobo (self-serve), TrueCNAM (CNAM plus score), or Hiya (best data, contract). The router hook is the same for all three.
3. **Which reputation source for outbound?** Telnyx API (fast to start, list price known) or Numeracle (does the registration work too, quote-only).
4. **Cadence and price for Number reputation.** Daily monitoring costs real money per number; weekly is nearly free. Pick before setting a price.
5. **Hard-reject or voicemail for blocked contacts?** The picker promises voicemail today; the switch rejects. One of the two must change.
6. **DIDWW attestation.** If our outbound calls are B, do we pay for the paperwork to get A? This affects every sales customer's answer rate more than any feature in this report.

---

## 11. What I did not verify

- Whether DIDWW actually sends `Identity`/`verstat` on our trunk and it is lost, or does not send it. No packet capture was taken; the evidence is one real call dump and 2,046 CDRs with zero such headers.
- Whether the current FreeSWITCH build was compiled with STIR/SHAKEN support (`sofia_stir_shaken_vs`); if not, the DIDWW "validate and add headers" mode is the path, since `P-` headers need no build change.
- The router's HTTP server concurrency (whether a slow lookup blocks other calls).
- Whether a rejected solo leg is inserted into `call_history`.
- 46 Labs inbound headers (no sample in the last 1,500 CDRs).
- CallHippo's actual data source and whether "Number Auto Replace" exists as a product.
- Any pricing marked NOT DOCUMENTED above.

---

## 12. Standards and rules, in plain English

**STIR/SHAKEN.** The carrier where a call starts signs a small token saying how much it vouches for the caller ID, puts it in a SIP `Identity` header, and the carrier where the call ends checks the signature. Three grades: **A** "this is my customer and I gave them this number"; **B** "this is my customer but I can't confirm they own this number" (typical when the number is held elsewhere); **C** "I'm only a gateway, this came from outside". Any old-style TDM hop strips the signature. Only US and Canada mandate it.

**verstat.** The receiving carrier writes its verdict as a `verstat` parameter on the P-Asserted-Identity (or From) header handed to the PBX: `TN-Validation-Passed`, `TN-Validation-Failed`, or `No-TN-Validation` (nothing to check; not a failure). Telnyx, Twilio and Bandwidth append the level (`TN-Validation-Passed-B`); DIDWW uses its own `P-Stir-Verstat` and `P-Attestation-Indicator` headers. Rule of thumb for a PBX: Passed with A gets a tick; No-TN-Validation is unknown and must not be punished; Failed is a spoof suspect.

**Who may sign in the US.** An operating company number, a current FCC Form 499-A, a Robocall Mitigation Database entry, a token from the policy administrator, then a certificate. Since 18 September 2025 every obligated provider must sign with its **own** certificate (a partner may host the signing, but the certificate and the attestation decision are yours); pure resellers are exempt. **Question for us:** are we a reseller riding on DIDWW's and 46 Labs' signatures, or a provider that must hold its own certificate? Nobody has answered this yet.

**TRACED Act (US, December 2019).** The law that ordered the FCC to mandate STIR/SHAKEN, created the traceback consortium, and gave carriers a safe harbour for good-faith blocking. It is the reason the labels exist.

**Robocall Mitigation Database.** Every provider in the US call path must be listed, with a certification and a written mitigation plan; carriers must refuse traffic from unlisted providers. Since the 2024 order: a $100 filing fee, annual recertification by 1 March (first one was 1 March 2026), updates within 10 business days, base fines of $10,000 for false information and $1,000 for stale information. Over 1,385 providers were removed in August 2025. DIDWW says a customer who resells to end users calling the US may have to file their own entry.

**UK (Ofcom).** No STIR/SHAKEN. Instead, every call must carry a valid, dialable caller ID; carriers must block invalid caller IDs and, since 29 January 2025, any international call presenting a UK landline number. Two caller IDs matter: the network number (where the call really came from) and the presentation number (what is shown).

**India (TRAI).** Commercial calls may only come from designated series: **140** for promotional calls (sender registers on the DLT platform with a carrier; consumers block by category on DND) and **1600** for service and transactional calls from regulated entities and government (these cannot be tagged, blocked or filtered; the banking deadline was 1 January 2026). Commercial calling from an ordinary 10-digit number is banned and can lead to disconnection for up to two years. The February 2025 amendment set the complaint trigger at 5 valid complaints in 10 days, with a 15-day outgoing bar for a first offence and a one-year disconnection plus cross-operator blacklist for repeats; senders must pre-declare auto-diallers; operators must monitor volume, duration and in-to-out ratio in real time. Network labelling is separate: Airtel's "Suspected SPAM" since 28 September 2024, Jio's "Spam Alert" in testing, and a KYC-name display (CNAP) ordered by the Department of Telecommunications in January 2025. Ordinary business lines used for normal customer conversations are not telemarketing.

**Canada (CRTC).** STIR/SHAKEN mandatory since 30 November 2021; universal blocking of malformed caller IDs since December 2019; traceback participation is a condition of service for every voice provider since 2025.

**What this means for the design.** A US inbound filter has two free signals before any vendor is paid: the `verstat` result and the attestation level. An Indian inbound filter has neither; it needs a reputation list or behavioural rules (repeat short calls, sequential dialling). Outbound in the US is about attestation and registration; outbound in India is about the 140/1600 series and Truecaller. Our campaign dialer, if sold to Indian customers, must dial from a 140 number, which is a numbering and carrier question before it is a software one.

---

## 13. Building blocks we can self-host

- **FreeSWITCH** can sign and verify STIR/SHAKEN natively when built with the library: `sofia_stir_shaken_vs` verifies an `Identity` header and sets `sip_verstat` and `sip_verstat_detailed` (`TN-Validation-Passed-A` and so on), and `sip_stir_shaken_attest=A|B|C` signs an outbound leg. Carrier-supplied `verstat` on P-Asserted-Identity needs `p-asserted-id-parse=verbatim` on the profile.
- **Kamailio** has a `stirshaken` module (check and add Identity) and `pike` for SIP floods (per source IP, 30 requests per 2 seconds by default). Neither is loaded in our running config.
- **Press 1 to connect** is `play_and_get_digits` in the dialplan: prompt, wait for a digit, bridge on success, voicemail on timeout, contacts skip it. Robocallers never hear the prompt; a FreePBX community version reports over 95% catch rate combined with a score lookup.
- **Anonymous and malformed caller ID rejection** is a regex on the caller number (no NANP shape, more than 15 digits, "anonymous" or "restricted") then hang up. This is the same rule Canada and the UK impose on carriers.
- **Public data.** The FTC publishes Do Not Call complaints as a free API (number, date, robocall yes/no, refreshed each weekday). It is one signal, not a blocklist.
- **Behavioural rules** (what the engines themselves score): sudden volume from a number with no history, a high share of very short calls, low answer rate, sequential dialling of adjacent numbers. All of this can be counted in Redis from the switch events we already receive. It is the only tool that works in markets with no reputation API.

---

## Sources

Full citations with quotes are in the six research appendices in `_research/`:

- `callhippo-spam-watch.md` — CallHippo help centre, product pages, pricing, blog, reviews, Wayback.
- `ucaas-ringcentral-8x8-nextiva-zoom-vonage-goto.md` — vendor help centres and developer APIs.
- `ucaas-genesys-aircall-justcall-openphone-ooma-grasshopper.md` — vendor help centres, Genesys community and AppFoundry.
- `ccaas-and-carrier-layer.md` — Five9, Talkdesk, NICE, Twilio, Telnyx, Bandwidth, DIDWW, 46 Labs.
- `reputation-and-data-vendors.md` — Hiya, TrueCNAM, Nomorobo, YouMail, TNS, First Orion, TransUnion, Numeracle, Free Caller Registry, Truecaller, Google Verified Calls, CNAM pricing.
- `mcm-codebase-audit.md` — file and line references on the live switch, Kamailio, router, CDR ingest, frontend and backend services.
- `market-survey-merged-with-standards.md` — the consolidated market survey, the standards and regulatory section with citations (FCC, Ofcom, TRAI, CRTC), and the open-source building blocks (FreeSWITCH, Kamailio, OpenSIPS, Asterisk).

Dialpad articles were read from the local mirror at `/root/dialpad-kb/articles/`: `call-blocking-spam-prevention.md`, `block-a-number.md`, `stirshaken-for-dialpad-users.md`, `how-to-prevent-being-flagged-as-a-spam-caller.md`, `branded-calling.md`, `caller-id-faqs.md`, `call-spoofing.md`.

Key primary pages:
- https://callhippo.com/spam-watch/ and https://support.callhippo.com/support/solutions/articles/10000089978-what-is-spam-watch-
- https://doc.didww.com/voice/inbound-trunks/technical-data/stir-shaken.html and https://doc.didww.com/voice/outbound-trunks/stir-shaken-outbound.html
- https://support.telnyx.com/en/articles/8037040-inbound-call-screening and https://developers.telnyx.com/docs/number-reputation/pricing
- https://assets.nomorobo.com/enterprise/Nomorobo%20Enterprise%20API%20Documentation%20v2.1.pdf
- https://support.truecnam.com/support/solutions/articles/5000592299-cnam-query-api-call
- https://developer.hiya.com/docs/guides/voice-protection/number-reputation/get-started
- https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0057965 and KB0083526
- https://support.ringcentral.com/article-v2/managing-spam-detection-and-filtering-in-the-admin-portal.html
- https://businesssupport.vonage.com/articles/answer/Robo-and-Illegal-Call-Management
- https://www.freecallerregistry.com/fcr/
- https://www.airtel.in/press-release/09-2024/airtel-cracks-down-on-spam-launches-indias-first-ai-powered-network-solution-for-spam-detection/
