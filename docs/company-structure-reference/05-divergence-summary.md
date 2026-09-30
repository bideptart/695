# Where the two reference products disagree

Pulled from column P of every sheet in `company-structure-reference.xlsx`.
Of 178 rows, **135** carry a divergence note. Of those, **9** are
outright disagreements about WHICH LEVEL a setting belongs to, **25** are
differences of object model, and **12** are capabilities missing from both.

Vendor names appear here because this is internal research. They must never reach
product or UI copy.

---

## 1. The six structural differences that matter most


**1. One product has an arbitrary logical scope; the other has only geography.**
Genesys has *divisions* - up to 50 named boxes that any object can be filed into, and that
any role can be granted against. Dialpad's only scope unit is the *office*. A Dialpad
customer who wants to delegate "the wholesale business" must either make it an office or
grant company-wide access. Everything about delegated administration follows from this.

**2. One separates the building from the calling rules; the other fuses them.**
Genesys models a *Location* (a street address, with floors) separately from a *Site* (dial
plan, outbound routes, caller ID, timezone). Dialpad's *Office* is both. Dialpad's is far
easier to explain and adequate for one-building-per-office companies. Genesys's is the only
one of the two that handles "three floors, two carriers, one building" correctly - which is
also the shape the dispatchable-location rules assume.

**3. One exposes the carrier layer; the other hides it.**
Number plans, call classification, outbound routes and trunks are all customer-editable per
site in Genesys, with a call simulator to test them. Dialpad exposes none of it, substituting
a per-user "enable international service" permission. This is the single clearest expression
of the two products' philosophies, and it repeats in devices (base settings profiles versus
platform-managed firmware) and in emergency dialling (admin-configurable versus platform-managed).

**4. One has a permission catalogue; the other has a tier ladder.**
Genesys publishes 1,435 permissions across 74 domains and lets customers compose roles from
them. Dialpad offers five fixed roles plus three admin tiers, and states plainly that custom
roles are not supported. Every other RBAC difference - custom roles, group-granted roles,
permission conditions, unused-permission reporting - is a consequence of this one.

**5. One can lock an individual setting; the other cannot.**
Dialpad's User Settings Policies name fifteen personal settings that can be made read-only at
company, office or user level, with an explicitly stated precedence rule. Genesys has no
per-setting lock at all - it can only remove a whole permission. For a regulated customer
this difference alone can decide the product, and it is the reverse of the usual pattern
where the enterprise product is the more controlling one.

**6. One has an administrative audit trail; the other documents none.**
Genesys has an Audit Viewer with filters by date, service, entity and user, a published
action catalog, APIs beyond the 14-day UI window, and an event stream carrying every audit
event. Across 918 mirrored Dialpad articles there is no configuration audit log, no change
history and no equivalent. This is the largest single capability gap found in the study.

---

## 2. Settings the two products put at DIFFERENT LEVELS (9 found)

These are the rows where the same setting exists in both products but belongs to a
different object in each. They are the ones to decide deliberately rather than copy.

### 1. Company / Organization - Registered business address (company HQ)
- **Genesys:** Genesys: there is no company-level postal address. Address is modelled at Location (a real street address, created under Directory > Locations) and referenced by Sites. Source: Genesys 'Create a location' https://help.genesys.cloud/articles/create-a-location/ | Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08)
- **Dialpad:** Dialpad: captured per office during Create Office as 'Billing contact details' (name, email, phone, address, country), with a tick-box 'Use this address as your E911 location'. Source: Dialpad 'Create an Office' https://help.dialpad.com/docs/create-an-office
- **Divergence:** DIVERGENT LEVEL. Genesys has no company-level address at all - address exists only as a Location object referenced by Sites. Dialpad captures a billing address per office. Neither puts a postal address on the company object itself.
- **Recommended:** Site (with a company-level default that is copied, never inherited). Owned by company admin. Suggest. Rationale: addresses are physical facts about a place; a company with one site should still be storing it as that site's address so the second site does not break the model.

### 1. Company / Organization - Company caller ID name (CNAM)
- **Genesys:** Genesys: caller ID is a SITE property - Site.callerId and Site.callerName on the Site model - not a company property. Source: Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08) | Genesys 'Create a site under Genesys Cloud Voice' https://help.genesys.cloud/articles/create-site-genesys-cloud-voice/
- **Dialpad:** Dialpad: company-level CNAM request screen, Company Admins only, CSV upload of number + display name, validated against restricted words; local American and Canadian numbers only. Source: Dialpad 'How to Request a New Caller ID Name' https://help.dialpad.com/docs/how-to-request-a-new-caller-id-name | Dialpad 'Admin Permissions in Dialpad' https://help.dialpad.com/docs/admin-permissions-in-dialpad
- **Divergence:** DIVERGENT LEVEL. Genesys sets caller ID name at the SITE. Dialpad manages it at the COMPANY as a bulk request against numbers. Same role tier (top admin) in both.
- **Recommended:** Number, with a site-level default and a company-level bulk tool. Owned by company admin. Lock. Rationale: the carrier record is per-number whatever the UI pretends; a site default plus a bulk editor gives both convenience and truth.

### 1. Company / Organization - Default country / region code
- **Genesys:** Genesys: org-level Organization.defaultCountryCode; changed under Admin > Account Settings > Organization Settings > Global settings ('Change the default country code'). Site-level number plans then decide classification. Source: Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08) | Genesys 'About organization settings' https://help.genesys.cloud/articles/about-organization-settings/ | Genesys 'Number plan information' https://help.genesys.cloud/articles/number-plan-information/
- **Dialpad:** Dialpad: country is selected per OFFICE during Create Office, and self-service office creation is limited to a named country list (AU, CA, FR, DE, IE, IT, NL, NZ, UK, US). Source: Dialpad 'Create an Office' https://help.dialpad.com/docs/create-an-office
- **Divergence:** DIVERGENT LEVEL. Genesys sets a default country on the ORGANIZATION. Dialpad sets country on the OFFICE and has no company-level equivalent in the mirrored docs.
- **Recommended:** Site, with a company default. Owned by company admin. Suggest at company, lock at site. Rationale: a multi-country company is normal; country is a property of a place, and the site is the place.

### 1. Company / Organization - International dialling default
- **Genesys:** Genesys: modelled as call classification (number plan) plus outbound route on the SITE - a dialled string is classified, then the route decides whether and how it leaves. There is no per-user international flag in the documented model. Source: Genesys 'About sites' https://help.genesys.cloud/articles/about-sites/ | Genesys 'Number plan information' https://help.genesys.cloud/articles/number-plan-information/ | Genesys 'Add a number plan' https://help.genesys.cloud/articles/add-number-plan/
- **Dialpad:** Dialpad: an explicit per-user privilege, 'Enable international service', granted by a Company or Office Admin; office-level settings separately allow or forbid transferring calls outside the organization or internationally. Source: Dialpad 'Add, Edit or Remove User Permissions' https://help.dialpad.com/docs/add-remove-user-permissions | Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office
- **Divergence:** DIVERGENT LEVEL AND MODEL. Genesys controls it at the SITE by routing rules (a property of the place). Dialpad controls it at the USER by privilege (a property of the person). Both are defensible; the site model is better for cost control, the user model is better for least privilege.
- **Recommended:** Both: site route defines what is possible, user privilege defines who may. Owned by company admin. Lock. Rationale: this is the largest fraud surface in a phone system and deserves two independent gates, not one.

### 1. Company / Organization - Company directory settings (who can see whom)
- **Genesys:** Genesys: directory visibility follows DIVISION membership - roles grant access to divisions, and users see contacts and resources within their assigned divisions. Separately, 'Manage access to individuals based on division membership'. Source: Genesys 'Divisions overview' https://help.genesys.cloud/articles/divisions-overview/
- **Dialpad:** Dialpad: 'Restricted Internal Search' is an OFFICE-level setting under Office Settings > Making calls, currently in an Early Adopter Program. Regional admins need Customer Care to enable searching users across all offices they manage. Source: Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office | Dialpad 'Admin Types in Dialpad' https://help.dialpad.com/docs/admin-types-in-dialpad
- **Divergence:** DIVERGENT LEVEL. Genesys scopes the directory by DIVISION (a logical access boundary). Dialpad scopes it by OFFICE (a physical/organisational one), and even then it is an early-access feature. Genesys's model is materially stronger.
- **Recommended:** Division, with a site-level convenience filter. Owned by company admin. Lock. Rationale: directory visibility is an access-control decision, so it belongs on the access boundary (division), not on the geography.

### 4. Group / Department / Team - Department caller ID
- **Genesys:** Genesys: NOT DOCUMENTED at group level. Caller ID is modelled on the SITE (Site.callerId, Site.callerName). Source: Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08) | Genesys 'Create a site under Genesys Cloud Voice' https://help.genesys.cloud/articles/create-site-genesys-cloud-voice/
- **Dialpad:** Dialpad: department caller ID is a real setting - it appears on the list of things NOT copied when a department is duplicated into another office (along with custom IVRs, timezone, routing options, holiday settings and retention policy). Source: Dialpad 'Create a Department' https://help.dialpad.com/docs/create-a-department
- **Divergence:** DIVERGENT LEVEL. Dialpad supports caller ID at the DEPARTMENT; Genesys only at the SITE. Dialpad's is right for a company where teams are brands; Genesys's is right where the site is the legal entity.
- **Recommended:** Group value overriding a site default, chosen from numbers the group actually owns. Owned by department admin. Lock the allowed list. Rationale: teams genuinely are brands in many businesses, and constraining the choice to owned numbers prevents unanswerable callbacks.

