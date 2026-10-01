# Manual test plan for 695.mycountrymobile.com (staging)

Run this after `staging` has been deployed to 695. `main` stays frozen until every
**blocking** scenario passes and the owner signs section K.

Record each result as **PASS / FAIL / BLOCKED / NOT RUN**, with who ran it, when, and one
piece of evidence (a screenshot, a log line, a URL). "It looked fine" is not evidence. A
scenario that cannot be run because something is missing is BLOCKED, never PASS.

Run the sections in order: each one sets up what the next needs.

## 0. Before you start

| # | Needed | How to check | State on 1 Oct 2026 |
|---|---|---|---|
| P1 | SMS session fix applied | `grep -c MCM_SMS_INTERNAL_AUTH_V1 /var/www/prod/default-api/dist/services/SmsApiService.js` prints `1` | done |
| P2 | SMS service reaches MySQL | `pm2 logs sms-api --lines 20 --nostream \| grep 'SQL-DB connected'` | done |
| P3 | SMS service has the fax module | `curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3004/api/v1/fax/list` prints `401` (not `404`) | done |
| P4 | Server-side fax rules applied | `grep -c MCM_FAX_PURCHASE_RULES_V2 /var/www/prod/default-api/dist/routers/faxRoute.js` prints `1` | done |
| P5 | Telnyx application `FAX-MCM-695`, webhook `https://695api.mycountrymobile.com/api/fax/webhook/inbound`, outbound voice profile set | Telnyx portal | done |
| P6 | Its Application ID is stored on 695 | `bash server/services-104/set-telnyx-fax-connection.sh 3061048511446386562` says "nothing to do" | done |
| P7 | `TELNYX_PUBLIC_KEY` is the real 44-character key | section G | set, not yet seen to verify |
| P8 | The test company's plan has a fax rate card | Super-admin → plans. 23 of 24 plans share one | check for your test company |
| P9 | This branch is deployed to 695 | `https://695.mycountrymobile.com/version.json` names the `staging` commit that contains it | **pending** |

**Test accounts**

| Name | What |
|---|---|
| Admin A | Company 1, admin, may buy and assign numbers |
| User B | Company 1, ordinary user, role **without** "buy numbers" and **without** "send fax" |
| User D | Company 1, a second ordinary user |
| Admin C | Company 2 (a different company), admin |
| Trial T | A company on a trial or expired plan |
| Far end | A fax number outside 695 that can both send and receive |

695 has one backend. A fax number bought here is really bought and a card is really
charged, in whatever mode 695's Stripe keys are in. **Check the Stripe mode before section
C.** In test mode use `4242 4242 4242 4242`; for 3-D Secure `4000 0027 6000 3184`; for a
decline `4000 0000 0000 0002`.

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

## C. Buying a fax line for a person — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| C1 | Entry point | Admin A → **People** → User B's ⋯ menu | "Add a fax line" is listed |
| C2 | Not offered without permission | Same menu as User B | No "Add a fax line" |
| C3 | Not in the wrong place | Admin A → Numbers → Add number | No fax question; voice numbers only |
| C4 | The offer is stated | Open the dialog | United States · Local; real numbers; "Due today" and a monthly price. No `$NaN`, no `$0.00` |
| C5 | Area code | Type a code with stock, then one without | Numbers in that code; then a plain "no fax numbers free in area code …" |
| C6 | Price shown = price charged | Note "Due today"; buy; open the payment in Stripe | Same amount, to the cent: prorated $10.00 + $0.79 setup |
| C7 | Honest progress | Right after paying | The screen says the number is being set up; it does not claim it exists |
| C8 | Arrival | Wait (normally under 2 minutes) | "*number* is ready and assigned to *User B*"; Numbers shows it with a **FAX** badge, assigned to User B |
| C9 | **The server assigns it** | Repeat C1–C7 for User D and **close the browser tab immediately after paying**. Reopen Numbers 3 minutes later | The number is there, assigned to **User D** — not to Admin A who paid |
| C10 | Caller ID untouched | Compare User B's outbound caller ID before and after | Unchanged |
| C11 | Survives a refresh | During set-up, refresh the page | Numbers shows "Setting up"; it completes |
| C12 | 3-D Secure | Buy with the 3-D Secure card | Challenge appears; then as C7–C8 |
| C13 | Declined card | Buy with the decline card | Clear message; no number; nothing left "Setting up" |
| C14 | Failed provisioning *(operator)* | Make the order fail | No number; the authorisation is released, **not captured**; after 10 minutes the panel says it is taking longer and the card was not charged; an email says so |
| C15 | Trial company | As Trial T, try the same | Refused: "Buying numbers isn't available on a trial…" |
| C16 | No duplicate | Two admins buy the same number at once | One succeeds; the other is told it is in use; one charge |
| C17 | Server refuses a hand-made request *(operator)* | With User B's token: `POST /api/fax/buy-did-numbers`. With Admin A's token: the same with `did_type: "T"`, and with `country_iso: "CA"`, and with `assign_to_user_uuid` of a user in Company 2 | `403` for User B. `422 Fax numbers are sold as United States local numbers only.` twice. `422 That person is not on this account.` No payment created in Stripe for any of them |

