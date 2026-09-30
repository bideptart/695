# Handover — the customer account, built and audited
**22 September 2026 · for the owner and the owner's developer · nothing here is DEPLOYED**

This is the plain-English cover for one branch: `release/customer-account-rc2-20260921`. The technical documents it points at are all on that branch. Read this page, then `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md` for the deploy order, and `docs/audits/README.md` for the seventeen independent audit reports.

---

## 1 · The Change Card

> **What:** Every item in the handover pack — C1 to C14, the three security fixes S-1 to S-3, and the PE-, MA- and CO- screen items — plus twenty further defects the independent audits found in the live code on the way. All of it is on one branch.
> **Why:** The pack said most of it was already built on 28 unmerged branches with one link missing each. That was true. Building the missing links, then auditing each piece independently with a control, found holes nobody had claimed — several of them serious.
> **Where:** Branch `release/customer-account-rc2-20260921` on GitHub (private). Written on the source machine 215. Everything is written *for* the live machine 181, and **nothing has been installed there**: 181 was read-only for every agent, every time.
> **Customer effect:** None yet. After a deploy, every new refusal starts in **watch-only mode** — it writes down what it *would* have refused and refuses nothing — so your developer can check for false alarms before turning each one on, one at a time, in a written order.
> **Risk:** Medium. The risk is in the deploy, not the code: another session patched 181 on 21 September, so every patch's checksum must be re-cut on the day. A script does this and refuses to continue if anything is wrong. Every patch dry-runs by default, backs up before it writes, and rolls back in two phases.
> **Testing:** From a fresh clone: tests, typecheck, lint, build, sixteen browser journeys, the whole deploy order proven against copies of today's live files with all 54 rollbacks reversed, and a secrets scan — all green (`docs/RC2-ACCEPTANCE-2026-09-22.md`). Seventeen independent audits, three of them of the final candidate. **What is not proven:** anything live. No real call, no deploy. Nothing is LIVE VERIFIED.
> **Saving:** All on GitHub — the release branch, forty-odd lane branches, seventeen audit branches.
> **Release:** Ready for **your deploy decision**, after the four actions in section 3.

---

## 2 · Status, item by item

The status words are the agreed ones. **CONFIRMED** means an independent auditor retested the builder's claim on the real files with a control. **TESTED** means the builder's automated checks pass and an auditor has looked at the area, but not at that exact final revision. Nothing is DEPLOYED.

| Item | In one line | Status | Audit report(s) in `docs/audits/` |
|---|---|---|---|
| S-1 | One e-mail address returned a company's details with no sign-in | CONFIRMED in source; still open on live until deployed | AUDIT-INTEGRATION-CANDIDATE |
| S-2 | One company could overwrite another's CRM link | CONFIRMED | AUDIT-INTEGRATION-CANDIDATE |
| S-3 | Listen / whisper / barge with no role check | CONFIRMED, and widened to every call control (see section 4) | AUDIT-C1-C2-C3, REAUDIT-SECURITY, FINAL-AUDIT-SECURITY, FINAL-REAUDIT-SECURITY-RC2 |
| C1 | The role model: two admin flags, an office list, a role on each membership; per-company role trees | CONFIRMED (migration proven in a sandbox only) | AUDIT-C1-C2-C3, REAUDIT-SECURITY |
| C2 | Supervisor and contact-centre admin scoped to their queues, including recordings and AI recaps | CONFIRMED | same |
| C3 | Office scope enforced on the server | CONFIRMED — the code runs today in watch-only mode; one switch, but only after the self-escalation fix deploys | same |
| C4 | An office policy saves end to end | CONFIRMED — the server always worked; the screen told admins "nothing changed" and never sent the save | AUDIT-C4-C13, REAUDIT-TELEPHONY |
| C5 | Default, lock and required value as three instructions, per feature, with "which level decided this" | CONFIRMED (office level assumed: no office policy row exists yet) | AUDIT-C5, REAUDIT-C5 |
| C6 | Departments and contact centres are different things, in the data and on the screen | CONFIRMED | REAUDIT-ACCOUNT-AND-ROLE-SCREENS |
| C7 | Removing a person no longer wipes a number's routing — and nor does deleting a menu, department or queue | CONFIRMED | AUDIT-C7-C9-C14, REAUDIT-TELEPHONY |
| C8 | Main Line | DROPPED by your decision; its branches are proven absent | AUDIT-INTEGRATION-CANDIDATE |
| C9 | The audit log records refusals, not only successes | CONFIRMED — deploys first, because nothing records a refusal before it | AUDIT-C7-C9-C14 |
| C10 | Voicemail at every level; retention with a legal hold; a department's own mailbox | TESTED after audit fixes (four serious retention faults fixed; the live sweep is in dry-run, so nothing is being deleted today) | AUDIT-C10 |
| C11 | The two hidden company screens are back in the menu | CONFIRMED by parser and build; a browser walk is still owed | AUDIT-C11-ROUTE-GUARDS |
| C12 | Extension pool, manager field, caller-ID name, default office, licence on join, rooms as members | TESTED after audit fixes | AUDIT-C12 |
| C13 | Open and closed hours as two complete routing setups; holidays choose closed | CONFIRMED after fixes (the old field is kept in step, so rollback never strands a queue) | AUDIT-C4-C13, REAUDIT-TELEPHONY |
| C14 | "Super admin" reserved as a role name — 55 disguised spellings refused, real names still accepted | CONFIRMED | REAUDIT-TELEPHONY |
| PE-1, PE-2, PE-8 | Route guards, the coverage guard, the skills column | CONFIRMED (were already on main) | AUDIT-C11-ROUTE-GUARDS |
| PE-4, PE-7, MA-1, MA-3, MA-5, MA-6 | Invites read "Invited"; screens say what the server really does; notifications isolated; one URL tree; two tabs both survive; pronouns | CONFIRMED | AUDIT-ACCOUNT-PEOPLE-TRUTH, REAUDIT-ACCOUNT-AND-ROLE-SCREENS |
| PE-5, PE-6, MA-4 | Supervisor duty scoped and off by default; group admins narrowed; you can only sign yourself out | CONFIRMED | AUDIT-C1-C2-C3 |
| CO-1 to CO-5 | The company screen items | CONFIRMED (CO-2 works end to end; CO-3 is C4; CO-5 is C10) | various |
| Guard rails | Checks on every pull request, dry-run default on every patch script, the deploy lock, sixteen browser journeys | TESTED; checked again in the final release audit | FINAL-AUDIT-RELEASE-RC2 |

