# Company setup runbook

The order to stand up a new company account end to end. Each step lists what must
already exist, who performs it, what it creates, and how to prove it worked before
moving on. Derived from Area 11 of the reference workbook.

**Read this first.** Two steps do not sit where their number suggests:

- **Number porting (Step 4) starts on day one**, in parallel with Steps 1-3. Project
  ports of more than 100 numbers take three to four weeks. It is the critical path and
  the usual reason a go-live date slips.
- **Roles and divisions (Step 2) are designed before objects are created.** Putting an
  object in the right division at creation is free; moving it afterwards is per-object
  work, one object type at a time.

---

## Step 1: Company object and security baseline

Confirm who the company is and lock the front door before anybody is invited in.

- **Prerequisite:** An account exists and someone has signed up.
- **Performed by:** Account owner / company admin. Nobody else can do this step.
- **Creates:** Creates/confirms: legal and display name, registered address, billing owner, first admin, default country, default language, password policy, MFA policy, session policy.
- **Verification:** sign out and sign back in - MFA must challenge you. Confirm a SECOND company admin exists and can sign in independently. Confirm the default country matches where the first site will be.
- **Watch out for:** A single admin is a guaranteed future lockout. Skipping MFA here means every account created in later steps starts unprotected.
- **Depends on / feeds:** Everything. Gates every later step.

## Step 2: Roles, divisions and delegation design

Decide who will be allowed to do what, and over which part of the company, before anyone is given access.

- **Prerequisite:** Step 1 complete.
- **Performed by:** Company admin. Requires the role-administration permission.
- **Creates:** Creates: the role set (or confirms the built-ins), divisions if the company needs them, and the delegation policy. Also enables division-aware role management and decides the lock/suggest policy for personal settings.
- **Verification:** create a test user, grant them the intended scoped role, sign in as them, and confirm they can reach exactly the screens intended and no others. Confirm a scoped admin CANNOT grant a role outside their scope.
- **Watch out for:** The most commonly skipped step, and the most expensive to retrofit: every object created before the division map exists has to be moved by hand, one object type at a time.
- **Depends on / feeds:** Every admin action in Areas 1-7, 11 and 12.

## Step 3: Locations and sites

Record the buildings and set up the calling rules for each one - including the address emergency services will be given.

- **Prerequisite:** Steps 1-2. The default country must be right.
- **Performed by:** Company admin to create; telephony admin to configure. In one product this needs Telephony Admin plus Telephony > Plugin > All plus Directory > Organization > Admin.
- **Creates:** Creates: Location objects (address, floors, site contact), Site objects (timezone, media model, caller ID, number plans, outbound routes), emergency address and emergency number configuration, the default site.
- **Verification:** use the call simulator (or place a real test call) to confirm the site dials an internal extension, a national number and an international number as expected. Confirm the emergency number is NOT prefixed. Confirm the emergency address returns the right building when validated. Confirm the default site is the real one, not the auto-created installation site.
- **Watch out for:** The emergency address set here becomes the default for every person and device added later. An error here propagates silently to the entire workforce.
- **Depends on / feeds:** Emergency addressing, dial plan, caller ID, business hours, every user and device added later.

## Step 4: Numbers - order and port

Get the phone numbers: buy the new ones, and start moving the existing ones across.

- **Prerequisite:** Step 3. Sites must exist so numbers can be bought against the right location.
- **Performed by:** Company admin or office admin. Porting requires the account owner's signature on the letter of authorization.
- **Creates:** Creates: purchased numbers, port requests, the main line number for each site.
- **Verification:** every number appears in the inventory with the correct site and location. Export the active-numbers list and confirm each number's emergency capability and porting status. For ports, confirm the losing carrier has accepted and a firm order commitment date exists.
- **Watch out for:** Porting is the critical path. Rejections come from document mismatches that could have been caught before submission; carrier account freezes alone take 1-3 weeks to clear. Keep the old service ACTIVE throughout.
- **Depends on / feeds:** Main line, user numbers, department numbers, caller ID, CNAM, emergency callback, go-live date.

## Step 5: Main line and company call handling

Set up the number customers ring, and what happens when they do.

- **Prerequisite:** Steps 3-4. The site and at least one number must exist.
- **Performed by:** Company admin or office admin.
- **Creates:** Creates: main line configuration, its operators, its business hours and timezone, holiday rules, hold music, and the greeting or menu.
- **Verification:** ring the main number during business hours and confirm it reaches the intended people. Ring it OUTSIDE business hours and confirm the out-of-hours path. Ring it on a configured holiday, or temporarily set today as a holiday, and confirm the holiday rule fires. Check the timezone on the line, not just the office.
- **Watch out for:** The out-of-hours test is the one people skip, and the timezone trap (a personal or line timezone defaulting to a fixed value) makes every boundary wrong without any visible error.
- **Depends on / feeds:** Every inbound call to the company; caller ID; departments.

## Step 6: Departments, queues and their numbers