### 6. Numbers - Caller ID name (CNAM) per number
- **Genesys:** Genesys: caller NAME is a site property (Site.callerName), set at site creation for outbound calls, with a Prioritized Caller Selection feature. Per-number CNAM management is NOT DOCUMENTED. Source: Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08) | Genesys 'Create a site under Genesys Cloud Voice' https://help.genesys.cloud/articles/create-site-genesys-cloud-voice/
- **Dialpad:** Dialpad: per-number, managed company-wide by CSV, restricted to local US and Canadian numbers, validated against restricted words. Source: Dialpad 'How to Request a New Caller ID Name' https://help.dialpad.com/docs/how-to-request-a-new-caller-id-name
- **Divergence:** DIVERGENT LEVEL - restated from Area 1 because it belongs to the number here. Genesys: site. Dialpad: number, edited in bulk at company level. The number is where the carrier actually holds it.
- **Recommended:** Per number, with a site default and a bulk editor, validated. Owned by company admin. Lock. Rationale: matching the carrier's data model avoids a translation layer that will eventually be wrong.

### 9. Personal / self-service - Simultaneous and sequential ring
- **Genesys:** Genesys: team distribution is a QUEUE routing method, not a personal setting; a per-user ring-duration setting is NOT DOCUMENTED in the articles read. Org settings do include 'Set a timeout before the call goes to voicemail'. Source: Genesys 'About organization settings' https://help.genesys.cloud/articles/about-organization-settings/ | Genesys 'Operating schedules' https://help.genesys.cloud/articles/operating-schedules/
- **Dialpad:** Dialpad: ring duration is both bulk-settable (capped at 45 seconds when set in bulk) and individually lockable. Departments offer longest idle, fixed order, round robin and SIMULTANEOUS ring; contact centres offer longest idle, fixed order, round robin and random but NOT simultaneous. Source: Dialpad 'Bulk User Settings' https://help.dialpad.com/docs/bulk-user-settings | Dialpad 'User Settings Policies' https://help.dialpad.com/docs/user-settings-policies | Dialpad 'Differences Between Departments & Contact Centers' https://help.dialpad.com/docs/differences-between-departments-contact-centers
- **Divergence:** DIVERGENT LEVEL. Dialpad exposes ring duration as a personal, lockable setting. Genesys keeps ring behaviour at the queue and the org voicemail timeout. Dialpad gives the user more control and the admin a lock; Genesys gives neither.
- **Recommended:** Personal device ring behaviour user-owned and lockable, with a hard ceiling when the user is in a queue. Owned by the user. Lock the ceiling. Rationale: personal preference should not be able to lengthen a customer's wait.

### 9. Personal / self-service - Notification preferences
- **Genesys:** Genesys: notification behaviour is set at ORGANIZATION level, including the explicit PII-in-email decision. Source: Genesys 'About organization settings' https://help.genesys.cloud/articles/about-organization-settings/
- **Dialpad:** Dialpad: notification preferences are personal, with one team-activity notification lockable per user, office or company. Source: Dialpad 'User Settings Policies' https://help.dialpad.com/docs/user-settings-policies | Dialpad 'Message Notifications' https://help.dialpad.com/docs/message-notifications
- **Divergence:** DIVERGENT LEVEL. Genesys decides notification policy at the ORGANIZATION, including whether personal data may leave in an email. Dialpad leaves notifications to the USER, locking only one team-activity item. Genesys's placement is right for the privacy question; Dialpad's is right for everything else.
- **Recommended:** Split it: content-bearing notifications (does customer data leave the platform?) at company level and locked; delivery preferences (which device, how loud) at user level. Owned accordingly. Rationale: they are two different decisions that both happen to be called 'notifications'.

---

## 2b. Settings where the two use a DIFFERENT MODEL entirely (25 found)

Here the level is arguable but the shape of the object differs, so the two cannot be
compared setting by setting. These are the design decisions, not the configuration ones.

### 1. Company / Organization - Main company number (main line)
- **Genesys:** Genesys: there is no 'main line' object; a DID is assigned to a routing target (queue, flow, user, group) from the number inventory. The org object carries defaultSiteId but not a main number. Source: Genesys 'Manage DID and toll-free number assignments' https://help.genesys.cloud/articles/manage-did-and-toll-free-number-number-assignments/ | Genesys 'Number routing' https://help.genesys.cloud/articles/number-routing/ | Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08)
- **Dialpad:** Dialpad: an explicit Main Line per office, managed by Company or Office Admin - add/remove numbers and fax numbers, assign operators and phones, manage call handling, business hours and hold music. Source: Dialpad 'Admin Permissions in Dialpad' https://help.dialpad.com/docs/admin-permissions-in-dialpad | Dialpad 'Manage a Main Line' https://help.dialpad.com/docs/manage-a-main-line
- **Divergence:** DIVERGENT MODEL. Dialpad has a first-class Main Line object per office. Genesys has no such object - the equivalent is 'a DID routed to a flow', assembled from generic parts. Same role tier in both.
- **Recommended:** Site, as a first-class object. Owned by company or site admin. Suggest. Rationale: a named front door per site is far easier for a small business to reason about than 'a number pointed at a flow', and it still decomposes into the generic model underneath.

### 1. Company / Organization - Company-wide call recording default
- **Genesys:** Genesys: recording is governed by quality/recording POLICIES scoped by division and queue, not by an office-wide on/off switch; org settings do carry related compliance flags (HIPAA, PCI DSS, automatic redaction of sensitive information). Source: Genesys 'About organization settings' https://help.genesys.cloud/articles/about-organization-settings/ | Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08)
- **Dialpad:** Dialpad: an office-wide 'Enable Automatic Call Recordings' checkbox with a confirmation step, plus include/exclude lists for specific people or meeting rooms. Simple on/off for Departments, granular for Contact Centers. Source: Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office | Dialpad 'Enable Automatic Call Recording' https://help.dialpad.com/docs/enable-office-wide-call-recording | Dialpad 'Differences Between Departments & Contact Centers' https://help.dialpad.com/docs/differences-between-departments-contact-centers
- **Divergence:** DIVERGENT MODEL. Dialpad: one office-level switch plus exceptions - easy, blunt. Genesys: policy objects scoped by division/queue - powerful, no single switch. Same role tier for the top grant, but Genesys splits recording ACCESS into its own roles (Quality Evaluator) whereas Dialpad ties recording access to admin tier.
- **Recommended:** Site default, group override, user exception list, locked. Owned by company admin; access to the recordings owned by a separate compliance role. Rationale: the consent question is jurisdictional, so it belongs with the site; and the person who can enable recording must not automatically be able to listen to it.

### 2. Division / Business unit - What a division is
- **Genesys:** Genesys: 'A division is a way to group and segregate objects but keep them inside the same organization. For example, you can create divisions by business units, countries, and office locations.' Access is then granted by role x division. Source: Genesys 'Divisions overview' https://help.genesys.cloud/articles/divisions-overview/
- **Dialpad:** Dialpad: NOT DOCUMENTED. Dialpad has no division concept at all. Its only scope unit is the Office; a 'Regional Admin' is simply an admin over several offices. Source: Dialpad 'Admin Types in Dialpad' https://help.dialpad.com/docs/admin-types-in-dialpad | Dialpad 'Manage User Access with Roles' https://help.dialpad.com/docs/role-based-access-control
- **Divergence:** MAXIMUM DIVERGENCE. This is the single biggest structural difference between the two products. Genesys has an arbitrary logical scope unit; Dialpad has only the physical office. A Dialpad customer wanting to delegate 'the wholesale business' must either make it an office or give a company-wide grant.
- **Recommended:** Build it. Division as an optional logical layer between company and site, defaulting to a single Home division so small customers never see it. Owned by company admin. Lock. Rationale: adding a scope layer later means retro-fitting every object; leaving room for it now costs one nullable column.

### 3. Location / Site / Office - What a site is - physical place vs telephony zone
- **Genesys:** Genesys: explicitly two objects, with a dedicated help article on the difference between locations, geolocations and sites. 'A site is the home of a set of phones. The site defines the call classification rules and outbound routing rules as well as the telephony properties for dialing.' Source: Genesys 'About sites' https://help.genesys.cloud/articles/about-sites/ | Genesys 'Create a location' https://help.genesys.cloud/articles/create-a-location/ | Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08)
- **Dialpad:** Dialpad: ONE object - the Office - which carries the name, country, billing contact, E911 location, main line, holidays, and every office-wide calling policy. There is no separate location object. Source: Dialpad 'Create an Office' https://help.dialpad.com/docs/create-an-office | Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office
- **Divergence:** MAJOR DIVERGENCE. Genesys separates the physical place from the telephony zone; Dialpad fuses them into the Office. Dialpad's is far simpler to understand and adequate for one-building-per-office companies. Genesys's is the only one of the two that handles 'three floors, two carriers, one building' correctly.
- **Recommended:** Two objects: Location (address, floors, emergency data) and Site (calling rules), with the UI creating both in one wizard so simple customers never notice. Owned by telephony admin. Lock. Rationale: you can always hide two objects behind one screen; you cannot split one object into two after customers have data in it.

