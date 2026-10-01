# Manual test plan for 695.mycountrymobile.com (staging)

Written 1 Oct 2026 for the second release of the day: branch `feature/fax-round-2` (commit
`cc114aa9`). It replaces this morning's plan, which described fax as a number bought with a
card. Fax is now sold as a licence for each fax line: what that means is in
`docs/FAX-LICENCE-MODEL.md` and `docs/FAX-V2-CONTRACT.md`, and the order it goes live in is
`docs/FAX-ROLLOUT-RUNBOOK.md`.

Run this after `staging` has been deployed to 695. `main` stays frozen until every
**blocking** scenario passes and the owner signs section P.

**This site takes real money.** 695 uses a LIVE Stripe account, so every card payment in this
plan is a real charge on a real card. The steps that take one are marked **REAL PAYMENT**;
there are three (D8, E14 and N2). Use a card that does **not** ask for 3-D Secure: a payment
that needs it will not complete on this site yet (see section O, Known not to work yet).

Record each result as **PASS / FAIL / BLOCKED / NOT RUN**, with who ran it, when, and one
piece of evidence (a screenshot, a log line, a URL). "It looked fine" is not evidence. A
scenario that cannot be run because something is missing is BLOCKED, never PASS. A row marked
*(optional)* may be left NOT RUN without holding up the sign-off; say why.

In sections C to M every row is one action. Do what the row says, compare the screen with
"You should see", and write the result in the Tick column. Text in "double quotes" is what
the screen says, word for word; a **bold** word is a button, a tab or a menu entry. Inside a
quotation, L1, L2, L3, Admin A, User B and Far end stand for the real number or name, and
"…" for anything else that varies.

Run the sections in order: each one sets up what the next needs. One person can run C to M
in about two hours with the two portal users, the back-office login, a card and an outside
fax number.

## 0. Before you start

| # | Needed | How to check | State on 1 Oct 2026, 17:50 UTC |
|---|---|---|---|
| P1 | SMS session fix applied | `grep -c MCM_SMS_INTERNAL_AUTH_V1 /var/www/prod/default-api/dist/services/SmsApiService.js` prints `1` | done |
| P2 | SMS service reaches MySQL | `pm2 logs sms-api --lines 20 --nostream \| grep 'SQL-DB connected'` | done |
| P3 | SMS service has the second-round fax module (runbook step 1) | `curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3004/api/v1/fax/usage` prints `401` (not `404`) | **pending** (prints `404`) |
| P4 | Server-side fax rules applied | `grep -c MCM_FAX_PURCHASE_RULES_V2 /var/www/prod/default-api/dist/routers/faxRoute.js` prints `1` | done |
| P5 | Settlement and release applied (runbook step 2) | `grep -c MCM_FAX_RELEASE_V2 /var/www/prod/default-api/dist/controllers/CronController.js` prints `1` | **pending** |
| P6 | Fax licences applied (runbook step 3) | `grep -c MCM_FAX_LICENCE_V1 /var/www/prod/default-api/dist/routers/faxRoute.js` prints `1` | **pending** |
| P7 | The existing fax line has a licence (runbook step 4) | Row D2 reads "1 held · 1 in use · 0 spare" | **pending** |
| P8 | The licence's figures are set and it is on sale (runbook step 5) | `bash server/services-104/set-fax-licence-config.sh` shows the `fax` row; row C1 shows a price | **pending** |
| P9 | Telnyx application `FAX-MCM-695`, webhook `https://695api.mycountrymobile.com/api/fax/webhook/inbound`, outbound voice profile set | Telnyx portal | done |
| P10 | Its Application ID is stored on 695 | `bash server/services-104/set-telnyx-fax-connection.sh 3061048511446386562` says "nothing to do" | done |
| P11 | `TELNYX_PUBLIC_KEY` is the real 44-character key | section J | set, not yet seen to verify; the check is in observe mode |
| P12 | The test company's plan has a fax rate card | Back office → **Plans**, and **Rate Cards** for the per-page rate ($0.007 today) | check for your test company |
| P13 | This branch is deployed to 695 (runbook step 6) | `https://695.mycountrymobile.com/version.json` names a `staging` commit that contains `cc114aa9` | **pending** (the site is on `9ada01a4`) |

**What you need**

