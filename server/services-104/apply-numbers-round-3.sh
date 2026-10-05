#!/usr/bin/env bash
# The default-api half of the third round of numbers and fax work. The
# specification is docs/FAX-ROUND-3.md; the letters below are its sections, and
# those after F4 were added to it while this was being built.
#
# What was wrong, and what this changes in default-api (compiled dist/, patched
# in place):
#
#   A1  WHOSE NUMBER IT IS. Five number routes found the number, or its row, by
#       the number or the id alone: anybody signed in to any company could give
#       another company's free number to one of their own people, take its call
#       handling off or rewrite it, clear its people's caller IDs, or take it
#       off its account, by naming it. Each now looks inside the caller's own
#       company, and answers a number that is another company's exactly as one
#       that is not there. What happens to a company's own number is unchanged.
#         controllers/DID/DidController.js   assign-did, remove-assign-did,
#                                            remove-forward-call-actions,
#                                            call-forwarding, release-forwarding
#       release-forwarding's helper (CommonHelper.releaseDidForwarding) found
#       the number a second time, by the number alone. It is handed the row now
#       - its id and its company - by each of its three callers: the route, the
#       hourly job for a company whose plan lapsed long ago, and a lost
#       payment dispute (which could have taken a number that had been released
#       and sold on from the company that has it now).
#         helpers/CommonHelper.js, controllers/CronController.js,
#         controllers/Stripe/PaymentController.js
#
#   A2  RELEASING A CALL NUMBER ENDS IN ONE STATE. The portal's Release
#       terminated the number at the carrier at once and then marked the row
#       by its bare digits - numbers are stored with a "+", so the row stayed
#       live - while its dialog promised 30 days and an Undo. And the nightly
#       job's release posted to an address the carrier does not have, so it
#       could only fail. Now, for every number, on either release route: out of
#       service at once (the row found on the caller's account, by its id),
#       kept 30 days, restorable from Numbers > Released; Undo asks the
#       number's carrier first and does not bring back one the carrier no
#       longer has, nor one that has been given out again or returned to
#       stock, nor a fax line for which no fax licence is spare any more; and
#       the nightly job gives a call number back the carrier's own way, by its
#       number, once - when that has been switched on (below) - and never a
#       number that is in use again.
#       "In use again" is: on an account again; released a second time since;
#       back in the platform's own stock (did_inventory: free, held, ordering);
#       or sold from that stock to ANOTHER company. A number its own company
#       bought off that stock is NOT in use again - its stock row says `sold`,
#       to that company, for good, and it is treated like any other number.
#       When the carrier has given such a number up (terminated by the job, or
#       found terminated or gone), its stock row is marked `released` in the
#       transaction that archives the row: never left `sold`, never put back
#       as `free`.
#       What the person is told: a fax line "…then given back to the carrier"
#       (it is); a call number "…After that it cannot be brought back." - true
#       whichever way the nightly job is set.
#         controllers/DID/DidwwController.js     DELETE /api/did/delete-did
#         controllers/DID/DidwwControllerOwn.js  DELETE /api/didw/delete-did
#         controllers/DID/DidController.js       POST /api/did/undo-release
#         controllers/CronController.js          cleanupDeletedDIDNumbersCron;
#                                                and a number whose company has
#                                                no database name is no longer
#                                                skipped before anything asks
#                                                which carrier holds it
#         helpers/voiceCarrier.js                new: the carrier's list, and
#                                                the termination
#
#   A3  A CALL NUMBER IS CHARGED WHAT THE SERVER WORKS OUT. The purchase charged
#       the amount the browser sent, and that prorated first charge was kept as
#       the number's monthly cost, which renewals then charged. The handler's
#       own sum is charged now; a browser amount more than a cent away is
#       refused (422, with the right amount) and nothing is authorised; and the
#       row keeps the package's monthly price.
#         controllers/DID/DidwwControllerOwn.js  POST /api/didw/create-order
#         helpers/CommonHelper.js                addDidNumber
#
#   A4  A LINE NEEDS A LICENCE THAT IS STAYING, and  A6  A PLAN WITH NO FAX
#       RATES IS NOT SOLD A LICENCE. Both are in the fax licence helpers
#       (helpers/faxLicence.js, helpers/faxLicenceStore.js - MCM_FAX_LICENCE_V2),
#       which this script brings up to date from ../fax-licence/.
#
#   A8  WHO MAY SPEND THE COMPANY'S MONEY, AND RELEASE ITS NUMBERS. Buying or
#       stopping an add-on asked only for a session; the release routes asked
#       for a permission key no role tree has, and only logged. They ask for
#       `billing.action.change_plan` and `virtual_numbers.action.release`, the
#       keys the role trees carry, under PERMISSION_ENFORCE.
#         routers/companyAddonRoute.js, routers/didRoute.js, routers/didWRoute.js
#
#   B1  A FAX HAS ARRIVED. The person the line belongs to is told in the
#       browser and by e-mail, once per fax, without holding up the answer to
#       the carrier. No document is attached and none is linked.
#   C   A COMPANY'S FAX HISTORY. POST /api/fax/ledger.
#   F5  A CARRIER EVENT IS KEPT ONLY ONCE IT IS KNOWN TO BE OURS, unless the
#       signature is enforced.
#         controllers/FaxController.js, routers/faxRoute.js
#
#   H1  THE CARRIER IS TOLD THE EVENT WAS TAKEN, AND NOTHING ELSE. The fax
#       webhooks answered with the whole event back and whose line it was (the
#       person's id, their company's id, their name), and with a different
#       status for a number that is ours than for one that is not. Every path
#       answers `{ success: true }` now; an event that could not be settled is
#       answered a bare 503 so that the carrier sends it again. The two older
#       addresses (/api/v1/webhook/fax, /fax-failover) follow the same rules.
#         controllers/FaxController.js, routers/faxRoute.js, routers/smsV1Route.js
#
#   F1  A person's numbers say which are fax lines.
#         controllers/DID/DidController.js, controllers/UserController.js
#   F2  A plan-renewal session may sign out - itself.
#         middlewares/AuthMiddleware.js
#   F3  logs/api.log and logs/errors-, combined-<date>.log go through the
#       request log's redaction.          app.js, helpers/responseHelper.js and
#                                         the thirteen services/*ApiService.js
#   F7  THE CARRIER'S KEY LEAVES THE REQUEST BODY. default-api sent the Telnyx
#       key to the SMS service in the body of every fax send, and that service's
#       request log writes every body. It goes in a header (x-fax-carrier),
#       which that log does not write.    services/SmsApiService.js
#
#   helpers/numbersRound3.js, helpers/numbersRound3Store.js   new: the decisions,
#                                         and the reads and calls they need
#
# PLANS AND ADD-ONS, WIRED THROUGH (the wiring audit that joined this round; the
# decisions are in plan-wiring/planWiring.js and planWiringStore.js):
#
#   W1  A PLAN IS CHANGED BY PAYING FOR IT. POST /api/plan/change/request with
#       `type: "IMMEDIATE"` wrote the company's plan there and then - no
#       payment, no check of who asked or of what plan. Nothing sends it; it
#       answers 422 "A plan is changed by paying for it." and writes nothing.
#       A request for the next billing date is still taken, and is held to what
#       the renewal can act on: an upgrade or downgrade to a plan the company
#       could see in the plan list, for a cycle that plan prices and the
#       renewal can run - or a cancellation. That route, and the one that
#       withdraws a request, now ask for `billing.action.change_plan`.
#         controllers/PlanController.js, routers/planRoute.js
#   W2  THE NEXT BILL A COMPANY IS SHOWN IS WHAT THE RENEWAL WILL CHARGE. It was
#       the plan's price today times the seats. The renewal job's own rule for
#       which price a plan renews at is moved into helpers/planWiring, the job
#       calls it, and so does POST /api/user/current-plan-detail - which also
#       gains `next_bill` (the plan's part, each add-on the renewal would
#       charge for, and the total, before tax).
#         controllers/UserController.js, controllers/CronController.js
#   W3  WHAT A COMPANY HOLDS SURVIVES A CHANGE OF PLAN. Every write that
#       replaces a company's feature tree with a plan's own - a renewal, an
#       upgrade, a trial's upgrade, the back office's plan move - is followed
#       by putting back the switches of the add-ons the company holds (the key
#       stored on each held row). And at a renewal that also changes the plan,
#       "included" is asked of the plan being renewed ONTO.
#         controllers/Stripe/PaymentController.js, helpers/AddonRenewal.js,
#         controllers/Admin/CompanyOpsController.js, controllers/CronController.js
#   W4  THE PLAN LIST SAYS HOW EACH PLAN SELLS EACH ADD-ON. Every row of
#       GET /api/plan/list (what the signed-out pricing page and Billing both
#       read) gains `addons`, made from the tenant catalogue's own card.
#         controllers/PlanController.js
#   W5  FAX IS A LICENCE, NOT A PLAN SWITCH. The plan-entitlement guard no
#       longer ties /api/fax to `messages.access.FAX`.
#         helpers/PlanEntitlementGuard.js
#   W6  A PAID ADD-ON IS RECORDED FROM ITS OWN ROW, not from the copy of the
#       catalogue that is up to a minute old - by the request that paid
#       (helpers/faxLicenceStore.js) and by the payment webhook
#       (controllers/Stripe/PaymentController.js).
#
# CLOSING DATA EXPOSURE (the security pass that joined this round, and the
# independent review of the same day; the decisions are in
# numbers-round-3/exposure.js and exposureStore.js):
#
#   S2  THE INTERNAL CODE IS NOT TAKEN FROM AN ADDRESS. The internal routes
#       accepted PRIVATE_CALL_SECRET as `?securityCode=`; an address is what
#       access logs and proxies keep. Every caller sends the x-secure-code
#       header; the address form is no longer read. (The SMS service's own
#       barrier is changed the same way by install-sms-api-fax.sh.)
#         middlewares/SecurityAlertBarrier.js
#   S3  SIGNING OUT ENDS THE CALLER'S OWN SESSIONS. POST /api/logout took the
#       person from the body, in all three of its kinds (single, all,
#       except_himself): anybody signed in could end every session of anybody,
#       in any company. A body that names somebody else is refused (403).
#       An administrator signing somebody out is POST /api/person/sign-out.
#         controllers/AuthController.js
#   S4  ROUTES WITH NO SIGN-IN. The carrier's order callback acts only on an
#       order this platform placed, never rewrites a row that holds a number,
#       and keeps a copy only of a callback about an order of ours (a body with
#       no order id matched every row that has none). Four routes that answered
#       the carrier account's whole number list, and a test route that placed
#       an order, are RETIRED (410). Reserving a number at the carrier, and
#       holding, letting go of and claiming one on the shelf, need a session or
#       the sign-up's token; a claim is for the caller's own company. A tax
#       quote that names a company must prove whose it is (it answered any
#       company's billing address and plan price). The contact form is
#       rate-limited.
#         controllers/DID/DidwwControllerOwn.js, routers/didRoute.js,
#         routers/didWRoute.js, routers/planRoute.js, middlewares/AuthMiddleware.js
#   S5  A NUMBER IS NOT ORDERED WITHOUT ITS PAYMENT. POST /api/did/assign-number
#       ordered at the carrier and took no payment, and never looked whether
#       the seat had an included number left: it does now, under a lock, and
#       counts the number as used. A seat with none left is told "This seat
#       has no included number left. Buy a number for it instead." (the
#       answer's own message, which is what the portal shows). The way out is
#       INCLUDED_NUMBER_MODE=report (below). POST /api/did/complete-did-process
#       and the legacy POST /api/did/create-order - nothing calls them - are
#       RETIRED.
#         controllers/DID/DidController.js, routers/didRoute.js
#   S6  AN UPLOAD GOES INTO THE CALLER'S OWN COMPANY'S STORAGE, and how much a
#       company stores is asked about the caller's own.
#         controllers/Media/MediaController.js
#   S7  NOTHING FROM A REQUEST IS PASTED INTO A STATEMENT. The number type in
#       the price lookup is refused unless it has the shape of a type, and is
#       then handed to the statement as a value; the back office's plan
#       features go into the role trees as a value too.
#         controllers/DID/DidwwControllerOwn.js, controllers/Admin/PlansController.js
#   S8  A FAX DOCUMENT'S ADDRESS IS NOT WRITTEN TO A LOG WHOLE. The file part
#       of /api/media/direct/<company>/fax/<file>, and the carrier's addresses
#       of a fax (mediaUrl, storedMediaUrl, originalMediaUrl, previewUrl,
#       media_url, original_media_url, preview_url), are masked in the request
#       log, the access log and the error logs.
#         helpers/requestLogRedaction.js (and install-log-rotation.sh
#         --scrub-old for what is already written)
#       What the first hour of these logs then showed was still written - the
#       address in the forms the platform uses inside itself, a sign-in's
#       `credential`, whole answers of internal calls in the service log, a
#       person's address on the [MASTER_OTP] lines in pm2's log - is closed
#       by apply-log-redaction.sh, which goes on top of this round and brings
#       its two helpers (requestLogRedaction.js, numbersRound3.js) up to date.
#       THOSE TWO HELPERS ARE THIS ROUND'S FILES, installed by content: an
#       --apply of THIS script from a checkout that has that work installs
#       them too, and with them a change in what the logs keep - the service
#       log no longer keeps the body of an internal answer, and an entry longer
#       than 256 kB is written as its length. This script SAYS SO whenever it
#       is about to install them, in its report-only run and again when it is
#       done, with who loses what and the switch that gives whole answers back
#       (SERVICE_LOG_BODIES=full).
#   SR1 A ROW IS FOUND BY ITS ID AND THE CALLER'S COMPANY - NEVER BY ITS ID
#       ALONE. GET /api/numbers/release/:uuid emptied the call handling of any
#       company's number for anybody signed in: nothing calls it, and it is
#       RETIRED (its handler is kept to the caller's company as well). The same
#       shape, wherever else it was found:
#         - a number given to, or taken back from, an AI agent: the body's call
#           handling was written onto ANY company's number
#           (controllers/Ai/AIController.js)
#         - the numbers list, the billing list, the people list and the
#           signed-in devices list: a filter pair naming the company column
#           replaced the caller's company with "anything"
#           (controllers/DID/DidController.js, BillingController.js,
#           UserController.js)
#         - a saved card: found by its id alone in a wallet top-up, the end of
#           a trial, a renewal and a seat purchase
#           (controllers/Stripe/PaymentController.js, UserController.js)
#         - paying to change the plan, and ending a trial, took the COMPANY
#           from the body: they are for the caller's own, and changing the
#           plan by paying asks for the permission that asking for a plan
#           change does (routers/paymentRoute.js)
#         - the number an identity is put on (controllers/Identity/
#           IdentityController.js)
#   SR5 THE INTERACTIVE API DOCUMENTS ARE SERVED ONLY WHEN ASKED FOR BY NAME:
#       /api-docs was served whenever ENVIRONMENT was anything but
#       "production". It is served only when SWAGGER_PUBLIC=true.       app.js
#   Z1  A NUMBER A COMPANY HAS IS NEVER PUT BACK ON SALE. An order for several
#       numbers takes each one that is on the platform's own stock; when the
#       rest must go to the carrier, what was taken is put back. "Taken" meant
#       "its stock row says sold" - which is what the row of a number the
#       company bought long ago says too - so an order naming a stock number
#       the company already had, beside a carrier number, put the customer's
#       live number back on sale. Only a row THIS order took is put back, only
#       for the company whose order it was, and never when a number row holds
#       the number (on an account, or released and waiting out its 30 days).
#         helpers/didInventory.js, controllers/DID/DidwwControllerOwn.js
#       And two orders of one company could both believe they held a stock
#       number - the second is told "it is already yours", as a payment tried
#       again must be - so that the first, failing, put it back on sale and
#       the second then wrote its number row. BEFORE ANY NUMBER ROW IS WRITTEN,
#       by any purchase path, the number's stock row (if it has one) is taken
#       for the row's company again, in the same transaction, and read back; a
#       number the stock says is another company's is not written ("That
#       number has just been taken."). A number bought at the carrier has no
#       stock row and nothing changes for it.
#         models/DIDNumber.js (two hooks), helpers/numbersRound3Store.js
#   Z3  THE BILLING LIST ANSWERS WHAT THE BILLING SCREENS READ. A row of
#       POST /api/billing/list carried every column of the payment - the
#       provider's charge id and payment-method id, the address and browser it
#       was paid from, the provider's response text, who paid - to any member
#       of the company. It carries the 21 columns the Invoices, Statement and
#       Summary screens read. (The back office's list is another route.)
#         controllers/BillingController.js
#   Z4  AN IDENTITY, AN ADDRESS AND A PROOF ARE THEIR OWNER'S COMPANY'S. The
#       regulatory-identity routes found a row by its id alone: anybody signed
#       in could change or delete any company's identity, at the carrier too,
#       or put another company's verified identity on their own number. The
#       person who made the row must be in the caller's company; another
#       company's row is answered as one that is not there. And the carrier's
#       answer about a verification (POST /api/identity/did/assign/callback,
#       no sign-in, and nothing in a request proves it is the carrier's) is
#       acted on and kept only when it names a verification this platform
#       started. One that is not is written to the error log as
#       IDENTITY_CALLBACK_IGNORED verification=<id> status=<its status> - the
#       status and nothing else of the body - so that a genuine answer which
#       arrived before the verification was recorded can be put in by hand.
#         controllers/Identity/IdentityController.js
#       WHAT IS CHECKED IS WHAT IS SENT. An id is plain text or a number: a
#       LIST found any one of its members - the caller's own row - passed the
#       check, and was handed to the carrier whole, somebody else's id in it;
#       and a field of the body could stand in for the id that had been
#       checked. A list or an operator finds nothing now, and the carrier, an
#       AI agent and the media service are handed the id of the row that was
#       found.
#         controllers/Identity/IdentityController.js, controllers/Ai/
#         AIController.js, controllers/Stripe/PaymentController.js,
#         controllers/UserController.js, controllers/Media/MediaController.js
#   (Z2: the six back-office routers mounted with no guard at the mount were
#   audited. Every route under them carries the administrator's guard itself;
#   the one that does not - POST /api/admin/organisation/get-meta-data - is a
#   domain's public branding, read by the sign-in page. Nothing was changed;
#   test/patched-routes holds the table, so a route added without the guard
#   fails the tests.)
#
#   bash server/services-104/apply-numbers-round-3.sh            # patch a COPY, test it, change nothing
#   bash server/services-104/apply-numbers-round-3.sh --apply    # also patch the live files and restart default-api
#
# IT GOES ON TOP OF THE THREE FAX PATCHES (purchase rules, settlement, licence).
# On a tree that does not carry them it refuses and changes nothing.
#
# THE SMS SERVICE GOES FIRST. --apply refuses unless the running SMS service
# reads the x-fax-carrier header (install-sms-api-fax.sh --apply): this patch
# stops sending the carrier's key in the body, and an SMS service that still
# looks for it there would refuse every fax ("Fax is not configured").
#
# BEFORE --apply, read these:
#   * ROLES. After this, a person whose role does not hold
#     `virtual_numbers.action.release` cannot release a number or bring one
#     back, and one whose role does not hold `billing.action.change_plan`
#     cannot buy or stop an add-on. The account owner always can. If somebody
#     who should be able to is refused: NUMBER_RELEASE_PERMISSION_MODE=report
#     or ADDON_PERMISSION_MODE=report in default-api's .env, and a restart,
#     turns that one check back into a log line while the role is put right.
#     The same permission is now asked for scheduling a plan change or a
#     cancellation (POST /api/plan/change/request) and for withdrawing one;
#     its own way out is PLAN_CHANGE_PERMISSION_MODE=report.
#     POST /api/payment/charge - paying to change the plan there and then -
#     asks for it too, with the same way out.
#   * /api-docs IS GONE unless SWAGGER_PUBLIC=true is in default-api's .env
#     (and it is restarted). Set it only on a host that is not reachable from
#     the internet, and take it out again afterwards.
#   * EIGHT ROUTES ANSWER 410 "This route has been retired." Nothing in the
#     portal calls any of them, and none is in any kept request log beyond a
#     handful of calls: GET /api/did/list, GET /api/did/owned-list,
#     POST /api/didw/list, GET /api/didw/owned-list, POST /api/didw/order,
#     POST /api/did/create-order, POST /api/did/complete-did-process and
#     GET /api/numbers/release/:uuid. If something of yours calls one, it is
#     told so in words - and the back-out line at the end puts them back.
#   * POST /api/did/assign-number (People > Add users, "give them a number")
#     now gives a seat its INCLUDED number and nothing more: a seat that has
#     none left (users.did_entitlement_total - did_entitlement_used) is
#     answered "This seat has no included number left. Buy a number for it
#     instead." Look at what the seats hold before --apply:
#         SELECT did_entitlement_total, did_entitlement_used, COUNT(*) FROM users
#          WHERE deleted_at IS NULL GROUP BY 1, 2;
#     (On 2 October 2026: 105 seats with one left, 42 that never had one and 5
#     that have used theirs - 47 seats, in 11 companies, that would be told
#     that sentence.) If that is not what is wanted yet:
#     INCLUDED_NUMBER_MODE=report in default-api's .env, and a restart, turns
#     the refusal back into a log line (INCLUDED_NUMBER_REPORT) - the number is
#     ordered with no payment, as it was before - until it is decided what
#     such a seat should be offered.
#   * THE STOCK THAT IS ALREADY THERE. This patch keeps a number a company has
#     had from going back on sale from now on. The rows that were put back on
#     sale before it (10 on 2 October 2026) are taken off sale by a script of
#     their own, which does not need this patch and restarts nothing:
#         bash server/services-104/retire-released-stock.sh            # report
#         bash server/services-104/retire-released-stock.sh --apply
#   * THE NIGHTLY JOB (02:30 UTC) DOES NOT TELL THE VOICE CARRIER ANYTHING until
#     VOICE_NUMBER_RELEASE_MODE=release is set in default-api's .env (and it is
#     restarted). Until then, for a call number whose 30 days are up and which
#     the carrier still holds, it writes VOICE_NUMBER_RELEASE_REPORT - what it
#     WOULD have terminated - and keeps the row. It is off by default for three
#     reasons, and each wants a person to look before it is switched on:
#       - the termination request has never been tried against the real
#         carrier. Reading the carrier's list was (a read); telling it to let a
#         number go cannot be tried without giving a real number up
#       - the carrier account is shared with another deployment, and this
#         database began as a copy of that deployment's: a number that is
#         released HERE may be one the other deployment still serves
#       - a termination cannot be taken back once the number's period ends
#     Look at what the job would meet:
#         SELECT did_number, company_uuid, deleted_at FROM did_numbers
#          WHERE is_fax_enabled = 0 AND deleted_at IS NOT NULL ORDER BY deleted_at;
#     and read a night or two of VOICE_NUMBER_RELEASE_REPORT lines. Then, to
#     prove the request on ONE number you are content to lose: release it in
#     the portal, set its deleted_at back 31 days, set the mode to release,
#     wait for 02:30 UTC, and look for VOICE_NUMBER_RELEASED in the log, a row
#     in wholesale_api_logs (action releaseNumber, terminated true) and the
#     number marked terminated in the carrier's own portal.
#     EVERY RUN ENDS WITH ONE LINE that counts them, in the error log when
#     there are any:  VOICE_NUMBER_RELEASE_PENDING count=<n>  - call numbers
#     released more than 30 days ago that the carrier still holds and that are
#     still being paid for. They are not counted as failures (the run's last
#     line says Processed, Failed and HeldNotReleased apart). Until the mode is
#     switched on, that count is work waiting on a person:
#         pm2 logs default-api --err --lines 200 | grep VOICE_NUMBER_RELEASE_PENDING
#     DO NOT SWITCH IT ON BEFORE NUMBER AGEING IS INSTALLED
#     (apply-number-ageing.sh --apply). With this round alone, `release` makes
#     the job terminate at the carrier EVERY released call number whose 30
#     days are up - the provider's own stock numbers too, which are meant to
#     age and go back on sale, and cannot once the carrier has let them go.
#     With number ageing in, a number that has a stock row is never
#     terminated by the job, and the switch is about the others only.
#   * WHAT THE JOB DOES IN EITHER MODE, because it tells the carrier nothing:
#     a released number that is ON AN ACCOUNT AGAIN, was released a second
#     time since, is back in the platform's own stock (did_inventory: free,
#     held, ordering) or was sold from it to another company is never given
#     back on account of its old row - the old row is archived
#     (NUMBER_RELEASE_SUPERSEDED); and a row whose number the carrier no
#     longer lists is archived (VOICE_NUMBER_ALREADY_RELEASED).
#
# Sessions are in the database, so the restart signs nobody out. The API is away
# for a few seconds. If default-api does not come back, or the access log is
# still showing a secret, the script restores the files it changed and restarts
# again by itself.
#
# IF THE PATCHER DOES NOT FINISH on the live tree - it stops, fails or is killed
# part-way - every file it had changed is put back before this script stops, and
# nothing is restarted (numbers-round-3/patch-tree.sh; proved on a copy, with a
# patcher that is killed at each kind of step, by test/patch-tree.test.sh in
# step 2). The patcher keeps every original before it writes anything, and
# writes each file whole or not at all.
#
# A TREE THAT CARRIES ANOTHER CUT OF THIS PATCH is refused, loudly, and nothing
# is written: every patched file is stamped with the cut that wrote it, and a
# file stamped by another cut (or by none) is not "already patched". Put the
# originals back first - `python3 numbers-round-3/patch_dist.py <dist> --restore
# <stamp>`, the stamp being the one in the *.bak-numbers3-<stamp> names that
# apply left - then run this again. Only the helpers changing is not another
# cut: they are compared by content and installed again.
#
# BACKING OUT HAS AN ORDER: default-api FIRST (this patch), THEN the SMS
# service - never the SMS service alone. With this patch default-api sends the
# carrier's key to the SMS service in the x-fax-carrier header and nowhere
# else; an SMS bundle from before this round does not read it, so with that
# bundle back and this patch still on, every fax send is refused "Fax is not
# configured". Both scripts print it beside their back-out lines.
#
# A patched dist/ does not survive a rebuild or a host move. Re-run the four
# scripts then, in order: purchase rules, settlement, licence, this.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to test a copy, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RULES="$HERE/numbers-round-3"
WIRING="$HERE/plan-wiring"
LICENCE="$HERE/fax-licence"
SETTLEMENT="$HERE/fax-settlement"
PURCHASE="$HERE/fax-purchase-rules"
LIVE="${DEFAULT_API_DIR:-/var/www/prod/default-api}"
SMS_LIVE="${SMS_API_DIR:-/var/www/prod/sms-api}"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }
[ -f "$RULES/patch_dist.py" ] && [ -f "$RULES/patch-tree.sh" ] && [ -f "$WIRING/planWiring.js" ] && [ -f "$WIRING/planWiringStore.js" ] && [ -f "$LICENCE/faxLicence.js" ] && [ -f "$SETTLEMENT/requestLogRedaction.js" ] && [ -d "$LIVE/dist" ] && [ -d "$LIVE/node_modules" ] || die "missing $RULES, $LICENCE, $SETTLEMENT or $LIVE"

