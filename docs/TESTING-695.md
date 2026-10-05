# Manual test plan for 695.mycountrymobile.com (staging)

Written 1 Oct 2026 for the second release of the day: branch `feature/fax-round-2` (commit
`cc114aa9`), and brought up to date on 2 Oct 2026 for the third round, branch
`feature/fax-round-3`, and again that afternoon for the plans and add-ons wiring (what each plan
sells, the next bill, who may change a plan) and for the portal security changes on
`feature/portal-security`, and once more that evening, when round 3 was live, for the back office's
rebuilt Add-ons screens and for what is and is not published. It replaces the first plan, which
described fax as a number bought with a card. Fax is now sold as a licence for each fax line: what that means is in
`docs/FAX-LICENCE-MODEL.md` and `docs/FAX-V2-CONTRACT.md`, what round 3 adds is in
`docs/FAX-ROUND-3.md`, and the order each round goes live in is `docs/FAX-ROLLOUT-RUNBOOK.md`.

**Where it stands.** Rounds 1 and 2 and the licence model are live (since 2 Oct 2026,
05:12 UTC), and the first real fax has been sent (the first attempt failed at the carrier, **Send
again** delivered it). No fax has been *received* yet: I1 to I18 have not been run. **Round 3 is
live**: the server part since 2 Oct 2026, 14:31 UTC, and the portal since 15:34 UTC (P14 to P20
in section 0). Sections A to N are the plan for rounds 1 and 2, with what round 3 changes
corrected where it changes it (each such row says "since round 3"). Sections Q to W are the
round-3 behaviour. The plans and add-ons wiring (what each plan sells, the next bill, who may
change a plan) went live with round 3, so its rows say "since round 3" too.

**Not live yet (2 Oct 2026, 17:00 UTC).** The portal security changes (`feature/portal-security`)
are published with the next portal deploy. The rows that describe them are F30, M6 to M13,
OUT-06, OUT-07, OUT-08 and OUT-10 (in section M), U11 and U12; each of those sections has one
line at its top saying so: **these rows need the portal published after 2 Oct 2026 16:00 UTC**
(P21). Leave them NOT RUN until then. Two server patches are not installed either: number ageing
(`apply-number-ageing.sh`, which arrives in report mode) and the second round of the back
office's API (`apply-back-office-api-2.sh`); and the back office itself has a later build than
the one installed at 15:19 UTC. Only section X depends on any of them (BO-08 to BO-10), and says
so on the row.

Run this after `staging` has been deployed to 695. `main` stays frozen until every
**blocking** scenario passes and the owner signs section P.

**This site takes real money.** 695 uses a LIVE Stripe account, so every card payment in this
plan is a real charge on a real card. The steps that take one are marked **REAL PAYMENT**;
there are three (D8, E14 and N2; N2 is the purchase that U1 to U3 read in detail), and one
optional row, V3, that takes one only if a refusal it expects does not happen. Use a card that
does **not** ask for 3-D Secure: a payment that needs it will not complete on this site yet (see
section O, Known not to work yet).

Record each result as **PASS / FAIL / BLOCKED / NOT RUN**, with who ran it, when, and one
piece of evidence (a screenshot, a log line, a URL). "It looked fine" is not evidence. A
scenario that cannot be run because something is missing is BLOCKED, never PASS. A row marked
*(optional)* may be left NOT RUN without holding up the sign-off; say why.

In sections C to M, and Q to V, every row is one action. Do what the row says, compare the screen with
"You should see", and write the result in the Tick column. Text in "double quotes" is what
the screen says, word for word; a **bold** word is a button, a tab or a menu entry. Inside a
quotation, L1, L2, L3, Admin A, User B and Far end stand for the real number or name, and
"…" for anything else that varies.

Run the sections in order: each one sets up what the next needs. One person can run C to M
in about two hours with the two portal users, the back-office login, a card and an outside
fax number. Q to V, which come after N, take about another hour (V needs one more login, Admin C).

## 0. Before you start

| # | Needed | How to check | State on 2 Oct 2026, 17:00 UTC |
|---|---|---|---|
| P1 | SMS session fix applied | `grep -c MCM_SMS_INTERNAL_AUTH_V1 /var/www/prod/default-api/dist/services/SmsApiService.js` prints `1` | done |
| P2 | SMS service reaches MySQL | `pm2 logs sms-api --lines 20 --nostream \| grep 'SQL-DB connected'` | done |
| P3 | SMS service has the second-round fax module (runbook, round 2, step 1) | `curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3004/api/v1/fax/usage` prints `401` (not `404`) | done |
| P4 | Server-side fax rules applied | `grep -c MCM_FAX_PURCHASE_RULES_V2 /var/www/prod/default-api/dist/routers/faxRoute.js` prints `1` | done |
| P5 | Settlement and release applied (runbook, round 2, step 2) | `grep -c MCM_FAX_RELEASE_V2 /var/www/prod/default-api/dist/controllers/CronController.js` prints `1` | done |
| P6 | Fax licences applied (runbook, round 2, step 3) | `grep -c MCM_FAX_LICENCE_V1 /var/www/prod/default-api/dist/routers/faxRoute.js` prints `1` | done |
| P7 | The existing fax line has a licence (runbook, round 2, step 4) | Row D2 reads "1 held · 1 in use · 0 spare" | done |
| P8 | The licence's figures are set and it is on sale (runbook, round 2, step 5) | `bash server/services-104/set-fax-licence-config.sh` shows the `fax` row; row C1 shows a price | done |
| P9 | Telnyx application `FAX-MCM-695`, webhook `https://695api.mycountrymobile.com/api/fax/webhook/inbound`, outbound voice profile set | Telnyx portal | done |
| P10 | Its Application ID is stored on 695 | `bash server/services-104/set-telnyx-fax-connection.sh 3061048511446386562` says "nothing to do" | done |
| P11 | `TELNYX_PUBLIC_KEY` is the real 44-character key | section J | done: eight genuine events verified, and the check has **enforced** since 2 Oct 2026, 08:11 UTC |
| P12 | The test company's plan has a fax rate card | Back office → **Plans**, and **Rate Cards** for the per-page rate (the provider sets it; the examples below use $0.007) | check for your test company (P19) |
| P13 | Round 2 is deployed to 695 (runbook, round 2, step 6) | `https://695.mycountrymobile.com/version.json` names a `staging` commit that contains `cc114aa9` | done (staging `cd26f403`) |
| P14 | Round 3: the SMS service has the third-round module (runbook, round 3, step 1) | `curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3004/api/v1/fax/ledger` prints `401` (not `404`); `grep -c x-fax-carrier /var/www/prod/sms-api/dist/src/index.js` prints a number above 0 | done |
| P15 | Round 3: default-api has the third-round patch (runbook, round 3, step 2, run straight after step 1) | `grep -c MCM_NUMBERS_ROUND3_V1 /var/www/prod/default-api/dist/routers/faxRoute.js` prints a number above 0 | done (2 Oct 2026, 14:31 UTC) |
| P16 | Round 3: log rotation is set up (runbook, round 3, step 3) | `ls /etc/logrotate.d/mcm-pm2-logs /etc/cron.daily/mcm-service-logs` lists both | done |
| P17 | Round 3: the old request logs are scrubbed, and scrubbed again after 00:00 UTC | `bash server/services-104/install-log-rotation.sh --scrub-old` (report only) says no file would be rewritten | check: the second scrub is due after 00:00 UTC on 3 Oct |
| P18 | Round 3: the portal is deployed to 695 (runbook, round 3, step 4) | `https://695.mycountrymobile.com/version.json` names the `staging` commit that holds `feature/fax-round-3` | done (2 Oct 2026, 15:34 UTC) |
| P19 | The test company's plan has a fax rate card (round 3 refuses fax, in words, on a plan without one) | Back office → **Plans**, the plan's rate cards; row V7 is the case where it has none | check for your test company |
| P20 | Round 3: the plans and add-ons wiring is in default-api (it comes with the step of P15) | `ls /var/www/prod/default-api/dist/helpers/planWiring.js` lists the file; `grep -c MCM_NUMBERS_ROUND3_V1 /var/www/prod/default-api/dist/controllers/UserController.js` prints a number above 0 | done |
| P21 | The portal security changes (`feature/portal-security`) are in the portal on 695 | `https://695.mycountrymobile.com/version.json` names a `staging` commit that holds the last commit of that branch (`git log -1 feature/portal-security`); it is published with the next portal deploy, after 2 Oct 2026 16:00 UTC | **pending** |

**What you need**

| Name | What |
|---|---|
| Admin A | An admin of the test company who may buy and assign numbers. Use the login of the person the test fax line belongs to if you can |
| User B | An ordinary user of the same company whose role has **no** "buy numbers", **no** "assign number" and **no** "send fax". No fax line yet |
| Back office | A login for https://admin-695.mycountrymobile.com that can edit **Add-ons** |
| Card | A real card that does not ask for 3-D Secure. It is charged three times |
| Far end | A fax number outside the company that can both send and receive: a real fax machine, or another provider's online fax number. Faxing between two numbers of the same company is refused by design |
| Not a fax | A phone number that is not a fax machine (a mobile will do), to make a fax fail |
| Documents | A PDF of 1 page, one of 3 pages, one of 7 pages or more, a `.docx`, and a PDF over 10 MB. Give the 3-page PDF a name you will recognise, with a capital and a space (for example `Three Pages Test.pdf`): G9 and T6 read it back |
| Operator | For the rows marked *(operator)*: somebody with a shell on 695 and the Telnyx and Stripe dashboards |
| Admin C | *(optional, for V)* An admin of the same company whose role has **Virtual Number → Buy** and **Assign Number**, and neither **Virtual Number → Release** nor **Billing → Change Plan**. The account owner passes every permission check, so Admin C must not be the owner |
| A mailbox | *(for S6 to S9)* The mailbox User B's e-mail address points to, readable by the tester |
| Optional | A company on a trial (E22), a second admin (K5), an admin of a different company (N3), a company on a plan with no fax rate card (V7, V8), a password-protected PDF (G19, R10), a Far end whose machine can be switched off (T9), a private window for the public pricing page (C40), a spreadsheet program (F30), a person whose seat has no included number left, named by the operator (U11, U12) |
| Browser tools | *(for M6 to M13)* A browser whose developer tools can show Local Storage and Session Storage (Chrome and Edge: **Application**; Firefox: **Storage**), the **Console** and the **Network** panel |

**Names used below**

| Name | What |
|---|---|
| L1 | The test fax line (ending 9495), the fax line that already exists. It belongs to one person in the test company (Numbers shows the number and who), and after P7 its licence costs 0.00 |
| L2 | The line you add for User B in E7, using a spare licence |
| L3 | The line you add in E14, buying a licence on the way |
| Call number X | The voice number you buy in U1 to U3 (N2 is the same purchase), and release, bring back and release again in U5 to U10 |
| The price you set | Whatever the back office holds; you write it down in C2. The examples use the runbook's suggested values: **$10.00** a line a month, **$0.79** one-off fee, **1,000** pages included for each line each month, **100** pages in one fax at most, **10** licences for a company at most, and **$0.007** a page beyond the included pages. Where yours differ, read yours |

The portal is https://695.mycountrymobile.com. The back office is
https://admin-695.mycountrymobile.com.

---

## A. The deploy itself — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| A1 | The plan is honest | `sudo bash scripts/deploy-release.sh staging` | Names the tip of `staging`; ends "Plan finished"; nothing changes |
| A2 | Build without publishing | `… staging --build` | "Built and verified. Nothing was published" |
| A3 | Publish | `… staging --apply` | Ends `DONE - staging is on <id>` |
| A4 | The site names its commit | Open `/version.json` | `commit` equals `git rev-parse origin/staging` |
| A5 | It is recorded | `tail -1 /var/log/695-web-deploys.log`; GitHub → Tags | `action=deploy … result=ok`; a `deploy/staging/<time>` tag |
| A6 | The app loads | Hard-reload, sign in as Admin A, open Dashboard, Inbox, People, Numbers, Billing | Every page renders; no red errors in the console; no request to `/undefined/…` |
| A7 | Open tabs survive | Keep a tab open from before A3; afterwards go to a page not yet opened | It loads |
| A8 | Rollback drill | `… staging --rollback`, reload, then `… staging --apply` | Previous build within seconds; then back; both logged |
| A9 | `main` is frozen | `sudo bash scripts/deploy-release.sh production --apply --approved-by "X"` | Refused: `production is FROZEN` |

## B. Staying signed in (SMS / Inbox session fix) — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| B1 | Inbox | Admin A → **Inbox**, wait 30 s | Numbers and conversations load; still signed in; `/api/v1/sms/did-list` → 200 |
| B2 | Dashboard | Open **Dashboard** | SMS graph loads; `/api/v1/sms/graph` → 200 |
| B3 | 10DLC | Open the SMS brand / campaign screens | `/api/v1/ten-dlc/brand-verified` → 200 |
| B4 | Soak | Leave Inbox open 15 minutes, switching Messages ↔ Fax | No sign-out |
| B5 | The log agrees | `grep -c 'Unauthorized internal request' /var/www/prod/sms-api/logs/requests-$(date -u +%F).log` | No new lines after the fix time |
| B6 | Send and receive an SMS | Send to a mobile; reply | Both appear; no sign-out. (The SMS service could not read MySQL from 26 Sep to 1 Oct, so this has not worked recently) |
| B7 | An internal fault does not sign anyone out *(operator, optional)* | `pm2 stop sms-api`, open Inbox, `pm2 start sms-api` | An error on the page; the user stays signed in |

## C. What the provider sets in the back office — blocking

Every fax figure the portal shows is a setting on one row of the back office: **Add-ons**,
the row whose Key is `fax`. This section changes each setting, looks at the portal, and puts
the setting back. Keep the back office open in one browser tab and the portal, signed in as
Admin A, in another. After each change, reload the portal page; the change shows at once or
within a minute. The fax card on the portal's Add-ons page carries the name the back office
gives it ("Internet fax" unless it has been renamed).