### 3. Location / Site / Office - Emergency number configuration (what people dial)
- **Genesys:** Genesys: fully admin-configurable per site, in two places (number plan classification and outbound route), with default plans supplied. A call simulator is provided to test that a site dials a destination correctly before go-live. Source: Genesys 'Configure 911 or other emergency numbers' https://help.genesys.cloud/articles/configure-911-emergency-numbers/ | Genesys 'Number plan information' https://help.genesys.cloud/articles/number-plan-information/ | Genesys 'About sites' https://help.genesys.cloud/articles/about-sites/
- **Dialpad:** Dialpad: NOT DOCUMENTED as a customer-editable emergency dial plan. Dialpad documents E911 addressing extensively but not an admin-facing emergency number plan - emergency dialling is handled by the platform. Source: Dialpad 'E911 Emergency Services' https://help.dialpad.com/docs/e911-emergency-services
- **Divergence:** DIVERGENT MODEL. Genesys makes emergency dialling admin-configurable - powerful, testable, and possible to misconfigure into non-compliance. Dialpad keeps it out of the customer's hands - safer by default, less flexible.
- **Recommended:** Platform-managed by default, admin-visible, admin-overridable only with an explicit compliance warning and a mandatory test. Owned by telephony admin. Lock. Rationale: the failure mode of a configurable emergency plan is someone dies; the failure mode of a fixed one is an unusual dial plan is unsupported. Default to safe.

### 3. Location / Site / Office - Site business hours
- **Genesys:** Genesys: hours are REUSABLE OBJECTS - operating schedules and schedule groups, both division-aware - referenced by call flows rather than owned by a site. Source: Genesys 'Operating schedules' https://help.genesys.cloud/articles/operating-schedules/ | Genesys 'Divisions overview' https://help.genesys.cloud/articles/divisions-overview/
- **Dialpad:** Dialpad: hours are set per shared line (main line, department, contact centre), each with its own timezone, under Business Hours & Call Handling. Not inherited from the office. Source: Dialpad 'Set Your Office Timezone' https://help.dialpad.com/docs/set-your-office-timezone | Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office | Dialpad 'Global Department Settings' https://help.dialpad.com/docs/global-department-settings
- **Divergence:** DIVERGENT MODEL. Genesys: shared, reusable schedule objects. Dialpad: per-line settings duplicated everywhere. Genesys's is clearly better at scale - one bank holiday change, one edit - which is presumably why Dialpad bolted on bulk multi-department holiday updates.
- **Recommended:** Reusable schedule objects owned at site level, referenced by lines and queues, with a site default. Owned by office admin. Suggest. Rationale: duplicated hours are the reason companies are open on Boxing Day by accident.

### 3. Location / Site / Office - Site calling permissions / dial plan (number classification)
- **Genesys:** Genesys: fully modelled. Max 200 number plans per site, applied in sequence with repeated normalisation. Six match types and six default classifications. Digit Length matches 4-6 digit extensions without normalisation; Inter-Country normalises to E.164 for 9-15 digits with an 'any country' option; Number List is used for emergency numbers. A call simulator validates the result. Source: Genesys 'Number plan information' https://help.genesys.cloud/articles/number-plan-information/ | Genesys 'Add a number plan' https://help.genesys.cloud/articles/add-number-plan/ | Genesys 'About sites' https://help.genesys.cloud/articles/about-sites/
- **Dialpad:** Dialpad: NOT DOCUMENTED as a customer-editable dial plan. The nearest equivalents are the per-user 'Enable international service' privilege and office-level toggles for transferring outside the organization or internationally. Source: Dialpad 'Add, Edit or Remove User Permissions' https://help.dialpad.com/docs/add-remove-user-permissions | Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office
- **Divergence:** MAJOR DIVERGENCE. Genesys exposes a full carrier-grade dial plan per site. Dialpad exposes none, substituting a per-user permission. For a business customer Dialpad's is simpler; for anyone with unusual dialling needs or strict cost control, Genesys's is the only workable model.
- **Recommended:** Site-level classification with supplied defaults, a simulator, and a per-user permission layered ON TOP. Owned by telephony admin. Lock. Rationale: classification answers 'what kind of call is this', permission answers 'may this person make it' - conflating them, as Dialpad does, means you cannot block a destination company-wide.

### 3. Location / Site / Office - Site outbound routes (which trunk a call leaves by)
- **Genesys:** Genesys: default outbound routes are created automatically; admins can add or modify. Emergency routing to a local gateway is separately documented. Source: Genesys 'About sites' https://help.genesys.cloud/articles/about-sites/ | Genesys 'Configure 911 or other emergency numbers' https://help.genesys.cloud/articles/configure-911-emergency-numbers/ | Genesys 'About trunks' https://help.genesys.cloud/articles/about-trunks/
- **Dialpad:** Dialpad: NOT DOCUMENTED. Carrier routing is not exposed to customers. Failover numbers can be added by an Office Admin, which is the only routing-resilience control documented. Source: Dialpad 'Admin Permissions in Dialpad' https://help.dialpad.com/docs/admin-permissions-in-dialpad
- **Divergence:** MAJOR DIVERGENCE, and the clearest illustration of the two products' philosophies: Genesys hands the customer the carrier layer; Dialpad hides it entirely.
- **Recommended:** Platform-managed by default, with an optional bring-your-own-carrier route per site for customers who need it. Owned by telephony admin. Lock. Rationale: most customers should never see a trunk; the ones who need one cannot use a product that hides it.