# restore_tree and patch_tree: how a tree is patched, and put back if the
# patcher does not finish. The same two functions step 2 tests on a copy.
NUMBERS3_PATCHER="$RULES/patch_dist.py"
# shellcheck source=numbers-round-3/patch-tree.sh
. "$RULES/patch-tree.sh"

PATCHED_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^patched //p' | tr '\n' ' ')
HELPER_FILES=$(python3 "$RULES/patch_dist.py" "$LIVE/dist" --list | sed -n 's/^helper //p' | tr '\n' ' ')
[ -n "$PATCHED_FILES" ] && [ -n "$HELPER_FILES" ] || die "the patch could not say which files it touches"

say "1. what would change in the live files"
python3 "$RULES/patch_dist.py" "$LIVE/dist" --check > "$WORK/live.check" 2> "$WORK/live.err"; LIVE_RC=$?
# Two of this round's helpers carry the log redaction's later rules, and with
# them a change in what the logs keep. If this run would install them on the
# live files, that is said here and again when it is done (log-redaction/
# summary-notice.sh; apply-log-redaction.sh and apply-number-ageing.sh say the
# same words).
LOGS_CHANGE=0
NOTICE_HERE="$HERE"
if [ -f "$HERE/log-redaction/summary-notice.sh" ]; then
  # shellcheck source=log-redaction/summary-notice.sh
  . "$HERE/log-redaction/summary-notice.sh"
  if [ $LIVE_RC = 0 ] && grep -qE 'would install: helpers/(requestLogRedaction|numbersRound3)\.js' "$WORK/live.check" && logs_change_arrives "$LIVE/dist"; then LOGS_CHANGE=1; fi
