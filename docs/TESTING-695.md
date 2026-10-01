# Test plan for 695.mycountrymobile.com (staging)

Run this after `staging` has been deployed to 695. `main` stays frozen until every
**blocking** scenario below passes and the owner signs the last section.

Record each result as **PASS / FAIL / BLOCKED / NOT RUN**, with who ran it, when, and one
piece of evidence (a screenshot, a log line, a URL). "It looked fine" is not evidence. A
scenario that cannot be run because something is missing is BLOCKED, never PASS.

## 0. Before you start

Each of these has to be true or the scenarios that depend on it are BLOCKED.

| # | Needed | Check | Needed by |
|---|---|---|---|
| P1 | The SMS session fix is applied | `grep -c MCM_SMS_INTERNAL_AUTH_V1 /var/www/prod/default-api/dist/services/SmsApiService.js` prints `1` | B |
| P2 | The SMS service has the fax module (`server/services-104/install-sms-api-fax.sh --apply`) | `curl -s -o /dev/null -w '%{http_code}' -X POST localhost:3004/api/v1/fax/list` prints `401`, not `404` | D, E, F |
| P3 | A Telnyx Fax application for 695, webhook `https://695api.mycountrymobile.com/api/fax/webhook/inbound`, with an outbound voice profile | Telnyx portal | C–F |
| P4 | Its Application ID and the Telnyx API key are saved in 695's super-admin settings | Super-admin → website settings | C–F |
| P5 | `TELNYX_PUBLIC_KEY` in default-api's `.env` is the real 44-character key | section G | G |
| P6 | The test company's plan has a fax rate card and the feature "send fax" | Super-admin → plans | D, F |
| P7 | The imported source is on `staging` | `sudo bash scripts/deploy-release.sh staging --build` is not refused for removed chunks | A |

**Test accounts**

| Name | What |
|---|---|
| Admin A | Company 1, admin, may buy and assign numbers |
| User B | Company 1, ordinary user, may **not** buy numbers |
| Admin C | Company 2 (a different company), admin |
| Trial T | A company on a trial or expired plan |
| Far end | A fax number outside 695 that can both send and receive (a second provider or a real machine) |

695 has one backend. A fax number bought here is really bought and a card is really
charged, in whatever mode 695's Stripe keys are in. Check the mode before section C. In
test mode use `4242 4242 4242 4242`; for the 3-D Secure scenario `4000 0027 6000 3184`.

---

## A. The deploy itself — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| A1 | The plan is honest | `sudo bash scripts/deploy-release.sh staging` | Names the tip of `staging`; ends "Plan finished"; `/home/695-web/dist/index.html` unchanged |
| A2 | Build without publishing | `… staging --build` | "Built and verified. Nothing was published"; the site still serves the old entry |
| A3 | Publish | `… staging --apply` | Ends `DONE - staging is on <id>` |
| A4 | The site names its commit | Open `https://695.mycountrymobile.com/version.json` | `commit` equals `git rev-parse origin/staging`; `environment` is `staging` |
| A5 | It is recorded | `tail -1 /var/log/695-web-deploys.log`; GitHub → Tags | A line with `action=deploy … result=ok`; a tag `deploy/staging/<time>` on that commit |
| A6 | The app loads | Hard-reload the site, sign in as Admin A, open Dashboard, Inbox, People, Numbers, Billing | Every page renders; no red errors in the browser console; no request to `/undefined/…` in the Network tab |
| A7 | Open tabs survive | Keep a tab open from before A3; after A3, navigate to a page you had not opened | The page loads (old chunks are still served) |
| A8 | Rollback drill | `… staging --rollback`, reload, then `… staging --apply` again | The previous entry is served within seconds; re-applying returns to the new one; both are in the log |
| A9 | `main` is frozen | `sudo bash scripts/deploy-release.sh production --apply --approved-by "X"` | Refused: `production is FROZEN`; nothing changes |
| A10 | Wrong-branch commit refused | `… staging --apply --ref <a commit only on develop>` | Refused: `is not on 'staging'` |
| A11 | Direct push refused | From a developer machine: `git push origin HEAD:staging` | Refused by the pre-push hook (and by GitHub once branch protection is on) |

