# Setting placement master list

Every setting from Areas 1-10 of the reference workbook, in one flat table. This is the
quick-reference version: the level a setting should live at on our platform, whether it
inherits, whether a lower level may override it, whether a lock is available, who
controls it, and who should own it.

**These are RECOMMENDATIONS for our platform** (workbook column Q), not descriptions of
either reference product. Where the two vendors disagree about a setting's level, see
`05-divergence-summary.md`; the vendor-by-vendor detail with citations is in columns N,
O and P of the workbook.

Three classes run through the whole table:

- **Global** - company only, always locked, nothing below can set it.
- **Scoped** - inherits down the chain, narrowest level wins, lockable at any level.
- **Personal** - user-owned, admin-defaultable, individually lockable.

---

## 1. Company / Organization

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Legal & display name | Company | No - single global value | No | n/a | Admin only | Account owner |
| Registered business address | Site (company default copied, not inherited) | No | Yes, per site | Yes | Admin only | Office admin |
| Billing owner / account owner | Company | No | No | Yes | Admin only | Account owner |
| Primary admin | Company | No - a role grant | Additive only | Yes | Admin only | Account owner |
| Main company number | Site | No - one per site | n/a | Yes | Admin only | Office admin |
| Company caller ID name (CNAM) | Number (site default, company bulk tool) | No | Yes, per number | Yes | Admin only | Company admin |
| Default country / region | Site (company default) | Yes | Yes, at site | Lock at site | Admin only | Company admin sets, site owns |
| Default language | Company -> site -> group -> user | Yes | Yes | Yes | User-editable, lockable | User |
| Default timezone | Site (user override for display only) | Yes | Display only | Lock routing timezone | User-editable, lockable | Site |
| Date / time format | User (from locale) | No | Yes | No | User-editable | User |
| Call recording default | Site -> group -> user exception list | Yes | Exception list only | Always locked | Admin only | Company admin; access to a separate role |
| International dialling | Site route + user permission | Route yes, permission no | No | Always locked | Admin only | Company admin |
| Password policy | Company | No | No | Always locked | Admin only | Security admin |
| MFA policy | Company (+ exception list) | Yes, to all users | Exception list only | Always locked | Admin only | Security admin |
| Session / inactivity timeout | Company | No | No | Always locked | Admin only | Security admin |
| Company directory visibility | Division (site filter) | Yes - narrower wins | Narrowing only | Always locked | Admin only | Company admin |
| Branding (logo, colours) | Company -> site | Yes | Yes | No | Admin only | Company admin |

## 2. Division / Business unit

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Division existence and naming | Company | n/a - a container | n/a | Locked | Admin only | Company admin |
| Object's division membership | Object | No - exactly one | Move only, needs both scopes | Locked | Admin only | Company admin / division admin holding both |
| Home (default) division | Company | Fallback container | Rename yes, delete no | Delete locked | Admin only | Company admin |
| 'All divisions' scope on a grant | User grant | Grows automatically to future divisions | n/a | Locked, flagged in UI | Admin only | Company admin |
| Division-aware role management | Company | Enforced on every grant | No | Always on - not a toggle | Admin only | Platform |
| Division deletion | Company | Revokes access; destroys scoped-only roles | No | Locked, empty-check required | Admin only | Company admin |
| Analytics scope by division | Derived from role grants | Yes | No | n/a | Admin only | Company admin |