### 4. Group / Department / Team - Group types - what the different team objects are for
- **Genesys:** Genesys: two group kinds. GENERAL groups (work or social; auto-create a persistent chat room; recommended max 500 per org; up to 100 official and 100 social groups per user; up to 100 members per user's group) and SKILL EXPRESSION groups (dynamic ACD queue membership from skill conditions such as 'English > 3'; up to 1,000 groups subject to Customer Care approval; max 10 primary conditions with 10 subconditions each; no chat room). Separately, WORK TEAMS are supervisor-managed units of agents that can be assigned to a queue as a unit. Source: Genesys 'Groups overview' https://help.genesys.cloud/articles/groups-overview/ | Genesys 'About teams' https://help.genesys.cloud/articles/about-teams/
- **Dialpad:** Dialpad: DEPARTMENTS (up to 25 seats; simultaneous ring available; basic queue and analytics) versus CONTACT CENTERS (up to 500 seats on Essentials/Advanced/Premium; skills-based routing, queue priority, dispositions, wrap-up time, CSAT, real-time dashboard, agent screen capture - and requiring a Dialpad Sell or Support licence). Also COACHING TEAMS. Source: Dialpad 'Differences Between Departments & Contact Centers' https://help.dialpad.com/docs/differences-between-departments-contact-centers | Dialpad 'Create a Department' https://help.dialpad.com/docs/create-a-department
- **Divergence:** DIVERGENT SEAMS. Genesys splits on MECHANISM: general (people) vs skill-expression (dynamic routing) vs work team (supervision unit). Dialpad splits on SCALE AND LICENCE: Department (small, cheap, basic) vs Contact Center (large, licensed, full-featured). Dialpad's split forces a re-platforming when a department outgrows 25 seats; Genesys's does not.
- **Recommended:** One group object with capability flags (takes calls / grants roles / appears in directory / is a chat space), not four object types. Owned by site or department admin. Rationale: a growing team should gain features, not require migration to a different object.

### 5. People / Users - Licence / plan assignment
- **Genesys:** Genesys: 'Roles are used to manage Genesys Cloud licenses within an organization. When you assign a role to a Genesys Cloud user, you are also assigning the license.' Source: Genesys 'Roles and permissions overview' https://help.genesys.cloud/articles/about-roles-permissions/ | Genesys 'Products, roles, and permissions list' https://help.genesys.cloud/articles/products-roles-and-permissions-list/ | Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08)
- **Dialpad:** Dialpad: licences are independent of roles, set by licenseType via SCIM or chosen at creation, transferable between users and offices by Company Admins. Contact Centre users do not automatically get a direct number. Source: Dialpad 'SCIM FAQs' https://help.dialpad.com/docs/scim-faqs | Dialpad 'Manage Your Users' https://help.dialpad.com/docs/manage-your-users | Dialpad 'Manage Dialpad Licenses' https://help.dialpad.com/docs/manage-dialpad-license-billing
- **Divergence:** DIVERGENT MODEL, already noted in Area 8. Genesys derives licence from role; Dialpad keeps them separate. Separate is clearer commercially; derived is impossible to under-license.
- **Recommended:** Independent licence, with a warning at role-grant time when the person's licence does not cover the role. Owned by company admin. Lock. Rationale: it keeps permission edits from being pricing decisions, without letting people hold roles they cannot use.

### 6. Numbers - Purchasing a number
- **Genesys:** Genesys: separate documented flows for purchasing DID and toll-free numbers, plus regulatory documentation requirements for SMS-capable number purchase. Source: Genesys 'Purchase DID numbers' https://help.genesys.cloud/articles/purchase-did-numbers/ | Genesys 'DID numbers' https://help.genesys.cloud/articles/did-numbers/
- **Dialpad:** Dialpad: purchase is inline with assignment - you buy the number at the moment you attach it to a user or shared line, with a payment summary and a licence check in the same flow. Source: Dialpad 'Add Local or Toll-Free Numbers' https://help.dialpad.com/docs/number-management
- **Divergence:** DIVERGENT WORKFLOW. Genesys separates 'acquire inventory' from 'assign inventory'. Dialpad fuses them. Dialpad's is faster for small companies; Genesys's is correct for anyone who wants to hold spare numbers or control spend separately from assignment.
- **Recommended:** Separate purchase from assignment, with purchase visible to the budget owner. Owned by telephony admin; spend approval by the billing owner. Lock. Rationale: fusing them means every office admin is a purchasing agent.

### 6. Numbers - Assigning a number to a team, menu or queue
- **Genesys:** Genesys: a number is assigned to a Call Flow, and the flow does the routing. There is no 'department number' object - routing is always through a flow. Source: Genesys 'Manage DID and toll-free number assignments' https://help.genesys.cloud/articles/manage-did-and-toll-free-number-number-assignments/ | Genesys 'Number routing' https://help.genesys.cloud/articles/number-routing/
- **Dialpad:** Dialpad: numbers attach directly to a Department, Contact Center or Main Line, each of which carries its own routing, hours and holidays. Labels tell the answering agent which line the call arrived on. Source: Dialpad 'Add Local or Toll-Free Numbers' https://help.dialpad.com/docs/number-management | Dialpad 'Create a Department' https://help.dialpad.com/docs/create-a-department | Dialpad 'Manage a Main Line' https://help.dialpad.com/docs/manage-a-main-line
- **Divergence:** DIVERGENT MODEL, consistent with Area 1: Genesys routes everything through flows; Dialpad attaches numbers to first-class line objects. Dialpad's is far easier for a business to reason about; Genesys's is more powerful once routing gets complicated.
- **Recommended:** Numbers attach to a line object (main line, department, queue) that owns its routing, with an optional flow for complex cases. Owned by department admin for their own lines, company admin for principal numbers. Lock the principal numbers. Rationale: most teams need 'ring this team, these hours'; only some need a flow.

### 7. Devices / Endpoints - Base settings and per-device override (device inheritance)
- **Genesys:** Genesys: fully documented and unusually well designed. 'As a general practice, if you want to change the value of an inherited setting, you'll return to the base settings profile and make the change there... However, if you only want to change the setting for a particular phone, you can override the inheritance.' Inherited settings show a chain-link icon; overridden ones a broken chain. Source: Genesys 'Inherited settings' https://help.genesys.cloud/articles/inherited-settings/ | Genesys 'Phone configuration overview' https://help.genesys.cloud/articles/phone-configuration-overview/ | Genesys 'Configure base settings for phones (Genesys Cloud Voice)' https://help.genesys.cloud/articles/configure-base-settings-phones-genesys-cloud-voice/
- **Dialpad:** Dialpad: NOT DOCUMENTED as an admin-facing base-settings profile system. Dialpad manages device configuration and firmware itself, automatically applying a minimum functional firmware on activation and pushing periodic updates. Admins can set a custom desk-phone logo at office level. Source: Dialpad 'Desk Phones and Room Phones' https://help.dialpad.com/docs/desk-phones-and-room-phones | Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office | Dialpad 'Customize Desk Phone Appearance' https://help.dialpad.com/docs/customize-desk-phone-appearance
- **Divergence:** MAXIMUM DIVERGENCE ON PHILOSOPHY. Genesys hands the customer a full device-configuration system with explicit inheritance. Dialpad manages devices for the customer and exposes almost nothing. Genesys's is the better ENGINEERING; Dialpad's is the better PRODUCT for a company without a telephony engineer.
- **Recommended:** Platform-managed defaults per model, with an optional advanced profile system for customers who need it, using the visible chain-link inherit/override pattern. Owned by telephony admin. Suggest by default, lock the advanced layer behind a permission. Rationale: this inherit/override UI is the single best idea in either product's settings model and should be reused for site and group settings too - see Area 10.

### 8. Roles & permissions - Permission model - shape of a permission
- **Genesys:** Genesys: three-part strings, 1,435 of them across 74 domains (largest: wfm 147, outbound 131, conversation 91, routing 82; directory has 15, authorization 33, telephony 35). A broad permission may later be SPLIT into narrower ones, and the original is replaced by the new set. Source: Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08) | Genesys 'Edit role page' https://help.genesys.cloud/articles/edit-role-page/
- **Dialpad:** Dialpad: NOT DOCUMENTED as a permission catalogue. Access is expressed as named admin tiers plus a fixed list of per-user privilege toggles (e.g. 'Enable international service', 'Give proxy access', 'Set retention policies'). Source: Dialpad 'Add, Edit or Remove User Permissions' https://help.dialpad.com/docs/add-remove-user-permissions | Dialpad 'Admin Permissions in Dialpad' https://help.dialpad.com/docs/admin-permissions-in-dialpad
- **Divergence:** FUNDAMENTAL DIVERGENCE. Genesys is a true permission catalogue that customers compose into roles. Dialpad is a fixed tier ladder plus a short privilege list, with no permission primitives exposed at all. Everything else in this Area follows from that one difference.
- **Recommended:** Publish a real permission catalogue in 'domain:object:action' form and compose roles from it. Owned by the platform. Lock the catalogue, let customers compose. Rationale: fixed tiers cannot express 'may see recordings but may not enable recording', which is the single most common real request.

### 8. Roles & permissions - Licence coupled to role
- **Genesys:** Genesys: explicit and repeated - 'The license for each role corresponds to the most expensive permission assigned to the role... The license represents the cost associated with assigning the role.' Roles are the licence-management mechanism. Source: Genesys 'Roles and permissions overview' https://help.genesys.cloud/articles/about-roles-permissions/ | Genesys 'Products, roles, and permissions list' https://help.genesys.cloud/articles/products-roles-and-permissions-list/ | Genesys 'Add roles' https://help.genesys.cloud/articles/add-roles/ | Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08)
- **Dialpad:** Dialpad: licences are a separate object from roles. Company Admins on Advanced or Premium can transfer licences and users between offices. Adding a number may consume an available licence or require purchasing one. Source: Dialpad 'Manage Your Users' https://help.dialpad.com/docs/manage-your-users | Dialpad 'Manage Dialpad Licenses' https://help.dialpad.com/docs/manage-dialpad-license-billing | Dialpad 'Add Local or Toll-Free Numbers' https://help.dialpad.com/docs/number-management
- **Divergence:** DIVERGENT MODEL. Genesys derives the licence FROM the role - elegant, but it means a permission edit is a pricing change. Dialpad keeps licence and role independent - clearer commercially, but it allows a user to hold a role whose features their licence does not cover.
- **Recommended:** Keep licence and role independent, and warn at grant time when a role needs a licence the person lacks. Owned by company admin. Rationale: coupling makes every permission edit a budget conversation, which discourages good role hygiene.

### 9. Personal / self-service - Call forwarding / find-me-follow-me
- **Genesys:** Genesys: implemented as the REMOTE PHONE type rather than as a forwarding setting. Critically, 'The connection call to a remote number follows the site's numbering plans and outbound routes' - so the site's dial plan already limits where a user can be reached, which is a strong built-in fraud control. Source: Genesys 'Phones overview' https://help.genesys.cloud/articles/phones-overview/
- **Dialpad:** Dialpad: 'Call Handling' (how a call is handled when the user is on another call) and 'Advanced missed call routing' are both admin-bulk-settable and individually lockable per user, office or company. Source: Dialpad 'Call Forwarding' https://help.dialpad.com/docs/call-forwarding | Dialpad 'Bulk User Settings' https://help.dialpad.com/docs/bulk-user-settings | Dialpad 'User Settings Policies' https://help.dialpad.com/docs/user-settings-policies
- **Divergence:** DIVERGENT MODEL with the same effect. Genesys makes forwarding a DEVICE (remote phone) constrained by the site dial plan. Dialpad makes it a SETTING constrained by policy. Genesys's is inherently safer because the dial plan applies automatically; Dialpad's requires an admin to think of it.
- **Recommended:** User setting, constrained by the site's dial-plan classification (as the reference does for remote phones) AND lockable per user, with automatic clearing on offboarding. Owned by the user. Lock where fraud risk is material. Rationale: taking both controls costs nothing and closes the most commonly exploited path in the whole system.