| Name | What |
|---|---|
| Admin A | An admin of the company "Sushil Company" who may buy and assign numbers. Use sushil yadav's own login if you can: the fax line that already exists is his |
| User B | An ordinary user of the same company whose role has **no** "buy numbers", **no** "assign number" and **no** "send fax". No fax line yet |
| Back office | A login for https://admin-695.mycountrymobile.com that can edit **Add-ons** |
| Card | A real card that does not ask for 3-D Secure. It is charged three times |
| Far end | A fax number outside the company that can both send and receive: a real fax machine, or another provider's online fax number. Faxing between two numbers of the same company is refused by design |
| Not a fax | A phone number that is not a fax machine (a mobile will do), to make a fax fail |
| Documents | A PDF of 1 page, one of 3 pages, one of 7 pages or more, a `.docx`, and a PDF over 10 MB |
| Operator | For the rows marked *(operator)*: somebody with a shell on 695 and the Telnyx and Stripe dashboards |
| Optional | A company on a trial (E22), a second admin (K5), an admin of a different company (N3) |

**Names used below**

| Name | What |
|---|---|
| L1 | +16146359495, the fax line that already exists. It belongs to sushil yadav, and after P7 its licence costs 0.00 |
| L2 | The line you add for User B in E7, using a spare licence |
| L3 | The line you add in E14, buying a licence on the way |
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