fi
case $LIVE_RC in
  0) cat "$WORK/live.check"; [ $LOGS_CHANGE = 0 ] || logs_change_notice "$LIVE" ;;
  4) cat "$WORK/live.err" >&2; die "the live files do not carry the three fax patches this one stands on. Nothing was changed." ;;
  5) cat "$WORK/live.err" >&2; die "the live files carry ANOTHER cut of this patch. They are not up to date and cannot be patched over: put the originals back first (the line above says how), then run this again. Nothing was changed." ;;
  *) cat "$WORK/live.err" >&2; die "the live files are not what this patch was cut for" ;;
esac

# The SMS service must read the carrier's key from the header before default-api
# stops sending it in the body.
SMS_BUNDLE="$SMS_LIVE/dist/src/index.js"
SMS_READY=0
if [ -f "$SMS_BUNDLE" ] && grep -q 'x-fax-carrier' "$SMS_BUNDLE" && grep -q 'fax/ledger' "$SMS_BUNDLE"; then SMS_READY=1; fi
if [ $SMS_READY = 1 ]; then
  echo "   the running SMS service reads the x-fax-carrier header and has the fax history route"
else
  echo "   the running SMS service does NOT yet read the x-fax-carrier header (or has no fax history route):"
  echo "   run install-sms-api-fax.sh --apply first. --apply here will refuse until it has been."