Create the teams customers can reach, and give each one its number and hours.

- **Prerequisite:** Steps 3-5. The main line should exist first - the reference product says to create departments after setting up the main line.
- **Performed by:** Company admin, office admin, or a department admin for their own department.
- **Creates:** Creates: departments/queues, their numbers and labels, routing method, business hours, holidays, hold music, SMS auto-reply, retention policy.
- **Verification:** ring each department number and confirm it reaches the right team by the intended method. Confirm the department's own timezone and holidays, not just the office's. If the department was DUPLICATED from another, explicitly re-check the fields that duplication excludes - especially the retention policy and holidays.
- **Watch out for:** A duplicated department arrives WITHOUT a retention policy, holidays, timezone or call blocking, and looks fully configured. That is a compliance gap disguised as a finished setup.
- **Depends on / feeds:** Call routing, agents, recordings, retention, analytics.

## Step 7: People

Create the accounts, give people their numbers, roles and team memberships, and invite them in.

- **Prerequisite:** Steps 2-6. Roles, divisions, sites, numbers and groups should all exist so people arrive fully configured.
- **Performed by:** People admin / user manager; company admin for cross-office transfers.
- **Creates:** Creates: user accounts, extensions, direct numbers, licences, role grants, site and division assignment, group membership, manager relationships, invitations.
- **Verification:** for a sample user - sign in as them (or proxy in), confirm they can call out, be called on their direct number, reach an internal extension, and see exactly the admin screens their role allows. Confirm their emergency address is the right building. Confirm invitations are arriving and not being filtered as spam.
- **Watch out for:** Bulk import is where a whole workforce gets the wrong extension, the wrong role or an invented location in one action. Always dry-run. Invitation deliverability is the other silent failure - allowlist the sending domain before sending hundreds.
- **Depends on / feeds:** Licences, numbers, roles, groups, emergency address, devices.

## Step 8: Emergency addressing for people, and personal settings policy

Make sure every person's emergency address is right, and decide which personal settings they may change.

- **Prerequisite:** Steps 3 and 7. Sites and people must exist.
- **Performed by:** Office admin for addresses; company admin for the settings policy.
- **Creates:** Creates: per-user working locations, the personal-settings lock policy, and any bulk personal-setting defaults.
- **Verification:** for a remote worker, confirm their personal address is set and verified, not just inherited from an office they never visit. For a contact-centre agent WITHOUT a direct number, confirm you know which address they will present - they cannot set their own. Confirm a locked setting is genuinely read-only when signed in as the user.
- **Watch out for:** This is the compliance step. Remote and hybrid workers are exactly the population the 6 January 2022 dispatchable-location deadline covers, and a silently inherited office address for a home worker does not satisfy it.
- **Depends on / feeds:** Emergency services routing, personal settings, compliance posture.

## Step 9: Devices

Get the physical phones and shared devices working, in the right places.

- **Prerequisite:** Steps 3, 4 and 7. Sites, numbers and users must exist.
- **Performed by:** Telephony admin or office admin.
- **Creates:** Creates: base settings profiles, phone objects, device-to-user and device-to-site assignments, line keys, hot-desking configuration.
- **Verification:** each phone registers, can call out, can be called, and dials the emergency number without a prefix. Confirm the device's emergency address is the building it is actually in - walk the floor if necessary. Test a hot-desk guest login and confirm it expires.
- **Watch out for:** Do not forget the ANALOGUE endpoints: lift phones, fire panels, door entry. They are life-safety, they are usually discovered on migration weekend, and one reference product does not document supporting them at all.
- **Depends on / feeds:** Emergency addressing, dial plan, line keys, hot desking.

## Step 10: Personal settings, apps and training

Let people set up their own voicemail, hours and preferences, and show them how the system works.

- **Prerequisite:** Steps 7-9.
- **Performed by:** Each user, within the policy set at Step 8.
- **Creates:** Creates: personal voicemail greetings, working hours, call-handling preferences, device preferences, contacts.
- **Verification:** spot-check that voicemail greetings have actually been recorded - an unset greeting is the most visible sign of an unfinished rollout. Confirm users' timezones are right, since an unset one can silently default to a fixed value on another continent.
- **Watch out for:** Low risk, high visibility. This is the step whose omission customers actually notice, because it is what they hear.
- **Depends on / feeds:** Caller experience, availability, notifications.

## Step 11: Governance - retention, audit and alerts

Decide how long data is kept, make sure changes are recorded, and set up the alerts that will tell you when something is wrong.

- **Prerequisite:** Steps 1-10. Everything that generates data must exist.
- **Performed by:** Company admin, plus a compliance owner for retention.
- **Creates:** Creates: retention policies at office and below, audit access, admin notification and alerting configuration.
- **Verification:** make a test configuration change and confirm it appears in the audit log with the right actor. Confirm the retention policy is applied at the office level and inherited by every department, contact centre and user. Confirm someone actually receives the notifications.
- **Watch out for:** Retention applies by the AGE OF THE DATA when the policy is set, so applying it late still reaches back - but any data already deleted is gone. Set it before go-live, not after.
- **Depends on / feeds:** Recordings, transcripts, legal hold, offboarding, compliance evidence.