---

## 3 · What I need from you — four actions, and only the last is the deploy decision

**1. Rotate the internal service secret (`PRIVATE_CALL_SECRET`).** It is hard-coded into the running socket-api. Presenting it as a login skipped user verification. It was already overdue since the 19–20 September incident. And — this part is mine — copies of the live file carrying it were committed to this private repository, so it is in the git history of 21 branches. Rotation is the fix; rewriting history afterwards is optional. The checklist names 72 places on 181 that hold it (`backend-patches/c1-guard-dist/README.md` §8), and the order matters: **fix the two log leaks and purge the pm2 logs → give socket-api the secret in its environment → apply the patch that removes the fallback → rotate one service at a time** (old and new are accepted together, so no downtime). Rotate the Kamailio database password and the FreeSWITCH bearer token at the same time; both were found in copied files.

**2. Get the webhook signing secret from your SMS provider.** Today the inbound-SMS webhook checks nothing. Anyone who knows one of your numbers can inject a text, and a forged "STOP" is recorded as a real customer's opt-out. This stays **OPEN** until you have that secret (`docs/PROVIDER-WEBHOOK-VERIFICATION-181-2026-09-21.md` says what to ask for).

**3. Tell whoever patched 181 at about 14:00 on 21 September two things.** Their conference-control patch refers to a helper from a module that cannot see it, so muting or holding a conference member, and adding someone to a conference, most likely throw an error when pressed. And their last edit to the call router was saved *after* the service restarted, so it is not running.

**4. Name two disposable test companies and two handsets, then decide on the deploy.** The live proofs need two companies because the most serious finding is cross-company. Deploy order, switch-flip order and rollback: `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md`. On the day: `scripts/recut-pins-for-deploy-day.md`, then `bash scripts/prove-deploy-chains.sh` — it refuses if anything does not match.

---

## 4 · The live exposures the audits found

All have fixes on the branch. All wait for the deploy. None crosses company lines except the first.

- A signed-in person could **end, transfer, separate, park, or start transcribing another company's call** by its id (confirmed twice from the running code; the first fix was itself bounced by an auditor and rebuilt to check *every* id the browser can send).
- Listening in or barging on any call in your own company, with no role check.
- `did/list`, `did/owned-list` and the S-1 lookup answered without a sign-in.
- Six write routes open to the internet with no sign-in (no legitimate caller found in 1.76 million log lines), and a tenant-api route that listed any company's id by database name.
- Any signed-in person could read a colleague's AI call recap.
- Voicemail audio, and five voicemail routes, with no check at all.
- Fourteen call-report data routes with no permission guard.
- A person could write their own admin scope through the settings blob.
- Releasing a number cleared caller-ID across **every** tenant; any number at all could be shown as your caller ID.
- The inbound-SMS webhook — **still open**, needs your provider secret.

---

## 5 · Decisions still open

Recommendations for each are in `docs/RELEASE-CANDIDATE-RC2-2026-09-21.md` §6: locking down who may publish on the internal message bus (a container that publishes directly bypasses everything above); whether deleting a voicemail becomes its own permission; which spelling of the listen key stands; migrating voicemail PIN storage (unsalted MD5 today); the legal-hold migration (nothing is held until it runs; the sweep holds everything meanwhile); the built-in AGENT role tree that grants barge and listen; MANAGER in the MFA admin list; the 789 refused campaign-summary requests; billing route permissions (another team); captain-api role checks (your other session); a git history rewrite after rotation (optional); and 142.93.121.121, which shares APIs with 181 and was not contacted.

---

## 6 · Honest limits

No real call was placed and nothing was deployed, so nothing is LIVE VERIFIED. The office level of the settings engine cannot be tested against real data until C4 is deployed (no office policy row exists). Two C12 install tests run only on 215. 527 comment blocks exceed the one-line rule. The department member table was proven by rendering tests, not photographed. The website's handling of a refused call control is unit-tested, not yet driven by a real refusal. The audits were thorough, and every one of them found something the builders had missed — which is the reason to expect the live proofs to find more.