Do not use **Delete** on the row at any point.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| C1 | Back office | Open **Add-ons** and find the row whose Key is `fax` | Price reads the price you set with the one-off fee beside it (example: "$10.00 + $0.79 set-up"); Per "number"; Purchasable "Yes"; Included on "Every plan, as an add-on"; Status "Active" | |
| C2 | Back office | Open the row's menu → **Edit**. Write down Price, Set-up fee (one-off), Maximum quantity (0 = no limit), Purchasable here, Grants (optional JSON), and anything listed under "Included on these plans" | A panel headed "Edit add-on". Grants holds two figures: `fax_included_pages` and `fax_max_pages_per_fax` | |
| C3 | Admin A | Portal: **Admin settings → Billing → Add-ons**. Find the fax card, under "Per number" | The price you set, then "per number a month" (example: "$10.00"); "One-off fee" with your fee ("$0.79"); "Pages included": "1,000 a line, each month"; "Most pages in one fax": "100"; "Most licences an account may hold": "10". No "$0.00", no "$NaN", no "Price not set" | |
| C4 | Back office | Change **Price** to another figure (example: 11) and press **Update** | The row shows the new price | |
| C5 | Admin A | Reload the Add-ons page | The fax card shows the new price ("$11.00") | |
| C6 | Admin A | **Admin settings → People** → any person's row menu → **Add a fax line** | A dialog headed "Add a fax line". "Fax licence, a month" shows the new price. Press **Cancel** | |
| C7 | Back office | Put **Price** back to the figure from C2 and press **Update** | The row shows the old price | |
| C8 | Back office | Set **Purchasable here** to "No - shown, not sold here", type a sentence of your own in **Reason shown to the admin** (example: "Fax is paused for a test."), press **Update** | Purchasable reads "No - " and your sentence | |
| C9 | Admin A | Reload the Add-ons page | The fax card is still there with its price and its "Pages included" line. Where the buttons were it says your sentence. No **Buy licences**. The "Fax lines" row says your sentence and has no **Add a fax line** | |
| C10 | Admin A | **People** → a row menu → **Add a fax line** | The dialog shows your sentence in a yellow box. No "Choose a number", no price, and only **Close** | |
| C11 | Admin A | **Inbox → Fax** (as the owner of L1) | L1 is still in "Fax number" and its conversations still open: not on sale stops new lines, not the lines that exist | |
| C12 | Back office | Set **Purchasable here** back to "Yes - can be bought" and press **Update** | Purchasable reads "Yes" | |
| C13 | Back office | **Edit** → under "Included on these plans" choose the test company's plan in "Add a plan..." → set it to "Not available on this plan" → **Update** | Included on reads "1 plan blocked" | |
| C14 | Admin A | Reload the Add-ons page | Where the buttons were the card says "Not available on your plan." The "Fax lines" row says "Fax licences are not available on your plan." No **Buy licences**, no **Add a fax line** | |
| C15 | Admin A | **People** → a row menu → **Add a fax line** | "Fax licences are not available on your plan." Nothing to choose; only **Close** | |
| C16 | Back office | **Edit** → change that plan's line to "Add-on (extra, at this price)" and type a price of its own in "Base price" (example: 7) → **Update** | Saved | |
| C17 | Admin A | Reload the Add-ons page | The fax card shows the plan's own price ("$7.00"), not the one from C2 | |
| C18 | Admin A | **People** → a row menu → **Add a fax line** | "Fax licence, a month" shows the plan's own price ("$7.00"). Press **Cancel** | |
| C19 | Back office | **Edit** → change that plan's line to "Included (free on this plan)" → **Update** | Included on reads "1 plan free" | |
| C20 | Admin A | Reload the Add-ons page | In place of a price the fax card says "Included with your plan". "How it is charged" says "Included with your plan." There is no "One-off fee" line. Beside the buttons: "Included with your plan, so adding it costs nothing." | |
| C21 | Admin A | Press **Buy licences** | A dialog saying "Included with your plan. Nothing is charged today, and nothing is added to your bill." A button **Add it to your plan** and no card form. Close it with the cross; do not add | |
| C22 | Admin A | **People** → a row menu → **Add a fax line** | "Fax licence, a month" reads "No charge on your plan"; "One-off fee" reads "None". Press **Cancel** | |
| C23 | Back office | **Edit** → press **Remove** on that plan's line → **Update** | Included on reads "Every plan, as an add-on" again | |
| C24 | Back office | Row menu → **Deactivate** | Status reads "Inactive" | |
| C25 | Admin A | Reload the Add-ons page | There is no fax card at all | |
| C26 | Admin A | **People** → a row menu → **Add a fax line** | "Fax licences are not on sale." (or the sentence from C8, if the back office kept it). Only **Close** | |
| C27 | Back office | Row menu → **Activate** | Status reads "Active" | |
| C28 | Admin A | Reload the Add-ons page | The fax card is back and every figure is what it was in C3 | |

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
| D8 | Admin A | **REAL PAYMENT.** With "How many?" at 1, choose or enter the card and press **Pay $…** (the button carries "Total today") | A green message "Payment completed successfully". The dialog closes. No 3-D Secure window | |
| D9 | Admin A | Read the fax card | "2 held · 1 in use · 1 spare". "On your plan: 2". The "Fax lines" row now says "1 fax licence spare. This uses it — nothing extra to buy." | |
| D10 | Operator | Open the payment in the Stripe dashboard | One payment, equal to "Total today" in D8 to the cent | |
| D11 | Admin A | **Billing → Licences & resources**, tab **Licences** | Under the plan seats, a line for each fax licence purchase with its quantity and the price it was bought at (the one for L1 at $0), and a line "Add-ons, a month" | |
| D12 | Admin A | Same page, tab **Fax** | A card "Fax lines" with "Period" and this month's name; "Fax licences": "2 held · 1 in use · 1 spare"; "Pages included": "1,000 a line, each month"; one line for L1 with its owner's name and "… of 1,000 included pages used"; at the foot "Received faxes cost nothing and are not counted." | |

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
| E10 | Admin A | **People**: look at User B's caller ID | What it was before E7. A fax line is never made somebody's caller ID | |
| E11 | Admin A | **Admin settings → Numbers → All numbers** → **Add fax line** | The same dialog, saying the line "belongs to one person, and their faxes arrive in their Inbox." A box: "All your fax licences are in use. Adding this line buys another.", with "Fax licence, a month" (your price), "One-off fee" (your fee) and "Due today, before tax" with the days left in the period (example: $6.00 + $0.79 = $6.79). A list "Who is the line for?" | |
| E12 | Admin A | Choose Admin A in "Who is the line for?", click a number (write it down: L3), press **Continue to payment** | "One fax licence, for L3 — Admin A's fax line. The number is added as soon as the licence is on the account; adding it costs nothing more." A price table like D6, for one licence | |
| E13 | Admin A | Press **Back** | The number list again. Nothing has been bought | |
| E14 | Admin A | **REAL PAYMENT.** Press **Continue to payment** again, choose or enter the card, press **Pay $…** | Briefly "Waiting for the fax licence to show on the account. This usually takes a few seconds.", then a green message: "L3 is now Admin A's fax line." The dialog closes. If instead a yellow box says the licence "has not appeared on the account yet", record FAIL, do **not** pay again, and press **Check again** after a minute | |
| E15 | Operator | Look at the Stripe dashboard | One new payment, equal to "Total today" in E14 | |
| E16 | Admin A | **Numbers → All numbers** | L2 and L3 are in the table with a "FAX" badge. No strip above the table saying "Setting up" or "Not confirmed" | |
| E17 | Admin A | **Billing → Add-ons**, the fax card | "3 held · 3 in use · 0 spare" | |
| E18 | Back office | **Add-ons** → `fax` → **Edit** → set **Maximum quantity (0 = no limit)** to 3 → **Update** | Saved | |
| E19 | Admin A | Reload the Add-ons page | "Most licences an account may hold": "3". Beside "On your plan: 3": "This account already holds as many fax licences as it may." No **Buy licences**. "Fax lines": "Every fax licence is in use, and this account already holds the most it may: 3. Release a fax line to free a licence." No **Add a fax line** | |
| E20 | Admin A | **People** → a row menu → **Add a fax line** | The same sentence in a yellow box. Nothing to choose, nothing to pay; only **Close** | |
| E21 | Back office | Put **Maximum quantity** back to the figure from C2 → **Update** | Saved; the portal offers **Buy licences** again after a reload | |
| E22 | Trial admin | *(optional — needs a company on a trial)* **People** → **Add a fax line**, choose a number, press the button | A red message: "Buying numbers isn’t available on a trial. Upgrade your plan to add numbers." Nothing is held, bought or added. On the Add-ons page **Buy licences** opens a dialog whose price box says "Add-ons can be bought once the trial has been upgraded to a paid plan." and has no **Pay** button | |
| E23 | User B | Look for a way to add a fax line: **People** row menus, **Numbers**, the fax card on **Add-ons** | None of them offers **Add a fax line** / **Add fax line**. If User B's role cannot open these pages at all, that is a pass too | |
| E24 | Admin A | **Numbers → All numbers** → **Add number** | The ordinary number order. It asks nothing about fax | |