## 3. Location / Site / Office

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Site existence | Company | n/a | n/a | Locked | Admin only | Company admin |
| Location street address (with floors) | Location | Sites referencing it follow | No | Locked | Admin only | Office admin |
| Dispatchable emergency address | Location -> user override | Yes | Yes, per user | Yes | User-editable, lockable | Office admin; company accountable |
| Emergency number configuration | Site | No | No | Locked; platform-managed by default | Admin only | Telephony admin |
| Site business hours | Site -> line | No live link in either product | Yes, per line | Suggest | Admin only | Office admin |
| Site holidays | Site -> lines (bulk applied) | Bulk write, not live | Yes, per line | Suggest | Admin only | Office admin |
| Site caller ID number and name | Site -> number -> user choice | Yes | Yes, from an allowed list | Yes | User-editable, lockable | Office admin |
| Dial plan / number classification | Site | No | No | Locked | Admin only | Telephony admin |
| Outbound routes / trunk choice | Site | No | No | Locked | Admin only | Telephony admin |
| Extensions and site codes | Company pool -> site prefix -> user | Pool-based | Assignment only | Locked | Admin only | Telephony admin |
| Default site flag | Company | Fallback for anything unassigned | No | Locked | Admin only | Company admin |
| User's site assignment | User | Inherits site's address, dial plan, caller ID | One home site | Locked | Admin only | Office admin |
| Number's site assignment | Number | Determines location and emergency capability | Editable | Locked | Admin only | Telephony admin |
| Device's site assignment | Device | Mandatory; source of emergency address | Editable | Locked | Admin only | Telephony admin |
| Common-area phone placement | Device | Site's address, no personal override | No | Locked; specific address mandatory | Admin only | Office admin |
| Cross-site bulk settings | Company screen writing to sites | Bulk write, not live | Yes, per site | n/a | Admin only | Company admin |
| Site deletion | Site | Orphans fall back to default site | No | Locked; empty-check required | Admin only | Company admin |

## 4. Group / Department / Team

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Group existence and type | Group (division-scoped) | n/a | n/a | Locked | Admin only | Site or department admin |
| Capability flags (takes calls / grants roles) | Group | No | n/a | Role flag locked | Admin only | Department admin; company admin for the role flag |
| Group membership - manual | Group | No | n/a | Locked for call and role groups | Admin only | Department admin |
| Group membership - rules | Group | Recomputed from profile data | n/a | Locked for role-bearing groups | Admin only | Department admin; company admin if role-bearing |
| Nested groups | n/a - not supported and not recommended | n/a | n/a | n/a | n/a | n/a |
| Group numbers | Group | No | Yes | Suggest | Admin only | Department admin |
| Group caller ID | Group (site default) | Yes | Yes, from owned numbers | Lock the list | Admin only | Department admin |
| Group call handling and hours | Group (site default) | Bulk write via a global editor | Yes | Suggest | Admin only | Department admin |
| Group settings visibility to members | Group (company default) | Yes | Yes, per group | Yes | Admin only | Office admin |
| Cost centre / tag | Group, site and user | No | Yes | No | Admin only | Company admin |
| Group duplication | Group | One-time copy; exclusions must be shown | n/a | n/a | Admin only | Department admin |
| Group deletion | Group | Revokes derived role grants | No | Locked for role-bearing groups | Admin only | Department admin |

## 5. People / Users

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| User account existence | User | n/a | n/a | Locked | Admin only | People admin |
| Account state (pending / active / suspended / deleted) | User | n/a | n/a | Locked | Admin only | People admin |
| Profile - identity fields (name, email, manager, location) | User (identity provider owns where SCIM is on) | Overwritten on sync | No | Locked | Admin only | People admin / identity provider |
| Profile - presentation fields (photo, preferred name, pronouns) | User | No | Yes | No | User-editable | User |
| Extension | User (from a pool) | No | No | Locked | Admin only | People admin |
| Licence / plan | User | No | No | Locked | Admin only | Company admin; billing approves |
| Role grants | User (role x scope) | Additive | Additive only | Locked | Admin only | Company admin |
| Site assignment | User | Inherits site defaults | One home site | Locked | Admin only | Office admin |
| Division assignment | User | Exactly one | Move only | Locked | Admin only | Company admin |
| Group memberships | User | Manual or rule-driven | Yes | Locked for role-bearing groups | Admin only | Department admin |
| Manager / reporting line | User (identity provider) | Feeds hierarchy and group rules | No | Locked | Admin only | People admin / identity provider |
| Number assignment (primary + additional) | Number -> user | No | Yes | Locked | Admin only | Office admin |
| Offboarding data handling | Company retention policy | Yes, from site down | No | Locked; legal hold overrides | Admin only | Compliance |
| Number release and quarantine | Number | Returns to reserved pool with provenance | No | Locked | Admin only | Office admin |