fi

say "2. patch a copy and test the copy"
cp -a "$LIVE/dist" "$WORK/dist" && ln -s "$LIVE/node_modules" "$WORK/node_modules" || die "could not copy $LIVE/dist"
python3 "$RULES/patch_dist.py" "$WORK/dist" > /dev/null || die "the copy could not be patched"
COUNT=0
for f in $PATCHED_FILES $HELPER_FILES; do
  node --check "$WORK/dist/$f" || die "$f does not parse after patching"
  COUNT=$((COUNT + 1))
done
echo "   all $COUNT files parse"
python3 "$RULES/patch_dist.py" "$WORK/dist" --check | grep -q 'would' && die "patching the copy a second time would change it again - the patch is not repeatable"
echo "   a second run finds nothing left to do"
# The earlier patchers must find nothing to do on a tree that carries this one:
# the three helpers this patch installs for them are their own files.
for earlier in "$PURCHASE" "$SETTLEMENT" "$LICENCE"; do
  python3 "$earlier/patch_dist.py" "$WORK/dist" --check 2>&1 | grep -qE 'would|STOPPING' && die "$(basename "$earlier")/patch_dist.py would change, or refuses, a tree that carries this patch"
done
echo "   the three earlier patches find nothing to do on it either"

summary() { grep -E '^# (tests|pass|fail|skipped) ' "$1" | tr '\n' ' '; echo; }
FAILED=0
OUTS=""
run() { # <label> <name> <command...>
  local label="$1" out="$WORK/$2.out"; shift 2
  "$@" > "$out" 2>&1 || FAILED=1
  OUTS="$OUTS $out"
  printf '   %-46s' "$label"; summary "$out"
}
D="$WORK/dist"
# The rules as written here, and the same file as installed on the copy.
run "the rules:" rules node --test "$RULES/test/rules.test.cjs"
run "the rules, as installed:" installed env NUMBERS_ROUND3_HELPER="$D/helpers/numbersRound3.js" node --test "$RULES/test/rules.test.cjs"
run "numbers: whose they are, release, Undo:" numbers env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-numbers.test.cjs"
run "a call number's price, with the real webhook:" purchase env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-purchase.test.cjs"
# On a tree that carries the number-ageing patch (apply-number-ageing.sh, which
# goes on top of this round) a call number that came from the provider's own
# stock is no longer given back to the carrier when its 30 days are up: it
# ages, and the nightly job puts it back on sale - the owner's later rule. The
# tests of this suite that state the EARLIER rule can only fail there, so on
# such a tree they are left out, by name, from the list that patch keeps
# (number-ageing/test/superseded-round-3-tests.txt). Its own tests state the
# new rule in their place, and its script proves each time it runs that
# exactly the listed tests - no more, no fewer - fail on such a tree.
CRON_SKIP=()
SUPERSEDED="$HERE/number-ageing/test/superseded-round-3-tests.txt"
if grep -q 'MCM_NUMBER_AGEING_V1' "$D/controllers/CronController.js" && [ -f "$SUPERSEDED" ]; then
  while IFS= read -r name; do
    case "$name" in ''|'#'*) continue ;; esac
    CRON_SKIP+=("--test-skip-pattern=^$(printf '%s' "$name" | sed 's/[][\\.*^$()+?{}|/]/\\&/g')\$")
  done < "$SUPERSEDED"