Not on sale was covered by C10, C15 and C26: tick them there. A number that is not a United
States local number cannot be chosen on screen (E3); the server refusing one sent by hand is
appendix 2, row 3.

## F. The fax line in Numbers — blocking

Signed in as Admin A, on **Admin settings → Numbers → All numbers**.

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
| F11 | Admin A | L3 → **Release Number** | A dialog "Release fax number": "Release L3? Admin A loses this fax line at once and can no longer send or receive faxes on it. The number is kept for 30 days, during which you can bring it back from the Released tab; it comes back unassigned. After that it is given back to the carrier and cannot be recovered. Its fax licence becomes spare, and is still billed until you remove it on the Add-ons page." | |
| F12 | Admin A | Press **Cancel** | The dialog closes and L3 is still in the table | |
| F13 | Admin A | L3 → **Release Number** → **Release fax number** | "Number released. It is kept for 30 days in case you need it back, then given back to the carrier." L3 leaves the table | |
| F14 | Admin A | **Billing → Add-ons**, the fax card | "3 held · 2 in use · 1 spare" | |
| F15 | Admin A | Reload **Inbox → Fax** | L3 is no longer in "Fax number" | |
| F16 | Admin A | **Numbers → Released** | A panel "Leaving the account soon": "Released numbers are kept for 30 days before they go back to the carrier." L3 is listed with a "Goes back on" date about 30 days away and a **Bring back** button | |
| F17 | Admin A | Press **Bring back** on L3 | A green message that the number is back on the account. L3 leaves the panel | |
| F18 | Admin A | **Numbers → All numbers** | L3 is back with its "FAX" badge, assigned to "Nobody", "Not assigned to anyone, so its faxes reach no Inbox" | |
| F19 | Admin A | **Billing → Add-ons**, the fax card | "3 held · 3 in use · 0 spare" again | |
| F20 | Admin A | **People** → any row menu → **Assign a number** | Voice numbers are offered. L1, L2 and L3 are not, although L3 is unassigned | |
| F21 | Admin A | **People** → any row menu → **Assign caller ID** (or **Change caller ID**) | No fax line is offered as a caller ID | |
| F22 | Admin A | **Inbox → SMS / MMS**, open "Your number" | No fax line is listed as a number to text from | |
| F23 | Admin A | Open a call queue and its list of numbers to add | No fax line is offered as a queue number | |
| F24 | Admin A | **Numbers** → L3 → **Release Number** → **Release fax number** | Released, as F13. The fax card reads "3 held · 2 in use · 1 spare" | |
| F25 | Admin A | **Billing → Add-ons**. With licences from more than one purchase the fax card has one **Stop** for each, named by what it is ("Stop 1 at $10 a number a month"). Press the one for a licence you bought in this plan, then **Stop at the end of the period** | A green message that it ends with the current plan period. Under the card: "Stopping: 1 ends" and a date. The card still reads "3 held · 2 in use · 1 spare" until that date. **Billing → Licences & resources → Licences** shows which licence it was: that line now says "ends" and the date | |
| F26 | Admin A | Press a **Stop** that is still there, and confirm | A red message "Release a fax line first." Two licences carry on and two lines use them | |

From here on the company has L1 and L2 in use, and L3 waiting out its 30 days.