### 9. Personal / self-service - Do not disturb and personal working hours
- **Genesys:** Genesys: modelled as PRESENCE rather than personal hours. User.outOfOffice ('Determine if out of office is enabled'), User.presence, User.routingStatus (ACD routing status), plus org-level secondary statuses that an admin creates, translates and can deactivate. Source: Genesys Cloud Platform API spec, https://api.mypurecloud.com/api/v2/docs/swagger (v2, 2,179 paths; retrieved 2026-09-08) | Genesys 'Presence status and activity indicators' https://help.genesys.cloud/articles/presence-status-and-activity-indicators/ | Genesys 'About organization settings' https://help.genesys.cloud/articles/about-organization-settings/
- **Dialpad:** Dialpad: 'Personal Working Hours' is both bulk-settable and lockable per user, office or company. Its accuracy depends on the user's timezone, which is itself a separate lockable setting defaulting to PST if never set. Source: Dialpad 'Set Your Personal Working Hours' https://help.dialpad.com/docs/set-your-personal-working-hours | Dialpad 'User Settings Policies' https://help.dialpad.com/docs/user-settings-policies | Dialpad 'Bulk User Settings' https://help.dialpad.com/docs/bulk-user-settings | Dialpad 'Set Your Office Timezone' https://help.dialpad.com/docs/set-your-office-timezone
- **Divergence:** DIVERGENT MODEL. Genesys uses a presence/status system with admin-defined secondary statuses. Dialpad uses scheduled personal hours plus DND. Presence is better for a contact centre (it reports agent state); scheduled hours are better for ordinary staff (they work without anyone remembering to set them).
- **Recommended:** Both: a presence state for the contact centre and scheduled personal hours for everyone else, with hours bounded by the site's hours and the timezone locked to the site by default. Owned by the user. Suggest hours, lock the timezone. Rationale: the PST-default trap in the reference product is caused entirely by leaving timezone personal and unset.

### 10. Inheritance & override - Lock ('enforced') vs suggest ('default, editable')
- **Genesys:** Genesys: NOT DOCUMENTED as a general per-setting lock mechanism. Access is controlled by permissions (can this role edit this object at all) rather than by locking individual settings. The nearest analogues are org-level policy settings and the phone base-settings override, which is the opposite - it grants override rather than removing it. Source: Genesys 'Roles and permissions overview' https://help.genesys.cloud/articles/about-roles-permissions/ | Genesys 'About organization settings' https://help.genesys.cloud/articles/about-organization-settings/ | Genesys 'Inherited settings' https://help.genesys.cloud/articles/inherited-settings/
- **Dialpad:** Dialpad: an explicit lock mechanism. 'Admins can define policies at the Company, Office, or User level, making unselected settings read-only to prevent unauthorized changes.' Fifteen settings are individually lockable: AI on calls, show transcript, personal working hours, voicemail audio file, music on hold, ring duration, call handling, advanced missed call routing, caller ID mask, IVR/voice/AI language, timezone, ringtone, location, fax cover sheet, and office/department/contact-centre activity notifications. Source: Dialpad 'User Settings Policies' https://help.dialpad.com/docs/user-settings-policies
- **Divergence:** MAJOR DIVERGENCE. Dialpad has a real, granular, three-level lock system for personal settings. Genesys has none - it can only remove a whole permission, not lock one field. For a regulated customer that difference decides the product.
- **Recommended:** Per-setting lock at company, division, site and user, with the policy naming what is LOCKED rather than what is allowed. Owned by company admin. Rationale: same capability, but a policy that names its restrictions is far harder to over-apply by accident.

### 11. Setup sequence - Step 2: Roles, divisions and delegation design
- **Genesys:** Genesys: roles are customer-defined from 1,435 permissions; divisions up to 50; 'Enable division-aware role management' must be switched on or scoping does not constrain grants. Guidance is to keep the number of roles to a minimum. Source: Genesys 'Add roles' https://help.genesys.cloud/articles/add-roles/ | Genesys 'Divisions overview' https://help.genesys.cloud/articles/divisions-overview/ | Genesys 'Enable division-aware role management' https://help.genesys.cloud/articles/enable-division-aware-role-management/
- **Dialpad:** Dialpad: five predefined roles plus the admin tiers; custom roles are not supported; scope is by office. Source: Dialpad 'Manage User Access with Roles' https://help.dialpad.com/docs/role-based-access-control | Dialpad 'Admin Types in Dialpad' https://help.dialpad.com/docs/admin-types-in-dialpad
- **Divergence:** MAJOR DIVERGENCE - see Areas 2 and 8. One product requires real design work here; the other offers a fixed ladder and no divisions.
- **Recommended:** Design roles and divisions before creating objects. Owned by company admin. Putting objects in the right division at creation is far cheaper than moving them later.

### 11. Setup sequence - Step 3: Locations and sites
- **Genesys:** Genesys: Location first, then Site - a site cannot be created without a location marked available for sites. Media model is chosen at creation and cannot be changed. The auto-created installation site is not sufficient; a new site must be created and made default for inbound calling to work. Source: Genesys 'Create a location' https://help.genesys.cloud/articles/create-a-location/ | Genesys 'Create a site under Genesys Cloud Voice' https://help.genesys.cloud/articles/create-site-genesys-cloud-voice/ | Genesys 'Enable emergency services for a location' https://help.genesys.cloud/articles/enable-emergency-services-for-a-location/
- **Dialpad:** Dialpad: Create Office captures name, country, optional clone-from-existing, billing contact, and emergency address, with address verification in US/CA/FR/AU. Self-service creation is limited to ten countries. Source: Dialpad 'Create an Office' https://help.dialpad.com/docs/create-an-office | Dialpad 'E911 Emergency Services' https://help.dialpad.com/docs/e911-emergency-services
- **Divergence:** DIVERGENT OBJECT MODEL - see Area 3. Same position in the sequence in both.
- **Recommended:** Location then Site, in one wizard, with address validation and a mandatory emergency-address step. Owned by telephony admin.

### 11. Setup sequence - Step 4: Numbers - order and port
- **Genesys:** Genesys: DID and toll-free purchase and porting are separate flows. Porting timeframes: simple 1-2 business days, standard up to 100 numbers 7 business days, project ports over 100 numbers 3-4 WEEKS. The export shows Emergency Capable, Location and Porting status. Source: Genesys 'Purchase DID numbers' https://help.genesys.cloud/articles/purchase-did-numbers/ | Genesys 'Port numbers overview' https://help.genesys.cloud/articles/port-numbers-overview/ | Genesys 'Export active numbers' https://help.genesys.cloud/articles/export-active-numbers/
- **Dialpad:** Dialpad: numbers are bought inline with assignment; 40+ country porting guides. Source: Dialpad 'Add Local or Toll-Free Numbers' https://help.dialpad.com/docs/number-management | Dialpad 'Number Porting' https://help.dialpad.com/docs/number-porting
- **Divergence:** DIVERGENT WORKFLOW - see Area 6. Genesys separates acquiring from assigning; Dialpad fuses them.
- **Recommended:** START PORTING FIRST, in parallel with Steps 1-3. It has the longest lead time of anything in the runbook and it is the usual cause of a slipped go-live. Owned by company admin.

### 11. Setup sequence - Step 5: Main line and company call handling
- **Genesys:** Genesys: there is no main-line object - a DID is assigned to a call flow that references an operating schedule. Source: Genesys 'Manage DID and toll-free number assignments' https://help.genesys.cloud/articles/manage-did-and-toll-free-number-number-assignments/ | Genesys 'Operating schedules' https://help.genesys.cloud/articles/operating-schedules/
- **Dialpad:** Dialpad: an explicit Main Line per office - add numbers, assign operators and phones, manage call handling, set business hours and hold music. Office holidays are added on top of country defaults. Source: Dialpad 'Manage a Main Line' https://help.dialpad.com/docs/manage-a-main-line | Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office
- **Divergence:** DIVERGENT MODEL - see Areas 1 and 6. Same position in the sequence.
- **Recommended:** A first-class main-line object per site, with country holidays pre-loaded. Owned by office admin.

### 11. Setup sequence - Step 6: Departments, queues and their numbers
- **Genesys:** Genesys: queues with routing methods and skills; hours come from referenced operating schedules; groups can be division-scoped. Source: Genesys 'Groups overview' https://help.genesys.cloud/articles/groups-overview/ | Genesys 'Operating schedules' https://help.genesys.cloud/articles/operating-schedules/ | Genesys 'Divisions overview' https://help.genesys.cloud/articles/divisions-overview/
- **Dialpad:** Dialpad: 'Create a Department after setting up your Main Line.' Departments hold up to 30 numbers and 25 seats; Contact Centers scale to 500 with a Sell or Support licence. Duplication excludes 4 fields within an office and 13 across offices. Source: Dialpad 'Create a Department' https://help.dialpad.com/docs/create-a-department | Dialpad 'Differences Between Departments & Contact Centers' https://help.dialpad.com/docs/differences-between-departments-contact-centers | Dialpad 'Global Department Settings' https://help.dialpad.com/docs/global-department-settings
- **Divergence:** DIVERGENT SEAMS - see Area 4. Dialpad's 25-seat department ceiling forces a migration to a different object type as teams grow.
- **Recommended:** One group object with capability flags, sized by need rather than by licence. Owned by department admin.

### 11. Setup sequence - Step 8: Emergency addressing for people, and personal settings policy
- **Genesys:** Genesys: 'Set your emergency address when working remotely'; the Employee role includes 'Edit own location'. No per-setting lock mechanism. Source: Genesys 'Set your emergency address when working remotely' https://help.genesys.cloud/articles/set-your-emergency-address-when-working-remotely/ | Genesys 'Roles and permissions overview' https://help.genesys.cloud/articles/about-roles-permissions/
- **Dialpad:** Dialpad: up to 10 personal working locations, verified in US/CA/FR/AU; Dynamic E911 for desktop and browser apps; 15 individually lockable settings via User Settings Policies at company, office or user level. Source: Dialpad 'E911 Emergency Services' https://help.dialpad.com/docs/e911-emergency-services | Dialpad 'Dynamic E911' https://help.dialpad.com/docs/dynamic-e911 | Dialpad 'User Settings Policies' https://help.dialpad.com/docs/user-settings-policies
- **Divergence:** MAJOR DIVERGENCE on locking - see Area 10. Dialpad has granular per-setting locks; Genesys has none.
- **Recommended:** Prompt every user for their emergency address rather than defaulting silently, and use per-setting locks sparingly. Owned by office admin.