## B. Sign-in stays signed in (SMS / Inbox session fix) — blocking

Before the fix, every one of B1–B4 signed the user out.

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| B1 | Inbox | Sign in as Admin A. Open **Inbox**. Wait 30 s. | The number list and conversations load. Still signed in. Network tab: `/api/v1/sms/did-list` → 200 |
| B2 | Dashboard | Open **Dashboard** | The SMS graph loads. `/api/v1/sms/graph` → 200. Still signed in |
| B3 | 10DLC | Open the SMS brand / campaign screens | `/api/v1/ten-dlc/brand-verified`, `/api/v1/brand/list` → 200. Still signed in |
| B4 | Soak | Leave Inbox open for 15 minutes, switching between Messages and Fax | No sign-out, no "session" pop-up |
| B5 | The log agrees | `grep -c 'Unauthorized internal request' /var/www/prod/sms-api/logs/requests-$(date -u +%F).log` | `0` for the period after the fix |
| B6 | The service still refuses strangers | `curl -s -X POST localhost:3004/api/v1/sms/did-list -H 'Content-Type: application/json' -d '{}'` | `401 Unauthorized internal request` — the secret is required, it is just being sent now |
| B7 | An internal fault no longer signs anyone out *(operator, optional)* | `pm2 stop sms-api`, open Inbox as Admin A, then `pm2 start sms-api` | An error message on the page; the user **stays signed in**; other pages still work |
| B8 | Real sign-out still works | Sign out; in a second browser sign in as the same user past the device limit, if one is set | The session ends where it should — the fix did not disable sign-out |
| B9 | Send and receive an SMS | Send an SMS from an SMS-enabled number to a mobile; reply to it | Sent shows in the thread; the reply arrives; no sign-out |

## C. Buying a fax number and giving it to a person — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| C1 | Entry point | Admin A → **People** → a person's ⋯ menu | "Add a fax line" is listed |
| C2 | Not offered without permission | Same menu as User B | No "Add a fax line" |
| C3 | Not in the wrong place | Admin A → Numbers → Add number | No "Fax Number" yes/no question; the wizard sells voice numbers only |
| C4 | The offer is stated | Open the dialog | United States · Local; real candidate numbers; a "Total due today" and a monthly price. No `$NaN`, no `$0.00` |
| C5 | Area code | Type a 3-digit area code with stock; then one without | Numbers in that area code; then a plain "no fax numbers free in area code …" message, not an error |
| C6 | Price shown = price charged | Note "Total due today"; complete the purchase; open the payment in Stripe | The Stripe amount equals the figure shown, to the cent |
| C7 | Honest progress | Immediately after paying | The screen says the number is being set up — it does **not** claim the number exists yet |
| C8 | Arrival | Wait (normally under 2 minutes) | A message "*number* is ready and assigned to *person*"; the number appears in Numbers with a **FAX** badge, assigned to that person |
| C9 | Assigned to the right person | Sign in as the person chosen in C1 → Inbox → Fax | The new number is in the "Fax number" list. Admin A, who bought it, does **not** have it in theirs |
| C10 | Caller ID untouched | Check the person's outbound caller ID before and after | Unchanged |
| C11 | Survives a refresh | Repeat a purchase and refresh the page during set-up | Numbers shows the purchase as "Setting up", and it completes |
| C12 | 3-D Secure | Buy with a card that demands authentication | The challenge appears; after it, the flow continues as C7–C8 |
| C13 | Declined card | Buy with a declined card | A clear decline message; no number; no charge; nothing left "Setting up" |
| C14 | Failed provisioning *(operator)* | Make the order fail (e.g. a number that was just taken) | No number appears; the card authorisation is released, **not captured**; after 10 minutes the panel says it is taking longer than usual and that the card was not charged; an email says so too |
| C15 | Trial company | As Trial T, look for "Add a fax line" | Not offered, or refused with a plan message — no carrier number is reserved |
| C16 | No duplicate | Two admins buy the same number at the same moment | One succeeds; the other is told the number is in use; one charge only |
| C17 | Server-side rules *(operator)* | With User B's token, `POST /api/fax/buy-did-numbers` directly; and with Admin A's token ask for `did_type: "T"` | Both refused by the server. **Known gap today: the server checks sign-in only** — record the actual result |