## G. Using the line: the Fax tab and sending — blocking

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| G1 | User B | Sign in (or reload) and open **Inbox** | **Inbox** is in the navigation and has a **Fax** tab, although User B's role has no "send fax". "Fax number" holds L2 and nothing else | |
| G2 | Admin A | **Inbox → Fax**, open "Fax number" | L2 is **not** in Admin A's list. A fax line is used only by the person it belongs to | |
| G3 | User B | **New** → **Send New Fax** | A panel "New fax". "From:" is L2. "To:" is empty. "Upload a PDF". Above the buttons: "1,000 of 1,000 included pages left this month on this line." and "A fax is one PDF. Attach it above, then send." | |
| G4 | User B | Attach the `.docx` | "Only PDF files are allowed" | |
| G5 | User B | Attach the PDF over 10 MB | "PDF file size must be 10MB or less" | |
| G6 | User B | Attach the 3-page PDF | The file's name, its size, "PDF" and "3 pages". "This fax is inside the allowance — nothing extra to pay." | |
| G7 | User B | Type L1's number in "To:" and press **Send Fax** | Refused: "You can not send fax to your own company DID number." The panel stays open. Nothing appears in the list of conversations | |
| G8 | User B | Change "To:" to the Far end's number and press **Send Fax** | "Fax sent. 3 pages came from the allowance — nothing was charged. 997 pages left on this line this month." The panel closes. A conversation with the Far end appears, tagged "Sent" | |
| G9 | User B | Open the conversation | The file's name, "3 pages", and a status that is not final yet (in amber) | |
| G10 | User B | Press the refresh button in the header every minute or so | The status becomes "Delivered" (green). Beside it: "Not charged" | |
| G11 | Far end | Look at what arrived | All 3 pages, legible | |
| G12 | User B | Press the open control on the fax (**Open PDF**) | The PDF that was sent, in a new tab | |
| G13 | User B | Above the faxes press **Sent**, **Received**, **Failed**, then **All** | **Sent**: the fax. **Received**: "Nothing to show" and "No received faxes in this conversation." **Failed**: "No failed faxes in this conversation." **All**: the fax again | |
| G14 | User B | **New** → **Send New Fax**: attach the 1-page PDF, "To:" the Not a fax number, **Send Fax** | "Fax sent. 1 page came from the allowance — nothing was charged. 996 pages left on this line this month." | |
| G15 | User B | Open that conversation and refresh until the status is final (it can take several minutes) | "Failed" (red), a line "Reason: …", "Not charged", and under it **Send again**. Only a failed fax that you sent has **Send again** | |
| G16 | User B | **New** → **Send New Fax** and read the line above the buttons, then close the panel | "997 of 1,000 included pages left this month on this line." The failed fax gave its page back | |
| G17 | User B | Press **Send again** on the failed fax | A dialog "Send again": "Send this fax to … again? It has 1 page. This fax is inside the allowance — nothing extra to pay." with **Cancel** and **Send fax** | |
| G18 | User B | Press **Cancel** | Nothing is sent; the conversation is unchanged | |
| G19 | User B | *(optional)* Attach a PDF that is password-protected | "page count unavailable", and a sentence that it "will be sent as a single page - check your bill if it is longer." | |

A fax sent from somebody else's line, or another company's, by a hand-made request is
appendix 2, rows 5 to 7.

## H. Money: the included pages, the pages beyond them, refunds — blocking

A fax inside the line's included pages costs nothing. Pages beyond them are charged a page
at a time, from the company's balance, at the plan's fax rate ($0.007 a page today). To see
that happen without sending a thousand pages, this section lowers the included pages for a
few minutes and puts them back in H21. While they are lowered they are lowered for every
company on this site.