fi
run "the nightly release of a call number:" cron env NUMBERS_ROUND3_DIST="$D" node --test ${CRON_SKIP[@]+"${CRON_SKIP[@]}"} "$RULES/test/patched-cron.test.cjs"
[ ${#CRON_SKIP[@]} = 0 ] || printf '   %-46s%s\n' "" "(${#CRON_SKIP[@]} tests of the earlier stock rule left out: this tree carries number ageing, whose own tests replace them)"
run "fax: arrival, history, events kept, no rates:" fax env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-fax.test.cjs"
run "who may call what:" routes env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-routes.test.cjs"
run "a plan-renewal session signing out:" session env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-session.test.cjs"
run "the other logs, and the carrier's key:" logs env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-logs.test.cjs"
# Closing data exposure: the rules, the same file as installed, and the patched
# handlers and guards themselves.
run "exposure: the rules:" e-rules node --test "$RULES/test/exposure-rules.test.cjs"
run "exposure: the rules, as installed:" e-installed env EXPOSURE_HELPER="$D/helpers/exposure.js" node --test "$RULES/test/exposure-rules.test.cjs"
run "exposure: whose row, whose company, what text:" e-dist env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-exposure.test.cjs"
run "the stock: what an order takes and puts back:" stock env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-stock.test.cjs"
run "the number model's own hooks (the real file):" model env NUMBERS_ROUND3_DIST="$D" node --test "$RULES/test/patched-model.test.cjs"
# Plans and add-ons: the rules, the same file as installed, and the patched
# files - with the renewal job itself run, so that the next bill a company is
# shown is compared with what the job charges and not with a copy of its rule.
run "plans and add-ons: the rules:" w-rules node --test "$WIRING/test/rules.test.cjs"
run "plans and add-ons: the rules, as installed:" w-installed env PLAN_WIRING_HELPER="$D/helpers/planWiring.js" FAX_LICENCE_HELPER="$D/helpers/faxLicence.js" node --test "$WIRING/test/rules.test.cjs"
run "plans and add-ons, with the real renewal:" w-dist env PLAN_WIRING_DIST="$D" node --test "$WIRING/test/patched-plans.test.cjs"
# What the patcher leaves when it does not finish, and a tree carrying another
# cut - on its own scratch copy of the live tree, as it is before this patch.
# (On a tree that already carries the patch there is nothing left to interrupt.)
if grep -q 'would patch' "$WORK/live.check"; then
  run "a patcher that dies part-way; another cut:" tree bash "$RULES/test/patch-tree.test.sh" "$LIVE/dist"
else
  printf '   %-46s%s\n' "a patcher that dies part-way; another cut:" "not run - the live tree already carries the patch"
fi
# The three earlier patches are in the same files. Their own tests are run on
# this copy too, so that this patch cannot quietly undo one of them.
run "licence rules (now with a staying licence):" l-rules node --test "$LICENCE/test/licence.test.cjs"
run "licence rules, as installed:" l-installed env FAX_LICENCE_HELPER="$D/helpers/faxLicence.js" node --test "$LICENCE/test/licence.test.cjs"
run "licence: lines, send, usage, same copy:" l-dist env FAX_LICENCE_DIST="$D" node --test "$LICENCE/test/patched-dist.test.cjs"
run "licence: add-ons, same copy:" l-addons env FAX_LICENCE_DIST="$D" node --test "$LICENCE/test/patched-addons.test.cjs"
run "licence: a paid add-on, same copy:" l-fulfil env FAX_LICENCE_DIST="$D" node --test "$LICENCE/test/patched-fulfil.test.cjs"
run "licence: assign-did, same copy:" l-numbers env FAX_LICENCE_DIST="$D" node --test "$LICENCE/test/patched-numbers.test.cjs"
run "the log redaction (now with the carrier's key):" s-redaction node --test "$SETTLEMENT/test/redaction.test.cjs"
run "settlement rules:" s-rules node --test "$SETTLEMENT/test/settlement.test.cjs"
run "settlement, same copy:" s-dist env FAX_SETTLEMENT_DIST="$D" node --test "$SETTLEMENT/test/patched-dist.test.cjs"
run "releasing a number, same copy:" s-release env FAX_SETTLEMENT_DIST="$D" node --test "$SETTLEMENT/test/patched-release.test.cjs"
run "the purchase rules, same copy:" p-dist env FAX_RULES_DIST="$D" node --test "$PURCHASE/test/patched-dist.test.cjs"
if [ $FAILED != 0 ]; then
  # shellcheck disable=SC2086
  grep -h -E '^not ok' -A10 $OUTS | head -80
  die "the tests failed on the patched copy. The live files were not touched."
fi

if [ $APPLY = 0 ]; then
  say "report only - the live files were not touched. Re-run with --apply to patch them and restart default-api."
  [ $SMS_READY = 1 ] || echo "   (--apply will refuse until install-sms-api-fax.sh --apply has been run.)"
  exit 0
fi
if ! grep -q 'would' "$WORK/live.check"; then
  say "nothing to do - the live files already carry this patch"
  exit 0
fi
[ $SMS_READY = 1 ] || die "the running SMS service does not read the x-fax-carrier header yet. Run install-sms-api-fax.sh --apply first: with this patch default-api stops sending the carrier's key in the body, and every fax send would be refused. Nothing was changed."

say "3. applying to the live files"
# Defined BEFORE the patcher runs, and called if it does not finish.
restore() {
  restore_tree "$LIVE/dist" "$STAMP" && return 0
  echo "   THE ORIGINALS COULD NOT ALL BE PUT BACK. By hand: python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP" >&2
  return 1
}
# shellcheck disable=SC2086
patch_tree "$LIVE/dist" "$STAMP" $PATCHED_FILES $HELPER_FILES; PATCH_RC=$?
case $PATCH_RC in
  0) ;;
  1) die "the patcher did not finish on the live tree. Every file it had changed was put back from the original it kept (*.bak-numbers3-$STAMP), and nothing was restarted: default-api is running what it was running." ;;
  2) die "a patched file does not parse on the live tree. The originals were restored; nothing was restarted." ;;
  *) die "the patcher did not finish AND the originals could not all be put back. DO NOT RESTART default-api: it would start on a half-patched tree. Put them back by hand - python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP - and check with: python3 $RULES/patch_dist.py $LIVE/dist --check" ;;