## D. Sending a fax — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| D1 | Fax tab is gated | A user whose plan/role lacks "send fax" opens Inbox | No Fax tab |
| D2 | Default number | Set a default fax number in Settings → Phone; open Inbox → Fax → New fax | "From" opens on that number |
| D3 | Only PDF | Attach a `.docx`; then a PDF over 10 MB | "Only PDF files are allowed"; "PDF file size must be 10MB or less". Send stays disabled |
| D4 | Page count | Attach a 1-page and a 7-page PDF | The card shows "1 page" / "7 pages" before sending |
| D5 | Unreadable page count | Attach a PDF whose pages cannot be counted (encrypted) | "page count unavailable", and the note that it will be sent as a single page |
| D6 | Send | Send the 7-page PDF to the Far end | "Fax sent successfully"; a thread appears with the file, "7 pages", a status and a cost |
| D7 | It arrives | Look at the Far end | All 7 pages received, legible |
| D8 | Status settles | Refresh the thread over the next minutes | Status moves from pending/queued to delivered (green) |
| D9 | Cost is right | Compare the cost on the fax with the plan's fax rate | cost = rate per page × 7. The company's balance/credits fell by exactly that |
| D10 | Open the document | Click the open-PDF control on the sent fax | The PDF that was sent opens |
| D11 | Failure is refunded | Send to a number that is not a fax machine | Status becomes failed (red) with a reason; the charge from D9's mechanism is returned **once** |
| D12 | Not your own number | Send to another fax number of the same company | "You can not send fax to your own company DID number." Nothing charged |
| D13 | Same number | From = To | Refused. Nothing charged |
| D14 | Somebody else's number *(operator)* | With Admin A's token, `POST /api/fax/send` with `from` set to Company 2's fax number | `403 That fax number is not on this account.` Nothing charged |
| D15 | A voice number *(operator)* | Same, with `from` set to one of Company 1's voice numbers | `422 That number is not set up for fax.` Nothing charged |
| D16 | No rate card | As a company whose plan has no fax rate card, send | A clear message that fax is not available on the plan. Nothing charged |
| D17 | No funds | As a company with no balance or credits, send | Refused before anything is sent. Nothing charged |
| D18 | Double click | Click Send twice quickly | One fax, one charge |
| D19 | Still signed in | Throughout D | No sign-out at any point |

## E. Receiving a fax — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| E1 | Receive | From the Far end, send a 3-page fax to the 695 fax number | Within a few minutes a thread from that number appears in Inbox → Fax for the assigned person: inbound, "3 pages", openable PDF |
| E2 | Right person only | Look as a different user of Company 1, and as Admin C | Neither sees the fax. **Known gap in the reference build: any user of the same company can read a thread by its id** — record the actual result |
| E3 | Unassigned number | Unassign the number, receive a fax, reassign | Decide and record what should happen; today it is delivered to whoever created the number |
| E4 | Notified | Have the recipient signed in on another page when E1 arrives | Record whether anything tells them. **Known gap: no notification and no unread count for fax** |
| E5 | Telnyx is answered | Telnyx portal → Debugging → webhooks for E1 | Each event answered `200`. No retries |
| E6 | Replays are harmless | Re-deliver a webhook from the Telnyx portal | No duplicate fax in the thread; no second refund |