## 6. Numbers

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Number type | Number | No - fixed at purchase | No | Locked | Admin only | Office admin |
| Owning site / location | Number | Determines emergency properties | Editable | Locked | Admin only | Telephony admin |
| Emergency capability | Number | Carrier property, read-only | No | Locked and enforced | Admin only | Telephony admin (read-only) |
| Assignment target (user / group / flow / device / main line) | Number | Takes on the target's behaviour | Yes | Suggest | Admin only | Office admin |
| Caller ID name (CNAM) | Number (site default) | Yes | Yes | Yes | Admin only | Company admin |
| Label | Number | No | Yes | No | Admin only | Department admin |
| Number-level routing and hours | Line by default; optional per-number override | From the line | Yes, optional | Suggest | Admin only | Department admin |
| Porting status | Number | n/a | n/a | n/a | Admin only | Company admin |
| Reserved / parked state | Number (company pool) | No | n/a | Quarantine locked | Admin only | Office admin |
| Disaster redirection | Number (company) | Staged, then activated | n/a | Locked, separately permissioned | Admin only | Telephony admin |

## 7. Devices / Endpoints

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Device existence and type | Device | n/a | n/a | Locked | Admin only | Telephony admin |
| Base settings profile | Company profile -> device | YES - true live inheritance | Yes, per setting, chain-link | Suggest; advanced layer permissioned | Admin only | Telephony admin |
| Site assignment | Device | Mandatory; source of dial plan and address | Editable | Locked | Admin only | Telephony admin |
| User assignment | Device | No | Yes | Locked; self-provisioning opt-in | Admin only | Office admin |
| Device emergency address | Device (site default; device-reported where supported) | Yes | Device-reported wins | Locked | Admin only | Telephony admin |
| Provisioning method | Company / site | n/a | n/a | Locked; secure path is the default | Admin only | Telephony admin |
| Line keys | Base profile -> device | Yes, live | Yes, chain-link | Suggest | Admin only | Telephony admin |
| Hot desking / guest login | Site opt-in; session per user | Device keeps its own address | n/a | Site-level lock | User-editable, lockable | Office admin |
| Analogue / ATA endpoints | Device | Site's dial plan | No | Locked; flagged as life-safety | Admin only | Telephony admin |
| Device removal | Device | Frees number and registration | No | Locked | Admin only | Office admin |

