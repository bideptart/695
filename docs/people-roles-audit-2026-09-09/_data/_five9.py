# -*- coding: utf-8 -*-
"""Five9 column, keyed on the Reference item. All quotes from appendix-c-five9.md (documentation-be.five9.com raw topics, 9 Sep 2026)."""
F9 = {
# 01 People
"People list: columns, filters, paging":
 "VCC Admin: Users tree with General/Roles/Skills/Voicemails/Callbacks/Recordings/Media Type tabs per user. Admin Console: Users panel with Personal Info, Applications, Permissions, Media Channels, Queues, Skills, Attributes, Security, Agent Groups tabs; Details pane shows Active/Inactive. Supervisor Plus 'Users' tab shows login information; 'Agents' tab lists agents by agent-group membership with state, reason code and durations.",
"Person state machine (Invited / Active / Suspended / Removed)":
 "Two flags: 'User is Active — Enables users to log into Five9 applications. Inactive users appear in reports. Deleted users appear in some reporting data as [Deleted].' plus Locked after N bad logins (unlock by temporary password). No invited/pending state: a user is created with a password (or SSO Federation ID) and is usable at once; 'User Must Change Password on Next Login' is the nearest thing.",
"Invite a person (token, expiry, resend, pending list)":
 "No invite link. Add User creates the login with a default password that cannot be saved unless 'User Can Change Password' is on; SCIM (controlled availability) makes the IdP 'the source of truth for user information'. Bulk CSV import of users NOT DOCUMENTED; bulk skill-to-user import is.",
"Suspend / reactivate a person":
 "'To deactivate a user, disable User is Active.' 'Five9 recommends that you disable users instead of deleting them because if you delete a user, you lose all data attached to that user.' Inactive users keep appearing in reports. Whether a seat is freed: 'The number of users that you can add, regardless of the role, is determined by your license' — release on deactivate NOT DOCUMENTED.",
"Removed people: list, restore window, what comes back":
 "Delete is destructive: confirmation 'shows the number of voicemail messages, recordings, and callbacks that are removed with the user'; no restore window documented; advice is to deactivate and 'wait until your 60-day data retention period is reached'. Deleted users show as [Deleted] in some reports.",
"Delete side-effects on routing, colleagues and numbers":
 "Agent DID is 'any unassigned DNIS'; what happens to it on delete NOT DOCUMENTED. Skills/queue membership on delete NOT DOCUMENTED beyond 'you lose all data attached to that user'.",
"Edit a person (the drawer): photo, toggles, company lock":
 "Administrator permission 'User can manage users, except administrator users' (Users and user profiles / Skills / Agent groups); full admins 'can edit other administrator users'. A user with a User Profile has Roles and Skills tabs locked ('Assigning a user profile overwrites any previously configured roles, permissions, and skills'). No optimistic lock documented.",
"Row actions and who may use them":
 "Role opens the app, permission gates the action: per-role checkbox permissions (agent, supervisor, administrator, reporting) in VCC Admin; Admin Console Permission Sets with union semantics ('Nothing removes a permission assigned in a permission set'). Supervisors have no create/edit-user permission at all.",
"Export the people list":
 "Admin Console Permission Sets > Export: 'Export all users — All users in the system' as CSV via the Jobs page (early adopters). Report 'Active Users': roles, skills with level, active status, last login, invalid attempts, password expiry, Agent DID, Federation ID, timezone.",
"Bulk actions on people":
 "Bulk: 'Remove Users' (multi-select), 'Import Skill User Associations', 'Update Skill User Levels', Skill Sets and Circles applied to many users; Supervisor 'Manage Connectivity' logs out agents by group, skill or status. Bulk user import NOT DOCUMENTED.",
"Bulk import (CSV) and SCIM provisioning":
 "SCIM (controlled availability): 'creating, deactivating, and changing user properties, are performed in the IdP'; managed users need SSO + Federation ID; one SCIM app per domain. SOAP API createUser/modifyUser/deleteUser. CSV import of users NOT DOCUMENTED.",
"Move a person to another Location":
 "No location object. Admin Console Tags ('region, team, customer, or business unit', max 10 per user) are the scope label; moving = retagging. Users and skills 'must use the same ITC' (term undefined in the pages read).",
"Licence per person: see, assign, change":
 "'The number of users that you can add, regardless of the role, is determined by your license.' Seats are per concurrent agent: 'Administrators and supervisors aren't included in the count.' Digital $119 / Core $159 per seat per month, minimum 50 seats (five9.com/pricing, 9 Sep 2026); no separate supervisor or admin seat price.",
"'ACD skills' column":
 "Skills ARE the queues: 'Skills represent groups assigned to the call queues'; each user carries skills with a Level ('Level one is the highest priority'), a per-skill active flag, and media-channel capacity. Supervisor Plus shows Skills and Agent Groups as separate agent columns.",
"Presence vs duty on the row; who may change another person's state":
 "Agent states Ready (per channel) / Not Ready with reason / ACW / On Call / Logged Out; login lands in Not Ready. Supervisor 'Change State' forces Ready or Not Ready with a reason, recorded under the immutable system code 'Forced'; log-out via Manage Connectivity, 'Forcibly Logout User permission' needed when an interaction is active. Supervisor view limited to their agent groups unless 'User can view all agent groups data'.",
"E-mail / phone existence check leaks other tenants":
 "'User names ... must be unique across all Five9 domains' — the create dialog necessarily reveals a cross-domain collision. NOT DOCUMENTED how the error reads.",
"Manager / reports-to hierarchy":
 "Agent groups have member or manager standing, 'a distinction that currently has no impact'. No reports-to field documented; Admin Console has Employee ID and Cost Center.",
"Proxy login (support signs in as a person)":
 "NOT DOCUMENTED. Duplicate user and 'Test user' exist for configuration checks.",
"Audit trail of admin changes to people and roles":
 "Configuration Events Log: 'a searchable audit trail of changes made to objects ... including when and by whom' with pre- and post-change values, CSV export (permission eventslog.*). Security Events: login/logout/lock/unlock/MFA/password. Interaction Access Events: who played a recording or voicemail.",
"Concurrent admin edits (optimistic locking)":
 "NOT DOCUMENTED. Permission-set changes need the user to 'log out and back in to enable them'.",
"Profile identity fields: pronouns, interface language, personal E911":
 "Locale and Time Zone per user (Administrator, Supervisor and Reporting roles may override the domain locale); Employee ID, Cost Center, Mobile/Work/Home numbers, DID, voicemail greeting. Pronouns and E911 NOT DOCUMENTED.",
# 02 Roles
"Built-in roles and one vocabulary":
 "Five roles: Administrator, Supervisor, Agent (default), Reporting, Contact Records Manager. 'Users can have one or more roles' on one login. 'The roles assigned to users determine which Five9 applications they can access'; permissions under each role decide what they may do.",
"Custom roles with a parent built-in":
 "VCC Admin: no named custom roles; permissions are checkboxes per user per role. Admin Console: Permission Sets (System / User Profile / Custom) with dotted permission names ('Usermgmt.users.Create users'), union semantics, and parent-child auto-inclusion ('Monitor calls' parent of 'Whisper into calls, Barge into calls'). User Profiles and Circles bundle sets with skills.",
"Permission tree enforced on the server":
 "Permissions gate the SOAP API too: 'To use the Configuration Web Services, users must have the Administrator role'; 'User can use Administrator Services — Can run Configuration Web Services API requests'. Union of sets; a change takes effect on next login.",
"Who may change a role (self-escalation closed)":
 "'Users with all administrator permissions can edit other administrator users and can assign limited permissions to other administrators. Administrators with limited permissions can access the properties of other users who have the administrator role and give the administrator role to other users.' Supervisors cannot add or edit users.",
"The stored role is an identity, not a string":
 "API userRoles = {admin, agent, reporting, supervisor} booleans on the user; permissions are typed enums (agentPermissionType, supervisorPermissionType). Role is never free text.",
"Supervisor as a role with per-group switches":
 "Supervisor is a first-class role with its own permission list: view user details, view agents data, edit agent skills, review recordings, monitor calls (whisper, barge, monitor idle agents), campaign start/stop/reset, view all skills data, view all agent groups data. 'Monitoring always begins in Listen Only mode.' Scope = agent-group membership unless 'view all'.",
"Self vs other as two permissions":
 "Agent permissions are about the agent's own work (transfer, conference, callbacks, manage availability by skill); supervisor/admin permissions act on others. No self/other split within one permission documented.",
"Default role for a new person":
 "'Each user must have at least one role. Agent is the default role.' User Profiles stamp roles, permissions and skills onto new users; Circles compose them.",
"Owner role visible and immutable":
 "No single owner; 'All administrators permissions (User can edit other administrator users)' marks the full administrator. Admin Console warns 'Limit the number of administrators' with the delete-permission-set right.",
"Effective permissions view ('what can this person do?')":
 "Admin Console user Permissions list shows the union result ('If you can see that permission is enabled for the user in their Permissions list, then they can perform that action'). Report 'Active Users' lists roles and skills per user.",
"Licence tied to role":
 "Licence is per user regardless of role; concurrent-agent licences exclude admins and supervisors; API-only users use no user licence. Role does not carry entitlement.",
"Honesty labels on Roles and People":
 "n/a",
"The guard code is not committed":
 "n/a",
"Attribute conditions on a grant (ABAC)":
 "Tag matching is the nearest thing: 'users can only interact with objects that share their assigned tags'; untagged objects are global; an unrestricted set wins. Max 100 tags per domain, 10 per user.",
"Break-glass owner account":
 "Domain password policy (8-100 chars, lockout after 3-10 attempts, 0-120 min or admin reset, expiry 30-360 days, 10 unique passwords); MFA events logged; 'Limit the number of administrators' advice. No named break-glass role.",
# 03 Scope
"Scope model: whole company / chosen Locations / chosen Groups":
 "Two mechanisms. Supervisors: membership — see only the agent groups and skills they belong to unless 'view all'. Administrators (Admin Console): Tags + tag matching — 'A restricted administrator with East permission tag can only see users with East tag'; untagged = global; unrestricted set wins.",
"Scope belongs to the grant, not the person":
 "Tags sit on the person (max 10) and on objects; the permission set decides whether tag matching is enforced. So scope is per person, like ours, but combinable (several tags).",
"Scope applies to reading as well as writing":
 "Yes: tag matching 'controls how users interact with tagged objects across the system ... which items become visible or accessible'; supervisors' agent lists, dashboards and reports are filtered to their groups and skills.",
"Group admin: membership powers vs identity powers":
 "A supervisor may edit an agent's skills and levels, force state and log out, but has no permission to create, rename or delete users; identity is administrator-only ('User can manage users, except administrator users').",
"Regional admin (several Locations)":
 "Several tags per administrator (up to 10) give a multi-region scope.",
"Supervisor duty powers respect scope":
 "Yes by construction: Change State and Manage Connectivity act on 'agents that the supervisor can view', and the view is the supervisor's agent groups and skills unless 'view all' is granted.",
"Visibility follows membership for live views and recordings":
 "Supervisor sees agents by agent-group membership; 'Supervisors are able to see only the dashboards and run reports for their assigned campaigns and skills'; recording access is a separate supervisor permission and every play is written to Interaction Access Events.",
"Objects other than people carry a scope (numbers, queues, menus)":
 "Taggable objects: 'Numbers, Skills, Campaigns, Users, Speed Dials, Agent Groups, Address Book' — so numbers and queues are scoped the same way as people.",
"Audit of scope and role grants":
 "Configuration Events Log records Created/Deleted/Linked/Unlinked/Updated on every object with user, resource, pre/post values; tag and permission-set changes are objects, so they are logged.",
}