The back office's Add-ons list and form were rebuilt on 2 Oct 2026 (installed 15:19 UTC), and
the rows below use the wording of that build. The key `fax` is in small print under the add-on's
name; the row's actions (**Edit**, **Deactivate** or **Activate**) are in the menu at its end, and
there is no **Delete**. The form saves with **Update add-on**. Its sections are "Basics", "On
sale", "What it brings" (the two fax figures, each "Not set" or "Set to" a number of pages), "On
each plan" (every plan, with **Add-on**, **Included** or **Not sold**, and for **Add-on** an
optional "Own price $") and "Advanced" (the same figures as JSON).

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| C1 | Back office | Open **Add-ons** and find the row with `fax` under its name | Under "Price": the price you set, ending "a number a month", and under it the one-off fee ("plus $… once"). Under "On sale": a badge "On sale". Under "On the plans": how the plans sell it, counted (a plan with no setting of its own is counted as "at its own price") | |
| C2 | Back office | Open the menu at the end of the row → **Edit**. Write down "Price, per month ($)", "One-off fee ($)", "Most a company may hold" (an empty box is no limit), the answer under "Bought from the Add-ons page", the two figures under "What it brings" ("Pages included per line, per month" and "Most pages in one fax"), and, under "On each plan", every plan whose choice is not **Add-on** with an empty "Own price $" | A panel headed "Edit add-on" | |
| C3 | Admin A | Portal: **Admin settings → Billing → Add-ons**. Find the fax card, under "Per number" | The price you set, then "per number a month"; "One-off fee" with your fee; "Pages included": your figure and "a line, each month"; "Most pages in one fax" and "Most licences an account may hold": your figures (examples, with the values of section 0: "$10.00", "$0.79", "1,000 a line, each month", "100", "10"; read yours). No "$0.00", no "$NaN", no "Price not set" | |
| C4 | Back office | Change **Price, per month ($)** to another figure (example: one dollar more) and press **Update add-on** | The row shows the new price | |
| C5 | Admin A | Reload the Add-ons page | The fax card shows the new price ("$11.00") | |
| C6 | Admin A | **Admin settings → People** → any person's row menu → **Add a fax line** | A dialog headed "Add a fax line". "Fax licence, a month" shows the new price. Press **Cancel** | |
| C7 | Back office | Put **Price, per month ($)** back to the figure from C2 and press **Update add-on** | The row shows the old price | |
| C8 | Back office | Under "Bought from the Add-ons page" choose "No - shown there, sold somewhere else", type a sentence of your own in "The sentence shown in place of a Buy button" (example: "Fax is paused for a test."), press **Update add-on** | Under "On sale" the badge reads "Not sold here", with your sentence under it | |
| C9 | Admin A | Reload the Add-ons page | The fax card is still there with its price and its "Pages included" line. The row "On your plan: 1" says your sentence and then, since round 3: "What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period." It still has **Stop**, because the company holds a licence it pays for, and no **Buy licences**. The "Fax lines" row says your sentence and has no **Add a fax line**. A failure is a card with no **Stop** (a licence that is held can be stopped whether or not it is still sold) | |
| C10 | Admin A | **People** → a row menu → **Add a fax line** | The dialog shows your sentence in a yellow box. No "Choose a number", no price, and only **Close** | |
| C11 | Admin A | **Inbox → Fax** (as the owner of L1) | L1 is still in "Fax number" and its conversations still open: not on sale stops new lines, not the lines that exist | |
| C12 | Back office | Choose "Yes - it can be bought there" again and press **Update add-on** | The badge reads "On sale" | |
| C13 | Back office | **Edit** → "On each plan" → find the test company's plan in the list ("Find a plan" narrows it) → choose **Not sold** on its row → **Update add-on** | Before saving the row says "Changed - not saved yet." Afterwards "On the plans" counts one plan as "not sold" | |
| C14 | Admin A | Reload the Add-ons page | The row "On your plan: 1" says "Not available on your plan." and then, since round 3: "What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period." It still has **Stop**. The "Fax lines" row says "Fax licences are not available on your plan." No **Buy licences**, no **Add a fax line** | |
| C15 | Admin A | **People** → a row menu → **Add a fax line** | "Fax licences are not available on your plan." Nothing to choose; only **Close** | |
| C16 | Back office | **Edit** → on that plan's row choose **Add-on** and type a price of its own in "Own price $" (example: 7) → **Update add-on** | Saved; "On the plans" counts one plan as "own price" | |
| C17 | Admin A | Reload the Add-ons page | The fax card shows the plan's own price ("$7.00"), not the one from C2 | |
| C18 | Admin A | **People** → a row menu → **Add a fax line** | "Fax licence, a month" shows the plan's own price ("$7.00"). Press **Cancel** | |
| C19 | Back office | **Edit** → on that plan's row choose **Included** → **Update add-on** | "On the plans" counts one plan as "included" | |
| C20 | Admin A | Reload the Add-ons page | In place of a price the fax card says "Included with your plan". "How it is charged" says "Included with your plan." There is no "One-off fee" line. Beside the buttons: "Included with your plan, so adding it costs nothing." | |
| C21 | Admin A | Press **Buy licences** | A dialog saying "Included with your plan. Nothing is charged today, and nothing is added to your bill." A button **Add it to your plan** and no card form. Close it with the cross; do not add | |
| C22 | Admin A | **People** → a row menu → **Add a fax line** | "Fax licence, a month" reads "No charge on your plan"; "One-off fee" reads "None". Press **Cancel** | |
| C23 | Back office | **Edit** → on that plan's row choose **Add-on** and empty "Own price $" (that is "no setting") → **Update add-on** | "On the plans" no longer counts that plan as included, own price or not sold | |
| C24 | Back office | Row menu → **Deactivate**, and in the question "Deactivate "Internet fax"?" (which says that companies that hold it keep it and go on being charged for it at each renewal) press **Deactivate** | The badge under "On sale" reads "Deactivated". The portal follows within a minute | |
| C25 | Admin A | Reload the Add-ons page | There is no fax card: the portal lists only what the server offers. Below the cards, since round 3, a heading "On your plan, and no longer on offer" and the sentence "These are not sold any more, so they have no card above." followed by "What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period." Under it a card named after the licence (the name it was bought under) with a line for what the company holds (L1's licence reads "1 at $0 a number a month"), "Renews with your plan.", and **Stop**. No price, no **Buy licences**, no **Add a fax line**. A failure is that heading missing while the company holds licences: they would then renew with no way to stop them | |
| C26 | Admin A | **People** → a row menu → **Add a fax line** | "Fax licences are not on sale." (or the sentence from C8, if the back office kept it). Only **Close** | |
| C27 | Back office | Row menu → **Activate**, and **Activate** in the question | The badge reads "On sale" | |
| C28 | Admin A | Reload the Add-ons page | The fax card is back and every figure is what it was in C3 | |
| C29 | Back office | **Edit** → "On each plan" → the test company's plan → **Not sold** → **Update add-on** (as C13) | "On the plans" counts one plan as "not sold" | |
| C30 | Admin A | Reload the Add-ons page. Press **Stop** on the fax card and read the question; then press **Keep it** (since round 3) | A question headed "Stop Internet fax?": "1 at $… a number a month stays on your plan until the end of the current plan period and is not charged again after it. Nothing is refunded for the time left." The price is the one the licence was bought at (L1's reads "$0"), not today's. **Keep it** closes the question and changes nothing. A failure is a card with no **Stop**: what is held and paid for can be stopped on a plan that no longer sells it | |
| C31 | Admin A | **Billing → Plan**. Under "What each plan includes" find the line "Add-ons on each plan", the fax row in it, and the column of your own plan (since round 3) | A dash, with no price, although the back office row has one. Hover over it, or move to it with the keyboard: "Not available on this plan." (the plan's words, then the server's own sentence). A failure is a price, or the word "Included", in that cell | |
| C32 | Back office | **Edit** → on that plan's row choose **Add-on** and type a price of its own in "Own price $" (example: 7) → **Update add-on** (as C16) | Saved | |
| C33 | Admin A | Reload **Billing → Plan**; the fax row of "Add-ons on each plan"; your plan's column (since round 3) | The plan's own price, in the screen's own money: "$7.00 a number a month", and under it the one-off fee: "plus $0.79 once" (examples; read yours). Another plan's column reads as that plan is sold: "Included"; its own price; "Price not set" where it is sold and no price is set; "Sold separately" for an add-on that is bought somewhere other than Add-ons (a number, for one); or a dash. A failure is the catalogue's price in your column where the plan has one of its own | |
| C34 | Back office | **Edit** → on that plan's row choose **Included** → **Update add-on** (as C19) | "On the plans" counts one plan as "included" | |
| C35 | Admin A | Reload **Billing → Plan**; the fax row of "Add-ons on each plan"; your plan's column (since round 3) | "Included", in green, with no price and no "plus … once". A failure is a price | |
| C36 | Admin A | **Billing → Add-ons**: press **Stop** on the fax card, read the question, press **Keep it** (since round 3) | "Stop Internet fax?" and "1, included with your plan stays on your plan until the end of the current plan period and is not charged again after it. Nothing is refunded for the time left." No price in the question, whatever price the licence row carries. **Keep it** changes nothing. A failure is a price in the question | |
| C37 | Admin A | **Billing → Licences & resources**, tab **Licences** (since round 3) | Under the plan seats the fax licence reads "1 × Included with your plan — not charged while you are on it" and, in the last column, "Included": not a quantity × price and not an amount. "Add-ons, a month" leaves it out. A failure is a price or an amount on that line | |
| C38 | Admin A | **Billing → Plan**, the card "Next Billing", the add-on line for the fax licence (since round 3) | "1 × Internet fax", under it "Included with your plan", and on the right "No charge". No "$" on that line. A failure is a "$" figure there | |
| C39 | Back office | **Edit** → on that plan's row choose **Add-on** and empty "Own price $" → **Update add-on** (as C23) | "On the plans" no longer counts that plan as included, own price or not sold | |
| C40 | Admin A | Open a private window, not signed in, at https://695.mycountrymobile.com/pricing; open the product tab of the test company's plan, press **Compare features**, and at the foot of the table find the section "Add-ons" (since round 3) | A row for each add-on the back office lists, and a column for each plan. Where a plan includes it: "Included". Where it sells it: its price ("… a number a month") and under it "plus … once". Where it does not: a dash that explains itself on hover or from the keyboard ("Not available on this plan."), without the sentence the server writes for a signed-in company's own plan, and with no price. No tick on any add-on row and no cell that says only "Add-on". If the plan list carries no add-ons the section is replaced by one sentence with no figure in it | |

## D. The Add-ons page: holding and buying fax licences — blocking

Signed in as Admin A, on **Admin settings → Billing → Add-ons**.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| D1 | Admin A | Open the Add-ons page | The page is headed "Add-ons". The first card is "What this page can and cannot tell you" and says how many add-ons "are on your plan already". The cards below are grouped under "Per user licence", "Per number" and "For the whole account" | |
| D2 | Admin A | Read the fax card | A badge "On your plan". "What it saves you": "Replaces a physical fax line." "How it is charged": "Charged per number, each month." "One-off fee": "Charged once for each one, when it is bought." "Fax licences": "1 held · 1 in use · 0 spare". A row "On your plan: 1" with **Stop** and **Buy licences**. A row "Fax lines": "All your fax licences are in use. Adding this line buys another." with **Add a fax line** | |
| D3 | Admin A | Press **How it works** on the fax card | Three sentences: a fax line is its own number and belongs to one person; a licence is used when a line is added and is billed whether or not it is in use; each line has its own pages each month. **Hide detail** closes them | |
| D4 | Admin A | Check the card reads "1 held · 1 in use · 0 spare", then press **Stop**, and in the question that opens ("Stop Internet fax?") press **Stop at the end of the period**. Pressing **Keep it** instead closes the question and changes nothing | A red message "Release a fax line first." The card still reads "1 held · 1 in use · 0 spare" and nothing says "Stopping:" | |
| D5 | Admin A | Press **Buy licences** | A dialog headed "Add" and the add-on's name ("Add Internet fax"). "How many?" starts at 1. Under it: "Up to 9. Charged per number." (the most you may hold, less what you hold) | |
| D6 | Admin A | Read the price table | Five lines: "1 × Internet fax, rest of this period", with the days left and your monthly price under it; "Registration, 1 number" ("One-off, charged in full"), which is the one-off fee; a "Tax" line; "Total today"; "Then, each month" ("Added to the plan bill from the next period, before tax"). On a monthly plan the first line is your price ÷ the days in the period × the days left, to the cent (example: $10.00, 18 of 30 days left → $6.00) | |
| D7 | Admin A | Press **+** once, then **−** once | At 2 every amount doubles ("2 × …", "Registration, 2 numbers"); back at 1 it is as in D6 | |
| D8 | Admin A | **REAL PAYMENT.** With "How many?" at 1, choose or enter the card and press **Pay $…** (the button carries "Total today") | A green message "Payment completed successfully". The dialog closes. No 3-D Secure window. If the message goes on "The add-on will appear on your account shortly.", the card was charged and the licence has not been recorded yet: write it down, **do not pay again**, reload the page after a minute, and record FAIL if the licence is still not there | |
| D9 | Admin A | Read the fax card | "2 held · 1 in use · 1 spare". "On your plan: 2". The "Fax lines" row now says "1 fax licence spare. This uses it — nothing extra to buy." | |
| D10 | Operator | Open the payment in the Stripe dashboard | One payment, equal to "Total today" in D8 to the cent | |
| D11 | Admin A | **Billing → Licences & resources**, tab **Licences** | Under the plan seats, a line for each fax licence purchase still running: the add-on's name, under it "1 × $… a number a month", in the middle column "1 × $…" (the price it was bought at: L1's licence at $0.00) and in the last column its amount (since round 3 an amount, not the word "Included"), and a line "Add-ons, a month" that adds the amounts | |
| D12 | Admin A | Same page, tab **Fax** | A card "Fax lines" with "Period" and this month's name; "Fax licences": "2 held · 1 in use · 1 spare"; "Pages included": "1,000 a line, each month"; one line for L1 with its owner's name and "… of 1,000 included pages used"; at the foot "Received faxes cost nothing and are not counted." | |
| D13 | Admin A | **Admin settings → Billing → Plan**; the card "Next Billing" (since round 3: P15, P18, P20) | A figure with "for the next month, before tax" beside it ("for the next year, before tax" on a yearly plan) and "Auto-renews on" a date. Under it "Next bill, before tax :" and a table: the plan, a line for each add-on the company holds, and "Total, before tax". No line "Next billing charges for … licenses :" and no sum written "$… X … = $…": either one means the portal did not get the server's next bill (P15, P20) | |
| D14 | Admin A | The plan line of that table | The plan's name, under it "N seats" (the seats the next renewal charges for), and on the right the plan's amount before tax. It is the server's figure: a company on a discount sees what it pays, not the list price times the seats (a six-month plan is the exception: O11). A failure is a plan amount equal to the list price times the seats where the company pays less | |
| D15 | Admin A | The add-on lines of that table (after D8 the company holds two licences) | One line for each licence purchase still running: "1 × Internet fax", under it "… each", and its amount on the right. L1's licence, held at nothing (P7), reads "1 × Internet fax" with "No charge" on the right, no "$" on the line, and not "Included with your plan": the plan does not include it, the company holds it at no charge. A licence that has been stopped is not a line (F29) | |
| D16 | Admin A | The last line, "Total, before tax", and the figure at the top of the card | They are the same figure, and it is the plan's amount plus the add-ons' amounts. Add them up: the portal adds nothing, so a total that is not that sum is a FAIL; tell the operator | |
| D17 | Admin A | **Billing → Summary**, tab **Current billing** (if it says "Example only.", press **Show my real billing**) | "Next bill estimate" shows the same total, and under it "Plan $… · add-ons $… · before tax". Below the figures a table "Next bill" with the column "Amount, before tax" and the same lines as D14 to D16. No sentence saying that the estimate "does not include" the add-ons. A failure is a total that is not D16's | |
| D18 | Admin A | **Billing → Licences & resources**, tab **Licences**, the panel under the table: "Seats you pay for next" | The number of seats and, beside it, the plan's amount of D14: "($…/month, before tax)" ("/year" on a yearly plan). A failure is another amount | |
| D19 | Admin A | *(optional — cannot be forced by hand; `e2e/25-next-bill-and-plan-add-ons.spec.ts` covers it)* If the server cannot work a part of the bill out | That part reads "Not available yet", on its own line and, with it, on the total and at the top of the card; never "$0.00". A failure is a "$0.00" where "Not available yet" belongs | |
| D20 | Admin A | *(optional — it asks for a cancellation; do not run it in the last days of a period, and do D21 straight after)* **Billing → Plan** → **Cancel Subscription** and, in the dialog "Confirm Cancellation", **Confirm** | The card "Next Billing" is gone and the page says "A cancellation request is active, with cancellation set for" the date, "Revoke to continue your subscription", with **Revoke Request**. **Billing → Summary**: "Next bill estimate" reads "No further bill" and under it "A cancellation is pending, so nothing will be charged when this period ends." Neither says "$0"; a bill printed as "$0.00" is a FAIL | |
| D21 | Admin A | Press **Revoke Request** and, at "Are you sure, you want to revoke your plan cancellation request?", **Confirm**; reload **Billing → Plan** | The cancellation request is gone and "Next Billing" is back with the figures of D13 to D16. A failure is a card that stays missing: tell the operator before anything else | |

## E. Adding a fax line — blocking

A line always uses a licence, and adding a line is never itself a payment. With a spare
licence nothing is paid. With none spare the same dialog sells one licence first and then
adds the line.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| E1 | User B | Sign in and look at the navigation and at **Inbox** | No **Fax** tab and no "Fax number": User B has no line yet, and no "send fax" in the role | |
| E2 | Admin A | **Admin settings → People** → User B's row menu → **Add a fax line** | A dialog "Add a fax line": "A fax line is its own number, for fax only. User B keeps the number they already have — this is a second one." A blue box: "1 fax licence spare. This uses it — nothing extra to buy." No price and no "$" anywhere | |
| E3 | Admin A | Look at the rest of the dialog | "United States" with "Local" beside it, and no way to choose another country or type. "Area code — optional", with "Leave it blank to see what is free anywhere in the US." Under "Choose a number", up to twelve numbers, all starting +1 | |
| E4 | Admin A | Type an area code that has no fax numbers free | "No fax numbers are free in area code 999 right now. Try another, or clear it." (with your code) | |
| E5 | Admin A | Clear the area code and click one number | The number is highlighted and **Add fax line** can be pressed | |
| E6 | Admin A | Write the number down: it is L2 | — | |
| E7 | Admin A | Press **Add fax line** (press it twice quickly if you like) | The button turns into a spinner. Then a green message: "L2 is now User B's fax line." The dialog closes. No card was asked for. One line was added, not two | |
| E8 | Operator | Look at the Stripe dashboard | No new payment since D8 | |
| E9 | Admin A | **Billing → Add-ons**, the fax card | "2 held · 2 in use · 0 spare". "Fax lines": "All your fax licences are in use. Adding this line buys another." | |
| E10 | Admin A | **Directory → People**: look at User B's caller ID. (The People list under Admin settings has no caller ID column.) | What it was before E7. A fax line is never made somebody's caller ID | |
| E11 | Admin A | **Admin settings → Numbers → All numbers** → **Add fax line** | The same dialog, saying the line "belongs to one person, and their faxes arrive in their Inbox." A box: "All your fax licences are in use. Adding this line buys another.", with "Fax licence, a month" (your price), "One-off fee" (your fee) and "Due today, before tax" with the days left in the period (example: $6.00 + $0.79 = $6.79). A list "Who is the line for?" | |
| E12 | Admin A | Choose Admin A in "Who is the line for?", click a number (write it down: L3), press **Continue to payment** | "One fax licence, for L3 — Admin A's fax line. The number is added as soon as the licence is on the account; adding it costs nothing more." A price table like D6, for one licence | |
| E13 | Admin A | Press **Back** | The number list again. Nothing has been bought | |
| E14 | Admin A | **REAL PAYMENT.** Press **Continue to payment** again, choose or enter the card, press **Pay $…** | Briefly "Waiting for the fax licence to show on the account. This usually takes a few seconds.", then a green message: "L3 is now Admin A's fax line." The dialog closes. If instead a yellow box says the licence "has not appeared on the account yet", record FAIL, do **not** pay again, and press **Check again** after a minute | |
| E15 | Operator | Look at the Stripe dashboard | One new payment, equal to "Total today" in E14 | |
| E16 | Admin A | **Numbers → All numbers** | L2 and L3 are in the table with a "FAX" badge. No strip above the table saying "Setting up" or "Not confirmed" | |
| E17 | Admin A | **Billing → Add-ons**, the fax card | "3 held · 3 in use · 0 spare" | |
| E18 | Back office | **Add-ons** → the `fax` row's menu → **Edit** → set "Most a company may hold" to 3 → **Update add-on** | Saved | |
| E19 | Admin A | Reload the Add-ons page | "Most licences an account may hold": "3". Beside "On your plan: 3": "This account already holds as many fax licences as it may." No **Buy licences**. "Fax lines": "Every fax licence is in use, and this account already holds the most it may: 3. Release a fax line to free a licence." No **Add a fax line** | |
| E20 | Admin A | **People** → a row menu → **Add a fax line** | The same sentence in a yellow box. Nothing to choose, nothing to pay; only **Close** | |
| E21 | Back office | Put "Most a company may hold" back to what you wrote down in C2 (an empty box, if it was empty) → **Update add-on** | Saved; the portal offers **Buy licences** again after a reload | |
| E22 | Trial admin | *(optional — needs a company on a trial)* **People** → **Add a fax line**, choose a number, press the button | A red message: "Buying numbers isn’t available on a trial. Upgrade your plan to add numbers." Nothing is held, bought or added. On the Add-ons page **Buy licences** opens a dialog whose price box says "Add-ons can be bought once the trial has been upgraded to a paid plan." and has no **Pay** button | |
| E23 | User B | Look for a way to add a fax line: **People** row menus, **Numbers**, the fax card on **Add-ons** | None of them offers **Add a fax line** / **Add fax line**. If User B's role cannot open these pages at all, that is a pass too | |
| E24 | Admin A | **Numbers → All numbers** → **Add number** | The ordinary number order. It asks nothing about fax | |

Not on sale was covered by C10, C15 and C26: tick them there. A number that is not a United
States local number cannot be chosen on screen (E3); the server refusing one sent by hand is
appendix 2, row 3.

## F. The fax line in Numbers — blocking

Signed in as Admin A, on **Admin settings → Numbers → All numbers**. **F30 needs the portal
published after 2 Oct 2026 16:00 UTC** (P21); leave it NOT RUN until then.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| F1 | Admin A | Find L2's row | A "FAX" badge beside the number and **no** "Not routed" badge. Label "Fax DID". Assigned to: User B. Forwarded to: "Faxes go to User B's Inbox". Type "Local". Features "Fax" | |
| F2 | Admin A | Hover over the round buttons at the end of L2's row | Exactly three: **Reassign fax line**, **Edit Label**, **Release Number**. None of Assign Number, Swap Number, Remove Assignment, Set Forwarding, Update Forwarding, Remove Forwarding or Make main number | |
| F3 | Admin A | Look at a voice number that has no forwarding, if there is one | It still carries "Not routed": the badge has only gone from fax lines | |
| F4 | Admin A | L2 → **Edit Label**, type "Accounts fax", press **Save label** | The Label column reads "Accounts fax". Everything else on the row is unchanged | |
| F5 | Admin A | L3 → **Reassign fax line** | A dialog "Reassign fax line": "L3 is Admin A's fax line. This changes who it belongs to and nothing else: the number, its label and its licence stay as they are." A list "Give it to" without Admin A in it. The button cannot be pressed yet | |
| F6 | Admin A | Choose User B and press **Reassign fax line** | A green message: "L3 is now User B's fax line." The row reads "Faxes go to User B's Inbox" | |
| F7 | Admin A | L3 → **Reassign fax line** → choose "Nobody — take it off User B and leave it unassigned" → **Reassign fax line** | "L3 is no longer assigned to anyone. Its faxes reach no Inbox until it is given to somebody." The row reads "Nobody" and, in amber, "Not assigned to anyone, so its faxes reach no Inbox". Its first button is now **Assign fax line** | |
| F8 | Admin A | **Billing → Add-ons**, the fax card | Still "3 held · 3 in use · 0 spare": a line nobody holds still uses its licence | |
| F9 | Admin A | **Numbers** → L3 → **Assign fax line** | A dialog "Assign fax line" saying "L3 is not assigned to anyone, so its faxes reach no Inbox." A list "Who is it for?" with no "Nobody" in it | |
| F10 | Admin A | Choose Admin A and press **Assign fax line** | "L3 is now Admin A's fax line." | |
| F11 | Admin A | L3 → **Release Number** | A dialog "Release fax number" (since round 3): "Release L3? Admin A loses this fax line at once and can no longer send or receive faxes on it. For 30 days it can be brought back from Numbers › Released — unassigned. After 30 days it cannot be brought back. Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page." The number of days is the server's; if it sent none the dialog says "For a limited time" and "After that" and names no number. It does not name a date on which the carrier gets the number | |
| F12 | Admin A | Press **Cancel** | The dialog closes and L3 is still in the table | |
| F13 | Admin A | L3 → **Release Number** → **Release fax number** | "Number released. It is kept for 30 days in case you need it back, then given back to the carrier." L3 leaves the table | |
| F14 | Admin A | **Billing → Add-ons**, the fax card | "3 held · 2 in use · 1 spare" | |
| F15 | Admin A | Reload **Inbox → Fax** | L3 is no longer in "Fax number" | |
| F16 | Admin A | **Numbers → Released** | Above the table of released numbers a panel "Can still be brought back" (since round 3): "A released number can be brought back for 30 days. It comes back unassigned, with no call handling. After 30 days it cannot be brought back." Its table has the columns "Number", "Label" and "Time left to bring it back". L3's row reads "30 days left" (or "29 days left": the server's count) and has a **Bring back** button (only somebody who may release numbers is offered it). No "Goes back on" date | |
| F17 | Admin A | Press **Bring back** on L3 | While it works the button reads "Bringing back…". Then a green message in the server's own words: "L3 is back on the account. It is unassigned and has no forwarding; set those up again from Numbers." L3 leaves the panel | |
| F18 | Admin A | **Numbers → All numbers** | L3 is back with its "FAX" badge, assigned to "Nobody", "Not assigned to anyone, so its faxes reach no Inbox" | |
| F19 | Admin A | **Billing → Add-ons**, the fax card | "3 held · 3 in use · 0 spare" again | |
| F20 | Admin A | **People** → any row menu → **Assign a number** | Voice numbers are offered. L1, L2 and L3 are not, although L3 is unassigned | |
| F21 | Admin A | **Directory → People** → User B's row menu → **Assign caller ID** (or **Change caller ID**). (Caller IDs are on Directory → People, not Admin settings → People.) | No fax line is offered as a caller ID, not even User B's own L2: since round 3 the server marks each of a person's numbers that is a fax line, so the list is right for somebody else too | |
| F22 | Admin A | **Inbox → SMS / MMS**, open "Your number" | No fax line is listed as a number to text from | |
| F23 | Admin A | Open a call queue and its list of numbers to add | No fax line is offered as a queue number | |
| F24 | Admin A | **Numbers** → L3 → **Release Number** → **Release fax number** | Released, as F13. The fax card reads "3 held · 2 in use · 1 spare" | |
| F25 | Admin A | **Billing → Add-ons**. With licences from more than one purchase the fax card has one **Stop** for each, named by what it is ("Stop 1 at $10 a number a month"). Press the one for a licence you bought in this plan, then **Stop at the end of the period** | A green message that it ends with the current plan period. Under the card: "Stopping: 1 ends" and a date. The card reads "3 held · 2 in use · 0 spare" until that date (since round 3): the stopped licence is still held, and counts towards the most you may hold, but it is no longer spare because it is not staying. **Billing → Licences & resources → Licences** shows which licence it was: that line now says "ends" and the date | |
| F26 | Admin A | Press a **Stop** that is still there, and confirm | A red message "Release a fax line first." Two licences carry on and two lines use them | |
| F27 | Admin A | **People** → a row menu → **Add a fax line** (since round 3) | The dialog does **not** say a licence is spare: a stopped licence cannot carry a new line. It says "All your fax licences are in use. Adding this line buys another." and shows the price and "Due today, before tax". Press **Cancel** | |
| F28 | Admin A | **Numbers → Released** → **Bring back** on L3 (it was released in F24, and the licence stopped in F25 left none spare) (since round 3) | A red message, the server's sentence: "No fax licence is spare." L3 stays in the panel "Can still be brought back" and is not in **All numbers**. A failure is "L3 is back on the account" while the fax card reads "3 held · 2 in use · 0 spare": a line would then outlive its licence | |
| F29 | Admin A | Reload **Billing → Plan** and read the card "Next Billing" beside **Billing → Licences & resources → Licences** (since round 3) | The licence that says "ends" and a date on the Licences tab (F25) is not a line of the next bill; the other licences are, each with its amount or "No charge". A stopped licence is paid up to the end of its period and is not charged again. A failure is a line for the stopped licence | |
| F30 | Admin A | **Numbers → All numbers** → L2 → **Edit Label**, type `=1+1`, press **Save label**; then press **Export** above the table and open the file it saves ("numbers-", today's date, ".csv": "numbers-2026-10-02.csv" on 2 Oct 2026) in a spreadsheet | "Exported N numbers." In L2's row the Label cell shows the characters `=1+1` as text (some spreadsheets show an apostrophe in front of it) and not the figure 2; no cell in the file shows a result or an error. Each "Phone number" is written as it is, a plus sign and digits, with **no** apostrophe: a cell that is only a plus sign and digits (spaces allowed), or only a signed figure, cannot run anything, and an apostrophe would show in the sheet and break the file if it were imported again. That is on purpose, not a fault. Everything else that begins with `=`, `+`, `-` or `@` keeps the apostrophe: a number written with brackets or dashes, two numbers in one cell, a name or a label that starts with a sign. A failure is a cell that computes. Put the label back to "Accounts fax" (F4) afterwards | |

From here on the company has L1 and L2 in use, and L3 waiting out its 30 days.

## G. Using the line: the Fax tab and sending — blocking

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| G1 | User B | Sign in (or reload) and open **Inbox** | **Inbox** is in the navigation and has a **Fax** tab, although User B's role has no "send fax". "Fax number" holds L2 and nothing else | |
| G2 | Admin A | **Inbox → Fax**, open "Fax number" | L2 is **not** in Admin A's list. A fax line is used only by the person it belongs to | |
| G3 | User B | **New** → **Send New Fax** | A panel "New fax". "From:" is L2. "To:" is empty. "Upload a PDF". A box **Add a cover page**, not ticked (since round 3; section R). Above the buttons: "1,000 of 1,000 included pages left this month on this line." and "A fax is one PDF. Attach it above, then send." | |
| G4 | User B | Attach the `.docx` | "Only PDF files are allowed" | |
| G5 | User B | Attach the PDF over 10 MB | "PDF file size must be 10MB or less" | |
| G6 | User B | Attach the 3-page PDF | The file's name, its size, "PDF" and "3 pages". "This fax is inside the allowance — nothing extra to pay." | |
| G7 | User B | Type L1's number in "To:" and press **Send Fax** | Refused: "You can not send fax to your own company DID number." The panel stays open. Nothing appears in the list of conversations | |
| G8 | User B | Change "To:" to the Far end's number and press **Send Fax** | "Fax sent. 3 pages came from the allowance — nothing was charged. 997 pages left on this line this month." The panel closes. A conversation with the Far end appears, tagged "Sent" | |
| G9 | User B | Open the conversation | The file's own name exactly as you attached it (for example "Three Pages Test.pdf"), not a string of letters and digits; "3 pages"; and a status that is not final yet, "Sending…" (in amber) | |
| G10 | User B | Leave the conversation open and do not press anything (since round 3: it asks again every 5 seconds while a fax in it is on its way) | The status becomes "Delivered" (green) by itself, in a minute or a few. Beside it: "Not charged". The row for this conversation in the list says "Delivered" too. The refresh button in the header still works, but you did not need it | |
| G11 | Far end | Look at what arrived | All 3 pages, legible | |
| G12 | User B | Press the open control on the fax (**Open PDF**) | The PDF that was sent, in a new tab | |
| G13 | User B | Above the faxes press **Sent**, **Received**, **Failed**, then **All** | **Sent**: the fax. **Received**: "Nothing to show" and "No received faxes in this conversation." **Failed**: "No failed faxes in this conversation." **All**: the fax again | |
| G14 | User B | **New** → **Send New Fax**: attach the 1-page PDF, "To:" the Not a fax number, **Send Fax** | "Fax sent. 1 page came from the allowance — nothing was charged. 996 pages left on this line this month." | |
| G15 | User B | Open that conversation and leave it open until the status is final (it can take several minutes) | "Failed" (red), then a plain sentence about what happened and what to do (since round 3; for a number that is not a fax machine, for example: "The number answered, but it is not a fax machine. Nothing was charged - check the number: Send again will not help unless a fax machine answers it."), the carrier's own code in small print ("Carrier code: …"), "Not charged", and under it **Send again**. The wording of the sentence depends on the code the carrier gave: write it and the code down. There is no line "Reason: …" any more. Only a failed fax that you sent has **Send again**. In the list of conversations the row's last line reads "Failed", not "failed" | |
| G16 | User B | **New** → **Send New Fax** and read the line above the buttons, then close the panel | "997 of 1,000 included pages left this month on this line." The failed fax gave its page back | |
| G17 | User B | Press **Send again** on the failed fax | A dialog "Send again": "Send this fax to … again? It has 1 page. This fax is inside the allowance — nothing extra to pay." with **Cancel** and **Send fax** | |
| G18 | User B | Press **Cancel** | Nothing is sent; the conversation is unchanged | |
| G19 | User B | *(optional)* Attach a PDF that is password-protected | "page count unavailable", and a sentence that it "will be sent as a single page - check your bill if it is longer." | |

A fax sent from somebody else's line, or another company's, by a hand-made request is
appendix 2, rows 5 to 7.

## H. Money: the included pages, the pages beyond them, refunds — blocking

A fax inside the line's included pages costs nothing. Pages beyond them are charged a page
at a time, from the company's balance, at the plan's fax rate (the rate card's figure; the examples use $0.007 a page). To see
that happen without sending a thousand pages, this section lowers the included pages for a
few minutes and puts them back in H21. While they are lowered they are lowered for every
company on this site.

Wait until every fax from section G reads "Delivered" or "Failed" before starting. The
figures below assume section G was followed exactly, so that L2 has used 3 pages.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| H1 | Admin A | **Billing → Licences & resources → Fax**, the line for L2 | "3 of 1,000 included pages used", a short bar, "1 fax · 3 pages sent". No warning | |
| H2 | Back office | **Add-ons** → the `fax` row's menu → **Edit** → "What it brings": set "Pages included per line, per month" to **Set to** 5 and "Most pages in one fax" to **Set to** 3 → **Update add-on**. (If H1 showed a number other than 3, use that number plus 2 in place of 5.) If the form will not save, ask the operator for `set-fax-licence-config.sh --included-pages 5 --max-pages-per-fax 3 --apply` | Saved | |
| H3 | Admin A | Reload **Billing → Licences & resources → Fax** | "Pages included": "5 a line, each month". "Most pages in one fax": "3". L2: "3 of 5 included pages used". No warning yet | |
| H4 | Admin A | Write down the company's balance (**Billing → Credit & payment**) | — The balance is printed to two decimals and a page costs under a cent, so single pages are read exactly on the Billing **Fax** tab (H7, H11, H17), not here | |
| H5 | User B | Reload the portal, then **Inbox → Fax → New → Send New Fax** | "2 of 5 included pages left this month on this line." | |
| H6 | User B | Attach the 1-page PDF, "To:" the Far end, **Send Fax** | Before sending: "This fax is inside the allowance — nothing extra to pay." After: "Fax sent. 1 page came from the allowance — nothing was charged. 1 page left on this line this month." | |
| H7 | Admin A | Reload the **Fax** tab on Billing, and look at the balance | The balance has not moved. L2: "4 of 5 included pages used" and a warning in a yellow box: "1 page left this month before pages are charged." The warning starts at four fifths, before anything costs money | |
| H8 | User B | **New → Send New Fax**, attach the 3-page PDF, "To:" the Far end | "1 of 5 included pages left this month on this line." and "2 of its 3 pages are beyond the allowance, charged per page." | |
| H9 | User B | Press **Send Fax** | "Fax sent. 1 page came from the allowance and 2 pages were charged per page. No included pages are left on this line this month." | |
| H10 | Admin A | Look at the balance | It fell by 2 × the rate ($0.014), but it is shown to two decimals: you may see a fall of one cent or none. It must not have risen, nor fallen by more than two cents. H11 gives the exact amount | |
| H11 | Admin A | Reload the **Fax** tab on Billing | L2: "5 of 5 included pages used"; "All included pages are used. Further pages this month are charged per page."; "2 pages beyond the allowance · $0.014"; "3 faxes · 7 pages sent" | |
| H12 | User B | Open the conversation with the Far end once the fax is "Delivered" | That fax reads "3 pages" and "$0.014" | |
| H13 | User B | **New → Send New Fax**, attach the 3-page PDF, then remove it without sending | "No included pages left this month on this line (5 a month) — pages are charged per page." and "All 3 pages of this fax are beyond the allowance, charged per page." | |
| H14 | User B | Attach the 1-page PDF, "To:" the Far end, and press **Send Fax** twice as fast as you can | One message: "Fax sent. 1 page was charged per page. No included pages are left on this line this month." One new fax in the conversation, not two | |
| H15 | Admin A | Look at the balance | It fell by at most one page's rate ($0.007): about a cent or no visible change, not two pages' worth. H17 gives the exact count | |
| H16 | User B | **New → Send New Fax**, attach the 1-page PDF, "To:" the Not a fax number, **Send Fax** | "Fax sent. 1 page was charged per page. …" and the balance moves by under a cent (it may not visibly change) | |
| H17 | Admin A | When that fax reads "Failed", look at the balance and at the fax | The fax reads "Not charged", with its sentence and carrier code as in G15. The balance is back to what it was before H16, to the cent shown. On Billing, L2 reads "3 pages beyond the allowance · $0.021": the failed page is not counted | |
| H18 | User B | **New → Send New Fax**, attach the PDF of 7 pages or more | In red: "This PDF has 7 pages. One fax can carry at most 3 pages, so this one cannot be sent. Split it and send it in parts." (with your page count). **Send Fax** cannot be pressed | |
| H18a | User B | Attach the 3-page PDF and tick **Add a cover page** (the limit is still 3 pages) | In red (since round 3): "With its cover page this fax has 4 pages. One fax can carry at most 3 pages, so this one cannot be sent. Send it without the cover page, or split it and send it in parts." **Send Fax** cannot be pressed. Untick the box: it can. Close the panel without sending | |
| H19 | Operator | *(optional — cannot be forced by hand)* For each delivered fax, compare its pages on screen with the page count in the Telnyx portal | Equal: the cost stays as charged. If the carrier sent **fewer** pages, the fax reads like "3 pages sent of 5", its cost is the lower one, and the difference came back to the balance. If it sent **more**, it reads like "7 pages sent, 5 expected" and the difference was charged | |
| H20 | Admin | *(optional — needs a company with no balance and no credits)* Send a fax whose pages are beyond the included pages | Refused before anything is sent, with a message that says why. Nothing is charged. A fax wholly inside the included pages still goes: it needs no balance | |
| H21 | Back office | **Add-ons** → the `fax` row's menu → **Edit** → "What it brings": put the two figures back to what you wrote down in C2 ("Set to" and the figure, or "Not set") → **Update add-on** | Saved | |
| H22 | Admin A | Reload **Billing → Licences & resources → Fax** | "Pages included" and "Most pages in one fax" are back to the C2 figures. L2: "5 of 1,000 included pages used", no warning, and still "3 pages beyond the allowance · $0.021" | |

## I. Receiving a fax — blocking

Since round 3 the server tells the person a fax line belongs to the moment a fax is received:
a notice over the socket (`fax_received`) that makes the page ask for the conversations at once,
and an e-mail (section S). The 30-second refresh - the list of conversations is asked for again
every 30 seconds while the Fax tab is showing, and whenever you come back to the window - stays
as the fallback, and is what finds the fax if the notice never arrives. On a server without round
3 only the refresh exists, and a new fax is noticed within 30 seconds.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| I1 | User B | Open **Inbox → Fax** and leave it on the list of conversations | — | |
| I2 | Far end | Send a 2-page fax to L2 | — | |
| I3 | User B | Wait, without reloading (or click away to another window and back) | Once it has arrived, within a few seconds (up to about 30 if the notice did not come): one notice "New fax from" and the Far end's number, which is the number and never a contact's name; "1 new" on that conversation's row; "1" on the **Fax** tab. Not two notices for the one fax | |
| I4 | User B | Open the conversation | The fax on the left-hand side, "2 pages", "Received" (green), and no charge beside it. The "1 new" and the number on the tab go | |
| I5 | User B | Press the open control on it | The document the Far end sent | |
| I6 | User B | Press **Received**, then **Sent**, then **All** | **Received**: only what came in. **Sent**: only what went out. **All**: both, in one conversation | |
| I7 | Admin A | Look at the balance and at **Billing → Licences & resources → Fax** | Neither has moved: a received fax costs nothing and is not counted | |
| I8 | User B | In that conversation press **Failed**, and leave it there | Whatever failed faxes it has, or "Nothing to show" | |
| I9 | Far end | Send another fax to L2 | — | |
| I10 | User B | Wait as in I3, staying on **Failed** | "1 new" appears on the row and stays: looking at part of a conversation does not mark it read | |
| I11 | User B | Press **All** | The new fax is shown and the "1 new" goes | |
| I12 | Admin A | **Inbox → Fax** | Admin A sees neither L2 nor these faxes | |
| I13 | Admin A | **Numbers** → L2 → **Reassign fax line** → Admin A → **Reassign fax line** | "L2 is now Admin A's fax line." | |
| I14 | Admin A | Reload **Inbox → Fax** and choose L2 in "Fax number" | L2's conversations, with everything sent and received so far | |
| I15 | User B | Reload the portal | No **Fax** tab: User B has no line now | |
| I16 | Admin A | **Numbers** → L2 → **Reassign fax line** → User B → **Reassign fax line** | "L2 is now User B's fax line."; after a reload User B has the tab and the history again | |
| I17 | User B | An hour later, open the received fax's PDF again | It still opens: the copy is kept on 695, not at the carrier | |
| I18 | Operator | Telnyx portal → Debugging → webhooks | Each event was answered `200`; no retries. Since round 3 the answer's body, where the portal shows it, is just `{"success":true}` - nothing about the event, the line or its owner | |

## J. Webhook security — blocking before `main`

The check on the carrier's signature is **enforcing**: it was switched on on 2 Oct 2026
(08:11 UTC) after eight genuine events had verified. A forged carrier event is refused with 401,
so it cannot refund or charge a fax. These rows confirm it is still so, and that the real carrier
is not locked out by it. All are for the operator; J2 sends one empty, unsigned request and
changes nothing.

| ID | Scenario | Steps | Expected | Tick |
|---|---|---|---|---|
| J1 | The setting is enforce | `grep '^TELNYX_WEBHOOK_MODE=' /var/www/prod/default-api/.env` | `TELNYX_WEBHOOK_MODE=enforce` | |
| J2 | An unsigned request is refused | `curl -s -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'` | `401`, with `Invalid webhook signature.`; the log has `unverified (missing_signature) mode=enforce` | |
| J3 | Genuine events verify while it enforces | After I3: `grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log \| tail` | Lines with `verified mode=enforce` | |
| J4 | Enforce does not block Telnyx | Repeat I2–I4 and G8–G10 | Both still work | |
| J5 | The old addresses | With enforce on: `POST …/api/v1/webhook/fax` with any body | `401` | |
| J6 | A genuine event is answered a bare success (since round 3) | Telnyx portal → Debugging → webhooks, one event of J3's fax | Answered `200` with a body of just `{"success":true}` | |

## K. Doing things twice — blocking

Pressing **Send Fax** twice is H14, and pressing **Add fax line** twice is E7.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| K1 | Operator | Re-deliver a "delivered" or "failed" event for one fax from the Telnyx portal | No second fax, no second refund or charge, and the balance does not move | |
| K2 | Operator | Re-deliver an old "sending" event for a fax that is already "Delivered" | It stays "Delivered" | |
| K3 | User B | On the failed fax from G15 press **Send again**, then press **Send fax** twice quickly | One new fax in the conversation, not two (it fails again, as that number is not a fax machine, and is given back) | |
| K4 | User B | *(optional)* Start a fax to the Far end, switch the network off the moment you press **Send Fax**, wait for the message, switch it back on, press **Send Fax** again | First: "No answer from the server, so this fax may not have been sent. Press Send again - it will not be sent twice." Then either "Already sent - not sent again." (the first press had got through) or an ordinary "Fax sent. …". Either way one fax and one charge | |
| K5 | Two admins | *(optional — needs a second admin)* Both open **Add a fax line**, choose the same number and press the button at the same moment | One gets the line. The other is told the number could not be held or was not added, and that "Nothing was charged." | |
| K6 | Operator | Re-deliver the "received" event of the fax from I2 (since round 3) | No second notice in User B's browser, no second e-mail, no second copy of the fax, and "1 new" does not come back on a conversation that was already read | |

## L. Screens on a phone and a tablet — blocking

Check at phone width (about 390 px), tablet (768 px) and a laptop. The automated checks
(`e2e/08-fax-layout.spec.ts` and the "on a phone" parts of `e2e/10` to `e2e/15`, `e2e/18` and `e2e/19`) cover the
geometry; these are the things a person sees. Nothing here needs a payment: close the
dialogs without paying.

| ID | Screen | You should see | Tick |
|---|---|---|---|
| L1 | Inbox → Fax list with many conversations | The list scrolls; the page behind it does not; nothing runs off the side | |
| L2 | A long conversation | Scrolls inside itself; the header (back arrow, name, **the other party's number**, refresh) stays in place | |
| L3 | Conversation header on a phone | Name and number are readable. No "From" chip on a phone; it appears on a laptop | |
| L4 | A long file name | Shortened with "…", never wider than the bubble | |
| L5 | The row of **All / Sent / Received / Failed** on a phone | All four on one line, none cut off | |
| L6 | "… new" on a conversation and the number on the **Fax** tab | Both fit; the tab is no taller than the one beside it | |
| L7 | New fax on a phone | **Send Fax** and **Cancel** are visible without scrolling; the flag shows **once**; the sentences about included pages wrap inside the panel | |
| L8 | **Send again** on a phone | The question fits the screen and **Send fax** can be reached | |
| L9 | Billing → Add-ons on a phone | The fax card fits; **Buy licences** and **Add a fax line** are inside the screen; the page does not scroll sideways | |
| L10 | **Buy licences** on a phone | The quantity, the price table and the **Pay** button can all be reached by scrolling inside the dialog | |
| L11 | "Add a fax line" on a small phone | Fits the screen, or scrolls inside itself; **Add fax line** (or **Continue to payment**) can be reached | |
| L12 | Numbers on a phone | The table scrolls sideways inside its own box; the page does not; the buttons at the end of a fax row can be reached | |
| L13 | "Release fax number" and "Reassign fax line" on a phone | Each dialog fits the screen, with its long sentence wrapped | |
| L14 | Billing → Licences & resources → Fax on a phone | Every line is inside the screen; the warning wraps | |
| L15 | People on a phone | The table scrolls sideways inside its own box; the page does not | |
| L16 | Rotate the phone | Nothing is cut off in landscape | |
| L17 | Billing → Licences & resources → Fax → History on a phone (since round 3) | The filters wrap inside the window and every one can be reached, **Download CSV** included; the table scrolls sideways inside its own box and the page does not | |
| L18 | **Add a cover page** with its fields on a phone | The box, **To (name)**, **Subject**, **Note** and the line about letters that cannot be printed all fit; **Send Fax** stays in the window | |
| L19 | Numbers → Released on a phone | The panel "Can still be brought back" fits; its rows and **Bring back** can be reached | |
| L20 | The notice "New fax from …" on a phone | It is readable and does not cover the Fax tab's number or the buttons for longer than a moment | |

## M. Signing out, and the stalled-purchase notice — blocking

**M6 to M13, and the four rows after them (OUT-06, OUT-07, OUT-08, OUT-10), need the portal
published after 2 Oct 2026 16:00 UTC** (P21); leave them NOT RUN until then. M1 to M5 are true
of the site as it is. The last four rows carry the ids of the hosted test run's cases, which
have every step; here they are the short form.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| M1 | Admin A | Sign in as Admin A in a second browser as well, and leave it open | — | |
| M2 | Admin A | In the first browser, click your avatar and press **Sign out** | The button reads "Signing out…" for a moment, then the sign-in page, "Log in to your account" | |
| M3 | Admin A | In the first browser, open the portal's address again | The sign-in page: you are not signed in | |
| M4 | Admin A | In the second browser, open another page | Still signed in: signing out ends the one session, not every device | |
| M5 | Operator | Appendix 2, row 9 | The server was told, and the old session is refused | |
| M6 | Admin A | *(optional — needs the browser's console and Network panel)* Plant a 25-minute-old note that names you as its owner, as in appendix 3, then open **Numbers → All numbers** | A yellow strip above the table with the number, a badge "Fax · Not confirmed" and: "We could not confirm this order. It was placed 25 minutes ago and the number is still not in your inventory. Your card may have been charged. Do not buy this number again - contact support and quote +12025550100, and they will find the order." It does **not** say the card was not charged, and it does not say "cancelled" | |
| M7 | Admin A | *(optional)* Plant the same note 1 minute old (appendix 3), then reload | A blue strip with a badge "Fax · Setting up" and: "Payment authorized. This number is being set up - it should appear in the list below on its own, usually within a minute." After ten minutes it turns into the strip from M6 | |
| M8 | Admin A | *(optional)* Press the cross on the strip | The strip goes and does not come back on a reload | |
| M9 | Admin A | *(optional)* Plant a note that names nobody (appendix 3, the last line of "A note with no owner"), then open **Numbers → All numbers** | No strip: a note that does not name the person signed in, in their company, is deleted unread. Open the browser's **Application** panel (Firefox: **Storage**) → **Local Storage** → this site: the entry `mcm.pendingNumberPurchases.v1` is gone. A failure is a strip | |
| M10 | Admin A | *(optional)* Make L2 nobody's (**Numbers** → L2 → **Reassign fax line** → "Nobody — take it off User B and leave it unassigned"), plant the hand-over note of appendix 3 with L2's number and `assignTo` naming User B's id, then open **Numbers → All numbers** | A blue strip with the number, written as Numbers writes it whatever the note's spelling, and "Fax · Arrived": "This fax line has arrived. A note in this browser says it was ordered for User B. It is not assigned to anyone yet. Nothing has been changed." (User B's name is the server's, not the note's.) Wait a minute: the line is still nobody's. Press **Give it to User B…**: "Give L2 to User B?", "A note in this browser says fax line L2 was ordered for User B. If you go ahead, faxes sent to L2 will arrive in User B's Inbox from now on. Nothing changes unless you confirm." with **Leave it as it is** and **Give the line to User B**. Press **Leave it as it is**, then the cross on the strip: the strip goes, the entry is removed, the line is still nobody's. A failure is the line moving without the question. Give L2 back to User B afterwards (I16) | |
| M11 | Admin A | Use the portal for a few minutes: open Inbox, People, Numbers and Billing, and in **Directory → People** open a row's menu and choose **Add to favourites** (it then shows in **Directory → Favourites**). Open the browser's **Application** panel (Firefox: **Storage**) → **Local Storage** → this site, and **Session Storage**: see what is there (names only; do not read a value out). Then press **Sign out** and look again | Before: several entries. After the sign-in page appears, Local Storage holds only entries that belong to the browser and not to a person: `ucaas-device-id`, `ucaas-remember-device` and `ucaas-device-secret` (the last two belong to the sign-in page's "remember this device" box and may not be there), `mcm-theme`, `org_uuid`, `mcm-site-info:` followed by the site, `mcm_chat_sidebar_width_v2`, `mcm_contact_panel_width`, `unified_webrtc_audio_devices_v1`, `mcm_sip_browser_contact_v1`, `signup_v2` and `fax695TestRun.v1` (the test run's own notes). Session Storage is empty. A failure is the session token (`ucaas-public-token`) or an entry that carries a person's id, notes, filters or favourites (`mcm-directory-favourites`, `mcm.pendingNumberPurchases.v1`, a name that ends in a person's id). An entry you do not recognise: write its name down and ask the operator | |
| M12 | User B | In the same browser, right after M11, sign in as User B and open **Directory → Favourites** | "No favourites yet — open People or External Contacts and use the ☆ on a row to pin someone here." Nothing of Admin A's is shown. A failure is the row Admin A starred | |
| M13 | Admin A | Open the browser's **Console** panel (Firefox: **Web Console**), clear it, reload the portal, and use Dashboard, **Inbox → Fax** (open a received fax's PDF), Numbers and Billing for a few minutes. Then in the **Network** panel choose **Offline**, press the refresh button on a fax conversation, and go back online | Nothing printed shows the signed-in person (an object with a name, an e-mail or ids), a session token ("Bearer" and letters), the web address of a fax document (an address with `/fax/` and a file name in it), or the body of a request. A failed request that is printed shows no `Authorization` header, and its `data`, where it sent a body, reads `[removed]`. Lines with none of that are fine. A failure is any of the four on screen | |

| OUT-06 | Admin A | **Chat**: type a sentence into a conversation and do not send it; press **Sign out**; sign in again in the same tab and open the conversation. Then the same with two tabs: type in the second tab, sign out in the first, sign in again in the second | The message box is empty each time, and the tab's Session Storage holds no entry with the sentence. A tab that learns its session has gone empties its own drafts before it reloads, and a draft is kept under the person as well as the conversation, so one left behind is nobody else's to be shown | |
| OUT-07 | User B, Admin A | User B: open **Inbox → Fax** and a conversation. Admin A: **Admin settings → People** → User B's **More** menu → **Sign out everywhere**. User B: click another conversation, or wait half a minute | The whole screen is replaced by "Session Terminated", "Your session has been terminated or has expired. Please click Okay to log in again." and **Okay**. Nothing of the Inbox is left behind it, not even dimmed; Local Storage holds no `ucaas-public-token` and only the device entries of M11, before **Okay** is pressed. **Okay** leads to the sign-in page | |
| OUT-08 | Admin A | In a browser with no session: type half an e-mail address on the sign-in page and leave that tab. Sign in as Admin A in a second tab, open a third on **Admin settings → People**, then press **Sign out** in the second | The third tab reloads by itself to "Log in to your account". The first tab is untouched: not reloaded, the half-typed address still in the box, no "Session Terminated" notice. A tab with no session (a sign-in half typed, a sign-up, a guest in a meeting) is left alone whatever another tab does; a tab that holds a session follows it, also when another tab signs in as somebody else | |
| OUT-10 | User B, Admin A | User B: call a mobile from the portal's phone and keep the call up. Admin A: **Sign out everywhere** on User B. Then, signed in again and on another call, User B presses the avatar → **Sign out** | The screens go and "Session Terminated" takes their place, but the call is kept: "Your call is still connected", "You have been signed out, but the call has not been ended. You can sign in again when it is over.", and a strip with who the call is with (or "Unknown caller"), a clock, **Mute** (then "Unmute") and **Hang up**. **Okay** cannot be pressed until the call is over; nothing new rings and nothing can be dialled; the stored session is gone at once. Sign out during a call asks first, in the menu: "You are on a call. Signing out will end it.", with **End the call and sign out** and **Stay signed in**. Only a call on the portal's phone is kept: a video meeting or a call started from Chat still ends with the screens. A tab with a call up is not reloaded when another tab signs out; it loses its screens and keeps the call | |

Nothing in this release makes such a note: a fax line is added, or it is not (E16). The strip is
kept for a purchase that needs a note again. A note is read only for the person it names, in their
company, and for a day at most; any other is deleted unread, so the notes the old purchase left in
people's browsers, which name nobody, are removed the first time Numbers is opened (M9). A line is
never handed to somebody because a note says so: the page offers, and asks (M10). The hosted test
run has the same checks as OUT-02, OUT-03, OUT-11 and OUT-12.

## N. Nothing else broke — blocking

| ID | Scenario | Expected |
|---|---|---|
| N1 | Voice call in the browser, both directions | Two-way audio; in history |
| N2 | Buy a voice number (**REAL PAYMENT**) | Works as before, and (since round 3) the amount is the server's: this is the purchase U1 to U3 read in detail. Do it once, there |
| N3 | Assign and unassign a voice number; as an admin of a different company try to unassign a Company 1 number | Works; the cross-company attempt is refused, as for a number that does not exist. (Since round 3 the same holds for assigning it, changing its forwarding and releasing it: Appendix 2, row 14) |
| N4 | Sign-up at `/get-started` to the payment screen | Local numbers only; no fax |
| N5 | Billing page | Renders; fax is not described as "Not built yet" |
| N6 | Styling after the smaller stylesheet | Dashboard, Inbox, People, Numbers, Billing, Campaigns, a video meeting with 1, 4 and 10 people, sign-in: all look as before. (The video start window, whiteboard and captions were changed in the same build, not by the fax work: they should draw and work, but they will not look "as before".) |
| N7 | Pricing page, AI agents tab | The AI agent band is laid out and styled |
| N8 | Sign out | You reach the sign-in page, and the session is ended on the server (section M) |
| N9 | Two hours of normal use | No unexpected sign-out; no new error type in `~/.pm2/logs/default-api-error.log` |

## Round 3: sections Q to W

These seven sections are the round-3 behaviour (`docs/FAX-ROUND-3.md` and what was added to it).
They are lettered Q to W so that the letters O and P, which other pages refer to, stay where they
are: run Q to W after N, then read O and sign P. **They work only once round 3 is live** (P14 to
P18 in section 0 read "done"); on the round-2 site several rows would fail, by design. Q to V are
for the tester; W is for the operator. The browser tests that walk the same flows are
`e2e/17` to `e2e/22` (the Fax history, the cover page, the arrival notice, the add-on prices, the
call-number amount, the failure sentences and the live status).

## Q. Fax history — blocking

Billing → Licences & resources → tab **Fax** now ends with a card **History**: every fax in a range
of days, one row a fax, newest first, as the server sent it. It is a record of what happened and
nothing more: no document, no file name and no preview is in it. Run it after sections G to I, so
that there are faxes to read: the rows below look for the faxes those sections made.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| Q1 | Admin A | **Admin settings → Billing → Licences & resources**, tab **Fax**; scroll down below the fax lines | A card headed "History": "Every fax in the days chosen, newest first. Days and times are in UTC, the clock a line's monthly pages are counted by." Beside it "Showing" and the first and last day of this month (example: "1 Oct 2026 to 31 Oct 2026"). Under it: "Every fax line on this account." | |
| Q2 | Admin A | Read the controls and the table headings | Controls: "First day", "Last day", "Fax line" (reading "Every line"), "Direction" (reading "Sent and received"), "Status" (reading "Any status") and a button **Download CSV**. Headings: "Date (UTC)", "Line", "Direction", "To / from", "Status", "Pages", "Settled pages", "Included", "Charged", "Rate a page", "Cost", "Refunded", "Finished (UTC)". At the foot "Faxes 1 to N of N", **Previous**, "Page 1 of 1" and **Next** | |
| Q3 | Admin A | Find the 3-page fax of G8 (to the Far end) | The date and time in UTC, not in your time zone; L2 with its owner's name under it; Direction "Sent"; "To" over the Far end's number; Status "Delivered"; Pages 3; Included 3; Charged 0; Cost "$0.00" | |
| Q4 | Admin A | Find the fax of H9 (1 page from the allowance, 2 charged) | Pages 3, Included 1, Charged 2, Rate a page "$0.007" and Cost "$0.014": a price under a cent is shown in full, never rounded to "$0.01" or to "$0.00". It agrees with H11's "2 pages beyond the allowance · $0.014" | |
| Q5 | Admin A | Find the fax of H16 (charged, then failed) | Status "Failed" in red, with the carrier's own code under it (such as `receiver_call_dropped`: the code as the carrier gave it, not the sentence the conversation shows); Refunded "Yes"; Cost "$0.00" | |
| Q6 | Admin A | Find the fax received in I2 | Direction "Received", and "From" (not "To") over the Far end's number; Status "Received". Something the server did not send for it is said in words ("Not set", "Not settled", "Not recorded"), never as 0 | |
| Q7 | Admin A | Open the **Fax line** choice | "Every line", then each fax line as its number and its owner ("number · name"). Choose L2: only L2's faxes remain, and the footer starts again at "Faxes 1 to …" | |
| Q8 | Admin A | Choose Direction **Sent**, then Status **Failed**; then put both back | Only sent faxes, then only the sent faxes that failed. A choice with nothing in it says "No faxes in these days with these filters." | |
| Q9 | Admin A | Set "Last day" before "First day" | In red: "The first day is after the last day." No table, and **Download CSV** cannot be pressed. Put the days back | |
| Q10 | Admin A | Set the days to cover last month only | Last month's faxes, if there are any, or "No faxes in these days with these filters."; none of this month's. Put the days back | |
| Q11 | Admin A | *(optional — needs more than 25 faxes in the range)* Press **Next**, then **Previous** | A page holds 25: "Faxes 26 to 50 of 61", "Page 2 of 3". **Previous** cannot be pressed on page 1, and **Next** cannot on the last | |
| Q12 | Admin A | Press **Download CSV** | A file named "fax-history_" with the first day, an underscore, the last day and ".csv" (this month: "fax-history_2026-10-01_2026-10-31.csv"). Beside the button: "N faxes written to the file.", N being the "of N" in the footer | |
| Q13 | Admin A | Open the file in a spreadsheet | The first row is the column names: fax_id, created_at, finished_at, did_number, user_name, user_uuid, direction, remote_number, status, failure_reason, pages, settled_pages, allowance_pages, charged_pages, rate, cost, refunded. One row for each fax, the whole range and not just the page on screen. No cell is a formula: a name or a reason that begins with `=`, `+`, `-` or `@` has an apostrophe (') in front. A telephone number that is only a plus sign and digits is written as it is, with no apostrophe (in a portal published before 2 Oct 2026 16:00 UTC it has one; neither is a fault). No file name and no web address of a document anywhere | |
| Q14 | Admin A | Choose Status **Failed** and press **Download CSV** again | The file holds only the failed faxes, as many as the table says ("of N") | |
| Q15 | Admin A | *(optional — needs an admin whose role may not buy numbers)* The same card for that person | "Your own fax lines only. Somebody who may buy numbers for the company sees every line." and only the faxes of their own lines | |

## R. The cover page — blocking

"Add a cover page" in the composer puts a page in front of the attached PDF: who the fax is to and
from, the date, a subject, a short note and the number of pages. It is made in the browser and
becomes page 1 of the same PDF that is uploaded, so the carrier sees one document. It is a page
like any other: it is in the page count that is sent, in the sentence about the line's allowance,
and in the most pages one fax may carry. It is off unless you turn it on. Run R after H21, so the
included pages are back at their real figure. A fax with a cover page is sent to the Far end, and
takes pages from L2's allowance (one more than the document has).

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| R1 | User B | **Inbox → Fax → New → Send New Fax** | A box **Add a cover page** under the file box, not ticked | |
| R2 | User B | Attach the 1-page PDF, put the Far end's number in "To:", and tick **Add a cover page** | Three fields appear: "To (name)" (hint "Who it is for - optional"), "Subject" ("Optional") and "Note" ("A short note - optional"), with "Goes in front of your PDF as the first page, with who the fax is to and from, the date and the number of pages. It counts as a page." Under the file's name: "1 page + cover page = 2" | |
| R3 | User B | Type a name in "To (name)", "Signed contract" in "Subject" and "Please countersign and fax back." in "Note" | The sentence above the buttons counts two pages ("This fax is inside the allowance — nothing extra to pay.", with plenty of pages left) | |
| R4 | User B | Press **Send Fax** | "Fax sent. 2 pages came from the allowance — nothing was charged. … pages left on this line this month." The cover is a page: it came out of the allowance. The panel closes | |
| R5 | User B | Open the conversation; once it reads "Delivered", press the open control (**Open PDF**) | A PDF of 2 pages: the cover first, then the page you attached. The fax is titled with the attached file's name (not the name of a cover) and reads "2 pages" | |
| R6 | Far end | Look at what arrived | Page 1: "FAX" in large letters, a line, then "To:" (the name you typed and the Far end's number), "From:" (User B's name and L2), "Date:" (today, with the month as a word, such as "2 October 2026"), "Subject:" Signed contract, "Pages:" "2 pages, including this cover page", and under a line "Note:" with your note. Page 2: the page you attached. Both legible | |
| R7 | User B | Press **Send New Fax** again, then reload the portal and open **Send New Fax** once more | **Add a cover page** is still ticked each time (the choice is remembered for this person in this browser) and the three fields are empty: what you typed is kept nowhere | |
| R8 | User B | Untick **Add a cover page**, reload, open **Send New Fax** | Not ticked: the remembered choice is off again | |
| R9 | User B | Tick it and type two Chinese or Cyrillic letters in "To (name)" | Under the fields: "A cover page is printed in Western European letters only. These characters will be printed as "?":" and the two letters. A fax can still be sent: it prints "?" in their place. Close the panel without sending | |
| R10 | User B | *(optional — needs a password-protected PDF)* Attach it, tick the cover, **Send Fax** | Nothing is uploaded or sent, the panel stays open with the file still attached, and a sentence says why: "This PDF is password-protected, so a cover page cannot be added to it and nothing was sent. Send it without a cover page, or remove the protection first." (for protection of another kind: "A cover page could not be added to this PDF, so nothing was sent. Send it without a cover page, or choose another PDF.") Untick the box and the same file can be sent as it is | |

The cover page against the page limit is row H18a, which runs while the limit is 3.

## S. Knowing a fax has arrived — blocking

The server now tells the person a fax line belongs to the moment a fax is received, in two ways, and
only once for each fax: a notice in the browser, and an e-mail. Neither holds up the answer to the
carrier. Needs the Far end and User B's mailbox. Run it with a fresh fax: S2 is one more fax to L2.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| S1 | User B | Open the **Dashboard** (not the Inbox) and leave it | — | |
| S2 | Far end | Send a 2-page fax to L2 | — | |
| S3 | User B | Watch the Dashboard without touching it | Within a few seconds a notice "New fax from" and the Far end's number: their number, never a contact's name. One notice, and not a second one half a minute later (the 30-second refresh finds the fax too, and says nothing more). If the carrier gave no number the notice reads "New fax received" | |
| S4 | User B | Open the bell in the header | A panel "Notifications" with an entry whose source reads "Fax", whose text is "New fax from …" and which has **Open Inbox**. The bell's filters include **Fax** | |
| S5 | User B | Press **Open Inbox** on that entry | The Inbox opens on its **Fax** tab (not SMS), with "1 new" on the conversation | |
| S6 | User B | Open the mailbox | One new message, subject "New fax from" the Far end's number "on" L2. Body: "Hello" and your first name, "A fax from" the Far end's number "has arrived on your fax line" L2 "It has 2 pages.", a link "Open the Fax tab of your Inbox" followed by "to read it.", and a last line: "The fax itself is not attached to this message and is not linked from it: a fax can carry private information, so it is only shown once you have signed in." | |
| S7 | User B | Look for attachments and read where every link goes | No attachment. The one link goes to the portal's Inbox (`/inbox?tab=fax`); none goes to a PDF, a document or the carrier | |
| S8 | User B | Press the link while signed in; then, in a private window where you are not signed in, press it again | Signed in: the Inbox on its **Fax** tab. Signed out: the sign-in page; after you sign in you land on the portal's usual first page, because the portal does not remember where you were going. Sign in first, then press the link again | |
| S9 | User B | *(optional)* Switch off e-mails for messages in your own notification settings, have the Far end send one more fax, and switch them back on | The notice in the browser still comes; no e-mail does (the e-mail follows the person's own choice for messages; where nobody chose, it is on) | |
| S10 | Operator | The same fax re-delivered by the carrier: K6 | Nobody is told a second time | |

## T. A fax that failed, a fax on its way, and the file's own name — blocking

Round 3 changed what is on the screen around a failed fax and a fax still on its way, after the
first real fax (2 Oct) failed at the carrier and the screen said "Reason: Fax Signaling Error", went
on saying "Sending" long after the carrier had answered, and called the document by the random name
it was stored under. G10 and G15 above read the same things from the first fax; these rows add what
they do not. (`e2e/22-fax-failure-and-live-status.spec.ts`.)

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| T1 | User B | **New → Send New Fax**: attach the 1-page PDF, "To:" the Not a fax number, **Send Fax** | "Fax sent. 1 page came from the allowance — nothing was charged. … pages left on this line this month." | |
| T2 | User B | Open that conversation, press **Failed**, and leave it there without touching anything | The failed faxes of earlier (G15) or "No failed faxes in this conversation." Meanwhile the whole conversation is watched, so the new fax is found when it fails | |
| T3 | User B | Wait, without pressing anything (up to a few minutes) | The new fax appears in the list by itself, "Failed" (red), with its sentence, its small print "Carrier code: …", "Not charged" and **Send again**. You did not press refresh or reload. Press **All**: the same fax is there too | |
| T4 | User B | Look at the list of conversations | The row for that conversation ends in the word "Failed" (not "failed"); a conversation whose last fax was delivered reads "Delivered", one whose last fax arrived reads "Received" | |
| T5 | User B | Open the conversation of G8 (the 3-page fax) and read the title of its bubble | The name the PDF had when you attached it ("Three Pages Test.pdf" if you followed section 0): your capital, your space, and not the long name the file is stored under. A fax received shows a name of its own (write down what) | |
| T6 | User B | An hour or more after G8: press the open control (**Open PDF**) on it | The PDF opens: it is the copy kept on 695. The portal asks the carrier for no preview any more, because the carrier's own link ran out within the hour | |
| T7 | User B | *(optional — needs the browser's developer tools)* Open Network, press **Send Fax** for any 1-page fax, and read the request named `send` | Its body holds `fileName` with the attached file's name, and neither `storePreview` nor `previewFormat` | |
| T8 | User B | *(optional)* After a fax that fails, press **Send again**, then **Send fax** | A new fax appears under the failed one at once and reads "Sending…"; the failed one stays "Failed". Its title is the same file name. It ends "Delivered" or "Failed" by itself | |
| T9 | User B | *(optional — needs a Far end whose machine can be switched off)* Switch the Far end's machine off (or take its line out), send the 1-page PDF to it, and wait for "Failed"; switch it on; **Send again** → **Send fax** | The failed fax says what happened in its sentence (the wording depends on the carrier's code: write it down), then the second attempt reads "Sending…" and becomes "Delivered" by itself. This is what happened with the first real fax | |

## U. Call numbers: the price, releasing, Bring back — blocking

Three things changed for a call (voice) number: what it costs is the server's figure, releasing it
now ends in one state, and a released number can be brought back for as long as the server says.
U1 to U4 are the voice purchase of N2: do them once. U5 to U10 use the number it bought, **Call
number X**. **U11 and U12 need the portal published after 2 Oct 2026 16:00 UTC** (P21); leave
them NOT RUN until then. One thing in them cannot be forced by hand: if nobody answers the
request for a number (the connection drops, or a gateway gives up), the dialog says "No answer
from the server. Check People before trying again.", claims nothing about the number, does not
offer the same press again and, with several people, does not ask for the rest. Look at People
before assigning again: the number may have been ordered.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| U1 | Admin A | **Admin settings → Numbers → All numbers** → **Add number**: give it a name ("Enter DID Name"), choose Location, Number Type, State/Province and Area Code, click one number under "Choose your number" and press **Next** | "Bill Details" with a table (Billing Period, Number, Type, Amount) and an "Order Summary": "Prorated Period (…)": the days left; "Prorated Charge for 1 DID:"; "Total due today:"; and "Then $… /month, starting …". Total due today is one number's share of what is left of the period: the monthly price ÷ the days in the period × the days left, to the cent, as D6. The server quoted it; nothing in the portal holds a price | |
| U2 | Admin A | **REAL PAYMENT.** Press **Pay**; in the checkout ("Select and add your payment information") choose the card; the button reads "Pay $… due today" with the Total due today to the cent; press it once | A green message that ends "$… was charged today. From the next period it is $… a month." The first figure is the Total due today, the second the monthly price. The number is added (it may be "being set up" for a minute). If the payment is refused with a sentence that gives another amount, the checkout says "This order costs $… today, not $…. Nothing has been charged." and the button changes to the new amount; press it again | |
| U3 | Operator | The Stripe dashboard | One payment, equal to "Total due today" and to the first figure in U2's message, to the cent | |
| U4 | Admin A | **Billing → Licences & resources**, tab **Numbers**, the row of Call number X | "DID Cost ($)" shows the monthly price (U2's second figure) with "Paid": not the smaller amount charged today. (A fax line's row says "Billed with its fax licence.") This is what every renewal will charge | |
| U5 | Admin A | **Admin settings → People** → User B's menu → **Assign a number**: give X to User B. Then open **Numbers → All numbers**, X's round buttons → **Release Number** | A dialog "Release number": "Release X? It stops working straight away: it is taken off whoever has it, loses its call handling and is nobody’s caller ID. For 30 days it can be brought back from Numbers › Released — unassigned and with no call handling. After 30 days it cannot be brought back." Nothing asks you to unassign it first (since round 3). Press **Release number** | |
| U6 | Admin A | After U5 | A green message: "Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back." (a call number's message says nothing about the carrier: section O, row 9). X leaves **All numbers**. User B no longer has it and it is not their caller ID | |
| U7 | Admin A | **Numbers → Released**; also open the same page in a second browser tab and leave it | A panel "Can still be brought back": "A released number can be brought back for 30 days. It comes back unassigned, with no call handling. After 30 days it cannot be brought back." X's row: "Number", "Label", "Time left to bring it back" reading "30 days left" (or "29": the server's count) and a **Bring back** button | |
| U8 | Admin A | In the first tab press **Bring back** on X | A green message in the server's words: "X is back on the account. It is unassigned and has no forwarding; set those up again from Numbers." X leaves the panel and is in **All numbers** with "Not routed", assigned to nobody | |
| U9 | Admin A | In the second tab, whose list is out of date, press **Bring back** on X | A red message, the server's sentence: "That number is not waiting to be released, or its 30 days are over and it can no longer be brought back." The row goes when the list is read again; X stays on the account. A refusal never says the number is back | |
| U10 | Admin A | Release X again, as in U5, and leave it released | It is on the **Released** panel, and not in **All numbers**. It stays released | |
| U11 | Admin A | *(needs a person whose seat has no included number left, which the operator can name, and the operator's word that `INCLUDED_NUMBER_MODE=report` is not set: in that mode a number is ordered instead)* **People** → that person's row menu → **Assign a number**; turn **Choose From Inventory** off (if the dialog has no such switch it offers only numbers the company owns, and this row is BLOCKED for that person); choose a country, a state, an area code, a number group and a number; press **Assign Number** | A red box: "… was not given a number." with the server's sentence "This seat has no included number left. Buy a number for it instead." and "Nothing else about them has changed. Give them a number the company already owns with **Choose From Inventory**, or buy one in Numbers." (**buy one in Numbers** is a link to **Numbers → All numbers**). Nothing says a number was assigned and the person is unchanged in People. (In a portal published before 2 Oct 2026 16:00 UTC the same sentence is a red message and nothing more.) A failure is a green "Number assigned." for that person | |
| U12 | Admin A | *(optional — it adds a person, who is sent an invitation: use an address you can read, and remove the person afterwards in People. The company needs a spare seat; if the wizard asks for a card, stop)* **People → Add people**, fill in one person, press **Add 1 person**, and read the dialog "Person added" | "They can sign in now, but they have no phone number yet." Where the answer to adding the person says the new seat has no included number left, under it "…: this seat has no included number left, so a new one cannot be given here. Buy a number in Numbers, or give them one the company already owns.", with **Go to Numbers** and **Do it later** and no **Assign a number now**. Where the seat has one, or the answer does not say: "Calls to them will not connect until one is assigned." and **Assign a number now** (going on orders a real number at no charge, or is refused as in U11: press **Do it later** unless that is wanted). A failure is **Assign a number now** offered under the sentence about no included number, or a green message that a number was assigned to somebody who was refused | |

## V. Who may spend and release; a plan with no fax rates — blocking

Round 3 stops anybody signed in from spending the company's money or giving its numbers away with a
hand-made request. Buying or stopping an add-on now needs **Billing → Change Plan**; releasing a
number, and **Bring back**, need **Virtual Number → Release**. Scheduling a plan change, withdrawing
one, and paying to change the plan now need **Billing → Change Plan** as well (V9, V10, W12).
The account owner always passes. V1 to V5 and V9 need **Admin C** (section 0). Run V1 to V5 in the
state section N leaves: no licence spare, so that nothing below can succeed by accident. If a
refusal that a row expects does not happen, record FAIL at once and tell the operator: either the
permission check is not enforcing, or Admin C's role has the permission after all.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| V1 | Admin C | **Billing → Add-ons**, the fax card: **Stop**, then **Stop at the end of the period** | A red message in the server's own words that the person's role does not allow it (write the sentence down). The card does not say "Stopping:". If the message is "Release a fax line first." instead, the permission check did not refuse: FAIL | |
| V2 | Admin C | **People** → a row menu → **Add a fax line**, choose a number and press **Continue to payment** | The price: "Total today" and the price table. Adding a line and buying a licence are different permissions, and the dialog cannot know yet | |
| V3 | Admin C | **REAL PAYMENT only if the refusal fails.** Choose the card and press **Pay $…** | A yellow box: the server's sentence, then "Nothing was charged and no fax line was added. A fax licence has to be bought by somebody who may change what the company pays for, on Billing › Add-ons. Once a licence is spare you can add this line with it." The card form is gone, and **Back** leads to the numbers. Nothing in the Stripe dashboard. If a payment was taken instead: FAIL, and the operator refunds it and removes the licence | |
| V4 | Admin C | **Numbers → All numbers** | No **Release Number** on any row, voice or fax, whatever its owner | |
| V5 | Admin C | **Numbers → Released** | The panel "Can still be brought back" lists X with its time left, and has no **Bring back** button | |
| V6 | Admin A | The same page | Admin A (the owner) sees **Release Number** and **Bring back**: nothing was taken from the people who may | |
| V7 | Admin of a company on a plan with no fax rate card | *(optional — needs such a company; the back office will not save a plan without one, so only an older plan has none)* **Billing → Add-ons**, then **People** → **Add a fax line**, then, if the company has a line, **Inbox → Fax → New → Send New Fax** with the 1-page PDF to the Far end | The fax card says "Fax is not available on your plan yet.", in the row "On your plan: N" (in "Add to your plan" if the company holds no licence) and in the row "Fax lines". No **Buy licences** and no **Add a fax line**. A company that holds licences still has **Stop**, and under the sentence: "What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period." The dialog **Add a fax line** shows the same sentence and only **Close**. The send is refused with "Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected." and the composer stays open with the file still attached; nothing is charged and nothing appears in the conversation. A fax sent to the line still arrives | |
| V8 | Admin of the same company | *(optional, as V7)* **Billing → Plan**, "What each plan includes", "Add-ons on each plan", the fax row, your plan's column (since round 3) | A dash with no price. Hover over it, or move to it with the keyboard: "Not available on this plan. Fax is not available on your plan yet." Another plan's column, one that has a fax rate card, reads as that plan sells fax. A failure is a price, or "Included", in a plan that cannot send | |
| V9 | Admin C | **Billing → Plan**, beside "Current Plan" (since round 3) | No **Change Plan** button: the portal does not offer it to a role without Billing → Change Plan, and the server refuses a hand-made request for it (W12). **Cancel Subscription** is not hidden by the portal; the server decides what it does, so leave it alone here. A failure is a **Change Plan** button | |
| V10 | Admin A | The same screen (a company that is not on a trial) | **Change Plan** is there: the account owner passes every permission check. A failure is an owner without it | |

## W. Operator checks for round 3 — blocking

Read-only, unless a row says otherwise. Never paste a key into a note; counts are enough.

| ID | Scenario | Steps | Expected | Tick |
|---|---|---|---|---|
| W1 | Round 3 is in | `grep -c MCM_NUMBERS_ROUND3_V1 /var/www/prod/default-api/dist/routers/faxRoute.js`; `grep -c 'fax/ledger' /var/www/prod/sms-api/dist/src/index.js`; `grep -c x-fax-carrier /var/www/prod/sms-api/dist/src/index.js` | Each prints a number above 0 (P14, P15) | |
| W2 | The two services were done back to back | Compare the times in the backup names the two scripts left: `index.js.bak-fax-<time>` in `/var/www/prod/sms-api/dist/src/` and `*.bak-numbers3-<time>` under `/var/www/prod/default-api/dist/` | Minutes apart, with no fax sent between | |
| W3 | The carrier's key is not written any more | Count the readable keys in today's SMS request log, send any fax (G8, R4 or T1), count again: `grep -c -E 'KEY[0-9A-F]{16,}_' /var/www/prod/sms-api/logs/requests-$(date -u +%F).log` | The count does not rise. (Today's file may hold the two copies of 2 Oct until the second scrub, after 00:00 UTC.) | |
| W4 | The old copies are masked | `grep -c -E 'KEY[0-9A-F]{16,}_' /var/www/prod/sms-api/logs/requests-*.log`, and `zgrep -c -E 'KEY[0-9A-F]{16,}_'` on the `.gz` ones, after both scrubs | 0 for every file | |
| W5 | Rotation is set up, the logs are closed | `ls -l /etc/logrotate.d/mcm-pm2-logs /etc/cron.daily/mcm-service-logs`; `stat -c '%a' /var/www/prod/default-api/logs /var/www/prod/sms-api/logs` | Both files are there; `700` twice | |
| W6 | The scrub has nothing left | `bash server/services-104/install-log-rotation.sh --scrub-old` (report only) after 00:00 UTC on the day after the first scrub | It says no file would be rewritten | |
| W7 | The nightly release of call numbers is still off | `grep -c '^VOICE_NUMBER_RELEASE_MODE=release' /var/www/prod/default-api/.env`, and, the morning after 02:30 UTC, `grep -h VOICE_NUMBER_RELEASE_REPORT ~/.pm2/logs/default-api-out.log ~/.pm2/logs/default-api-error.log \| tail -3` | The count is 0 until the owner has done the pre-checks in the runbook; the lines say what the job *would* terminate and keep the row; no `VOICE_NUMBER_RELEASED` line | |
| W8 | A hand-made request cannot spend or release | Appendix 2, rows 12 and 13 | 403 for both | |
| W9 | Another company's number is answered as not found | Appendix 2, row 14 | Not found, nothing changed | |
| W10 | The history cannot be read wider than it should | Appendix 2, row 15 | User B sees only their own line; a line that is not theirs has no faxes | |
| W11 | The carrier's key is rotated | The carrier's portal: a new API key. Stored where the old one was kept; first check whether another deployment uses it | Faxes still send and arrive; recommended after W4 | |
| W12 | A plan change by hand is refused, in words | Appendix 2, rows 16 and 17 | Without the permission: 403 for both requests. With it: 422 and the five sentences of row 17 | |
| W13 | Signing out ends only the caller's own sessions | Appendix 2, row 18 | 403, and nobody else's sessions were ended | |
| W14 | A retired route answers in words | Appendix 2, row 19 | 410 "This route has been retired." | |

## X. The back office (super admin) — not blocking

These rows are not in the portal. Open the back office, https://admin-695.mycountrymobile.com,
signed in as a super admin, and check. They carry the ids of the hosted test run's cases, which
have every step and the exact wording; here they are the short form. BO-01 to BO-07 are true of
the back office as installed on 2 Oct 2026 between 14:26 and 15:19 UTC. **BO-08 and BO-09 need
the later back-office install, and BO-10 needs that and the second round of the back office's
API**; leave them NOT RUN until then.

**BO-03 moves the test company from plan to plan, at once.** Its features become the new plan's,
and from its next renewal it pays the plan's price as it stands that day: moving it back does not
bring back a price it had agreed earlier. Nothing is charged or refunded by a move. Use the test
company only, write its plan and seats down first, and finish by moving it back. BO-04 changes
what every company on one plan is sold while it runs: choose a plan with no company on it if
there is one.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| BO-01 | Back office | Open **Plans** | Two views, **All plans** and **Pricing page**, and a count of plans, active, deactivated and on the pricing page. Each plan carries "Active" or "Deactivated"; "On the pricing page", or "Not shown" with the reason after a colon ("deactivated", "hidden", "no price"); and "Fax rate card" or "No fax rate card". Price is a figure or words ("not set", "Free", "Quoted"), never a 0 standing for no price. The filters Status, Pricing page, Product line and Fax rate card narrow the list | |
| BO-02 | Back office | **Plans** → **Pricing page**; compare one product line with https://695.mycountrymobile.com/pricing in a private window | A block for each product line: the plans the public page shows as cards in its own order ("Card 1", "Card 2", …), and under "Not on the page" the ones it does not, each saying why. The public page shows the same plans, in the same order, at the same prices. The view says that the public portal has no tab for the Contact centre line and prints no price on the AI agents line | |
| BO-03 | Back office, Admin A | **Companies** → the test company's row menu → **Manage** → **Plan**. Choose one of Starter, Professional and Ultimate, type a reason, press **Change plan** and confirm. Do the same for the other two, finish on the plan you started from, then open **History** | "What this change does" says, before anything is done, that the move is at once, that nothing is charged or refunded, what the company pays from its next renewal, and that the add-ons it holds stay held. Each of the three moves is made and none is refused. **History** has an entry for each: "Plan changed", the plan and the seats, who did it and the reason. The portal's **Billing → Plan** names the plan you finished on. A failure is "The server refused this change:" for one of the three | |
| BO-04 | Back office | **Add-ons** → the `fax` row's menu → **Edit** → "On each plan": on a plan that is on the pricing page, choose **Not sold**, then **Included**, then **Add-on** with an "Own price $", saving with **Update add-on** each time and reloading the public pricing page (**Compare features**, section "Add-ons"); put the plan back afterwards | Every plan is listed, with **Add-on**, **Included** and **Not sold**, and any of them can be set, the three main plans included. The pricing page's fax row for that plan reads a dash, then "Included", then your price, each at once. A change is at once for the pricing page and for anything bought from now on; a company that already holds the add-on goes on being charged the price on its own row at each renewal, except Included, which costs it nothing from its next renewal; Not sold stops further purchases at once and takes nothing away from what is held. The tenant's side is C13 to C40 | |
| BO-05 | Back office | Open **Number Stock**; scroll the table; change **Rows** and turn the page; search by two or more digits; narrow the window | Totals, a search box, choices for region, type and state, and a table: "Number", "What it is", "Fax line", "Type", "Where", "Per month". Each number says what it is in words: "On the shelf", "Held", "Being ordered", "Sold to" and the company, "Released — not for sale", "Expired — not for sale" or "Failed". The rows scroll inside the table's own box under a heading that stays put; the page does not scroll sideways at any width | |
| BO-06 | Back office, Admin A | Open **Fax Lines**; search for the test company; compare L2's pages with the portal's **Billing → Licences & resources → Fax**; press **Ask the carrier** on a live line | "Fax number", "Company", "Belongs to", "Added", "Licence", "Pages this month", "State", "The carrier says". L1, L2 and L3 are listed with the test company, the person each belongs to or "Nobody", the licence behind it, and "… of … included pages used", the same count as the portal's. L3 reads "Released, waiting" with its days left. Asking the carrier only asks. No document, no file name and nothing a fax contains is on this screen | |
| BO-07 | Back office, Admin A | **Companies** → the test company's row menu → **View** → **Plan Details** | "Plan details", with "The plan and its terms", "What it holds" (each add-on: quantity, price, status, ends on), "Next bill" (before tax), "Recent administrator actions" and "Fax lines"; "Waiting" only when a plan change or a cancellation is waiting. The next bill is the same as the portal's **Billing → Plan → Next Billing** (D13 to D16): plan, each add-on, total | |
| BO-08 | Back office | *(needs the later back-office install)* **Add-ons** → the tab **Add-ons by plan**; change one cell without saving; press the tab **Add-ons**; then **Discard changes** | Three lines at the top: "A change takes effect at once for the pricing page and for anything bought from now on." "A company that already holds the add-on goes on being charged the price on its own row at each renewal, whatever is set here - except Included, which costs it nothing from its next renewal." "Not sold stops further purchases at once and takes nothing away from what is held." A grid of every plan against every add-on. A changed cell says "Not saved - stored: …"; leaving asks "1 add-on setting is changed and not saved. Leave without saving it?"; **Discard changes** puts it back | |
| BO-09 | Back office | *(needs the later back-office install)* **Number Stock** and **Fax Lines** in a window about 1280 by 800; **Edit** on an add-on and on a plan | The tables fill the window (about nine rows in view where there were four), the stock totals are one line and "Stock by region" is a button. The forms open above the navigation and are never wider than the window; the name and the row menu stay on screen when the lists are narrowed | |
| BO-10 | Back office | *(optional; needs the later back-office install and the second round of the back office's API)* While the test company's plan includes fax (C19 to C23): **Fax Lines**, the test company's lines | "Licence" reads "Included with the plan — no charge"; the stored price is a note beside it, never the price charged | |


## O. Known not to work yet, and not built

These are not tests to fail. Each is a gap the owner accepts in writing, or does not, in
section P.

| # | What | What happens today |
|---|---|---|
| 1 | **Stripe's events go to another deployment, not to 695** | A licence bought with a card that succeeds at once is recorded in the same moment, which is why D8 and E14 work. A card that needs 3-D Secure can be charged without the licence ever appearing here; **every renewal** depends on the same events and will not complete here either. Do not test with a 3-D Secure card. 695 needs its own Stripe keys or account |
| 2 | Shared lines | Not built. A fax line belongs to one person; only that person sees its faxes and sends from it |
| 3 | An admin reading other people's faxes | Not built, on purpose. Billing's History (section Q) shows each fax's line, direction, far end, status, pages and cost, and never the document, its name or a preview. A fax is read only by the person whose line it is |
| 4 | The fax itself by e-mail | Not built, on purpose. The e-mail says a fax arrived, from whom, on which line and how many pages; the document is neither attached nor linked (section S) |
| 5 | Lines above licences at the end of a period | Not reconciled. If a company ends a period with more lines than licences, however that came about, nothing takes a line away and nothing bills for it |
| 6 | Stopping part of a purchase | **Stop** ends a whole purchase. Licences bought together (a quantity of 3) stop together; to keep some of them, buy them one at a time |
| 7 | An automatic retry of a failed fax | Not built. **Send again** is manual |
| 8 | The backend is patched compiled code | default-api and the SMS service were changed by patch scripts, not rebuilt from source. A rebuild from older source loses the changes; re-run the install and apply scripts after one (the order is in the runbook, "Still accepted") |
| 9 | A released call number is not yet handed back to the carrier | The nightly job (02:30 UTC) only reports, and keeps the row, until `VOICE_NUMBER_RELEASE_MODE=release` is set after the pre-checks in the runbook (three numbers released on 7 Sep, listed in the release notes, must be checked with the other deployment first). The server's sentence on a release, "...then given back to the carrier", is true of a fax line and not yet of a call number |
| 10 | The carrier's key was readable in a log | The two real sends of 2 Oct wrote it, in clear, to the SMS service's request log. The scrub masks it; rotating the key at the carrier afterwards is recommended (W11) |
| 11 | A six-month plan renews at the plan's price today | The renewal job finds a company on a six-month cycle never to be "on the same cycle" it bought, so it charges the plan's price as it stands, not the price the company bought at; one-, three- and twelve-month companies are charged what they bought at. The next bill on Billing (D13 to D18) asks the same rule, so it shows what will be charged, not what was agreed. Kept as the job has always behaved |

## P. Sign-off — what lifts the freeze on `main`

- [ ] Every scenario in A–N and Q–W is PASS, or is a recorded known gap the owner has accepted in writing.
- [ ] The rows that need the portal published after 2 Oct 2026 16:00 UTC (F30, M6 to M13, OUT-06, OUT-07, OUT-08, OUT-10, U11, U12) are PASS, or the owner has written down that it has not been published yet and they stay NOT RUN.
- [ ] Section X is PASS as far as BO-07, the test company is back on the plan and the seats it started with (BO-03), and the plan changed in BO-04 is back as it was.
- [ ] No FAIL is open. No blocking scenario is NOT RUN, apart from rows marked optional.
- [ ] Every gap in section O is accepted by the owner in writing, or has a date.
- [ ] Every setting changed in C, E and H is back to what was written down in C2.
- [ ] The carrier's API key has been rotated (W11), or the owner has accepted in writing that it is not.
- [ ] The results were checked by somebody other than the person who built the change.
- [ ] The `staging` deploy that was tested is in `/var/log/695-web-deploys.log` with `result=ok`,
      and its commit is the one being promoted.
- [ ] The production site, its env file and its API origin are named in `ops/deploy/production.conf`,
      and `DEPLOY_FROZEN` is emptied, in a pull request the owner approves.

| Run by | Date (UTC) | Staging commit | Result | Owner's decision |
|---|---|---|---|---|
| | | | | |

---

## Appendix 1. What each section exercises

For whoever has to find the cause of a FAIL. The tester does not need this.

| Section | Server calls behind it | Automated check |
|---|---|---|
| C | Back office `POST /api/admin/addon/upsert`; portal `GET /api/company-addon/catalogue`, `POST /api/fax/licence`, `POST /api/company-addon/list` (what is held), `GET /api/plan/list` (each plan's `addons`, for C31 to C40) | `e2e/12`, `e2e/14`, `e2e/24`, `e2e/25` |
| D | `GET /api/company-addon/catalogue`, `POST /api/company-addon/quote`, `buy`, `cancel`, `POST /api/fax/licence`, `POST /api/fax/usage`; `POST /api/user/current-plan-detail` (its `next_bill`, for D13 to D21); `POST /api/plan/change/request` and `GET /api/plan/cancel/request/:uuid` for D20, D21 | `e2e/12`, `e2e/15`, `e2e/24`, `e2e/25` |
| E | `POST /api/fax/licence`, `available-did-numbers`, `reserve-did-number`, `assign-line`; `POST /api/company-addon/quote`, `buy` | `e2e/09`, `e2e/14` |
| F | `PATCH /api/did/:uuid`, `POST /api/fax/reassign-line`, `DELETE /api/did/delete-did/:number`, `GET /api/did/pending-release` and `POST /api/did/undo-release/:uuid`; `POST /api/user/current-plan-detail` for F29; nothing of its own for F30: the Numbers export is made in the browser from the rows the list sent | `e2e/13`, `e2e/16`, `e2e/25`, `tests/number-row-actions-test.cjs` |
| G | `POST /api/fax/did/number/assigned`, `send`, `list`, `to-number-list` | `e2e/09`, `e2e/10` |
| H | `POST /api/fax/send` (the claim on the included pages, then the charge), `POST /api/fax/usage`, the settlement on the carrier's last event | `e2e/10`, `e2e/15` |
| I | `POST /api/fax/webhook/inbound`, `to-number-list` (unread counts), `list` with and without `peek` | `e2e/10` |
| J | The signature check on `/api/fax/webhook/inbound` | — |
| K | `idempotency_key` on `POST /api/fax/send`; settling a fax once | `e2e/10` |
| L | — | `e2e/08`, and the "on a phone" parts of `e2e/10`, `12`, `13`, `14`, `15` |
| M | `POST /api/logout`; the browser's own note of a purchase; M6 to M13 read the browser's storage and console only; OUT-06 to OUT-10 are the browser's own doing when a session ends (`src/lib/session-end.ts`, `src/lib/sign-out-storage.ts`, `src/lib/chat-drafts.ts`) | `e2e/06`, `e2e/11`, `e2e/10-pending-purchase-notice`, `e2e/27`, `e2e/28`, `e2e/29`; `tests/session-end-test.cjs` for the call that is kept |
| Q | `POST /api/fax/ledger` (default-api) → `POST /api/v1/fax/ledger` (SMS service); `POST /api/fax/usage` for the line choice | `e2e/18` |
| R | Nothing of its own: the cover is built in the browser as page 1 of the uploaded PDF, and `POST /api/fax/send` carries the page count with it | `e2e/19` |
| S | The socket event `fax_received`, `POST /api/fax/list` with `peek`, `to-number-list`; the e-mail is sent by `POST /api/fax/webhook/inbound` when the SMS service says the fax has just arrived | `e2e/17-fax-arrival-push` |
| T | `POST /api/fax/list` every 5 seconds while a fax is under way; the failure sentences are `src/lib/fax-thread.ts`; `fileName` on `POST /api/fax/send` | `e2e/22` |
| U | `POST /api/did/billing-details`, `POST /api/didw/create-order`, `DELETE /api/did/delete-did/:number`, `GET /api/did/pending-release`, `POST /api/did/undo-release/:uuid`; `POST /api/did/assign-number` for U11 and U12 | `e2e/21`, `e2e/13`, `e2e/26-add-people-included-number` |
| V | `POST /api/company-addon/buy` and `cancel`, `DELETE /api/did/delete-did/:number`, `POST /api/did/undo-release/:uuid`; `POST /api/fax/send` on a plan with no fax rates; `GET /api/plan/list` for V8; the Change Plan button follows `billing.action.change_plan` | `e2e/12`, `e2e/13`, `e2e/14`, `e2e/15`, `e2e/25` |
| W | The scripts' own tests; the logs; `.env` | — |
| X | Back office: `POST /api/admin/plan/list`, `POST /api/admin/addon/list` and `upsert`, `POST /api/admin/company-ops/plan` and `overview`, `GET /api/admin/did/inventory/list`, `POST /api/admin/fax/lines` and `lines/carrier` | the back office's own tests (`admin-portal/tests`, on `feature/back-office`) |

## Appendix 2. Operator checks with hand-made requests

Requests sent by hand with a signed-in person's token. No payment should be created in
Stripe by any of them.

| # | Request | Expected |
|---|---|---|
| 1 | Admin A: `POST /api/fax/buy-did-numbers` with any body (the old purchase) | `409 Fax lines are added with a fax licence. Buy a licence, then add the line.` Nothing is authorised or charged |
| 2 | User B: `POST /api/fax/assign-line` and `POST /api/fax/reassign-line` | `403` for both. No number is ordered and no line changes hands |
| 3 | Admin A: `POST /api/fax/assign-line` with a toll-free number, and with a number that is not +1 | `422 Fax numbers are sold as United States local numbers only.` twice |
| 4 | Admin A: `POST /api/fax/assign-line` with `assign_to_user_uuid` of a user in another company | `422 That person is not on this account.` |
| 5 | Admin A: `POST /api/fax/send` with `from` = L2 (User B's line) | `403 That fax number is not assigned to you.` Nothing charged |
| 6 | Admin A: `POST /api/fax/send` with `from` = another company's fax line | `403 That fax number is not on this account.` |
| 7 | User B, own line: `POST /api/fax/send` with `mediaUrl` pointing at another company's fax folder | `422 The fax document does not belong to this account.` Anything taken is returned |
| 8 | User B: the same `POST /api/fax/send` body twice, with the same `idempotency_key` | One fax. The second answer has `fax_details.duplicate: true` and `fax_cost: 0`; one charge, and the included pages moved once |
| 9 | After M2: `grep -c '/api/logout' /var/www/prod/default-api/logs/requests-$(date -u +%F).log`, and any request with the token copied before M2 | The count went up by one at M2; the old token is refused |
| 10 | Admin A: `POST /api/did/assign-did/<uuid of L2>` (the voice-number assign) | `422 A fax line is assigned from its own action, not as a call number.` L2 is unchanged |
| 11 | After D8: `grep '_secret_' /var/www/prod/default-api/logs/requests-$(date -u +%F).log \| tail -3` | What follows `_secret_` is `*****`, never letters and digits |
| 12 | A person whose role has no **Billing → Change Plan** (User B if you know its role has none, or Admin C): `POST /api/company-addon/buy` with the body `{}`, and `POST /api/company-addon/cancel` with `{"uuid":"<any id>"}` (since round 3) | `403` for both, with the server's sentence, before anything is validated. No payment, and nothing is stopped. (If one is not refused it fails on the body or the id instead, and still changes nothing) |
| 13 | A person whose role has no **Virtual Number → Release**: `DELETE /api/did/delete-did/+10000000000` (a number that is not on the account) and `POST /api/did/undo-release/<any id>` (since round 3) | `403` for both. Without the permission check they would answer "not found", and change nothing either |
| 14 | An admin of a different company, against one of Company 1's numbers: assign it to one of their own people, change its call forwarding, release it (`DELETE /api/did/delete-did/<number>`) | Each is answered exactly as for a number that does not exist, and Company 1's number is unchanged. **Do this only if you are ready to put the number back**: on a server without round 3 these would change it |
| 15 | `POST /api/fax/ledger` as User B with the body `{}`, then with `{"line":"<L1>"}`; as Admin A with `{"limit":201}` and with `{"from":"2026-10-31","to":"2026-10-01"}` | User B: only L2's faxes, then no rows and a total of 0. Admin A: `422` "Limit must be a whole number from 1 to 200." and `422` "From must not be after To." No row carries a file name, a document address or a preview |
| 16 | A person whose role has no **Billing → Change Plan** (Admin C): `POST /api/plan/change/request` with the body `{}`, and `GET /api/plan/cancel/request/<any id>` (since round 3) | `403` for both, with the server's sentence (write it down), before anything is validated. Without the permission check the first would answer `422 Say whether this is an upgrade, a downgrade or a cancellation.` Neither changes anything |
| 17 | A person who may change the plan (Admin A): `POST /api/plan/change/request` with each of these bodies in turn: `{"type":"IMMEDIATE"}`; `{"action_type":"SIDEWAYS"}`; `{"action_type":"UPGRADE"}`; `{"action_type":"UPGRADE","requested_plan_uuid":"00000000-0000-0000-0000-000000000000","duration":1}`; `{"action_type":"UPGRADE","requested_plan_uuid":"x"}` (since round 3) | `422` each, with: `A plan is changed by paying for it.`; `Say whether this is an upgrade, a downgrade or a cancellation.`; `That plan cannot be chosen.`; `That plan cannot be chosen.`; `That plan has no price for the billing cycle chosen.` No request is stored, the company's plan does not move, nothing is charged. (A sixth sentence, `That billing cycle cannot be chosen.`, is for a plan that prices a cycle the renewal cannot run; it cannot be provoked without storing a request, so it is not tried) |
| 18 | Admin A, with a body that names User B: `POST /api/logout` with `{"type":"all","user_uuid":"<User B's id>"}`. **Do this only if User B can be signed in again**: if it is not refused, their sessions were ended (since round 3) | `403 You can only sign out your own sessions.` User B's session still works |
| 19 | Any signed-in person: `GET /api/did/list` (since round 3) | `410 This route has been retired.` Nothing is returned. Seven more answer the same way: appendix 4 |

## Appendix 3. Planting a stalled-purchase note (for M6, M7, M9 and M10)

The strip on Numbers is drawn from a note in the browser, and nothing makes one any more. To
see the wording, open the browser console on the portal, signed in as Admin A, and paste one
line. Use a number that is **not** on the account (M10 is the exception: it names L2). This
appendix is true of the portal published after 2 Oct 2026 16:00 UTC (P21).

**What a note is** (`src/lib/pending-number-purchases.ts`). One entry of a list kept under the
key `mcm.pendingNumberPurchases.v1`:

    { didNumber, startedAt, isFax, owner: { userUuid, companyUuid }, expiresAt, assignTo: { uuid, name } }

- `didNumber` is text shaped like a phone number, and nothing else: a note whose number is a
  sentence, or is not text, is removed.
- `owner` is who the note is for: the signed-in person's id **and** their company's id. A note
  whose owner is not exactly the person signed in, in exactly their company, is not read: it is
  deleted on sight. So is a note with no owner at all, which is what every note from the old
  purchase is.
- `startedAt` is when the purchase started, in milliseconds. A note lives for 24 hours from then
  at most; a later `expiresAt` written into it does not lengthen that (it may be left out), and a
  start time in the future is not believed.
- `assignTo` (optional) names the person a fax line was ordered for. Only its `uuid` is ever
  used, and only to **offer** the line: the name in it is never shown, the page asks the server
  who that id is, and nothing moves without a question (M10).
- Anything under the key that is not a list of notes is removed whole.

**A note of your own** (M6, M7). It must carry the signed-in person's two ids. Read them from the
browser's **Network** panel: the answer to the request named `info` that the portal makes after
sign-in has `uuid` (or `user_info.uuid`), the person's, and `company_uuid` (or
`company_info.uuid`), the company's. Write them into the line where it says `<person id>` and
`<company id>`, and nowhere else: not into a result or a note. For M6, a purchase that never
finished (25 minutes old):

    localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: '+12025550100', startedAt: Date.now() - 25 * 60000, isFax: true, owner: { userUuid: '<person id>', companyUuid: '<company id>' } }]))

For M7, a purchase still inside its ten minutes: the same line with `Date.now() - 60000`.

**A note with no owner** (M9). The same line without `owner`. It is never shown: Numbers deletes
it the first time it looks, and the entry is gone from Local Storage.

    localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: '+12025550100', startedAt: Date.now() - 25 * 60000, isFax: true }]))

**A hand-over note** (M10): a note of your own that names somebody to give a line to. The number
is L2's (written any way you like: the strip and the question show it as Numbers writes it), and
`assignTo` is User B's id (the `uuid` that User B's own `info` answer carries, or that the People
list's answer shows beside their name):

    localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: '<L2>', startedAt: Date.now() - 60000, isFax: true, owner: { userUuid: '<person id>', companyUuid: '<company id>' }, assignTo: { uuid: '<User B id>', name: 'anyone' } }]))