## D. Using the line: the Fax tab and sending — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| D1 | **The line is the licence** | Sign in as User B (role has no "send fax") | **Inbox** is in the navigation and has a **Fax** tab; the new number is in "Fax number" |
| D2 | No line, no tab | Sign in as somebody with no fax line and no "send fax" | No Fax tab |
| D3 | Not the buyer's | As Admin A, look at Inbox → Fax | User B's number is **not** in Admin A's list |
| D4 | Default number | Give a user two lines; set a default in Settings → Phone; New fax | "From" opens on the default |
| D5 | Only PDF | Attach a `.docx`; then a PDF over 10 MB | "Only PDF files are allowed"; "PDF file size must be 10MB or less" |
| D6 | Page count | Attach a 1-page and a 7-page PDF | "1 page" / "7 pages" before sending |
| D7 | Unreadable page count | Attach an encrypted PDF | "page count unavailable" and the single-page note |
| D8 | Send | As User B, send the 7-page PDF to the Far end | "Fax sent successfully"; a thread appears with the file, "7 pages", a status and a cost |
| D9 | It arrives | Look at the Far end | All 7 pages, legible |
| D10 | Status settles | Refresh the thread over the next minutes | queued → sending → **Delivered** (green) |
| D11 | Cost is right | Compare with the plan's rate ($0.007/page US) | cost = $0.049; the company's balance fell by exactly that |
| D12 | Open the document | Click the open control on the sent fax | The PDF that was sent |
| D13 | Failure is refunded | Send to a number that is not a fax machine | **Failed** (red) with a reason; the charge is returned **once** |
| D14 | Not your own company | Send to another fax line of Company 1 | Refused; nothing charged |
| D15 | Somebody else's line *(operator)* | With User D's token, `POST /api/fax/send` with `from` = User B's line | `403 That fax number is not assigned to you.` Nothing charged |
| D16 | Another company's line *(operator)* | With Admin A's token, `from` = a Company 2 line | `403 That fax number is not on this account.` |
| D17 | Another company's document *(operator)* | With User B's token and own line, `mediaUrl` pointing at Company 2's fax folder | `422 The fax document does not belong to this account.` The charge is returned |
| D18 | No rate card | As a company whose plan has no fax rate card | A clear message; nothing charged |
| D19 | No funds | As a company with no balance or credits | Refused before anything is sent |