## 8. Roles & permissions

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Permission catalogue | Company (platform-defined) | No | No | Locked | Admin only | Platform |
| Role definition | Company | No | n/a | Built-ins locked, copies allowed | Admin only | Company admin |
| Custom roles | Company | No | n/a | Permissioned | Admin only | Company admin |
| Role grant (role x scope) | User | Additive; never subtractive | Additive only | Locked | Admin only | Company admin |
| Permission conditions (ABAC) | Company (on a role's permission) | Narrowing only | No | Locked | Admin only | Company admin |
| Who may assign roles | Company; scoped where enabled | No | No | Always locked | Admin only | Company admin |
| Roles granted to a group | Group | Membership-derived | Leave the group to lose it | Locked; group must be flagged | Admin only | Company admin |
| Licence coupled to role | Independent in our model | No | n/a | Warn at grant time | Admin only | Company admin |
| Impersonation / proxy access | User privilege | No | No | Locked; separately granted and logged | Admin only | Company admin |
| Break-glass owner account | Company | No | No | Always locked; alerts on use | Admin only | Account owner |

## 9. Personal / self-service

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Display name, preferred name, pronouns | User | From identity provider | Yes | No | User-editable | User |
| Name pronunciation | User | No | Yes | No | User-editable | User |
| Profile photo | User | From identity provider | Yes | No | User-editable | User |
| Personal voicemail greeting | User (admin default) | Copied, not linked | Yes | YES | User-editable, lockable | User |
| Call forwarding / find-me-follow-me | User (admin default) | Copied | Yes | YES + constrained by site dial plan | User-editable, lockable | User |
| Ring duration and device ring behaviour | User (admin default) | Copied | Yes | YES + hard ceiling in queues | User-editable, lockable | User |
| Ringtone, audio devices | User | No | Yes | Ringtone lockable | User-editable, lockable | User |
| Hold music | User (admin default) | Copied | Yes | YES | User-editable, lockable | User |
| Notification preferences - delivery | User | No | Yes | One item lockable | User-editable, lockable | User |
| Notification preferences - content (PII in emails) | Company | Yes, to all | No | Always locked | Admin only | Compliance |
| Do not disturb / personal working hours | User (admin default) | Copied; bounded by site hours | Yes | YES | User-editable, lockable | User |
| Personal call-handling rules | User (admin default) | Copied | Yes | YES; queue rules always win | User-editable, lockable | User |
| Blocked numbers - personal | User | No | Yes | No | User-editable | User |
| Blocked numbers - shared line | Group | No | Yes | Locked, reviewable | Admin only | Department admin |
| Outbound caller ID choice | User, from an allowed list | Site default | Yes, within the list | YES | User-editable, lockable | User within the list |
| Personal language | Company -> site -> user | Yes | Yes | YES | User-editable, lockable | User |
| Personal timezone | Site -> user (display only) | Yes - never a fixed fallback | Display only | Routing timezone locked | User-editable, lockable | Site, user overrides display |
| Calendar / presence integration | User connects; admin enables | Integration presence held separately | Yes | Enablement locked at site | User-editable, lockable | User |
| Personal contacts | User | No - private | n/a | No; deleted on offboarding | User-editable | User |
| Shared company contacts | Company / division | Division-scoped by default | n/a | Locked | Admin only | Company admin |
| Personal emergency address (nomadic) | User, overriding site | Yes | Yes; detection wins where available | YES; locked if no direct number | User-editable, lockable | User; company accountable |

## 10. Inheritance & override (the rules themselves)

| Setting | Lowest level | Inherits? | Override allowed? | Lock available? | Admin / self-service | Recommended owner |
|---|---|---|---|---|---|---|
| Precedence chain | All levels - narrowest wins | n/a | n/a | Stated and enforced | Admin only | Platform |
| Inheritance vs bulk write | All levels | Must be LABELLED on every field | n/a | n/a | Admin only | Platform |
| Lock vs suggest | Company / division / site / user | Locks apply downward | Lock beats specificity | This IS the lock | Admin only | Company admin |
| Conflict resolution | All levels | More specific wins, except where locked | n/a | n/a | Admin only | Platform |
| Behaviour on parent change | All levels | Always ask: all / not-overridden / new only | n/a | n/a | Admin only | The level making the change |
| Templates and profiles | Company, applied to objects | Live link where the template is a profile | Yes, per setting | Own permission | Admin only | Company admin |
| Visible inheritance indicator | Every settings field | n/a | n/a | n/a | Admin only | Platform |
| Retention policy | Company -> division -> site -> group -> user | YES - true live inheritance | Yes, at any level | Locked; legal hold overrides | Admin only | Compliance |
| New scoped object types | Company | Default CLOSED, never open | n/a | Locked | Admin only | Platform |
| Effective-value reporting | All levels | n/a - a read over the chain | n/a | n/a | Admin only | Company admin |

---

**128 settings** across 10 areas.

## The five placement rules behind this table

1. **Security and identity go at the top and stay locked.** MFA, password policy,
   session timeout, audit and the break-glass account have no lower level.
2. **Anything physical goes at the site.** Address, emergency address, dial plan,
   outbound routes, timezone. These are facts about a place, not about a company.
3. **Anything personal goes at the user, with an admin default and an optional lock.**
   Not a company-wide setting with an exception list.
4. **Configuration rights and listening rights are always separate grants.** The person
   who can turn recording on must not automatically be able to hear the recordings.
5. **Every inherited field shows where its value came from.** Without that, none of the
   four rules above can be verified - which is the state both reference products are in.

*Full detail, with citations, in `company-structure-reference.xlsx`.*