Wait until every fax from section G reads "Delivered" or "Failed" before starting. The
figures below assume section G was followed exactly, so that L2 has used 3 pages.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| H1 | Admin A | **Billing → Licences & resources → Fax**, the line for L2 | "3 of 1,000 included pages used", a short bar, "1 fax · 3 pages sent". No warning | |
| H2 | Back office | **Add-ons** → `fax` → **Edit** → set **Grants (optional JSON)** to `{"fax_included_pages": 5, "fax_max_pages_per_fax": 3}` → **Update**. (If H1 showed a number other than 3, use that number plus 2 in place of 5.) If the field will not save, ask the operator for `set-fax-licence-config.sh --included-pages 5 --max-pages-per-fax 3 --apply` | Saved | |
| H3 | Admin A | Reload **Billing → Licences & resources → Fax** | "Pages included": "5 a line, each month". "Most pages in one fax": "3". L2: "3 of 5 included pages used". No warning yet | |
| H4 | Admin A | Write down the company's balance (**Billing → Credit & payment**) | — | |
| H5 | User B | Reload the portal, then **Inbox → Fax → New → Send New Fax** | "2 of 5 included pages left this month on this line." | |
| H6 | User B | Attach the 1-page PDF, "To:" the Far end, **Send Fax** | Before sending: "This fax is inside the allowance — nothing extra to pay." After: "Fax sent. 1 page came from the allowance — nothing was charged. 1 page left on this line this month." | |
| H7 | Admin A | Reload the **Fax** tab on Billing, and look at the balance | The balance has not moved. L2: "4 of 5 included pages used" and a warning in a yellow box: "1 page left this month before pages are charged." The warning starts at four fifths, before anything costs money | |
| H8 | User B | **New → Send New Fax**, attach the 3-page PDF, "To:" the Far end | "1 of 5 included pages left this month on this line." and "2 of its 3 pages are beyond the allowance, charged per page." | |
| H9 | User B | Press **Send Fax** | "Fax sent. 1 page came from the allowance and 2 pages were charged per page. No included pages are left on this line this month." | |
| H10 | Admin A | Look at the balance | It fell by exactly 2 × the rate ($0.014) | |
| H11 | Admin A | Reload the **Fax** tab on Billing | L2: "5 of 5 included pages used"; "All included pages are used. Further pages this month are charged per page."; "2 pages beyond the allowance · $0.014"; "3 faxes · 7 pages sent" | |
| H12 | User B | Open the conversation with the Far end once the fax is "Delivered" | That fax reads "3 pages" and "$0.014" | |
| H13 | User B | **New → Send New Fax**, attach the 3-page PDF, then remove it without sending | "No included pages left this month on this line (5 a month) — pages are charged per page." and "All 3 pages of this fax are beyond the allowance, charged per page." | |
| H14 | User B | Attach the 1-page PDF, "To:" the Far end, and press **Send Fax** twice as fast as you can | One message: "Fax sent. 1 page was charged per page. No included pages are left on this line this month." One new fax in the conversation, not two | |
| H15 | Admin A | Look at the balance | It fell by one page's rate ($0.007), not two | |
| H16 | User B | **New → Send New Fax**, attach the 1-page PDF, "To:" the Not a fax number, **Send Fax** | "Fax sent. 1 page was charged per page. …" and the balance falls by one page's rate | |
| H17 | Admin A | When that fax reads "Failed", look at the balance and at the fax | The fax reads "Not charged". The balance has gone back up by one page's rate, once. On Billing, L2 reads "3 pages beyond the allowance · $0.021": the failed page is not counted | |
| H18 | User B | **New → Send New Fax**, attach the PDF of 7 pages or more | In red: "This PDF has 7 pages. One fax can carry at most 3 pages, so this one cannot be sent. Split it and send it in parts." (with your page count). **Send Fax** cannot be pressed | |
| H19 | Operator | *(optional — cannot be forced by hand)* For each delivered fax, compare its pages on screen with the page count in the Telnyx portal | Equal: the cost stays as charged. If the carrier sent **fewer** pages, the fax reads like "3 pages sent of 5", its cost is the lower one, and the difference came back to the balance. If it sent **more**, it reads like "7 pages sent, 5 expected" and the difference was charged | |
| H20 | Admin | *(optional — needs a company with no balance and no credits)* Send a fax whose pages are beyond the included pages | Refused before anything is sent, with a message that says why. Nothing is charged. A fax wholly inside the included pages still goes: it needs no balance | |
| H21 | Back office | **Add-ons** → `fax` → **Edit** → put **Grants (optional JSON)** back to what you wrote down in C2 → **Update** | Saved | |
| H22 | Admin A | Reload **Billing → Licences & resources → Fax** | "Pages included" and "Most pages in one fax" are back to the C2 figures. L2: "5 of 1,000 included pages used", no warning, and still "3 pages beyond the allowance · $0.021" | |

## I. Receiving a fax — blocking

There is no push for fax in this release. The list of conversations is asked for again every
30 seconds while the Fax tab is showing, and whenever you come back to the window.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| I1 | User B | Open **Inbox → Fax** and leave it on the list of conversations | — | |
| I2 | Far end | Send a 2-page fax to L2 | — | |
| I3 | User B | Wait, without reloading (or click away to another window and back) | Once it has arrived, within about 30 seconds: one notice "New fax from Far end"; "1 new" on that conversation's row; "1" on the **Fax** tab | |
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
| I18 | Operator | Telnyx portal → Debugging → webhooks | Each event was answered `200`; no retries | |

## J. Webhook security — blocking before `main`

The check on the carrier's signature is in observe mode until one real event has been seen
to verify. Until it is switched to enforce, a forged carrier event could refund or charge a
fax. All rows are for the operator.