## E. Receiving a fax — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| E1 | Receive | From the Far end, send 3 pages to User B's line | Within minutes a thread appears for User B: inbound, "3 pages", **Received** (green), openable PDF |
| E2 | The PDF is ours | Open it an hour later | Still opens (stored on 695, not the carrier's short-lived link) |
| E3 | Right person only | Look as User D and as Admin C | Neither sees it. User D asking for the thread by its address gets "not assigned to you" |
| E4 | Same thread | Send to and receive from the same number | One conversation holds both |
| E5 | Reassigned line | Move the line from User B to User D | User D now sees its history; User B does not |
| E6 | Telnyx is answered | Telnyx portal → Debugging → webhooks | Each event answered `200`; no retries |
| E7 | Notified | Have User B on another page when E1 arrives | Record what happens. **Known gap: no notification, no unread count** |

## F. Money — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| F1 | First charge | From C6 | Prorated month (never under $0.51 if not zero) plus setup |
| F2 | Not billed for nothing | From C13, C14 | No captured payment |
| F3 | Usage | After D8 and D13 | One delivered fax charged; one failed fax returned |
| F4 | Pages billed vs pages sent | For D8, compare "7 pages" with Telnyx's page count for that fax | Equal. **Known gap: the billed count comes from the browser; a difference is recorded but not corrected** |
| F5 | Renewal *(when the cycle turns)* | At the number's renewal date | Renewed at $10.00; `renewal_date` moves a month |
| F6 | Unknown is not free | Find a fax price the page cannot work out | `--`, never `$0.00` |
| F7 | Included pages | Check any plan | **Known gap: no plan includes pages; every page bills. No usage meter** |
| F8 | Giving a line up | Try to release a fax number | **Known gap: no Release action; a lapsed fax number is not released at Telnyx** |

## G. Webhook security — blocking before `main`

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| G1 | Genuine events verify | After E1: `grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log \| tail` | `verified mode=observe` |
| G2 | Forgeries are seen | `curl -s -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'` | Log: `unverified (missing_signature)`; still let through in observe mode |
| G3 | Enforce | Only after G1: set `TELNYX_WEBHOOK_MODE=enforce`, restart, repeat G2 | `401 Invalid webhook signature.` |
| G4 | Enforce does not block Telnyx | Repeat E1 and D8 | Both still work |
| G5 | The old addresses | With enforce on: `POST …/api/v1/webhook/fax` with any body | `401` |

## H. Doing things twice — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| H1 | Replayed event | Re-deliver a webhook from the Telnyx portal | No duplicate fax; no second refund |
| H2 | Late event | Re-deliver an old "sending" event for a delivered fax | It stays Delivered |
| H3 | Double click on Send | Click Send Fax twice quickly | One fax, one charge |
| H4 | Send, twice, by hand *(operator)* | Post the same `/api/fax/send` body twice | **Known gap: two faxes and two charges; the server has no idempotency key for a send** |
| H5 | Refresh during payment | Refresh after the card is authorised | One number, one charge |
| H6 | Stripe re-delivers | Re-send the payment webhook from Stripe | One number; nothing provisioned twice |
| H7 | Two tabs | Open the purchase in two tabs for the same number | One succeeds |

## I. Screens on a phone and a tablet — blocking

Check at phone width (about 390 px), tablet (768 px) and a laptop. The automated check
(`e2e/08-fax-layout.spec.ts`) covers the geometry; these are the things a person sees.

| ID | Scenario | Expected |
|---|---|---|
| I1 | Inbox → Fax list with many conversations | The list scrolls; the page behind it does not; nothing runs off the side |
| I2 | A long thread | Scrolls inside itself; the header (back arrow, name, **the other party's number**, refresh) stays in place |
| I3 | Thread header on a phone | Name and number are readable. No "From" chip on a phone; it appears on a laptop |
| I4 | A long file name | Shortened with "…", never wider than the bubble |
| I5 | New fax on a phone | Send and Cancel are visible without scrolling; the flag shows **once** |
| I6 | "Add a fax line" on a small phone | Fits the screen, or scrolls inside itself; "Continue to payment" can be reached |
| I7 | People on a phone | The table scrolls sideways inside its own box; the page does not |
| I8 | Rotate the phone | Nothing is cut off in landscape |

## J. Nothing else broke — blocking

| ID | Scenario | Expected |
|---|---|---|
| J1 | Voice call in the browser, both directions | Two-way audio; in history |
| J2 | Buy a voice number | Works as before |
| J3 | Assign and unassign a voice number; as Admin C try to unassign a Company 1 number | Works; the cross-company attempt is refused |
| J4 | Sign-up at `/get-started` to the payment screen | Local numbers only; no fax |
| J5 | Billing page | Renders; fax is not described as "Not built yet" |
| J6 | Styling after the smaller stylesheet | Dashboard, Inbox, People, Numbers, Billing, Campaigns, a video meeting with 1, 4 and 10 people, sign-in: all look as before |
| J7 | Pricing page, AI agents tab | The AI agent band is laid out and styled |
| J8 | Sign out | You reach the sign-in page. **Known issue on `develop`: signing out does not call `/api/logout`, so the session is not ended on the server** |
| J9 | Two hours of normal use | No unexpected sign-out; no new error type in `~/.pm2/logs/default-api-error.log` |

## K. Sign-off — what lifts the freeze on `main`

- [ ] Every scenario in A–J is PASS, or is a recorded known gap the owner has accepted in writing.
- [ ] No FAIL is open. No blocking scenario is NOT RUN.
- [ ] The results were checked by somebody other than the person who built the change.
- [ ] The `staging` deploy that was tested is in `/var/log/695-web-deploys.log` with `result=ok`,
      and its commit is the one being promoted.
- [ ] The production site, its env file and its API origin are named in `ops/deploy/production.conf`,
      and `DEPLOY_FROZEN` is emptied, in a pull request the owner approves.

| Run by | Date (UTC) | Staging commit | Result | Owner's decision |
|---|---|---|---|---|
| | | | | |