esac
echo "   patched and parsing (originals kept as *.bak-numbers3-$STAMP)"

pm2 restart default-api > /dev/null || { restore || die "pm2 could not restart default-api, and the originals could not all be put back (the line above says how)."; die "pm2 could not restart default-api. The originals were restored."; }
echo "   default-api restarted"

say "4. is default-api up, are the routes behind sign-in, and is the access log clean?"
PORT=$( { grep -E '^PORT=' "$LIVE/.env" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'); PORT=${PORT:-3000}
# A made-up value under a secret name, in the address of a route that refuses
# anybody not signed in. The access log writes one line per request, so the line
# must appear - and must not carry the value.
PROBE_ID="mcmprobe$STAMP"
PROBE_SECRET="probe-value-$STAMP-$RANDOM"
probe() { curl -s -o /dev/null -m 5 -w '%{http_code}' -X "${2:-POST}" -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT$1"; }
UP=0
for _ in $(seq 1 40); do
  code=$(probe "/api/fax/list?probe=$PROBE_ID&securityCode=$PROBE_SECRET")
  [ "$code" = "401" ] && { UP=1; break; }
  sleep 1
done
sleep 4
STATE=$(pm2 jlist 2>/dev/null | python3 -c 'import sys,json,time
for p in json.load(sys.stdin):
    if p["name"]=="default-api": e=p["pm2_env"]; print(e["status"], int((time.time()*1000-e["pm_uptime"])/1000))' 2>/dev/null)
echo "   POST /api/fax/list with no session: ${code:-no answer}   process: ${STATE:-unknown} s"
# With no session each of these is refused before its handler is reached: 401
# says the route exists and is behind sign-in. A route that is not there is 404.
ROUTES_OK=1
for route in "POST /api/fax/ledger" "POST /api/fax/send" "POST /api/fax/licence" "POST /api/company-addon/buy" "POST /api/company-addon/cancel" "POST /api/company-addon/quote" \
             "DELETE /api/did/delete-did/0" "DELETE /api/didw/delete-did/0" "POST /api/did/undo-release/0" "GET /api/did/release-forwarding/0" "POST /api/did/assign-did/0" \
             "POST /api/did/call-forwarding" "POST /api/did/remove-forward-call-actions" "POST /api/didw/create-order" "POST /api/did/user-assigned" "POST /api/logout" \
             "POST /api/plan/change/request" "GET /api/plan/cancel/request/0" "POST /api/user/current-plan-detail" \
             "GET /api/numbers/release/0" "POST /api/numbers/list" "POST /api/billing/list" "POST /api/payment/charge" "POST /api/payment/upgrade-trial-plan" \
             "POST /api/did/assign-number" "POST /api/did/create-order" "POST /api/did/complete-did-process" "POST /api/did/inventory/hold" "POST /api/did/inventory/release" \
             "POST /api/did/inventory/claim" "POST /api/didw/reservation/general" "POST /api/didw/reservation/quantity" "POST /api/ai/receptionist/add-did" \
             "POST /api/ai/receptionist/remove-did" "POST /api/identity/did/assign" "POST /api/identity/update" "DELETE /api/identity/delete/0" \
             "DELETE /api/identity/address/delete/0" "POST /api/media/upload/url"; do
  set -- $route
  answer=$(probe "$2" "$1")
  echo "   $route with no session: $answer"
  [ "$answer" = "401" ] || ROUTES_OK=0
done
# The routes that asked nobody who they were and are retired: 410, whoever asks.
for route in "GET /api/did/list" "GET /api/did/owned-list" "POST /api/didw/list" "GET /api/didw/owned-list" "POST /api/didw/order"; do
  set -- $route
  answer=$(probe "$2" "$1")
  echo "   $route (retired): $answer"
  [ "$answer" = "410" ] || ROUTES_OK=0
done
# A tax quote that names a company, from somebody who has not said who they are.
answer=$(curl -s -o /dev/null -m 5 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{"company_uuid":"00000000-0000-4000-8000-000000000000"}' "http://127.0.0.1:$PORT/api/plan/calculate-tax")
echo "   POST /api/plan/calculate-tax naming a company, with no session: $answer"
[ "$answer" = "401" ] || ROUTES_OK=0
# The carrier's order callback, sent a body that names no order: the same bare
# answer as ever, and (helpers/exposureStore) nothing changed and nothing kept.
answer=$(probe "/api/didw/callback")
echo "   POST /api/didw/callback with an empty body: $answer"
[ "$answer" = "200" ] || ROUTES_OK=0
# The interactive API documents: not there, unless they were asked for by name.
DOCS=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$PORT/api-docs/")
if grep -qiE '^SWAGGER_PUBLIC=["'"'"']?true' "$LIVE/.env" 2>/dev/null; then
  echo "   GET /api-docs/: $DOCS (SWAGGER_PUBLIC=true is set in .env, so they are served - take it out when you are done)"
else
  echo "   GET /api-docs/: $DOCS"
  [ "$DOCS" = "404" ] || ROUTES_OK=0
fi
# The carrier's webhook, sent an event that names nothing. While the signature
# is only observed it reaches the handler, which keeps no copy of it (it names
# no number of ours) and must answer exactly {"success":true}; once the
# signature is enforced it is refused at the door with 401. Either is right.
# Anything else - the event sent back, an error's sentence - is not.
HOOK=$(curl -s -m 5 -w ' %{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "http://127.0.0.1:$PORT/api/fax/webhook/inbound")
case "$HOOK" in
  '{"success":true} 200') HOOK_OK=1; echo "   POST /api/fax/webhook/inbound with an empty event: answered {\"success\":true} and nothing else" ;;
  *' 401')                HOOK_OK=1; echo "   POST /api/fax/webhook/inbound with an empty event: 401 (the signature is enforced)" ;;
  *)                      HOOK_OK=0; echo "   POST /api/fax/webhook/inbound with an empty event: NOT the bare answer it should give (status ${HOOK##* })" ;;
esac
# The plan list, as the pricing page asks for it: no session. It must answer,
# every plan must say how it sells each add-on, and nothing internal may be in
# what it says about them.
PLANS=$(curl -s -m 10 -w ' %{http_code}' "http://127.0.0.1:$PORT/api/plan/list")
PLANS_OK=0
case "$PLANS" in
  *' 200') if printf '%s' "$PLANS" | grep -q '"addons":' && ! printf '%s' "$PLANS" | grep -q 'entitlement_key'; then PLANS_OK=1; fi ;;
esac
echo "   GET /api/plan/list with no session: status ${PLANS##* }, each plan's add-ons $([ $PLANS_OK = 1 ] && echo 'are in it, with nothing internal' || echo 'are NOT in it as they should be')"
LOGGED=0; LEAKED=0
grep -a -F -q "probe=$PROBE_ID" "$LIVE/logs/api.log" 2>/dev/null && LOGGED=1
grep -a -F -q "$PROBE_SECRET" "$LIVE/logs/api.log" 2>/dev/null && LEAKED=1
echo "   the probe request is in the access log: $([ $LOGGED = 1 ] && echo yes || echo NO)   its secret value is in the access log: $([ $LEAKED = 1 ] && echo YES || echo no)"

case "$STATE" in online\ *) ALIVE=1 ;; *) ALIVE=0 ;; esac
if [ $UP = 1 ] && [ $ALIVE = 1 ] && [ $ROUTES_OK = 1 ] && [ $HOOK_OK = 1 ] && [ $PLANS_OK = 1 ] && [ $LOGGED = 1 ] && [ $LEAKED = 0 ]; then
  say "DONE - the third round is live in default-api"
  echo
  if [ $LOGS_CHANGE = 1 ]; then logs_change_notice "$LIVE" installed; echo; fi
  echo "The nightly job (02:30 UTC) does NOT yet tell the voice carrier to let any number go: for each call"
  echo "number released more than 30 days ago that the carrier still holds, it writes"
  echo "VOICE_NUMBER_RELEASE_REPORT and keeps the row. When those lines have been read and the request has"
  echo "been proved on one number (the top of this script says how): VOICE_NUMBER_RELEASE_MODE=release in"
  echo "$LIVE/.env, then restart default-api. NOT BEFORE apply-number-ageing.sh --apply has been run: with this"
  echo "round alone that switch also gives the provider's own stock numbers back to the carrier."
  echo "If an administrator is refused a release or an add-on purchase they should be able to make:"
  echo "NUMBER_RELEASE_PERMISSION_MODE=report or ADDON_PERMISSION_MODE=report there, and a restart."
  echo "If an administrator is refused when asking for the plan to change at its next billing date, when"
  echo "withdrawing that, or when paying to change the plan now: PLAN_CHANGE_PERMISSION_MODE=report there,"
  echo "and a restart."
  echo "The interactive API documents (/api-docs) are served only with SWAGGER_PUBLIC=true there, and a restart."
  echo "A seat with no included number left is now refused a number that is not paid for (People > Add users)."
  echo "If that must wait for a decision: INCLUDED_NUMBER_MODE=report there, and a restart - it is ordered as"
  echo "before, and each one is written to the log as INCLUDED_NUMBER_REPORT."
  echo
  echo "Until then the nightly run ends with VOICE_NUMBER_RELEASE_PENDING count=<n> in the error log: how many"
  echo "such numbers are waiting. Read it:  pm2 logs default-api --err --lines 200 | grep VOICE_NUMBER_RELEASE_PENDING"
  echo
  echo "To back out:"
  echo "  python3 $RULES/patch_dist.py $LIVE/dist --restore $STAMP && pm2 restart default-api"
  NEW_HELPERS=$(find "$LIVE/dist" -name "*.new-numbers3-$STAMP" 2>/dev/null | wc -l | tr -d ' ')
  echo "  (puts every *.bak-numbers3-$STAMP original back over its file and removes the $NEW_HELPERS helper(s) that were new)"
  echo "  THE ORDER MATTERS: back out default-api - this - FIRST, and only THEN the SMS service"
  echo "  (install-sms-api-fax.sh printed its line). Never the SMS service alone: with this patch default-api"
  echo "  sends the carrier's key only in the x-fax-carrier header, which the SMS bundle from before this round"
  echo "  does not read - every fax send would be refused \"Fax is not configured\"."
  exit 0
fi

echo
echo "   default-api did not come back as expected - restoring the originals"
restore || die "default-api did not come back as expected AND the originals could not all be put back. It was NOT restarted again: put them back by hand (the line above says how), then pm2 restart default-api."
pm2 restart default-api > /dev/null
die "the patch was rolled back and default-api restarted on the original files. Look at: pm2 logs default-api --err --lines 40"