| ID | Scenario | Steps | Expected | Tick |
|---|---|---|---|---|
| J1 | Genuine events verify | After I3: `grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log \| tail` | `verified mode=observe` | |
| J2 | Forgeries are seen | `curl -s -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'` | Log: `unverified (missing_signature)`; still let through in observe mode | |
| J3 | Enforce | Only after J1: set `TELNYX_WEBHOOK_MODE=enforce` in `/var/www/prod/default-api/.env`, restart default-api, repeat J2 | `401 Invalid webhook signature.` | |
| J4 | Enforce does not block Telnyx | Repeat I2–I4 and G8–G10 | Both still work | |
| J5 | The old addresses | With enforce on: `POST …/api/v1/webhook/fax` with any body | `401` | |

## K. Doing things twice — blocking

Pressing **Send Fax** twice is H14, and pressing **Add fax line** twice is E7.

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| K1 | Operator | Re-deliver a "delivered" or "failed" event for one fax from the Telnyx portal | No second fax, no second refund or charge, and the balance does not move | |
| K2 | Operator | Re-deliver an old "sending" event for a fax that is already "Delivered" | It stays "Delivered" | |
| K3 | User B | On the failed fax from G15 press **Send again**, then press **Send fax** twice quickly | One new fax in the conversation, not two (it fails again, as that number is not a fax machine, and is given back) | |
| K4 | User B | *(optional)* Start a fax to the Far end, switch the network off the moment you press **Send Fax**, wait for the message, switch it back on, press **Send Fax** again | First: "No answer from the server, so this fax may not have been sent. Press Send again - it will not be sent twice." Then either "Already sent - not sent again." (the first press had got through) or an ordinary "Fax sent. …". Either way one fax and one charge | |
| K5 | Two admins | *(optional — needs a second admin)* Both open **Add a fax line**, choose the same number and press the button at the same moment | One gets the line. The other is told the number could not be held or was not added, and that "Nothing was charged." | |

## L. Screens on a phone and a tablet — blocking

Check at phone width (about 390 px), tablet (768 px) and a laptop. The automated checks
(`e2e/08-fax-layout.spec.ts` and the "on a phone" parts of `e2e/10` to `e2e/15`) cover the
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

## M. Signing out, and the stalled-purchase notice — blocking

| ID | As | Do this | You should see | Tick |
|---|---|---|---|---|
| M1 | Admin A | Sign in as Admin A in a second browser as well, and leave it open | — | |
| M2 | Admin A | In the first browser, click your avatar and press **Sign out** | The button reads "Signing out…" for a moment, then the sign-in page, "Log in to your account" | |
| M3 | Admin A | In the first browser, open the portal's address again | The sign-in page: you are not signed in | |
| M4 | Admin A | In the second browser, open another page | Still signed in: signing out ends the one session, not every device | |
| M5 | Operator | Appendix 2, row 9 | The server was told, and the old session is refused | |
| M6 | Admin A | *(optional — needs the browser console)* Plant a 25-minute-old note as in appendix 3, then open **Numbers → All numbers** | A yellow strip above the table with the number, a badge "Fax · Not confirmed" and: "We could not confirm this order. It was placed 25 minutes ago and the number is still not in your inventory. Your card may have been charged. Do not buy this number again - contact support and quote +12025550100, and they will find the order." It does **not** say the card was not charged, and it does not say "cancelled" | |
| M7 | Admin A | *(optional)* Plant a 1-minute-old note as in appendix 3, then reload | A blue strip with a badge "Fax · Setting up" and: "Payment authorized. This number is being set up - it should appear in the list below on its own, usually within a minute." After ten minutes it turns into the strip from M6 | |
| M8 | Admin A | *(optional)* Press the cross on the strip | The strip goes and does not come back on a reload | |

Nothing in this release makes such a note: a fax line is added, or it is not (E16). The
strip is kept for the notes the old purchase left in people's browsers.

## N. Nothing else broke — blocking

| ID | Scenario | Expected |
|---|---|---|
| N1 | Voice call in the browser, both directions | Two-way audio; in history |
| N2 | Buy a voice number (**REAL PAYMENT**) | Works as before |
| N3 | Assign and unassign a voice number; as an admin of a different company try to unassign a Company 1 number | Works; the cross-company attempt is refused |
| N4 | Sign-up at `/get-started` to the payment screen | Local numbers only; no fax |
| N5 | Billing page | Renders; fax is not described as "Not built yet" |
| N6 | Styling after the smaller stylesheet | Dashboard, Inbox, People, Numbers, Billing, Campaigns, a video meeting with 1, 4 and 10 people, sign-in: all look as before |
| N7 | Pricing page, AI agents tab | The AI agent band is laid out and styled |
| N8 | Sign out | You reach the sign-in page, and the session is ended on the server (section M) |
| N9 | Two hours of normal use | No unexpected sign-out; no new error type in `~/.pm2/logs/default-api-error.log` |