## F. Money — blocking

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| F1 | First charge | From C6 | Prorated monthly price for the days left in the billing period (never less than $0.51 if not zero) plus the setup fee |
| F2 | Not billed for nothing | From C13 and C14 | No captured payment, no invoice line |
| F3 | Usage | After D6 and D11 | Usage shows one delivered fax charged and one failed fax returned |
| F4 | Renewal *(when the cycle turns)* | At the next renewal | The fax number renews at its monthly price |
| F5 | Unknown is not free | Find any fax price the page cannot work out | It shows `--`, never `$0.00` |

## G. Webhook security — blocking before `main`

| ID | Scenario | Steps | Expected |
|---|---|---|---|
| G1 | Genuine events verify | After E1: `grep 'telnyx-webhook' ~/.pm2/logs/default-api-out.log \| tail` | `verified mode=observe` for the real events |
| G2 | Forgeries are seen | `curl -s -X POST https://695api.mycountrymobile.com/api/fax/webhook/inbound -H 'Content-Type: application/json' -d '{}'` | Log shows `unverified (missing_signature)`. In observe mode it is still let through |
| G3 | Enforce | Only after G1 shows `verified` for real traffic: set `TELNYX_WEBHOOK_MODE=enforce`, restart, repeat G2 | `401 Invalid webhook signature.` |
| G4 | Enforce does not block Telnyx | Repeat E1 and D6 with enforce on | Both still work end to end |
| G5 | The old doors | `POST https://695api.mycountrymobile.com/api/v1/sms/webhook/fax` with any body | **Known gap: accepted with no signature and stored.** Must be closed or signed before `main` |

## H. Nothing else broke — blocking

| ID | Scenario | Expected |
|---|---|---|
| H1 | Place and receive a voice call in the browser | Two-way audio; call appears in history |
| H2 | Buy a voice number (Numbers → Add number) | Works as before; no fax question |
| H3 | Assign and unassign a voice number | Works; as Admin C, unassigning a Company 1 number is refused |
| H4 | Sign-up at `/get-started` up to the payment screen | Offers local numbers only; no fax |
| H5 | Billing page | Plan, add-ons and invoices render; fax is described correctly, not as "Not built yet" |
| H6 | Phone and tablet width | Inbox → Fax list, thread and composer usable at 390 px and 768 px |
| H7 | Two hours of normal use | No unexpected sign-out; no new error type in `~/.pm2/logs/default-api-error.log` |
| H8 | Nothing lost its styling. The first deploy from `staging` ships a main stylesheet about 67 KB smaller (805 classes that came from other projects in the old build directory). Walk Dashboard, Inbox (Messages and Fax), People, Numbers, Billing, Campaigns, the admin hub, a video meeting with 1, 4 and 10 participants, and the sign-in and `/get-started` pages, at desktop and phone width | Every page looks as it did before the deploy: spacing, colours, grids and icons intact. Compare against the rollback build if in doubt (`--rollback`, look, `--apply`) |
| H9 | Pricing page, AI agents tab | The AI agent band is laid out and styled: words on the left, illustration on the right, stacking on a phone. Before this deploy it rendered unstyled |

## I. Sign-off — what lifts the freeze on `main`

- [ ] Every scenario in A–H is PASS, or is a recorded known gap the owner has accepted in writing.
- [ ] No FAIL is open. No blocking scenario is NOT RUN.
- [ ] The results were checked by somebody other than the person who built the change.
- [ ] The `staging` deploy that was tested is in `/var/log/695-web-deploys.log` with `result=ok`,
      and its commit is the one being promoted.
- [ ] The production site, its env file and its API origin are named in `ops/deploy/production.conf`,
      and `DEPLOY_FROZEN` is emptied, in a pull request the owner approves.

| Run by | Date (UTC) | Staging commit | Result | Owner's decision |
|---|---|---|---|---|
| | | | | |