### 11. Setup sequence - Step 9: Devices
- **Genesys:** Genesys: two-step configuration - base settings profile, then the phone (name, base settings, MAC or remote address, and a SITE). Four phone categories; HELD for E911; import phones for bulk. Source: Genesys 'Phone configuration overview' https://help.genesys.cloud/articles/phone-configuration-overview/ | Genesys 'Phones overview' https://help.genesys.cloud/articles/phones-overview/ | Genesys 'Import phones' https://help.genesys.cloud/articles/import-phones/
- **Dialpad:** Dialpad: per-vendor provisioning; user and room phones; optional self-provisioning and guest login at office level; automatic minimum firmware on activation. Source: Dialpad 'Desk Phones and Room Phones' https://help.dialpad.com/docs/desk-phones-and-room-phones | Dialpad 'Manage an Office' https://help.dialpad.com/docs/manage-an-office | Dialpad 'Guest Login (Hotdesking)' https://help.dialpad.com/docs/guest-login-hotdesking
- **Divergence:** MAJOR DIVERGENCE on philosophy - see Area 7. One exposes a full device-configuration system; the other manages devices for you.
- **Recommended:** Platform-managed defaults with an optional advanced profile layer, and a mandatory site on every device. Owned by telephony admin.

---

## 3. Gaps in BOTH products (12 found)

Neither reference product does these. They are opportunities, and in two cases
(effective-value reporting, emergency-address validation) they are the things whose
absence causes most of the other problems in this study.

### 1. Company / Organization - Date / time format
- **Finding:** Both silent. Neither vendor documents a date/time format setting at any level.
- **Recommended:** User, following the browser/OS locale, with a company default. Owned by the user. Suggest. Rationale: it is pure display; deriving it from the locale costs nothing and avoids a settings row nobody will find.

### 3. Location / Site / Office - Site deletion
- **Finding:** BOTH SILENT. Neither vendor documents how to remove a site or office. That is a striking and consistent gap, and a strong hint that both treat it as a support-assisted operation.
- **Recommended:** Site deletion behind an explicit pre-flight check: refuse while users, numbers or devices remain, and name them. Owned by company admin. Lock. Rationale: the failure mode is silent orphaning onto the wrong emergency address, which is exactly the failure nobody notices.

### 4. Group / Department / Team - Nested groups (a group inside a group)
- **Finding:** BOTH ABSENT. Neither supports nested groups. Worth recording as a deliberate simplification rather than a gap.
- **Recommended:** Do not build it. Use rule-based membership instead. Owned by n/a. Rationale: nesting makes effective access uncomputable in practice, and rules cover the real use cases without that cost.

### 4. Group / Department / Team - Cost centre / tag on a group
- **Finding:** BOTH ABSENT. Neither reference product supports cost-centre tagging of a group.
- **Recommended:** Add a cost-centre field on group, site and user, and surface it in billing exports. Owned by company admin. Suggest. Rationale: it is one nullable string that turns an unusable invoice into a chargeback report, and both reference products leave the gap open.

### 6. Numbers - Number reservation (holding a number before use)
- **Finding:** BOTH ABSENT for true pre-purchase reservation; both have an owned-but-unassigned pool and both call it 'reserved', which is a naming trap when comparing them.
- **Recommended:** Distinguish the two explicitly: 'held' (a short pre-purchase hold during a rollout) versus 'reserved' (owned, unassigned). Owned by office admin. Rationale: both reference products use one word for one of the two concepts, and the resulting ambiguity shows up in every migration conversation.

### 7. Devices / Endpoints - Device removal / de-provisioning
- **Finding:** BOTH THIN. Neither documents de-provisioning as a first-class step - the same pattern as site deletion (Area 3) and group deletion (Area 4). Deletion is consistently the least-documented part of both products.
- **Recommended:** De-provisioning as an explicit step in the leaver checklist, with a device report showing registered endpoints whose user is deleted or suspended. Owned by office admin. Lock. Rationale: the orphaned-endpoint report is what turns an invisible risk into a work queue.

### 8. Roles & permissions - Built-in role: billing admin
- **Finding:** AGREED - and both are wrong in the same way. Neither offers a finance-only role, so seeing an invoice requires configuration power in both.
- **Recommended:** Company, as its OWN role with no configuration rights. Owned by the account owner. Lock. Rationale: finance staff need invoices, not the ability to reroute the main line; this is the easiest least-privilege win available.

### 9. Personal / self-service - Name pronunciation
- **Finding:** BOTH ABSENT.
- **Recommended:** User-owned phonetic spelling plus optional recording. Owned by the user. Suggest. Rationale: cheap to build, and it feeds text-to-speech and dial-by-name as well as human courtesy.

### 10. Inheritance & override - Effective-value reporting ('why is this set this way?')
- **Finding:** BOTH ABSENT. Neither reference product can tell an admin the effective value of a setting and where it came from. This is the largest shared gap found in the whole study.
- **Recommended:** Build it: per-user effective settings with the source level named, and a company-wide view of who deviates from each policy. Owned by company admin. Rationale: everything else in this Area - the chain, locks, templates, drift - is unverifiable without it, and both reference products demonstrate what its absence costs.

### 12. Admin ops & governance - Configuration export and import
- **Finding:** BOTH ABSENT for whole-configuration export. Both offer good per-object and analytics exports. This is a shared gap rather than a divergence.
- **Recommended:** A full configuration export and a diff view, at minimum as an API-driven snapshot. Owned by company admin. Rationale: it is the rollback position, the migration path and the review artefact in one, and both reference products show what its absence costs.

### 12. Admin ops & governance - Approval workflows (four-eyes on a change)
- **Finding:** BOTH ABSENT. Neither reference product offers any preventive control over administrative change.
- **Recommended:** Four-eyes approval on a named short list only: granting the top admin role, creating an MFA exception, changing a site emergency address, disabling recording, and deleting a division, site or user. Owned by company admin. Rationale: approval on everything is unusable and gets switched off; approval on five things is proportionate and survives.

### 12. Admin ops & governance - Account deletion / closing the company account
- **Finding:** BOTH THIN, consistent with the pattern for every other kind of deletion in both products.
- **Recommended:** A guided closure flow with mandatory pre-flight: numbers ported or explicitly abandoned, a full data export produced, legal holds discharged, and a stated deletion date. Owned by the account owner. Lock. Rationale: the numbers are the part customers cannot get back, and porting them takes weeks that nobody has once they have decided to leave.

---

## 4. Every other flagged divergence

89 further rows carry a divergence note. Listed by area for reference.