To clear it without the cross:

    localStorage.removeItem('mcm.pendingNumberPurchases.v1')

## Appendix 4. What changes for existing users when round 3 is installed

For the owner and for whoever answers the questions that follow the release. Round 3 changes what
some screens do and refuses some things that used to go through. None of it is a fault. The first
table is what a person meets on a screen and the sentence they are shown; the sentences are copied
from the code, and where the server writes one, the server's is the one given. Prices, allowances
and limits are the provider's settings and are not repeated. The last three rows of the first
table, and what the People row says "from then", describe the portal security changes: **they
need the portal published after 2 Oct 2026 16:00 UTC** (P21).

| Where a person meets it | What is different | What is shown |
|---|---|---|
| Numbers → **Release Number**, a call number | It no longer has to be unassigned and unrouted first: the server takes it off whoever has it, clears its call handling and keeps it for 30 days. It is not handed back to the carrier at once | The dialog "Release number": "Release X? It stops working straight away: it is taken off whoever has it, loses its call handling and is nobody’s caller ID. For 30 days it can be brought back from Numbers › Released — unassigned and with no call handling. After 30 days it cannot be brought back." Afterwards: "Number released. It is kept for 30 days in case you need it back. After that it cannot be brought back." |
| Numbers → **Release Number**, a fax line | The same 30 days, then it is given back to the carrier. Its licence is spare at once and is still billed | The dialog "Release fax number" (F11). Afterwards: "Number released. It is kept for 30 days in case you need it back, then given back to the carrier." |
| Numbers → **Released** → **Bring back** (new) | A released number comes back, unassigned and with no call handling, for as long as the server says | "X is back on the account. It is unassigned and has no forwarding; set those up again from Numbers." Refused: "That number is not waiting to be released, or its 30 days are over and it can no longer be brought back." (404); "This number has been given out again, or returned to stock, since it was released, so it cannot be brought back." (409); "The carrier no longer has this number, so it cannot be brought back." (409); "This number could not be checked with the carrier just now, so it was not brought back. Nothing was changed. Please try again in a moment." (503: the row stays, try again); and for a fax line with no spare licence "No fax licence is spare." (409) |
| **Release Number** and **Bring back**, for a role without Virtual Number → Release | Neither button is drawn for that role, and the server refuses the request if it is made anyway | The server's sentence, then "Nothing was released." If the server sent none: "You do not have permission to release numbers. Nothing was released." |
| Numbers → **Add number**, the amount | The amount charged is the one the server works out; what the browser sends is only checked | "Total due today:" in the order summary. If the server says another amount: "This order costs $… today, not $…. Nothing has been charged. The amount below is now the right one - pay again to go ahead." The server's own words: "The amount due for this number is $…, not $…. Nothing was charged - please refresh the page and try again." Without a price: "This number's price is not set, so it cannot be bought here." Past the end of the period: "There are no days left in this billing period to charge a number for. Renew the plan, then buy the number." When the screen has no quote: "The price of this order could not be read just now, so it cannot be paid for yet. Go back and choose the number again, or try again in a moment." |
| People → give a person a new number (Add people, **Assign a number now**; a person's row, **Assign a number**) | A new number is ordered with no payment only for a seat that still has its included number | "This seat has no included number left. Buy a number for it instead." (422). In a portal published before 2 Oct 2026 16:00 UTC it is a red message; from then: "… was not given a number." beside the person, the same sentence, and "Nothing else about them has changed. Give them a number the company already owns with Choose From Inventory, or buy one in Numbers." When nobody answers at all: "No answer from the server. Check People before trying again.", with no second try offered and nobody else asked for; and in "Person added": "…: this seat has no included number left, so a new one cannot be given here. Buy a number in Numbers, or give them one the company already owns." The people stay added either way. The operator can turn the refusal back into a log line with `INCLUDED_NUMBER_MODE=report` |
| Billing → Add-ons, an add-on that is not sold to the account any more (switched off, not on its plan, no price) | What the company already holds can still be **Stop**ped; before, the button was drawn only where it could also be bought | "What you already hold stays on your plan and renews with it until you stop it; once stopped it ends with the period." Switched off altogether: the heading "On your plan, and no longer on offer" and "These are not sold any more, so they have no card above." |
| Billing → Add-ons → **Stop** | The question says what the licence was bought at, or that the plan includes it | "Stop …?" and "N at $… a number a month stays on your plan until the end of the current plan period and is not charged again after it. Nothing is refunded for the time left." For an add-on the plan includes: "N, included with your plan stays on your plan until …". A licence a line uses: "Release a fax line first." |
| Billing → Add-ons, **Buy licences**; **Add a fax line**, for a role without Billing → Change Plan | The server refuses to sell the licence | The server's sentence; then, in the dialog, "Nothing was charged and no fax line was added. A fax licence has to be bought by somebody who may change what the company pays for, on Billing › Add-ons. Once a licence is spare you can add this line with it." |
| **Add a fax line**, when no line can be added | A licence that has been stopped is no longer counted as spare | "All your fax licences are in use. Adding this line buys another." / "Every fax licence is in use, and this account already holds the most it may: N. Release a fax line to free a licence." / "Fax licences are not on sale." / "Fax licences are not available on your plan." / "Fax licences have no price yet." / "Fax is not available on your plan yet." / "No fax licence is spare." |
| Sending a fax from a plan with no fax rate card | Refused before a page is priced | "Faxes cannot be sent on your plan yet: it has no fax rates. Faxes you receive are not affected." (422). Lines that exist keep receiving |
| Billing → Plan, Summary, Licences & resources: the next bill | It is what the next renewal will charge: the plan at the company's own price, each add-on held, the total, before tax. Before, it was the list price of a seat times the seats | "Next bill, before tax :", "Total, before tax", "Included with your plan", "No charge", "Not available yet" for a part that cannot be worked out, and, while a cancellation is pending, "No further bill" and "A cancellation is pending, so nothing will be charged when this period ends." Where the server sends no next bill the old figure is shown |
| Billing → Plan → **Change Plan**, and Cancel Subscription | A role without Billing → Change Plan does not see **Change Plan**, and the server refuses its requests. A plan is not changed without a payment, and a request for the next billing date must name a plan that is for sale and a cycle it prices | The server's sentence for the missing permission; otherwise "A plan is changed by paying for it." / "Say whether this is an upgrade, a downgrade or a cancellation." / "That plan cannot be chosen." / "That plan has no price for the billing cycle chosen." / "That billing cycle cannot be chosen." |
| Billing → Plan ("Add-ons on each plan"), Billing → Plans & pricing, the public pricing page | What each plan sells as an add-on is read from the plan list: included, its own price, "Price not set", "Sold separately", or a dash. No add-on list and no price is kept in the portal | When the lists are not sent: "What can be added to each plan is not listed plan by plan here. The add-ons for your own plan, and what each one costs, are on the Add-ons page." (signed in) and "What can be added to a plan, and what it costs, is shown on the Add-ons page in Billing once you are signed in." (signed out). When the price list is not sent: "The price list could not be read just now, so no plans and no prices are shown. Nothing about your plan has changed. Reload the page to try again." |
| Billing → Licences & resources → Licences | Each held add-on shows what it costs; "Included" only where the plan includes it | "1 × $…" and its amount; for an included one "Included with your plan — not charged while you are on it" |
| Sign out | Everything the portal stored for the person goes, except what belongs to the browser | M11, M12. The cover-page tick, favourites, hidden notifications and filters have to be set again after signing in |
| Numbers → **Export**, and every other CSV the portal writes | A cell that begins with `=`, `+`, `-` or `@` is written as text, with an apostrophe in front, which some spreadsheets show. A cell that is only a plus sign and digits (a phone number), or only a signed figure, is written as it is | F30, Q13. A phone number has no apostrophe; in the fax history it had one until this portal was published |
| A session that ends (expired, signed out elsewhere, an idle rule) | The signed-in screens come off the page at once and the notice stands in their place; what was stored for the person is forgotten without waiting for Okay. A call on the portal's phone is kept until it is hung up; a meeting or a call from Chat is not | "Session Terminated", "Your session has been terminated or has expired. Please click Okay to log in again."; with a call up: "Your call is still connected", "You have been signed out, but the call has not been ended. You can sign in again when it is over.", **Mute**, **Hang up** (OUT-07, OUT-10) |
| Sign out, pressed during a call or in a meeting | It asks first | "You are on a call. Signing out will end it." with **End the call and sign out** and **Stay signed in** (OUT-10) |
| Other tabs of the same browser | A tab that holds a session reloads when another tab signs out or signs in as somebody else; a tab with no session is left alone; a tab with a call up keeps the call and loses its screens. An unsent chat message goes from every tab | OUT-06, OUT-08 |
| Signing in on a browser where a sign-up was abandoned at the payment step | A company the server says is paid is no longer held at the payment step by the flag the abandoned sign-up left; an unpaid sign-up is held as before | Nothing is shown: the person lands in the portal (`e2e/30`) |
| A note about a stalled number purchase | Read only for the person it names, in their company, and for a day at most; any other is deleted unread; a fax line is never handed to somebody because a note says so | M6, M7, M9, M10 |

**Only the server shows these** (no screen words them; a hand-made request, or an old bookmark, meets them).

| Path or rule | Answer |
|---|---|
| `GET /api/did/list`, `GET /api/did/owned-list`, `POST /api/didw/list`, `GET /api/didw/owned-list` | `410 This route has been retired.` |
| `POST /api/did/create-order`, `POST /api/didw/order` | `410 This route has been retired. Numbers are bought with POST /api/didw/create-order.` |
| `POST /api/did/complete-did-process` | `410 This route has been retired. A number is ordered when its payment is confirmed; nothing more needs to be sent.` |
| `GET /api/numbers/release/:uuid` | `410 This route has been retired. Call handling is taken off a number with POST /api/did/remove-forward-call-actions.` |
| `POST /api/fax/buy-did-numbers` (since round 2) | `409 Fax lines are added with a fax licence. Buy a licence, then add the line.` Nothing is authorised or charged |
| `POST /api/company-addon/buy`, `POST /api/company-addon/cancel`, `POST /api/plan/change/request`, `GET /api/plan/cancel/request/:uuid`, `POST /api/payment/charge` | `403` without Billing → Change Plan. The account owner passes. The operator can turn the check into a log line for a while: `ADDON_PERMISSION_MODE=report` (add-ons) or `PLAN_CHANGE_PERMISSION_MODE=report` (plan routes and the payment) |
| `DELETE /api/did/delete-did/:number`, `DELETE /api/didw/delete-did`, `POST /api/did/undo-release/:uuid` | `403` without Virtual Number → Release. The account owner passes. The operator's way out: `NUMBER_RELEASE_PERMISSION_MODE=report` |
| A number, or another row, that is another company's | Answered as one that is not there: for a release, `404 That number is not on this account.` |
| A request that names another company | `403 That company is not yours.` |
| `POST /api/logout` naming somebody else | `403 You can only sign out your own sessions.` Signing somebody out is People → Sign out everywhere |
| A plan-renewal session signing out somebody else | `403 A plan renewal session can only sign itself out.` |
| An upload, or a question about storage, naming another company | `403 You can only upload to your own company's storage.` / `403 You can only ask about your own company's storage.` |
| A number type that is not a type | `422 That number type is not known.` |
| `POST /api/did/assign-number` for a seat with no included number | `422 This seat has no included number left. Buy a number for it instead.` |
| `POST /api/fax/ledger` with a bad range or limit | `422 From must not be after To.` / `422 Limit must be a whole number from 1 to 200.` |
| `/api-docs` | Not served unless the operator sets `SWAGGER_PUBLIC=true` |
