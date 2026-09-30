# People, roles and admin scope: a deeper study of the two reference products

Written 2026-09-09. This EXTENDS /root/mycountrymobile-web/docs/audit-2026-09-03/appendix-c-reference-model.md
(the "appendix"). Facts already stated there are not repeated; where a row here contradicts or sharpens the
appendix, it says so. Read the appendix first for the person-owned-settings tables, the six separating rules and
the first vocabulary map.

## Sources and what rendered

| Source | Status | How cited |
|---|---|---|
| Dialpad help mirror /root/dialpad-kb/articles/*.md (918 files) | read locally, full text | `filename.md` |
| Genesys help mirror /root/genesys-kb/articles/*.txt (76 files) | read locally; these are rendered help.genesys.cloud pages | `filename.txt` |
| Genesys Platform API swagger | fetched fresh to scratchpad/genesys-swagger.json (22.9 MB, 2,179 paths, 4,922 models, 1,435 distinct permission strings); the copy at /tmp/swagger.json is the same document | `operationId` or `ModelName.field` |
| help.genesys.cloud/articles/divisions-overview | rendered via WebFetch (only one of five live pages that did) | `divisions-overview (web)` |
| help.genesys.cloud delete-a-user, deactivate-a-user, about-people-and-permissions; developer.genesys.cloud/useragentman/users | fetched, returned an empty loading shell, nothing usable | marked NOT VERIFIED where it matters |
| /root/mycountrymobile-web/docs/genesys-cloud-reference.md | read | `genesys-cloud-reference.md` |

Marking: "They do" = stated in the cited source. "I infer" = my reading; treat as a hypothesis until someone
checks it in a live tenant.

---

## 1. The user record

### 1A. Dialpad

Fields, as the product itself exposes them (union of three sources):

| Field | Where seen | Who writes it |
|---|---|---|
| target_id, type (user or room) | export-a-user-list.md | system |
| name | export; Okta First+Last combined (manage-users-with-okta-scim.md) | the person; SCIM; admin only via proxy login (use-the-enterprise-support-portal.md lists "A user's name" as proxy-editable) |
| primary_email, emails (primary + secondary) | export; change-an-email-address.md | Company/Office Admin on open sign-up; the Google/Microsoft admin on suite tenants; old address becomes a secondary and only Customer Care removes it |
| state | export: active, invited, suspended; ES portal: Active, Pending, Invited, Deleted (use-the-enterprise-support-portal.md); dashboards also mention "Cancelled" (contact-center-dashboards.md) | system, admin (delete), SCIM (suspend) |
| office_id, office, country | export; SCIM officeName / department / country attributes (scim-faqs.md) | admin at add; Company Admin on transfer |
| date_added ("invite/creation date") | export | system |
| departments, department_names | export | group admins |
| phone_numbers, fax_numbers, extension | export | admin (numbers), ES portal / CSV (extensions); SCIM cannot change number or extension (manage-users-with-okta-scim.md FAQ) |
| licenses | export; inline dropdown (manage-your-users.md); SCIM licenseType (scim-faqs.md) | Company/Office Admin, SCIM |
| office_admin, company_admin | export | see section 3 |
| cc_on-duty_status ("is the user available or unavailable in a Contact Center") | export; ES "Contact Center status" | the agent, CC admin, supervisor if granted |
| job title, language, pronouns, photo | your-dialpad-profile.md; Okta title / preferredLanguage | the person; SCIM |
| App versions, devices, SIP registration | ES portal only | system |
| Roles column | Office Settings > Users (role-based-access-control.md) | Company/Office Admin |
| Notes / changelog (proxy edits, recording changes) | ES portal | system |

They do: the export's state list is `active, invited, suspended` (export-a-user-list.md); a bug note confirms
active users once wrongly exported as suspended, so the field is real and read by customers
(whats-new-*.md, "A few users reported that active users appeared suspended after exporting the user list").

States and what each blocks:

| State | How you get there | What it blocks (they do) | Gaps (I infer) |
|---|---|---|---|
| **Pending** (admin UI label) / **Invited** (export + ES label) | Added but has not accepted the invite. ES portal: "The Pending status only applies to the user who created the account, or to the first Dialpad user. All other new team member's account state will show as Invited until they become active." (use-the-enterprise-support-portal.md). The admin UI still shows "Pending" in Account Details for un-accepted invites (add-remove-team-members.md). | Cannot be given any permission or role: "make sure that your users have accepted their emailed Dialpad invites, logged into Dialpad at least once" (add-remove-user-permissions.md). Presence icon is grey until first login (dialpad-app-presence-icons.md). Excluded from agent leaderboard and agent status widgets (contact-center-dashboards.md). If deleted while pending, "the number and account will be permanently deleted immediately and cannot be restored" (add-remove-team-members.md). | A number is already assigned and billed at add time, so I infer the number is reachable (Dialpad places a test call when a number is assigned, join-a-team.md) but rings nothing. Login is what flips Invited to Active. |
| **Active** | Accepted invite, logged in once. | Nothing. | |
| **Suspended** | Only via SCIM deprovisioning (Okta: "the user will be suspended in Dialpad and no longer use a user license... you can still search for the user and verify their status is Suspended", manage-users-with-okta-scim.md; Google: deprovisioning "will affect the user's state (active/suspended)", manage-users-with-google-workspace-scim.md). Reactivation: "As a company admin, you can now reactivate suspended users in the ES portal" (whats-new-*.md, dated after Sep 2025). | Frees the licence; hidden from the team list; excluded from leaderboards (contact-center-dashboards.md); automated call forwarding for their number is NOT available ("Can I set up automated call forwarding for suspended users? Not currently", automated-call-forwarding-for-reserved-numbers.md). | I infer login and calling are blocked, because the FAQ contrasts it with a plain Workspace removal, after which the person "is still able to place phone calls through the apps" and SCIM is recommended precisely to stop that (manage-team-accounts-faqs.md). The number appears to stay attached (it is neither in the reserve pool nor forwardable). No admin-UI button exists to suspend by hand; the appendix's "treat manual suspension as absent" still holds. |
| **Deleted** (72 h grace) | Options > Admin > Delete User, or bulk trash icon. | Number "on hold" and "cannot be reassigned" during grace; Permanently Delete frees it (add-remove-team-members.md). Leaderboard shows "(deleted)" + user ID; call history keeps name with a "deactivated" badge until retention anonymises; recordings still playable in group tabs, AI summary and transcript gone; exports drop name and email (analytics-for-deleted-users.md). Cannot delete the last user of the only office. | Licence is kept or released by an explicit choice at delete time, so the licence is not tied to the state. |
| **Anonymised** (after 72 h) | Automatic. | "Dialpad cannot access, export, or restore its associated data or records" (manage-your-users.md). | |

### 1B. Genesys Cloud

Fields (model `User`, swagger): id, name, division, chat, department, email, primaryContactInfo (RO, derived from
addresses), addresses[] (PHONE/EMAIL/SMS, one per media type incl. extension), state (RO on User), title,
username, manager, images, version (REQUIRED on update), certifications, biography, employerInfo (officialName,
employeeId, employeeType, dateHire), preferredName, routingStatus (RO), presence (RO), integrationPresence (RO),
conversationSummary (RO), outOfOffice (RO), geolocation (RO), station (RO), authorization (RO: roles, unusedRoles,
permissions, permissionPolicies), profileSkills (RO), locations (RO), groups (RO), team (RO), workPlanBidRanks (RO),
skills[] (RO, UserRoutingSkill), languages[] (RO, UserRoutingLanguage), acdAutoAnswer, languagePreference (RO),
lastTokenIssued, dateLastLogin (RO), dateWelcomeSent (RO). Custom attributes come from a schema
(users:customAttributesSchema:*), external identifiers per authority via `postUserExternalid` (directory:user:edit).

States: `User.state` enum `active | inactive | deleted` (swagger). Written two ways: `putUserState` (PUT
/users/{id}/state, directory:user:edit) with body `UserState {state, version, stateChangeReason, stateChangeDate}`
where stateChangeReason is `Voluntary | Seasonal | Leave | Performance | Conduct | Unknown`; or `patchUser` with
`UpdateUser.state`, which "can be used to restore a deleted user or transition between active and inactive. If
specified, it is the only modifiable field." Reading the state change record needs `directory:userStateChange:view`
(getUserState) - a separate permission from viewing the user.

What each state blocks, from the API only (help pages on delete/deactivate did not render - NOT VERIFIED beyond this):

| State | They do (swagger) | I infer |
|---|---|---|
| **inactive** | `CreateUser.state`: "If not specified, state will be Active if invites are sent, otherwise Inactive." So Inactive is also the "created, not yet invited" state, the analogue of Dialpad's Invited. `getUsers` defaults to `state=active` (enum active/inactive/deleted/any), so inactive users vanish from the default directory listing. Analytics views hide them unless "Include inactive users" is ticked (agents-interactions-detail-view.txt, agents-queues-detail-view.txt, campaign-performance-detail-view.txt). | Cannot log in and is not routed to; reactivation is one PATCH. Because CreateUser starts users Inactive when no invite is sent, an org can pre-load its directory and turn people on later. |
| **active** | default | |
| **deleted** | `deleteUser` (admin, directory:user:delete or directory:organization:admin) is a state change, not a purge: `getUser` accepts `state=deleted` and `UpdateUser.state` restores. Analytics: "Include deleted users" filter. `Group.state`, `RoutingSkill.state` and `UserRoutingSkill.state` carry the same tri-state, so the whole directory is soft-delete by convention. | No grace-period purge is visible in the API (unlike Dialpad's 72 h). What happens to grants/skills/queue membership on delete is not stated anywhere I could read. |

Optimistic locking: `User.version` is REQUIRED on PATCH ("The current version can be obtained with a GET on the
user before doing a PATCH"). Dialpad has nothing like it. I infer this matters once several admins share one
People screen.

---

## 2. Lifecycle flows

### 2A. Dialpad

**Add (manual).** Office Settings > Users > Add User; email must be in the company domain or picked from the
Google/M365 directory; pick a suggested or unassigned number; confirm billing; invite email; "Pending" until
accepted; Options > Admin > Resend Invite (add-remove-team-members.md). Anyone can also invite from the app:
Recents > Invite your team (same article). Every user, admins included, consumes a licence; a duplicate add of an
existing person is de-duplicated server-side with no charge (manage-team-accounts-faqs.md). Users cannot add
themselves; on suite tenants they can request to join and "All office admins will then receive an email"
(manage-team-accounts-faqs.md; join-a-team.md).

**Bulk add.** ES portal only: office page > Add User via CSV (use-the-enterprise-support-portal.md). Bulk
extension CSV (target_key, extension) and bulk device CSV exist there too, both gated by "special permissions"
from Customer Care; "Target Must Exist: The target (User, Room, etc.) must be active in the system" - so an
invited user cannot receive an extension by CSV.

**SCIM.** Okta, Google Workspace, Microsoft Entra, JumpCloud (manage-users-with-*.md, microsoft-azure-scim.md).
Rules that matter for a people model:
- Office is chosen by `officeName` / `physicalDeliveryOfficeName` / `department`, falling back to `country`, then
  "the best matching office we can add"; the fallback behaviour is configurable in SCIM Configuration Settings
  (scim-faqs.md).
- Number is auto-assigned from the reserved pool, else by the office's area code (scim-faqs.md); "Contact Center
  users don't automatically get a direct number (DID)".
- `licenseType` sets the licence (values dialpad_talk, dialpad_lite, dialpad_support, dialpad_sell, dialpad_tfb -
  manage-users-with-okta-scim.md); Entra does not support the attribute; updating the attribute later swaps the
  licence.
- Deprovision = suspend, not delete (see 1A). Entra syncs "approximately every 40 minutes"; Dialpad "does not
  support group renames" from Entra (microsoft-azure-scim.md).
- SCIM cannot set number or extension (manage-users-with-okta-scim.md FAQ).
- Enabling SCIM needs "Super Admin or Company Admin" and an API key from Company Settings > Authentication.

**Delete / restore.** Covered in the appendix; additions: the delete dialog offers a usage export first and a
keep-or-remove-licence choice (add-remove-team-members.md); after deletion the number sits in Reserved Numbers
with "who the number was last for, in what office, and the date it was unassigned" (manage-your-users.md), a
maintenance fee applies (swap-reassign-numbers via grep: "there is a fee to maintain numbers in your reserved
pool"), and an office-level switch forwards calls to a deleted member's number to the Main Line or a shared line;
that forwarding "will be disabled" the moment the number is reassigned (automated-call-forwarding-for-reserved-numbers.md).
Deleting then re-inviting is the sanctioned way to wipe a person's analytics before an email change
("Once an account has been deleted, any call metrics on your analytics page will reset", change-an-email-address.md).

**What deletion does to each attachment (Dialpad):**

| Attachment | On delete (72 h) | On permanent delete / after 72 h | Source |
|---|---|---|---|
| Number | on hold, not reassignable, optional auto-forward | to Reserved Numbers, reassignable | add-remove-team-members.md; automated-call-forwarding-for-reserved-numbers.md |
| Licence | admin chooses keep (billed) or remove | same | add-remove-team-members.md |
| Analytics | stats kept, name replaced by "(deleted)" + ID | same, until retention anonymises | analytics-for-deleted-users.md |
| Call history / recordings | visible with "deactivated" badge; recordings playable; AI summary + transcript gone | removed when retention passes | analytics-for-deleted-users.md |
| Exports | name and email stripped, metrics intact | same | analytics-for-deleted-users.md |
| Group memberships (operator/agent) | NOT DOCUMENTED | | |
| Skill ratings | NOT DOCUMENTED | | |
| WFM record | "Agents are 'soft deleted'... data is preserved and available in exports" | | add-wfm-agents.md |

**Transfer between offices** and **licence change** are in the appendix. One sharpening: "Regional and Office
admins can only manage contact centers they're part of" (assign-agents-to-contact-centers.md), so bulk role/skill
edits from the Users page are filtered by the admin's own memberships, not only by office.

### 2B. Genesys Cloud

**Create.** `postUsers` (directory:user:add) with `CreateUser {name*, email*, divisionId*, department, title,
addresses, password, state}`. Division is mandatory at birth. If the password step fails, `postUserPassword`
(directory:user:setPassword) retries it. `postUserInvite` (admin | directory:organization:admin |
directory:user:setPassword) "Send an activation email to the user"; `dateWelcomeSent` records it. So the same
permission that lets you set someone's password lets you re-send their welcome mail - I infer because both are
"take over this person's credentials" acts.

**Bulk.** No bulk-create endpoint exists in the swagger. What is bulk: `patchUsersBulk` (acdAutoAnswer only, max
50, directory:user:edit), `putUsersPresencesBulk` (presence:userPresence:edit), skills bulk PUT/PATCH (max 50 per
user), role grants bulkadd/bulkremove/bulkreplace per subject and `postAuthorizationRole` (many subjects and
divisions onto one role), division move `postAuthorizationDivisionObject` (USER type, list of IDs; note the
operation carries no x-inin-requires-permissions), queue members `postRoutingQueueMembers` (up to 100). I infer the
admin UI's CSV import exists but it is not a public API surface - the help page did not render.

**SCIM.** `postScimV2Users` requires directory:user:add + authorization:grant:add + authorization:grant:delete +
routing:skill:assign + routing:language:assign + telephony:extension:assign; `putScimV2User`/`patchScimV2User` the
same set plus directory:user:edit and directory:user:setPassword; `deleteScimV2User` needs directory:user:delete.
The model `ScimV2User` carries `active` (boolean), `roles[]`, `phoneNumbers`, `password`, and the enterprise
extension carries `division`, `department`, `manager`, `employeeNumber`, `dateHire`; `groups` is read-only on the
user ("may only be updated using the GROUPS resource endpoint"). They do: one SCIM write can set identity, division,
roles, skills, languages and extension in a single call, which is why the permission list is that long. I infer
`active=false` maps to state=inactive (deprovision = deactivate), mirroring Dialpad's suspend.

**Delete / restore.** `deleteUser` then `patchUser {state: "active", version}` or `putUserState`. Reason codes
(Voluntary, Seasonal, Leave, Performance, Conduct, Unknown) are the only "why" field in either product. What
happens to grants, skills, queue membership and licence on delete: NOT VERIFIED (help page empty). What the
model implies: licences are carried by roles ("When you assign a role to a Genesys Cloud user, you are also
assigning the license", about-roles-permissions.txt), so a deleted user who keeps grants would keep consuming a
licence; I infer the platform drops or ignores grants on delete, but could not confirm.

**Move division.** `postAuthorizationDivisionObject` with objectType USER; "Each object belongs to exactly one
division" (divisions-overview web).

---

## 3. The roles model in depth

### 3A. Dialpad

**Built-in tiers and their exact verbs** (admin-permissions-in-dialpad.md unless noted). The appendix has the
one-line summary; here is the delta each tier adds over the one below it.

| Tier | Verbs the tier adds | Verbs it explicitly lacks |
|---|---|---|
| Company Admin | Update company CNAM; Proxy login to users' accounts; assign Regional Admins; company-wide analytics, recordings and transcripts; add offices (via Sales/Care); transfer users and licences between offices (manage-your-users.md); Company Admin creation; SSO/SCIM keys (manage-users-with-okta-scim.md); export the company-wide user list (export-a-user-list.md) | nothing in-product; carrier changes go to Customer Care |
| Regional Admin | Office Admin verbs in a chosen set of offices; can move licences between offices (whats-new); "Regional admins can only view users in their assigned office and any offices granted access by the Company Admin" (restricted-internal-search.md) | cross-office user search unless Customer Care enables it (admin-types-in-dialpad.md) |
| Office Admin | Add/remove team members; buy devices; make Co-Admins; enable and configure integrations; add failover numbers; Coaching Teams (assign coaches/trainees, recording/AI/dispositions); office analytics; all Main Line / Department / Contact Center configuration verbs; create custom off-duty statuses (custom-off-duty-status.md); Global Contact Center Settings by default (global-contact-centers-settings.md); create Contact Centers (admin.md) | "can't change your personal profile"; cannot set global DND; can only manage contact centres they are part of for bulk role/skill edits (assign-agents-to-contact-centers.md) |
| Department Admin | For their departments: numbers, fax, operators and phones, call handling, hours, hold music; dept analytics, recordings, transcripts; assign operators; grant operators Department Admin; toggle operator Active; listen, whisper, barge (working-as-a-department-administrator.md) | user identity (email, licence, office); global DND |
| Contact Center Admin | For their CCs: assign agents and admins, call/queue handling, hours, hold music, AI Playbooks; CC analytics, recordings, transcripts; change agent global status by default (manage-a-contact-center.md); everything a Supervisor can (assign-agents-to-contact-centers.md) | office-level settings unless given "multi contact center settings access" (global-contact-centers-settings.md); "Regional and Office admins can only manage contact centers they're part of" applies to CC admins by construction |
| Contact Center Supervisor | Listen In; Barge In/Take Over; set agents available/unavailable (only if enabled: "By default, these permission settings are enabled for Contact Center Admins and disabled for Contact Center Supervisors", manage-a-contact-center.md); view CC analytics; access CC recordings; dashboard and alerts (assign-agents-to-contact-centers.md); assign calls if enabled; see scorecard details if enabled; toggle agent Active if enabled (working-as-a-contact-center-supervisor.md) | every configuration verb; must already be an agent of that CC |
| Coaching Team Coach | Listen/Barge/Take Over; Real Time Assist Cards; Custom Moments; trainees' recordings; join live meetings; AI Playbooks | needs a Sell licence to be appointed |

Standard (non-admin) roles: Analytics Manager, Call QA Analyst, Conversation Design Manager, User Manager, plus
"Admin" with a Company / Office / Regional scope picker (role-based-access-control.md). Enterprise only. The
verbs in each are prose in that article, not permission lists; User Manager = "user management, phone
assignments, and department operations".

**Can one person hold several roles?** They do: the Roles column is multi-select ("Check the box(es) beside the
role(s) you want to assign"); an agent can be Supervisor or Admin in some contact centres and plain agent in
others, across up to 100 CCs and across offices (assign-agents-to-contact-centers.md); a user "can be assigned
multiple policy" in CC Access Control (role-based-access-control-for-contact-centers.md); "Admins can add Admin
Privileges to as many individual users as they like" (admin-types-in-dialpad.md).

**Custom roles.** "Custom roles are not supported at this time." (role-based-access-control.md). The nearest
thing is an ES-portal User Policy: a named set of the 38 CC permission sets scoped to Company, Office or one
Contact Center by Target Key; policy edits apply instantly to everyone holding it; deleting a policy strips the
permissions and the policy can be restored; "Are there change logs for a user policy? Not yet"
(role-based-access-control-for-contact-centers.md).

**Permission granularity, ten real strings** (role-based-access-control-for-contact-centers.md):
`ANALYTICS`, `SUPERVISOR_SETTINGS_WRITE`, `NUMBERS_SETTINGS_WRITE`, `AGENTS_ADMINS_MANAGE_AGENTS_WRITE`,
`AGENTS_ADMINS_SKILL_LEVEL_WRITE`, `BUSINESS_HOURS_WRITE`, `CALL_ROUTING_HOURS_WRITE`, `HOLIDAY_HOURS_WRITE`,
`AUTO_CALL_RECORDING_AND_TRANSCRIPTION_WRITE`, `CONVERSATION_HISTORY_WRITE`, `SCORECARD_GRADING_WRITE`,
`AGENT_SETTINGS_WRITE`. Pattern: `<screen-section>_WRITE`, one string per settings card of the Contact Center page,
no self/other split and no read-only variant except ANALYTICS. Only 24 of the advertised 38 are documented.

Below the policy layer sit per-person **privileges** on the Users row: scorecard access (all CCs / all coaching
teams / CC-office), proxy access, international service, multi Contact Center Settings access
(add-remove-user-permissions.md; global-contact-centers-settings.md), and per-group **agent settings** that
apply to every agent of the group and "cannot be specified on an individual basis" (manage-a-contact-center.md).

**Default role for a new user.** None. A new user has a licence type and nothing else; whether they may change
their own settings comes from office toggles and any Company/Office User Settings Policy (user-settings-policies.md).
The first sign-up is Company Admin automatically; on open sign-up tenants Company Admin status for multi-office
management is enabled by Customer Care (add-and-manage-multiple-offices.md).

**Who may assign or change roles / make an admin** (add-remove-user-permissions.md; role-based-access-control.md;
assign-agents-to-contact-centers.md; working-as-a-department-administrator.md; add-and-manage-multiple-offices.md):

| Target role | Who can grant it | Where |
|---|---|---|
| Company Admin | Company Admin only | My Company > Administrators (or Access Control > Admins and Managers) |
| Regional Admin | Company Admin | My Company > Administrators > Options > Make Regional Administrator > Select Offices; "Change Offices" later |
| Office Admin | Company or Office Admin | Users row > Options > Admin > Add admin privileges; bulk "Manage user roles"; Roles column |
| Analytics Manager / Call QA Analyst / Conversation Design Manager / User Manager | Company or Office Admin (Enterprise) | Roles column or Access Control > Roles > Assign (choose office(s) first) |
| Department Admin | Company or Office Admin; a Department Admin can promote operators of their own department | Department > Operators |
| Contact Center Admin / Supervisor | Company, Office or Contact Center Admin; target must already be an agent | CC > Agents & Admins > Options > Make Admin / Make Supervisor; bulk from Users > Options > Groups > Manage contact centers > Role and skill |
| Coach / Trainee | Company, Office or CC Admin holding a Sell licence | Coaching team |
| CC Access Control user policy | Company Admin in ES portal | ES > Users > User Policies (+ Target Key) |
| Precondition for all | target accepted the invite and logged in once | |

**Self vs other.** Dialpad has no self/other permission pair on the admin side; it has paired checkboxes on the
data side (own recordings vs all recordings, delete own vs delete all: agent-permission-changes.md) and one
asymmetry on the admin side: to see calls in Monitor All Contact Centers, "an Office or Company Admin must
specifically grant themselves the administrator permission in each Contact Center they belong to"
(admin-permissions-in-dialpad.md). I infer the rule: office-level admin does not imply group-level membership;
group visibility must be joined explicitly, even for the top admin.

### 3B. Genesys Cloud

**Built-in (default) roles named in the mirror** (about-roles-permissions.txt, roles-permissions-for-authorized-users.txt,
outbound-dialing-roles-permissions.txt):

| Default role | What the article says |
|---|---|
| Employee | "has the lowest level of permissions and is automatically assigned to all users when they are added to an organization. This role cannot be removed from an organization." Example permissions: Read organization, Edit own profile, Edit own location; licence: Collaborate |
| Admin | "permissions to make any changes... automatically assigned to whoever sets up the organization" |
| Master Admin | "all the permissions that are necessary for a user or group to administer your organization"; commonly given to partner users |
| People Admin | "exists only in organizations created after June 1, 2022" (no verb list in the mirror; I infer directory:user:* + authorization:grant:*) |
| User; Supervisor | renamed from "PureCloud User / Engage User" and "PureCloud Supervisor / Engage Supervisor" for orgs created before 2020; contents not in the mirror |
| Telephony Admin | "Configure and manage Edge devices; Manage phones, numbers, and call routing"; licence: Associate |
| Quality Evaluator | evaluation forms, evaluation audit trail, view and annotate recordings, recording audit trail, encryption keys; licence: Genesys Cloud CX 3 |
| Outbound Admin / Outbound Agent | Outbound > * (Admin gets all CRUD incl. Campaign Start/Stop/Recycle; Agent gets Contact Edit/View and Dnc Add) |
| Trusted External User; Authorized User Admin | minimum permissions for cross-org (partner) users: Authorization > Org Trustor > View, Org Trustee User > View; only in orgs created on/after 17 May 2017, else build a custom role |

API side: roles are `DomainOrganizationRole {name, description, permissions[], permissionPolicies[],
defaultRoleId, default, base, baseLicense, addonLicenses, userCount, unusedPermissions (RO), roleNeedsUpdate}`.
`postAuthorizationRolesDefault` "provides the org with default roles... When not using force=true, it only adds
the default roles not configured for the org; it does not overwrite roles. Using force=true, you can restore all
default roles. This does not have an effect on custom roles." `getAuthorizationRoleComparedefaultRightRoleId`
diffs any role against its default. `patchAuthorizationRole` exists only "for needsUpdate Field" - i.e. the
platform flags default roles that have drifted when Genesys ships new permissions (about-roles-permissions.txt:
"Genesys Cloud adds the latest new permissions to default roles via periodic updates").

**Can one person hold several roles?** They do: "Assign one or more roles to an individual"
(assign-roles-divisions-licenses-and-add-ons.txt); `AuthzSubject.grants[]` is a list; `UserAuthorization.roles[]`.
Roles can also be inherited from a group (`Group.rolesEnabled`; bulkreplace "will not remove grants that are
inherited from group membership").

**Custom roles.** Yes: `postAuthorizationRoles` (authorization:role:add), edit/delete likewise; the article's
worked example is a "Content Manager" role with one admin permission. Warning they give: "recommends against
using wildcard permissions in custom roles" because new billable permissions would silently join them.

**Permission granularity, ten real strings from the swagger** (each verified as an `x-inin-requires-permissions`
value on at least one operation): `directory:user:add` (postUsers), `directory:user:edit` (patchUser,
putUserState, postUserExternalid), `directory:user:delete` (deleteUser), `directory:user:view` (postUsersSearch),
`directory:user:setPassword` (postUserPassword, postUserInvite), `directory:userStateChange:view` (getUserState),
`directory:userProfile:edit` (putUserProfileskills), `directory:organization:admin` (fallback on most user
writes), `authorization:grant:add` / `authorization:grant:delete` (postAuthorizationSubjectDivisionRole /
delete...), `authorization:role:add|edit|delete|view`, `authorization:division:add|edit|delete`,
`authorization:audit:view`, `authorization:license:view`, `authorization:settings:edit`,
`routing:skill:assign` (ALL on postUserRoutingskills), `routing:language:assign`, `routing:queueMember:manage`,
`routing:queue:join`, `presence:userPresence:edit` (putUsersPresencesBulk), `presence:presenceDefinition:edit`,
`telephony:extension:assign`, `telephony:phone:assign`, `telephony:station:disassociate` vs
`telephony:station:disassociateSelf`, `oauth:token:delete`, `mfa:verifier:view|edit|delete`.
The full directory: family is 15 strings; authorization: is 33; presence: is 14.

The help mirror also names permissions that do NOT appear on any API operation: "UI > Supervisor Status Control >
View", "UI > Supervisor Queue Details > View", "Routing > Agent > Onqueue", "UI > Supervisor activity > View"
(change-an-agents-status.txt, status-timer-for-agents.txt, supervisor-activity-overview.txt). They do exist as
permission strings (the `ui:` domain is absent from the swagger's per-operation list); I infer they gate screens
and menu items in the web client rather than endpoints - a second, coarser layer on top of the API layer.

**Default role for new users.** Employee, always, non-removable (about-roles-permissions.txt). The swagger
confirms self-service endpoints need no permission at all (getUsersMe, postUsersMePassword, putUserRoutingstatus,
patchUserPresence, putUserOutofoffice), which is what "Edit own profile" costs in practice.

**Who may assign or change roles.** Anyone whose role carries Authorization > Grant > Add (plus Grant > View and
Role > View to see the pickers) (assign-roles-divisions-licenses-and-add-ons.txt). No separate "make an admin"
gate: Admin and Master Admin are roles like any other, so I infer that anyone with grant:add in the right
division can create another admin. Two guardrails they document: "If the Division-Aware Role Management setting
is enabled at the organization level, then admins must have the relevant permission on a per-division basis to
provide role grants"; and "The license that each role uses corresponds to the most expensive permission
assigned to the role" - so granting a role can raise the person's licence tier, and "If a role does not meet the
user's existing license assignment, administrators can update the user to the appropriate license".

Ways to assign: person-first (Edit Person > Roles tab > Assigned toggle + Divisions box) or role-first (Roles >
Change Membership) where the picker offers Search, By Group, By Division, Reports To, Location
(assign-roles-divisions-licenses-and-add-ons.txt). API: `postAuthorizationSubjectDivisionRole`,
`postAuthorizationSubjectBulkadd/Bulkremove/Bulkreplace`, `postAuthorizationRole` (role-first bulk),
`putAuthorizationRoleUsersAdd/Remove` (legacy, no division), `postAuthorizationDivisions` needs BOTH
authorization:division:add and authorization:grant:add (creating a division implies granting into it).

**Self vs other** (all swagger): `postUsersMePassword` (no permission, needs oldPassword) vs `postUserPassword`
(setPassword); `telephony:selfStationAssociation:*` vs `otherStationAssociation:*`; `station:disassociateSelf` vs
`station:disassociate`; `getUsersMeVerifiers` vs `getUserVerifiers` (mfa:verifier:view); `voicemail:userPolicy:viewOther`;
presence PATCH on self free vs `presence:userPresence:edit` for others; `routing:queue:join` (self) vs
`routing:queueMember:manage` (others). Also in help: a supervisor's logout of an agent disassociates the station
only with `Telephony > Station > Disassociate`, while the agent's own logout needs `Disassociate Self`
(log-an-agent-out-of-genesys-cloud.txt).

---

## 4. Admin scope

### 4A. Dialpad: what each admin may do to a PERSON record

| Action on a person | Company Admin | Regional Admin | Office Admin | Department Admin | CC Admin | CC Supervisor | Coach | Source |
|---|---|---|---|---|---|---|---|---|
| Rename | only via proxy login (must hold proxy access; logged in Notes) | same | same | no | no | no | no | use-the-enterprise-support-portal.md; manage-your-users.md |
| Change email | yes (open sign-up) | yes, own offices | yes | no | no | no | no | change-an-email-address.md |
| Change licence | yes | yes | yes (inline dropdown) | no | no | no | no | manage-your-users.md |
| Change role (see 3A table) | all incl. Company Admin | Office-Admin powers in chosen offices | Office Admin + 4 roles + group admins | Dept Admin for own operators | CC Admin / Supervisor for own CC | no | no | add-remove-user-permissions.md; assign-agents-to-contact-centers.md |
| Move office | yes (Advanced/Premium) | not stated | no | no | no | no | no | manage-your-users.md |
| Delete / restore | yes | yes | yes | no | no | no | no | add-remove-team-members.md |
| Suspend | nobody by hand (SCIM); reactivate in ES portal (Company Admin) | | | | | | | okta-scim; whats-new |
| Assign number / extension / desk phone | yes | yes | yes | numbers for the department line only | numbers for the CC line only | no | no | add-remove-user-permissions.md; admin-permissions-in-dialpad.md |
| Make agent / operator | yes | yes | yes | operators of own dept | agents of own CC | no | no | same |
| Change global duty status (Available/Off Duty) | as CC Admin of that CC | same | same | no | yes by default | only if granted (office setting or per-CC) | no | manage-a-contact-center.md; working-as-a-contact-center-supervisor.md |
| Toggle per-group Active | in departments as Office Admin; in CCs as CC Admin | same | yes for departments | yes, own dept | if permission enabled | if permission enabled | no | working-as-a-department-administrator.md; working-as-a-contact-center-supervisor.md |
| Global DND | never | never | never | never | never | never | never | working-as-a-department-administrator.md |
| Change skill rating | yes | own CCs only | own CCs only | no | yes ("Rate your agents") | no (no configuration verbs) | no | skills-based-call-routing.md; assign-agents-to-contact-centers.md |
| Grant proxy / international / scorecard privileges | yes | yes | yes | no | no | no | no | add-remove-user-permissions.md |
| Set retention per user | yes | yes | yes | no | no | no | no | add-remove-user-permissions.md |
| Unlock account (MFA) | yes | yes | yes | no | no | no | no | appendix (mfa.md) |

Regional admin specifics: created only by a Company Admin from My Company > Administrators; scope is a chosen
office set that can be changed later ("Change Offices"); their user visibility follows restricted-internal-search
rules; cross-office search is a Customer Care switch (add-and-manage-multiple-offices.md; admin-types-in-dialpad.md;
restricted-internal-search.md). They do: "Company and regional admins can monitor multiple offices and contact
centers at once" (real-time monitoring, whats-new).

Supervisor vs CC Admin vs Coach in one line each (assign-agents-to-contact-centers.md; admin-permissions-in-dialpad.md):
Supervisor = "all the access as an agent... with the ability to utilize coaching metrics like Listen In, Barge In,
and Take Over, as well as access the dashboard and set alerts"; Admin = "everything that a Contact Center
Supervisor can do, as well as edit Contact Center settings"; Coach = Supervisor-style live verbs plus authoring
(RTA cards, Custom Moments, Playbooks) over a Coaching Team, appointed only by an admin holding a Sell licence.
The Supervisor's writes on people are each individually switchable per contact centre: change agent status,
change Active, assign calls, see graded scorecards, and can be removed entirely ("Disable the ability for
supervisors to change agent's DND status") (manage-a-contact-center.md).

### 4B. Genesys: divisions

They do (divisions-overview web; swagger):
- A division is "a method to group and segregate objects but keep them inside the same organization"; up to 50 per
  org; "Each object belongs to exactly one division"; users, queues, flows, skills (`RoutingSkill.division`),
  secondary statuses, presence definitions, teams, campaigns, schedules, extensions, external contacts, wrap-up
  codes, scripts, data tables all carry one.
- **Home division**: "Every organization includes one mandatory Home division that cannot be deleted but can be
  renamed"; `AuthzDivision.homeDivision` is read-only ("Cannot be modified and any supplied value will be
  ignored"); `getAuthorizationDivisionsHome` returns it; new objects default to it ("Select a Division or accept
  the default Home division", create-preview-campaign.txt). A deleted division is soft (getAuthorizationDivisionsDeleted,
  postAuthorizationDivisionRestore).
- **A grant is a triple**: `AuthzGrant {subjectId, division, role, grantMadeAt}`, written by
  `postAuthorizationSubjectDivisionRole`. Users "can have a role for more than one division"; "A supervisor might
  access only one division while managers access multiple divisions" (web). `SubjectDivisions {subjectIds[],
  divisionIds[]}` and `RoleDivisionGrants {grants: [{roleId, divisionId}]}` are the bulk shapes.
- **Which division counts**: the object's, not the admin's. Example in the mirror: "if Agent A belongs to the home
  division, Agent A's supervisor must have the Scorecard view all permission with access to the home division"
  (supervisor-activity-overview.txt). Permissions carry `divisionAware` (DomainPermission) and only those are
  filtered; "View permission enforcement only applies to skills assigned to a division" (getRoutingSkills) and
  likewise for presence definitions (getPresenceDefinitions).
- **Asking the question the UI needs**: `getAuthorizationDivisionspermittedPagedMe` "Returns which divisions the
  current user has the given permission in" - a purpose-built endpoint for greying out buttons.
- Division-aware role management is an org setting (`getAuthorizationRolesSettings`/`putAuthorizationRolesSettings`,
  authorization:settings:edit) that, when on, makes granting itself division-scoped
  (assign-roles-divisions-licenses-and-add-ons.txt).

I infer the mapping: Dialpad's Office is both a place and a scope; Genesys's Site is the place and Division is
the scope, and the user's own division is simply the division of the User object. There is no "user is admin of
division X" record separate from "user holds role R in division X".

---

## 5. Skills

### 5A. Dialpad

They do (skills-based-call-routing.md; set-call-routing-rules-for-contact-centers.md; assign-agents-to-contact-centers.md):
- One number per agent per contact centre, 0-100, "By default, all agents start with a rating 100"; set from the
  contact centre's Call Routing panel under routing type "Skills-based" via "Rate your agents"; "If multiple agents
  share the same rating, Dialpad routes a call to the agent with the longest idle time"; routing "from the highest
  to the lowest skill level", agents "called individually".
- No named skills, no per-skill proficiency, no language dimension, no minimum threshold: the rating only orders
  agents within that one queue. Other routing types: Fixed order, Round robin, Random, Simultaneous (EAP).
- Who edits: the Contact Center Admin (it lives in CC settings); Office/Company Admin; via CC Access Control the
  permission set `AGENTS_ADMINS_SKILL_LEVEL_WRITE`; in bulk from Users > Options > Groups > Manage contact centers
  > "Role and skill" (Regional/Office admins only for CCs they belong to). WFM has its own separate skill
  assignment (assign-skills-to-wfm-agents.md) that "doesn't sync".
- Supervisors: not listed anywhere as able to rate; the Supervisor article has no configuration verbs. I infer a
  Supervisor can only get it through an ES-portal user policy containing AGENTS_ADMINS_SKILL_LEVEL_WRITE.

### 5B. Genesys

They do (swagger; create-queues.txt):
- Skills and languages are org objects with a division and tri-state (`RoutingSkill`, `Language`); creating them
  needs routing:skill:manage (or routing:skill:create / routing:language uses skill:manage), deleting
  routing:skill:manage | routing:skill:delete, moving division routing:skill:update.
- Per user: `UserRoutingSkill.proficiency` "A rating from 0.0 to 5.0 that indicates how adept an agent is at a
  particular skill. When 'Best available skills' is enabled for a queue... ACD interactions in that queue are
  routed to agents with higher proficiency ratings." Languages identical ("how fluent"). Each user-skill has its
  own state (active/inactive/deleted), so a skill can be switched off without losing the rating.
- Queue side: `Queue.skillEvaluationMethod` NONE | BEST | ALL; `Bullseye.rings[].actions.skillsToRemove` relaxes
  requirements ring by ring; `SkillGroup.skillConditions` (routing and language conditions combined with And/Or/Not)
  build dynamic member groups; "you can manage expansion by creating skill expression groups defined with the same
  skills but with varying levels of proficiency" (create-queues.txt); skill expressions have a validate endpoint
  (genesys-cloud-reference.md).
- Who edits a person's skills: `routing:skill:assign` (required as ALL on postUserRoutingskills,
  putUserRoutingskill, deleteUserRoutingskill); languages accept routing:skill:assign OR routing:language:assign;
  bulk PUT replaces, PATCH merges, max 50; SCIM writes need the same. Profile skills ("what I say I know") are a
  different object under directory:userProfile:edit and never route.
- Supervisors: only if their role includes routing:skill:assign; the default Supervisor role's contents are not
  in the mirror - NOT VERIFIED. I infer it does not, because the supervisor articles list presence and logout
  permissions and never skill assignment.

Contrast, in one sentence: Dialpad ranks people inside a queue; Genesys tags people with things they can do and
lets each queue decide how strictly to match.

---

## 6. Presence and duty

### 6A. Dialpad: the availability ladder (top = silences most)

| Rung | What it silences | Who may set it | Source |
|---|---|---|---|
| Global DND (+ timer 30 min to 1 week; Auto DND) | direct calls, Main Line and Department calls; since Feb 2024 NOT Contact Center calls | the person only; "Admins cannot control a user's global DND status"; blocks admins from toggling the person's department Active | set-do-not-disturb-mode.md; agent-global-dnd-and-personal-working-hours-behavior-change.md; working-as-a-department-administrator.md |
| Personal Working Hours | Department and Main Line ringing outside the hours, not Contact Centers | the person; lockable by policy | agent-global-dnd-...md |
| Availability: On Duty / Off Duty (one switch for all CCs) | every Contact Center | agent; automatic on missed/declined call and on Missed Calls Limit; CC Admin by default; Supervisor if granted; blockable per CC ("Allow agents to change their availability", default on) | call-center-dnd-vs-off-duty-toggle.md; manage-a-contact-center.md; working-as-a-contact-center-agent.md |
| Custom Off Duty status (Lunch, Company Event...) | same as Off Duty, with a reason | agent picks; Office Admin defines the list per office; supervisors read it on the Agents tab | custom-off-duty-status.md |
| Busy (from Global CC "Do not route contact center calls to agents if they're..." on direct calls / meetings) | Contact Center calls while on a non-CC call or meeting; no wrap-up; reverts automatically | office-level policy, not the person | global-contact-centers-settings.md |
| Per-CC Active toggle / per-CC DND ("Available - Do Not Disturb") | that one Contact Center or Department | agent; Department/Office Admin for departments; CC Admin/Supervisor for CCs when the permission is enabled; "You can only change the Active state of an agent in Contact Center if you are a Contact Center Admin or Supervisor for that Contact Center" | working-as-a-contact-center-supervisor.md; working-as-a-department-administrator.md |
| Occupied / Wrap Up / Receiving a Call | transient; agent cannot change availability while ringing or on a call; "next pending status" is shown | system | working-as-a-contact-center-supervisor.md; working-as-a-contact-center-agent.md |

The five global statuses supervisors see: Available, Occupied, Wrap Up, Busy, Off Duty; the row list also shows
In a Meeting, On a Call, Receiving a Call, Available - Do Not Disturb, Off Duty, and each custom off-duty name;
default sort "Agents on call" (working-as-a-contact-center-supervisor.md). Presence icon colours: green available,
red unavailable (on a call / meeting / DND), yellow busy (calendar meeting), grey never logged in
(dialpad-app-presence-icons.md).

Who may change another person's state, precisely (manage-a-contact-center.md; working-as-a-contact-center-supervisor.md):
- Office Settings > Contact Center Administrator Settings holds the office default: enabled for CC Admins,
  disabled for Supervisors; per-CC Advanced Settings can override either way ("Disable the ability for supervisors
  to change agent's DND status").
- When enabled, the change is made from the CC's Agents tab or Monitor voice, singly or in bulk.
- Global DND: nobody. Personal working hours: nobody (policy can only lock them).

### 6B. Genesys

They do (presence-status-and-activity-indicators.txt; agent-presence-status-and-activity-indicators.txt;
add-secondary-statuses-primary-status.txt; change-an-agents-status.txt; swagger):
- Two independent axes. **Presence** (primary status) is org vocabulary mapped to a systemPresence enum
  `Available, Away, Busy, Offline, Idle, OnQueue, Meal, Training, Meeting, Break` (OrganizationPresenceDefinition);
  the help lists the user-facing set as Available (green), Busy (red), Away (yellow), Break, Meal, Training
  (yellow), Meeting (red), Out of Office (pink), Offline (grey). **Routing status** is `OFF_QUEUE, IDLE,
  INTERACTING, NOT_RESPONDING, COMMUNICATING` (RoutingStatus.status), set by `putUserRoutingstatus` (no permission
  for self).
- Each primary status has a routing consequence: Busy, Meeting, Break, Meal, Training, Out of Office send calls to
  voicemail; Away consults the "Direct-To-Voicemail non-ACD Communicate Call Statuses" org setting; Available "not
  available for calls or chats from a queue" until On Queue. Login default is Available; screen lock forces Away
  unless On Queue or in a "secondary available status"; reconnect under 60 s restores the prior status; going Off
  Queue "reverts to its previous state"; Out of Office survives logout.
- **Reason codes = secondary statuses**: up to 30 active per primary status, 32 characters, each assigned to one
  division or All divisions; need Admin role + Presence > Presence Definition > Edit; deactivate rather than
  delete; translatable. Seeing them needs presence:presenceDefinition:view in your division.
- Not Responding: after a decline or timeout the agent stays On Queue but receives nothing "until they make
  themselves eligible for interactions again, choose another status, go Off Queue, or log out".
- Who changes another person's state: Presence > User Presence > Edit plus Directory > User > View, Routing >
  Queue > View, the analytics view permissions and UI > Supervisor Status Control > View; from seven named
  supervisor views; setting a user status while On Queue also sets Off Queue; Out of Office cannot be set for
  someone else (change-an-agents-status.txt). Bulk: `putUsersPresencesBulk`. Log-out of an agent: OAuth > Token >
  Delete, and only after moving them Off Queue (log-an-agent-out-of-genesys-cloud.txt).
- Queue activation: "Managers can activate and deactivate queues for agents who are already members of those
  queues"; agents can do it themselves (activate-agents-on-queues.txt) - API `routing:queue:join` vs
  `routing:queueMember:manage`. `PresenceSettings.requestingOffQueueEnabled` is an org switch for agents
  requesting Off Queue (I infer: a "may I go off queue" approval flow) - not documented in the mirror.
- Status timer shows elapsed time in primary, secondary and on-queue status and needs Routing > Agent > Onqueue
  (status-timer-for-agents.txt).

Side by side: Dialpad's Off Duty = Genesys Off Queue; Dialpad's custom off-duty status = Genesys secondary status
(but Genesys attaches them to any primary status, including Available and Busy, and scopes them by division while
Dialpad scopes them by office); Dialpad's per-CC Active = Genesys joined flag on the queue member; Dialpad's
global DND has no Genesys twin - Genesys has no state an admin cannot set, only Out of Office which nobody but the
owner sets.

---

## 7. Directory list UX

### 7A. Dialpad

Office Settings > Users (manage-your-users.md; add-remove-team-members.md; role-based-access-control.md;
add-remove-user-permissions.md):
- Tabs: **Active or Pending Users** (default) | **Reserved Numbers** (number, last owner, office, date
  unassigned; reassign/delete) | **Deleted Users** (72 h; Restore / Permanently Delete; absent on trials).
- Visible per row: checkbox, name, Account Details (email; "Pending" while invited), licence type with an inline
  dropdown arrow, Roles column with "Assign role", Options menu (Calling / Groups / Privileges / Admin).
- Search: "find specific users, or users with specific permissions or licenses".
- Bulk (checkbox): Manage user roles (Office Admin, Analytics Manager, Call QA Analyst, Conversation Design
  Manager, User Manager), Remove users, Add/Remove admin. That is the entire in-product bulk set.
- Export Users List (office) / My Company > Export .CSV Log > Team List (company): emailed CSV with the 19
  columns in section 1A (export-a-user-list.md). Change Log CSV is a separate export (event-changelog.md).
- Company-level lists: My Company > Administrators (Company/Regional admins, "Change Offices"), Access Control >
  Roles (role-first assignment), Access Control > Admins and Managers.
- Visibility filters: Restricted Internal Search limits which offices a non-admin, Office Admin or Regional
  Admin can even see (restricted-internal-search.md).
- ES portal user list adds: Company Admin flag, Dialpad #, app versions, account state incl. Invited/Deleted,
  licence, CC status, devices, SIP registration, Notes/changelog (use-the-enterprise-support-portal.md).
- Agents tab inside a CC (the operational directory): status, sub-status, time in status, Active toggle per CC,
  sort by name/status/sub-status (working-as-a-contact-center-supervisor.md).

### 7B. Genesys

UI as far as the mirror goes: Admin > People and Permissions > People; per person "Edit Person" opens on a Roles
tab (View: All; role search; Assigned column; Divisions box per role) and a Divisions & Licenses tab (available
add-ons; asterisk on the licence when an add-on is present); Roles/Permissions page shows userCount and Change
Membership with pickers Search / By Group / By Division / Reports To / Location
(assign-roles-divisions-licenses-and-add-ons.txt). Columns and filters of the People grid itself: NOT VERIFIED
(page did not render).

API facts that shape any list: `getUsers` pages at 25, sorts ascending/descending, filters `state`
(active default), supports `expand` and bulk-by-id; `postUsersSearch` (directory:user:view) takes
`UserSearchCriteria` with types EXACT, STARTS_WITH, CONTAINS, REGEX, TERM(S), RANGE, QUERY_STRING and AND/OR/NOT
groups; `getUser` can fetch a deleted user only with `state=deleted`. Analytics agent filters offer "Include
inactive users" and "Include deleted users" (agents-interactions-detail-view.txt). Export of a user list is not a
directory endpoint; reporting views have their own export (export-view-data.txt).

---

## 8. Design rules (people, roles, scope)

1. **Account state sits above every permission because a role is meaningless on a person who cannot log in.**
   Dialpad refuses to grant any privilege until the invite is accepted and one login has happened; Genesys
   starts a user Inactive when no invite goes out and hides Inactive from the default listing. So: a Person
   has a state machine (Invited -> Active -> Suspended/Inactive -> Deleted -> Purged), and the roles editor is
   disabled while the state is Invited. (add-remove-user-permissions.md; CreateUser.state; getUsers.state)

2. **Suspend sits above delete because the directory that provisions people is not the one that deletes them.**
   Both products turn an IdP removal into a reversible "off" state (Dialpad Suspended, Genesys inactive via
   SCIM active=false) that frees the licence but keeps the record and its history, and reserve the purge for a
   deliberate human act with a grace period. So: two verbs, Deactivate (reversible, free the seat) and Delete
   (reversible for a window, then anonymise). (manage-users-with-okta-scim.md; ScimV2User.active; UserState)

3. **Scope is chosen at grant time, never baked into the role, because the same job exists in every location.**
   Dialpad picks Company/Regional/Office when you assign "Admin"; Genesys picks a division per grant and lets one
   person hold the same role in several divisions. So: a role assignment is (Person, Role, Scope[]), with Scope a
   Location or "all Locations", and one Home/default Location that cannot be deleted. (role-based-access-control.md;
   AuthzGrant; divisions-overview)

4. **Group standing sits below identity because it is owned by a different admin.** Operator/agent/supervisor and
   the per-group Active flag are set by the group's admin and vanish automatically when the licence stops
   qualifying; email, licence, office and roles are set by the people admin. Genesys: queue membership
   (queueMember:manage) vs queue join (queue:join) vs directory:user:edit. So: never put "make agent" on the
   same permission as "change email"; membership lives on the Group page and the Person page merely lists it.
   (manage-your-users.md; assign-agents-to-contact-centers.md; patchUserQueues)

5. **The top admin still has to join a group to see inside it because visibility follows membership, not rank.**
   Dialpad makes an Office Admin grant themselves CC admin per contact centre before Monitor All shows its calls,
   and filters bulk role/skill edits to CCs the admin belongs to. Genesys evaluates the permission against the
   object's division, not the admin's title. So: a Location admin's People list shows everyone in the Location,
   but a Group's live view, recordings and skill ratings require standing in that Group.
   (admin-permissions-in-dialpad.md FAQ tip; supervisor-activity-overview.txt)

6. **Making an admin sits above making anything else because it is the only self-replicating grant.** Dialpad
   walls Company Admin creation to Company Admins and puts it on a different page; Genesys has no wall but ties
   licence cost to the most expensive permission in a role and warns against wildcards. So: granting the top role
   requires the top role, is done from the Company page, and is written to the audit log with the granter.
   (add-remove-user-permissions.md; assign-roles-divisions-licenses-and-add-ons.txt; authorization:audit:view)

7. **Supervisors get switches, not roles, because the same supervisor is trusted differently by different queues.**
   Dialpad turns each supervisor write on people (change status, toggle Active, assign calls, see scorecards) on
   or off per contact centre with an office-level default; Genesys separates the API permission
   (presence:userPresence:edit) from the UI permission (Supervisor Status Control). So: the Supervisor role
   ships with its people-writes OFF by default and each Group can enable them. (manage-a-contact-center.md;
   change-an-agents-status.txt)

8. **The person's own reason for being away is theirs to choose, but the list of reasons is the company's,
   because reports aggregate on the list.** Dialpad: office defines custom off-duty statuses, agent picks,
   analytics counts them. Genesys: admin defines up to 30 secondary statuses per primary status per division,
   agent picks, status views report them. So: a status list object at Company (optionally per Location), a
   picker on the Person, and a report keyed on the list, never on free text. (custom-off-duty-status.md;
   add-secondary-statuses-primary-status.txt)

9. **Skill is a property of the Person-in-Group in Dialpad and of the Person in Genesys; choose the Genesys shape
   because it survives more than one queue.** A 0-100 rank per queue cannot express "Spanish 4/5, Billing 2/5"
   and has to be re-entered in every queue; a named skill with a 0-5 proficiency on the Person can be read by any
   queue with its own strictness (NONE/BEST/ALL). So: Skills are Company objects with a Location scope, ratings
   live on the Person, and the Group holds only the matching rule. (skills-based-call-routing.md;
   UserRoutingSkill; Queue.skillEvaluationMethod)

10. **A change to a Person needs the record's version because two admins share one list.** Genesys refuses a
    PATCH without the current `version`; Dialpad has no such guard and its bulk actions "apply immediately and
    can't be undone". So: every Person write carries the version it was read at, and a stale write is a visible
    conflict, not a silent overwrite. (User.version; centralized-office-management.md via appendix)

---

## 9. Vocabulary map (additions for people, roles and scope)

Target words per /root/mycountrymobile-web/src/pages/directory/NAMING.md: Location / Group / Person / Extension
/ Contact / Company. Rows marked NEW have no NAMING.md row and by its rule 2 need one before any label ships.
Rows already in the appendix are not repeated.

| Dialpad | Genesys | Our word | Note |
|---|---|---|---|
| Pending (UI) / Invited (export, ES) | inactive when created without invite; dateWelcomeSent set, dateLastLogin empty | **Invited** (Person status) | NEW status vocabulary; one word, not two as Dialpad has |
| Active | active | **Active** | |
| Suspended (SCIM only; ES reactivate) | inactive (putUserState / SCIM active=false), with stateChangeReason | **Deactivated** | NEW; reversible; frees the seat; keep number attached |
| Deleted Users (72 h) -> anonymised | deleted (soft, restorable by state write) | **Deleted** (with grace) then **Removed** | NEW; the appendix suggested "Deactivated People" for Dialpad's deleted tab; split it now that Suspended is a real state |
| stateChangeReason (n/a) | Voluntary, Seasonal, Leave, Performance, Conduct, Unknown | Deactivation reason | NEW, optional field |
| Company Admin | Admin / Master Admin role holder | **Company admin** | |
| Regional Admin (set of offices) | role granted in several divisions | **Location admin** with several Locations | scope list on the grant, no new role name |
| Office Admin | role granted in one division | **Location admin** | |
| Home office / primary office | Home division (mandatory, renamable, not deletable) | **Company** (NAMING.md: "the tenant - it is the default Location's record") | so "home division" = the default Location; do not add a word |
| Department Admin / Contact Center Admin | routing:queue:edit + routing:queueMember:manage in a division | **Group admin** | |
| Contact Center Supervisor | presence:userPresence:edit + realtimeMonitor + UI Supervisor Status Control | **Supervisor** (of a Group) | people-writes off by default |
| Coach (Coaching Team) | (no default role in mirror; coaching:* permissions) | Supervisor with coaching rights, or Coach | NEW only if a distinct label is needed |
| Agent / Operator / Trainee | queue member (memberBy USER or GROUP/TEAM/SKILLGROUP) | **Member** of a Group | standing, not a role |
| Active toggle (per CC/Dept) | joined (QueueMember.joined) | **Active in Group** | |
| On Duty / Off Duty | On Queue / Off Queue (routing status) | **On duty / Off duty** | |
| Custom Off Duty status (office list) | Secondary status (per primary status, per division, max 30) | **Status reason** ; list = **Status list** | NEW; list owned by Company, optional per Location |
| Global DND | (none; Busy/Meeting presence sends to voicemail) | **Do not disturb** | person-only |
| Busy (Global CC setting) | Presence Busy / Away / Meeting routing consequence | Busy | system-derived, not picked |
| Agent skill level (0-100 per CC) | Routing skill + proficiency 0.0-5.0; Language + proficiency | **Skill** (Company object) and **Skill rating** on the Person | NEW; adopt the Genesys shape |
| (none) | Skill group (rule-built), skill expression | Dynamic Group | NEW if built; a Group whose members are computed |
| Rate your agents | routing:skill:assign | Edit skill ratings (Group admin / People admin) | |
| Roles column / Assign role | Edit Person > Roles tab (Assigned + Divisions) | **Roles** on the Person page | |
| My Company > Administrators; Access Control > Roles > Assign | Roles/Permissions > Change Membership (Search, By Group, By Division, Reports To, Location) | Company > Roles (role-first) | |
| User Policy (ES, 38 permission sets, Target Key) | custom role (postAuthorizationRoles) | **Custom role** | NEW if built; Dialpad has none, Genesys does |
| Privileges (scorecard / proxy / international / multi-CC) | individual permission strings in a role | permission | fold into roles, no separate "privilege" word |
| Licence type (Connect/Sell/Support), licenseType via SCIM | baseLicense/addonLicenses on the role; add-ons on Divisions & Licenses tab | **Plan seat** / Licence | buy at Company, assign per Person |
| Reserved Numbers (tab) | DID pool | **Number pool** | NEW label (already flagged in appendix) |
| Automated call forwarding for deleted team members | (none) | Forward a pooled number | NEW; an Office/Location setting |
| Proxy login / proxy access | (impersonation absent from public API) | Sign in as (support) | logged; separate grant |
| Export Users List / Team List CSV | postUsersSearch + view exports | **Export People** | |
| Restricted Internal Search | division-filtered directory:user:view | Location visibility | NEW if built |
| Event Changelog / Notes | authorization:audit:view, audits:audit:view | **Audit log** | |
| Enterprise Support (ES) portal, Super Admin, Target Key, feature flags | (none) | vendor console | never customer-facing |
| version (n/a) | User.version (required on PATCH) | record version | internal, never a label |

---

## What I could not verify

- Genesys: what deleting or deactivating a user does to grants, queue membership, skills and licence; the columns
  and filters of the People grid; contents of the default People Admin, User and Supervisor roles; whether a
  grace period exists before hard deletion. All four live help pages returned an empty shell; only
  divisions-overview rendered.
- Dialpad: any manual suspend button (none found in 918 articles); what deletion does to group memberships and
  skill ratings (not stated); whether a Suspended user's number is billed or reachable (not stated).
- Genesys UI permissions (`ui:*`, `routing:agent:onQueue`) are named in help but absent from the API spec; their
  exact effect is inferred.