| Area | Item | Divergence |
|---|---|---|
| 1. Company / Organization | Legal & display name | Same level (company/org) and same role tier in both. No divergence. |
| 1. Company / Organization | Billing owner / account owner | Both auto-appoint the signer as first admin. Divergence: Dialpad ties a billing contact to each OFFICE; Genesys keeps billing entirely outside the configuration API. Neither separates 'billing owner' from 'first admin' by default - a real weakness in both. |
| 1. Company / Organization | Default language | Same level for the company default. Divergence in control: Dialpad has an explicit per-setting lock (User Settings Policy) for language; Genesys documents no equivalent per-setting lock. |
| 1. Company / Organization | Password policy | DIVERGENT. Genesys exposes an explicit org-level password policy with an API. Dialpad does not document one - it leans on mandatory MFA and SSO instead. |
| 1. Company / Organization | Multi-factor authentication (MFA) policy | Same level (company) and same role tier. Divergence in default: Dialpad makes MFA MANDATORY for non-SSO users; Genesys makes it an option the admin enables. Dialpad's default is the safer one. |
| 1. Company / Organization | Session policy (inactivity timeout, forced logout) | DIVERGENT. Genesys documents both an inactivity timeout and a universal logout at org level. Dialpad documents neither. |
| 1. Company / Organization | Branding (logo, colours, product naming) | DIVERGENT COVERAGE. Dialpad documents concrete, if narrow, branding controls (desk phone logo, meetings branding). Genesys documents none at tenant level in the sources read. |
| 2. Division / Business unit | Cross-division dialling and directory visibility | DIVERGENT. Genesys scopes visibility by division with documented leaks in certain views. Dialpad scopes by office, as an early-access feature, with a support ticket needed for the multi-office case. Neither delivers a true information barrier out of the box. |
| 3. Location / Site / Office | Creating a site / office | Divergence in ergonomics, not in level. Dialpad offers clone-from-existing at creation (a genuinely useful feature Genesys lacks); Genesys requires an irreversible media-model decision at creation (a genuinely dangerous one Dialpad avoids). |
| 3. Location / Site / Office | Site street address | Same level (per site/office). Divergence: Genesys models floors as first-class children of a Location; Dialpad has no floor concept in the mirrored docs - which matters directly for dispatchable-location compliance in multi-storey buildings. |
| 3. Location / Site / Office | Dispatchable / emergency address per site | Same level (site default, user override) and same role tier. Divergence in sophistication: Dialpad has nomadic/dynamic E911 with network-based address detection and a 10-location personal list; Genesys documents a static per-location ANI plus HELD for phones. Dialpad's is materially better for... |
| 3. Location / Site / Office | Site holidays | DIVERGENT. Dialpad has an explicit holiday object with country defaults and a cross-department view. Genesys folds holidays into general schedules. Dialpad's is significantly friendlier for a normal business. |
| 3. Location / Site / Office | Site caller ID (number and name) | Same level for the site default. Divergence in user control: Dialpad gives the user a caller-ID choice that admins can lock per user; Genesys documents no per-user caller-ID selection, only site and prioritized selection. |
| 3. Location / Site / Office | Extensions, site codes and inter-site dialling | DIVERGENT. Genesys models a managed extension pool with its own permission set and division scoping. Dialpad assigns extensions per user with no pool management documented - which works until a company has two sites that both want short numbers. |
| 3. Location / Site / Office | Assigning users to a site | DIVERGENT CARDINALITY. Genesys allows a user at multiple locations; Dialpad allows exactly one office per user. Genesys's fits hybrid workers better; Dialpad's is unambiguous for emergency addressing, which is arguably the more important property. |
| 3. Location / Site / Office | Assigning numbers to a site | Same level. Divergence: Genesys exposes an editable per-number location and an emergency-capable flag; Dialpad exposes neither, and cannot yet reassign numbers from its own number-management page. |
| 3. Location / Site / Office | Assigning devices to a site | Same level. Divergence: Genesys supports phone-reported location (HELD) for automatic dispatchable location; Dialpad's automatic detection is app-based (Dynamic E911) and explicitly does NOT cover desk phones, room phones or generic SIP devices. |
| 3. Location / Site / Office | Site-wide settings applied in bulk across sites | DIVERGENT. Dialpad has a purpose-built multi-site administration dashboard. Genesys has none documented - a real gap for a product otherwise built for scale. |
| 4. Group / Department / Team | Department vs call group vs hunt group vs security group | DIVERGENT. Genesys uses one object with capability flags; Dialpad uses distinct objects and has no security group. Genesys's flag approach is the better model and is what makes 'assign a role to a group' possible at all. |
| 4. Group / Department / Team | Group membership - manual | Same level and role tier. Divergence: Genesys allows non-admin users to create and own groups; Dialpad's department and contact-centre membership is admin-only throughout. |
| 4. Group / Department / Team | Group membership - dynamic (rules) | CLEAR DIVERGENCE. Genesys has rule-driven membership including relationship-based rules; Dialpad has none. This is the difference between joiner/leaver automation and a manual checklist. |
| 4. Group / Department / Team | Department main number | Same level. Divergence: Dialpad has a per-number label shown to the answering agent, which Genesys does not document - a small but genuinely useful feature for shared teams. |
| 4. Group / Department / Team | Group-level call handling and business hours | Same level. Divergence: Dialpad supports SIMULTANEOUS ring in departments (not in contact centres); Genesys queues do not offer simultaneous. Conversely Genesys offers skills-based routing at any queue, while Dialpad restricts it to contact centres. |
| 4. Group / Department / Team | Group-level permissions (who can see and change the group) | DIVERGENT GRANULARITY. Genesys sets visibility PER GROUP; Dialpad sets one switch for all agents across all departments. Genesys's is more precise; Dialpad's is one click. |
| 4. Group / Department / Team | Duplicating / cloning a group | DIVERGENT. Dialpad supports duplication with documented exclusions; Genesys does not document group duplication at all. |
| 5. People / Users | Provisioning - manual (one person at a time) | Same level and role tier. Divergence in default state: Genesys creates users ACTIVE before they have been invited; Dialpad creates them PENDING until they accept. Dialpad's is the safer default - an active account nobody has claimed is an unowned credential. |
| 5. People / Users | Provisioning - bulk CSV import | DIVERGENT. Genesys has a full CSV import path; Dialpad has bulk editing of existing users but no documented CSV creation - it steers customers to SCIM or directory-based adds instead. |
| 5. People / Users | Provisioning - SCIM (automatic sync from the identity system) | Both support SCIM at the same level. Divergence in failure behaviour, and it is significant: Dialpad's documented fallbacks SILENTLY SPEND MONEY (auto-buying licences) and SILENTLY CHOOSE AN OFFICE (which sets an emergency address). Genesys documents mappings but not comparable auto-purchase... |
| 5. People / Users | Provisioning - SSO and just-in-time creation | Same level, same role tier. Divergence: Genesys documents just-in-time-friendly options (SSO without an email address, multiple providers); Dialpad ties SSO tightly to its MFA policy. Neither documents true JIT account creation on first sign-in - both expect SCIM or an explicit add. |
| 5. People / Users | Profile fields | DIVERGENT OWNERSHIP - a genuinely interesting difference. Genesys treats the profile as admin-editable configuration. Dialpad treats it as the USER'S OWN, explicitly withheld from office admins. Dialpad's boundary is better for privacy and worse for data quality. |
| 5. People / Users | Extension assignment | Same level. Divergence: Genesys manages a pool; Dialpad assigns ad hoc. See the extension-pool row in Area 3. |
| 5. People / Users | Role assignment to a person | Same level. Divergence: Genesys can assign roles at user creation; Dialpad requires the user to have logged in first, which means a new starter's access cannot be fully prepared before day one. |
| 5. People / Users | Manager / reporting hierarchy | CLEAR DIVERGENCE. Genesys models a reporting hierarchy and builds features on it. Dialpad documents none. |
| 5. People / Users | Lifecycle - suspend / deactivate | DIVERGENT. Genesys has a first-class inactive state; Dialpad appears to offer only active or deleted. Without a suspend state, a notice period forces a choice between leaving access open and destroying the account. |
| 5. People / Users | Lifecycle - offboard / delete | DIVERGENT DEPTH. Dialpad documents the offboarding contract precisely - window, anonymisation, export, licence, analytics. Genesys documents the state but not the data consequences. |
| 6. Numbers | Number inventory (one list of every number) | Same level and purpose. Divergence: Dialpad's is SMS/A2P-registration oriented (brand, campaign, use case, textable); Genesys's is carrier oriented (service provider, ranges, emergency capability, porting status). Dialpad's cannot yet assign numbers; Genesys's can. |
| 6. Numbers | Number types | Same set of types. Divergence: Dialpad forbids toll-free on an individual user; Genesys does not document that restriction. Dialpad also treats SMS capability as a first-class number attribute, reflecting US A2P registration; Genesys keeps messaging separate. |
| 6. Numbers | Assigning a number to a person | Same level. Divergence: Genesys assigns to a specific LINE SLOT on the person (work 1-4, home, mobile), which is more precise; Dialpad assigns to the person and lets them hold up to 30. |
| 6. Numbers | Primary vs additional numbers per person | Same level. Divergence: Dialpad exposes an explicit, lockable per-user caller-ID choice; Genesys's model is slot-based with no documented user-facing choice. |
| 6. Numbers | Number-level routing and business hours | DIVERGENT. Genesys supports per-number hours through flows; Dialpad does not - numbers on one line share that line's hours. Genesys is right for campaign and multi-brand numbers. |
| 6. Numbers | Emergency capability per number | DIVERGENT. Genesys exposes and enforces per-number emergency capability. Dialpad does not document it - most likely because it manages emergency routing itself rather than exposing the carrier layer. |
| 6. Numbers | Porting a number in (bringing your number with you) | Both cover porting thoroughly. Divergence in shape: Genesys documents the CARRIER PROCESS (NPAC, LRN, RespOrg, rejection causes); Dialpad documents PER-COUNTRY procedures. Genesys's helps you diagnose a stuck port; Dialpad's helps you start one in Bulgaria. |
| 6. Numbers | Porting a number out (leaving) | Both support and document it. No level or role divergence. |
| 6. Numbers | Parking / releasing a number (the reserved pool) | DIVERGENT DEPTH. Dialpad has a proper reserved pool with history and behaviour options. Genesys has an 'unassigned' filter. Dialpad's is materially better designed. |
| 6. Numbers | Number redirection / disaster routing | DIVERGENT. Genesys has organization-level disaster number routing (regionally limited); Dialpad has per-line failover numbers. Different scales of the same problem. |
| 6. Numbers | Number export and reporting | Both export. Divergence in fields, and it maps to their philosophies: Genesys exports carrier and lifecycle facts (emergency capability, porting, purchased-by, disconnected-by); Dialpad exports messaging-compliance facts (textable, brand, campaign). |
| 7. Devices / Endpoints | Assigning a device to a person | Same level. Divergence: Dialpad supports user SELF-PROVISIONING of desk phones as an office-level option; Genesys requires an admin. Self-provisioning saves admin time and weakens the asset register. |
| 7. Devices / Endpoints | Assigning a device to a site or common area | Same level and concept. Divergence: Dialpad's room phones explicitly have no voicemail; Genesys does not draw that distinction, since a phone there is simply a phone assigned to a site. |
| 7. Devices / Endpoints | Device-level emergency address | DIVERGENT COVERAGE, and neither is complete. Genesys covers HARDWARE with HELD but not apps. Dialpad covers DESKTOP AND BROWSER APPS with Dynamic E911 but explicitly not hardware or mobile. Between them they cover the field; individually each leaves a category addressed only by a static record. |
| 7. Devices / Endpoints | Provisioning method (how a phone gets its settings) | Both support vendor provisioning. Divergence: Genesys documents the network-level mechanics (DHCP options, DNS, ZTP) for a telephony engineer; Dialpad documents a per-device wizard for an office manager. Same trade-off as everywhere else in Area 7. |
| 7. Devices / Endpoints | Bulk device import | DIVERGENT. Genesys supports bulk phone import; Dialpad does not document one, relying on per-device provisioning and self-service. |
| 7. Devices / Endpoints | Line keys (the buttons on a desk phone) | Both support line keys. Divergence: Genesys manages them through the inheriting base-settings system; Dialpad configures them per phone. |
| 7. Devices / Endpoints | Shared devices and hot desking | Same concept at the same level. Divergence in documentation depth: Dialpad documents the whole flow including the credential and the session expiry; Genesys names the setting and little else. |
| 7. Devices / Endpoints | Analogue devices and adaptors (ATA, fax machines) | DIVERGENT. Genesys supports analogue hardware through its generic SIP type. Dialpad supports fax as a service but does not document analogue device support - which matters for any customer with lift phones or a fire panel. |
| 8. Roles & permissions | Role - definition and creation | DIVERGENT. Genesys: unlimited custom roles. Dialpad: five fixed roles, custom roles explicitly unsupported, with group-level granularity acknowledged as missing ('Not yet, but we're working on adding group and shared line granularity'). |
| 8. Roles & permissions | Custom roles | CLEAR DIVERGENCE. Supported in one, absent in the other. This is the single biggest RBAC gap between the two products. |
| 8. Roles & permissions | Permission conditions (attribute-based restriction) | DIVERGENT. Genesys has attribute-based conditions with a simulator. Dialpad has nothing comparable. |
| 8. Roles & permissions | Built-in role: division / business-unit admin | DIVERGENT. Genesys has an arbitrary logical scope (division) that any role can be granted against. Dialpad's only scope unit is the office; a Regional Admin holds several offices. A Dialpad customer cannot scope an admin to 'the retail brand' unless that brand happens to be an office. |
| 8. Roles & permissions | Built-in role: site / office admin | DIVERGENT. Dialpad has an explicit office-admin tier and a regional-admin variant. Genesys has neither - site work is a permission domain scoped by division. A customer wanting 'admin of the Manchester office only' gets it natively in one product and has to model it as a division in the other. |
| 8. Roles & permissions | Built-in role: group / department admin | DIVERGENT. Dialpad has explicit per-department and per-contact-centre admin tiers. Genesys splits the same job across group ownership, routing permissions and the Supervisor role, scoped by division. Dialpad also acknowledges its own gap: group-level granularity in the newer RBAC roles is 'not yet'... |
| 8. Roles & permissions | Built-in role: user / people admin | Same intent, both present. Minor divergence: the Genesys role is age-dependent (missing in pre-June-2022 orgs), Dialpad's is available to all Enterprise users on any plan. |
| 8. Roles & permissions | Built-in role: telephony / number admin | DIVERGENT. Genesys has a named telephony-admin role with a clean boundary. Dialpad has no such role - to let someone manage numbers you make them an office admin, which also gives them that office's recordings. |
| 8. Roles & permissions | Built-in role: reports & analytics | Both provide a read-only analytics role. Divergence: Dialpad splits analytics (Analytics Manager) from quality review (Call QA Analyst); Genesys folds dashboard access into Supervisor and quality into Quality Evaluator. Similar shape, different seams. |
| 8. Roles & permissions | Built-in role: end user / employee | Same concept. Divergence in control: Genesys expresses the baseline as an editable ROLE (you can add permissions to it); Dialpad expresses it as a fixed baseline plus a separate policy layer that REMOVES the ability to change named personal settings. Genesys grants upward; Dialpad restricts... |
| 8. Roles & permissions | Roles granted to a group | DIVERGENT. Genesys grants roles to groups; Dialpad grants only to users and says group granularity is still coming. |
| 8. Roles & permissions | Checking what a person can actually do | DIVERGENT DEPTH. Genesys answers 'what can this person do, and where' precisely. Dialpad answers it approximately, by search and by proxying into the account. |
| 8. Roles & permissions | Proxy / impersonation access | DIVERGENT. Dialpad has it, explicitly gated and explicitly bounded. Genesys documents no equivalent. |
| 9. Personal / self-service | Display name, preferred name and pronouns | Divergence in ownership, restated from Area 5: Dialpad protects the personal profile from office admins; Genesys treats profile editing as an ordinary directory permission. Dialpad documents PRONOUNS as a first-class profile field; Genesys does not. |
| 9. Personal / self-service | Profile photo | Same level, both user-owned. Divergence is only in auto-population, which Dialpad documents and Genesys does not. |
| 9. Personal / self-service | Personal voicemail greeting | Same level. Divergence in control: Dialpad has an explicit bulk-push AND an explicit lock for this exact setting; Genesys has neither - it sets voicemail POLICY at org level but leaves the greeting entirely to the user. |
| 9. Personal / self-service | Device and app preferences (ringtone, audio devices, hold music) | Same level. Divergence: Dialpad enumerates these as named, individually lockable settings; Genesys handles hardware through base settings inheritance and leaves the WebRTC phone to the user. |
| 9. Personal / self-service | Personal call-handling rules | CLEAR DIVERGENCE. Dialpad gives individuals their own routing rules with an admin lock. Genesys does not - routing belongs to flows and queues. Dialpad's suits knowledge workers; Genesys's suits contact centres. |
| 9. Personal / self-service | Blocked numbers | DIVERGENT. Dialpad documents personal and department-level blocking; Genesys documents neither at this level. |
| 9. Personal / self-service | Outbound caller ID choice | DIVERGENT. Dialpad gives the user a constrained choice with an admin lock; Genesys resolves caller ID at the site with no personal choice documented. |
| 9. Personal / self-service | Personal timezone | DIVERGENT. Dialpad makes timezone personal with a hard-coded fallback; Genesys binds it to sites and schedules with no personal setting. Genesys's placement avoids the fallback trap entirely. |
| 9. Personal / self-service | Personal contacts | DIVERGENT SCALE. Genesys treats external contacts as a major CRM-adjacent product area with division scoping. Dialpad offers a shared company list plus personal sync. Genesys's matters for multi-brand isolation; Dialpad's is sufficient for a single business. |
| 9. Personal / self-service | Personal emergency address (nomadic / remote working) | Same level and the same site-default-plus-user-override shape. DIVERGENT SOPHISTICATION: Dialpad has nomadic detection with network recognition, a 10-location list and address verification; Genesys has a manual remote-address article plus HELD for hardware. Dialpad's is clearly better for the... |
| 10. Inheritance & override | The precedence chain (which level wins) | DIVERGENT COMPLETENESS. Dialpad states a precedence rule explicitly and applies it to two subsystems (user settings policies and retention). Genesys has no stated general precedence rule at all - each domain has its own placement and there is no inheritance between them. Dialpad's is the better... |
| 10. Inheritance & override | Which settings inherit and which are set at exactly one level | Broad agreement on the extremes - security at the top, presence at the bottom - and disagreement about the middle. The middle is where the divergence table in the summary lives. |
| 10. Inheritance & override | Templates, policies and profiles | DIVERGENT SHAPE. Genesys has one deep template system for one object type. Dialpad has several shallow mechanisms across many object types. Neither has a general 'apply this configuration to these objects' facility. |
| 10. Inheritance & override | Visible inheritance indicators | DIVERGENT. One product has the right UI idiom and applies it to one object type. The other has inheritance and does not show it at all. |
| 11. Setup sequence | Step 1: Company object and security baseline | Same step, same role, same position in both. No divergence. |
| 11. Setup sequence | Step 7: People | DIVERGENT DEFAULT STATE and role timing - see Area 5. Dialpad's requirement that a user log in before their permissions can be set means access cannot be fully prepared before day one. |
| 11. Setup sequence | Step 10: Personal settings, apps and training | DIVERGENT - Dialpad can pre-set and lock ten to fifteen personal settings; Genesys can do neither. |
| 11. Setup sequence | Step 11: Governance - retention, audit and alerts | DIVERGENT - see Area 12. Genesys has a real audit viewer and event stream; Dialpad documents no configuration audit log at all. |
| 11. Setup sequence | Step 12: Go-live verification and cutover | DIVERGENT TOOLING. Genesys provides a call simulator for pre-go-live testing; Dialpad provides a readiness checklist. Both are useful and they are not the same thing. |
| 12. Admin ops & governance | Staging / test environment | DIVERGENT. Genesys provides targeted simulators; Dialpad provides neither those nor a sandbox. Neither provides a staging tenant. |
| 12. Admin ops & governance | Admin notifications and alerts | DIVERGENT APPROACH. Genesys gives you the raw event stream and expects you to build alerting. Dialpad hand-picks two notifications and sends them. Dialpad's works out of the box for those two cases; Genesys's works for every case if you have an engineer. |
| 12. Admin ops & governance | Offboarding data handling | DIVERGENT DEPTH. Dialpad states the offboarding data contract precisely; Genesys documents the state change but not its data consequences. Precision here is a virtue - but 72 hours is too short a window whatever it says. |

---

*Full citations for every claim are in column R of the workbook.*