## Step 12: Go-live verification and cutover

Prove the whole thing works before you depend on it, then switch over.

- **Prerequisite:** Steps 1-11 complete. Ports confirmed with a firm date.
- **Performed by:** Company admin, with the site and department admins testing their own areas.
- **Creates:** Creates: nothing. Confirms everything. Produces the go-live checklist evidence.
- **Verification:** see the go-live checklist at the end of the runbook. The short version: inbound works from outside, outbound works to a real external number, emergency dialling reaches the right dispatch area with the right address, out-of-hours and holiday routing fire, every user can sign in with MFA, every device registers, the audit log records changes, and the number inventory reconciles to the invoice.
- **Watch out for:** The one test that must never be skipped is an emergency call test, coordinated with the local dispatch centre - never dial the live emergency number for a test without arranging it first.
- **Depends on / feeds:** Everything.

---

# Go-live checklist

Nothing goes live until every line is ticked by a named person on a named date.
Items marked **STOP** are go/no-go: a failure blocks the cutover.

## Identity and access

- [ ] **STOP** At least two company admins exist, and both have signed in independently.
- [ ] **STOP** MFA challenges on sign-in for a non-SSO account. The MFA exception list is empty, or every entry has a named owner and an expiry date.
- [ ] Password policy or SSO-only enforcement is set, and local passwords no longer work if SSO-only was intended.
- [ ] A test user with a scoped role can reach exactly the screens intended, and no others.
- [ ] A scoped admin cannot grant a role outside their own scope.
- [ ] Session inactivity timeout is set, and someone knows where the universal-logout control is.

## Emergency calling

- [ ] **STOP** A test emergency call, arranged in advance with the local dispatch centre, reached the right centre with the right address.
- [ ] **STOP** The emergency number dials directly, with no prefix or access code, from a desk phone, the desktop app and the mobile app.
- [ ] **STOP** Every site has a validated emergency address, including floor or suite detail where the building has more than one floor.
- [ ] **STOP** Every remote worker has a personal emergency address that is their own, not a silently inherited office address.
- [ ] Contact-centre agents without a direct number are identified, and it is known and accepted which address they will present.
- [ ] Every desk phone, room phone and analogue device has been physically located and its address confirmed against the record.
- [ ] On-site notification of an emergency call is configured and a named recipient has confirmed receipt in a test.
- [ ] Where a bring-your-own carrier is used, that carrier has confirmed it provides emergency service for these numbers' locations.

## Numbers

- [ ] **STOP** All ports have a firm order commitment date from the losing carrier, or have completed.
- [ ] **STOP** The number inventory export reconciles to the numbers actually in use, with no unaccounted numbers.
- [ ] Every number shows the correct site, location and emergency capability in the export.
- [ ] Caller ID name requests have been submitted and carrier lead time has elapsed.
- [ ] The reserved-number pool is understood and the caller experience for reserved numbers is set deliberately.

## Call handling

- [ ] **STOP** An external call to the main number reaches the intended people during business hours.
- [ ] **STOP** An external call outside business hours follows the intended out-of-hours path.
- [ ] **STOP** An outbound call to a real external mobile connects with audio in both directions.
- [ ] A holiday rule has been tested by temporarily setting today as a holiday.
- [ ] Each department or queue number reaches the right team by the intended distribution method.
- [ ] Every line's timezone has been checked on the line itself, not assumed from the office.
- [ ] Any department created by duplication has had its excluded fields re-checked - retention policy, holidays, timezone, caller ID, call blocking.

## People and devices

- [ ] **STOP** Every user has signed in at least once, so no unclaimed active accounts remain.
- [ ] Invitations are arriving and not being filtered as spam; the sending domain is allowlisted.
- [ ] A sample user can call out, be called on their direct number, and reach an internal extension.
- [ ] Every device registers and can dial out.
- [ ] Analogue and life-safety endpoints - lift phones, fire panels, door entry - have been tested individually.
- [ ] Hot-desking has been tested, including that the guest session expires.
- [ ] Voicemail greetings are recorded, not left at the system default.

## Governance

- [ ] **STOP** A retention policy is set at the top level and inherited by every department, contact centre and user.
- [ ] A test configuration change appears in the audit log with the correct actor.
- [ ] Audit events are being streamed or exported somewhere that outlives the in-product window.
- [ ] Named recipients receive administrative notifications and have confirmed receipt.
- [ ] A configuration export has been taken and stored as a rollback position.
- [ ] The offboarding process is written down, including the data-export deadline and the number-quarantine rule.

---

*Sources for every step are in the Sources column of sheet `11 Setup order` in
`company-structure-reference.xlsx`.*