## O. Known not to work yet, and not built

These are not tests to fail. Each is a gap the owner accepts in writing, or does not, in
section P.

| # | What | What happens today |
|---|---|---|
| 1 | **Stripe's events go to another deployment, not to 695** | A licence bought with a card that succeeds at once is recorded in the same moment, which is why D8 and E14 work. A card that needs 3-D Secure can be charged without the licence ever appearing here; **every renewal** depends on the same events and will not complete here either. Do not test with a 3-D Secure card. 695 needs its own Stripe keys or account |
| 2 | Cover page | Not built. A fax is the PDF and nothing else |
| 3 | Shared lines | Not built. A fax line belongs to one person; only that person sees its faxes and sends from it |
| 4 | An admin's view of all faxes | Not built. An admin sees on Billing how many pages each line has used, and no fax that is not on a line of their own |
| 5 | Inbound fax by email | Not built. A received fax is in the Inbox only |
| 6 | Push for a new fax | Not built. A new fax is noticed within 30 seconds on the Fax tab, or on coming back to the window; nothing is shown on other pages |
| 7 | Lines above licences at the end of a period | Not reconciled. If a company ends a period with more lines than licences, however that came about, nothing takes a line away and nothing bills for it |
| 8 | Stopping part of a purchase | **Stop** ends a whole purchase. Licences bought together (a quantity of 3) stop together; to keep some of them, buy them one at a time |
| 9 | The backend is patched compiled code | default-api and the SMS service were changed by patch scripts, not rebuilt from source. A rebuild from older source loses the changes; re-run runbook steps 1 to 3 after one |
| 10 | The signature check on carrier events | In observe mode until section J has been run |

## P. Sign-off — what lifts the freeze on `main`

- [ ] Every scenario in A–N is PASS, or is a recorded known gap the owner has accepted in writing.
- [ ] No FAIL is open. No blocking scenario is NOT RUN, apart from rows marked optional.
- [ ] Every gap in section O is accepted by the owner in writing, or has a date.
- [ ] Every setting changed in C, E and H is back to what was written down in C2.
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
| C | Back office `POST /api/admin/addon/upsert`; portal `GET /api/company-addon/catalogue`, `POST /api/fax/licence` | `e2e/12`, `e2e/14` |
| D | `GET /api/company-addon/catalogue`, `POST /api/company-addon/quote`, `buy`, `cancel`, `POST /api/fax/licence`, `POST /api/fax/usage` | `e2e/12`, `e2e/15` |
| E | `POST /api/fax/licence`, `available-did-numbers`, `reserve-did-number`, `assign-line`; `POST /api/company-addon/quote`, `buy` | `e2e/09`, `e2e/14` |
| F | `PATCH /api/did/:uuid`, `POST /api/fax/reassign-line`, `DELETE /api/did/delete-did/:number`, the 30-day list and its undo | `e2e/13`, `e2e/16` |
| G | `POST /api/fax/did/number/assigned`, `send`, `list`, `to-number-list` | `e2e/09`, `e2e/10` |
| H | `POST /api/fax/send` (the claim on the included pages, then the charge), `POST /api/fax/usage`, the settlement on the carrier's last event | `e2e/10`, `e2e/15` |
| I | `POST /api/fax/webhook/inbound`, `to-number-list` (unread counts), `list` with and without `peek` | `e2e/10` |
| J | The signature check on `/api/fax/webhook/inbound` | — |
| K | `idempotency_key` on `POST /api/fax/send`; settling a fax once | `e2e/10` |
| L | — | `e2e/08`, and the "on a phone" parts of `e2e/10`, `12`, `13`, `14`, `15` |
| M | `POST /api/logout`; the browser's own note of an old purchase | `e2e/06`, `e2e/11`, `e2e/10-pending-purchase-notice` |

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

## Appendix 3. Planting a stalled-purchase note (for M6 and M7)

The strip on Numbers is drawn from a note in the browser, and nothing makes one any more. To
see the wording, open the browser console on the portal, signed in as Admin A, and paste one
line. Use a number that is **not** on the account.

For M6, a purchase that never finished (25 minutes old):

    localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: '+12025550100', startedAt: Date.now() - 25 * 60000, isFax: true }]))

For M7, a purchase still inside its ten minutes (1 minute old):

    localStorage.setItem('mcm.pendingNumberPurchases.v1', JSON.stringify([{ didNumber: '+12025550100', startedAt: Date.now() - 60000, isFax: true }]))

To clear it without the cross:

    localStorage.removeItem('mcm.pendingNumberPurchases.v1')
