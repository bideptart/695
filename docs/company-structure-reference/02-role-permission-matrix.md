# Role → permission matrix

Three matrices: what each reference product's built-in roles can do, and a recommended set
for our platform. Capabilities are the admin actions from Areas 1–7, 11 and 12 of the
reference workbook.

**Cell values**

| Value | Meaning |
|---|---|
| **Full** | Can create, read, update and delete, across the whole account |
| **Scoped** | Can create, read, update and delete, but only within a granted scope (division, site, or group) |
| **View** | Can read only |
| **None** | No access |
| **ND** | NOT DOCUMENTED — the source does not say |

Vendor names appear here because this is internal research. They must never reach product
or UI copy.

---

## A note on what could and could not be sourced

**Dialpad's matrix is well sourced.** *Admin Permissions in Dialpad* sets out, tier by tier,
exactly what a Company Admin, Office Admin, Department Admin, Contact Center Admin, Contact
Center Supervisor and Coaching Team Coach can do, in tabular form. The five newer RBAC roles
are described in *Manage User Access with Roles*.

**Genesys's matrix is only partly sourceable.** *Roles and permissions overview* names the
default roles and gives worked examples for three of them — Employee, Telephony Admin and
Quality Evaluator — with their exact permissions and licences. The complete default
role-to-permission table lives on *Products, roles, and permissions list*, and that page
loads its table dynamically after render: the fetched page ends at the literal string
`Loading permission data...`. Everything below for Genesys is therefore either (a) directly
quoted from the overview article, (b) derived from the permission domains in the Platform API
spec, where each operation declares its required permissions, or (c) marked **ND**.

Where a Genesys cell is derived rather than quoted, it is marked *(derived)*. Do not present
a derived cell to a customer as vendor-documented.

---

## Matrix 1 — Genesys Cloud built-in roles

Roles named in the source: **Employee** (automatic for everyone, cannot be removed),
**Admin** (auto-assigned to whoever sets up the organization), **Telephony Admin**,
**Quality Evaluator**, **People Admin** (only in organizations created after 1 June 2022),
**User** and **Supervisor** (renamed from *PureCloud User* / *Engage User* and *PureCloud
Supervisor* / *Engage Supervisor*; legacy names persist in organizations created before 2020).

Any role can additionally be granted over one division, several, all divisions, or all
divisions including future ones — so "Scoped" below means "scoped by division grant".

| Capability | Employee | Admin | Telephony Admin | People Admin | Supervisor | Quality Evaluator | User |
|---|---|---|---|---|---|---|---|
| Read organization details | **Full** *(quoted)* | **Full** | ND | ND | ND | ND | ND |
| Edit organization settings (language, country, security, MFA) | None | **Full** *(directory:organization:admin, derived)* | None | None | None | None | None |
| Create / delete divisions | None | **Full** *(authorization:division:add, derived)* | None | None | None | None | None |
| Grant roles to people | None | **Full** *(authorization:grant:add, derived)* | None | ND | None | None | None |
| Create / edit roles | None | **Full** *(authorization:role:add/edit, quoted as included in Admin)* | None | None | None | None | None |
| Create / edit sites, number plans, outbound routes | None | **Full** | **Full** *(quoted: "Manage phones, numbers, and call routing")* | None | None | None | None |
| Configure and manage Edge devices | None | **Full** | **Full** *(quoted)* | None | None | None | None |
| Create locations / set emergency address | None | **Full** | **Scoped** *(directory:location:add/edit, derived)* | ND | None | None | None |
| Purchase / assign numbers | None | **Full** | **Full** *(quoted; also telephony:plugin:all in the DID articles)* | None | None | None | None |
| Create / edit users | None | **Full** | None | **Full** *(role exists for this purpose; exact permissions ND)* | None | None | None |
| Edit own profile and own location | **Full** *(quoted: "Edit own profile", "Edit own location")* | **Full** | **Full** | **Full** | **Full** | **Full** | **Full** |
| Create / edit groups | ND *(group creation can be granted to non-admin users)* | **Full** | None | ND | ND | None | ND |
| Create / edit queues and routing | None | **Full** | ND | None | **Scoped** *(derived from routing:* domains)* | None | None |
| View queue and agent dashboards, reports | None | **Full** | ND | ND | **Scoped** *(quoted: "The supervisor role is required to view the Queue and Agent dashboards and to view reports")* | ND | None |
| View agent contact-centre features | None | **Full** | ND | ND | **Full** | ND | **Full** *(quoted: "The user role is required to view agent contact center features")* |
| View and edit evaluation forms | None | **Full** | None | None | ND | **Full** *(quoted)* | None |
| View and annotate recordings; view a recording's audit trail | None | **Full** | None | None | ND | **Full** *(quoted)* | None |
| Create new recording encryption keys | None | **Full** | None | None | None | **Full** *(quoted)* | None |
| Set recording retention / deletion protection | None | **Full** *(recording:crossPlatformRetentionPolicy:*, recording:deletionProtection:apply, derived)* | None | None | ND | ND | None |
| View the audit log | None | **Full** *(quoted: Audit Viewer requires the Admin role plus Audits > Audit > View)* | ND | ND | ND | ND | None |
| Billing / invoices | ND — billing is not a Platform API configuration domain | ND | None | None | None | None | None |
| Impersonate a user | **None — no impersonation capability found in the articles or the API spec** | None | None | None | None | None | None |
| Licence held | Collaborate *(quoted)* | ND | Associate *(quoted)* | ND | ND | Genesys Cloud CX 3 *(quoted)* | ND |

**Key structural facts.** A role's licence is the most expensive permission in it, so editing
a role is a pricing change. Wildcard permissions in custom roles are explicitly discouraged,
because a new billable permission silently joins the role. Permission changes take up to five
minutes to take effect. Custom roles are supported and encouraged for subsets of people; the
guidance is to keep the total number of roles to a minimum and prefer editing the Employee
role when everyone needs a new capability.

---

## Matrix 2 — Dialpad built-in roles

Two overlapping systems. The **admin tiers** (Company / Office / Department / Contact Center
Admin, Contact Center Supervisor, Coaching Team Coach) are the long-standing model. The
**five RBAC roles** (Admin, Analytics Manager, Call QA Analyst, Conversation Design Manager,
User Manager) are newer, Enterprise-only, and assignable per office. Custom roles are
explicitly not supported.

### 2a. Admin tiers

| Capability | Company Admin | Office / Regional Admin | Department Admin | Contact Center Admin | CC Supervisor | Coaching Team Coach |
|---|---|---|---|---|---|---|
| Add / remove team members | **Full** | **Scoped** (their office) | None | None | None | None |
| Assign co-admins / regional admins | **Full** | **Scoped** (co-admins only) | None | None | None | None |
| Add / remove Office Admin permissions | **Full** | **None** — *"only Company Admins can add or remove office admin permissions"* | None | None | None | None |
| Buy devices (user and room phones) | **Full** | **Scoped** | None | None | None | None |
| Update company caller ID name (CNAM) | **Full** | None | None | None | None | None |
| Proxy login into a user's account | **Full** *(Advanced/Premium; must be granted)* | Only if explicitly granted | None | None | None | None |
| Enable and configure integrations | **Full** | **Scoped** | None | None | None | None |
| Add failover numbers | **Full** | **Scoped** | None | None | None | None |
| Main line: numbers, operators, call handling, hours, hold music | **Full** | **Scoped** | None | None | None | None |
| Departments: numbers, operators, call handling, hours, hold music | **Full** | **Scoped** | **Scoped** (their departments) | None | None | None |
| Contact centres: numbers, agents, queue handling, hours, hold music, AI playbooks | **Full** | **Scoped** | None | **Scoped** (their contact centres) | None | None |
| Executive-Assistant pairings | **Full** | **Scoped** | None | None | None | None |
| Coaching teams: coaches, trainees, recording and AI settings, dispositions | **Full** | **Scoped** | None | None | None | **Scoped** |
| Listen in / barge / take over | ND | ND *(admin-level on a Sell or Support licence for departments)* | ND | ND | **Scoped** | **Scoped** |
| Set agents available / unavailable | **Full** | **Scoped** | None | **Scoped** | **Scoped** | None |
| Analytics — company-wide | **Full** | None | None | None | None | None |
| Analytics — office | **Full** | **Scoped** | None | None | None | None |
| Analytics — main line / department / contact centre | **Full** | **Scoped** | **Scoped** | **Scoped** | **Scoped** | **Scoped** |
| Call recordings and transcripts | **Full** (whole company) | **Scoped** (their office) | **Scoped** (their department) | **Scoped** (their contact centre) | **Scoped** | **Scoped** (trainees) |
| Export analytics | **Full** | **Scoped** | ND | ND | ND | ND |
| Billing summary, payment history, billing history | **Full** | **Full** | None | None | None | None |
| Set retention policies | **Full** *(a separate named privilege)* | Only if granted | None | None | None | None |
| Change a user's personal profile | **None** — *"Office Admins can do things like assign phone numbers to people and enable integrations, but they can't change your personal profile"* | **None** | None | None | None | None |
| Configuration audit log | **ND — no configuration audit log documented anywhere in the 918-article mirror** | ND | ND | ND | ND | ND |

*Note: a Google Workspace admin or a Microsoft admin has the same level of access as a
Company Admin. A Contact Center Admin must explicitly grant themselves the administrator
permission in each contact centre to see calls in "Monitor All Contact Center", even if they
are already a Company or Office Admin.*

### 2b. The five RBAC roles (Enterprise, assignable per office)

| Capability | Admin | Analytics Manager | Call QA Analyst | Conversation Design Manager | User Manager |
|---|---|---|---|---|---|
| Full office / company settings | **Full or Scoped** *(Company, Office or Regional scope selected at assignment)* | None | None | None | None |
| Configure and manage real-time dashboards | **Full** | **Full** | None | None | None |
| Access and analyse conversation data, AI insights, CSAT, BI reports | **Full** | **Full** | **Scoped** | None | None |
| Review transcripts, recordings, interaction detail | **Full** | **Full** | **Full** | None | None |
| Search conversations by keyword or topic | **Full** | ND | **Full** | None | None |
| Create curated call lists for training and evaluation | **Full** | ND | **Full** | None | None |
| Manage IVR workflows, AI assistants, digital processes | **Full** | None | None | **Full** | None |
| User management, phone assignments, department operations | **Full** | None | None | None | **Full** |
| Create a custom role | **None — "Custom roles are not supported at this time"** | None | None | None | None |
| Group-level or shared-line granularity | **None — "Not yet"** | None | None | None | None |

---

## Matrix 3 — Recommended set for our platform

Nine roles. The design principles, each taken from a specific finding in the research:

1. **Split configuration from listening.** In both reference products, granting someone the
   right to set a team's opening hours also grants them every recording that team made. That
   is the most common over-grant found in the study, and it is avoidable.
2. **Split finance from configuration.** Neither reference product has a billing-only role,
   so letting the finance team see an invoice currently means making them an admin.
3. **Make the break-glass account a real object,** separate from day-to-day company admin,
   with alerting on every use. Neither product models one.
4. **Scope is part of every grant,** and "all divisions" is an explicit, visibly-flagged
   choice rather than a default.
5. **Nobody may grant a role they do not hold, or outside their own scope.** This one rule
   closes almost every privilege-escalation path.

| Capability | Break-glass Owner | Company Admin | Division Admin | Site Admin | Group Admin | Telephony Admin | People Admin | Billing Admin | Compliance / QA | Supervisor | Employee |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Recover access, restore admin rights | **Full** | None | None | None | None | None | None | None | None | None | None |
| Company identity, security policy, MFA, session policy | **Full** | **Full** | None | None | None | None | None | None | View | None | None |
| Create / delete divisions | **Full** | **Full** | None | None | None | None | None | None | View | None | None |
| Create / edit roles | **Full** | **Full** | None | None | None | None | None | None | View | None | None |
| Grant roles to people | **Full** | **Full** | **Scoped** | **Scoped** | None | None | None | None | View | None | None |
| Create / edit sites and locations | **Full** | **Full** | **Scoped** | **Scoped** | None | **Full** | None | None | View | None | None |
| Set site emergency address | **Full** | **Full** | **Scoped** | **Scoped** | None | **Full** | None | None | **View + attest** | None | None |
| Dial plan, outbound routes, trunks | **Full** | **Full** | **Scoped** | View | None | **Full** | None | None | View | None | None |
| Purchase numbers | **Full** | **Full** | **Scoped** | **Scoped** | None | **Full** | None | **View + approve** | View | None | None |
| Assign numbers | **Full** | **Full** | **Scoped** | **Scoped** | **Scoped** | **Full** | **Scoped** | None | View | None | None |
| Provision and assign devices | **Full** | **Full** | **Scoped** | **Scoped** | None | **Full** | None | None | View | None | None |
| Create / edit / delete users | **Full** | **Full** | **Scoped** | **Scoped** | None | None | **Scoped** | None | View | None | None |
| Assign licences | **Full** | **Full** | **Scoped** | None | None | None | **Scoped** | **View + approve** | View | None | None |
| Create / edit groups and queues | **Full** | **Full** | **Scoped** | **Scoped** | **Scoped** | None | None | None | View | None | None |
| Group call handling, hours, holidays | **Full** | **Full** | **Scoped** | **Scoped** | **Scoped** | None | None | None | View | View | None |
| Enable / disable call recording | **Full** | **Full** | **Scoped** | **Scoped** | None | None | None | None | **Full** | None | None |
| **Listen to recordings and read transcripts** | None | **None — deliberately** | None | None | None | None | None | None | **Scoped** | **Scoped** (own team) | Own calls only |
| Live monitoring, listen in, barge | None | None | None | None | None | None | None | None | **Scoped** | **Scoped** (own team) | None |
| Dashboards and reports | **Full** | **Full** | **Scoped** | **Scoped** | **Scoped** | None | None | View | **Scoped** | **Scoped** | Own only |
| Set retention policy / legal hold | **Full** | None | None | None | None | None | None | None | **Full** | None | None |
| Read the audit log | **Full** | View | **Scoped** view | **Scoped** view | None | None | None | None | **Full** | None | None |
| Billing, invoices, payment methods | **Full** | View | None | None | None | None | None | **Full** | None | None | None |
| Impersonate a user | **Full** *(logged, alerted, attributed to the admin)* | Only if separately granted | None | None | None | None | None | None | None | None | None |
| Edit own profile, location, voicemail, hours | **Full** | **Full** | **Full** | **Full** | **Full** | **Full** | **Full** | **Full** | **Full** | **Full** | **Full** |

### Three things this matrix does that neither reference product does

- **Company Admin cannot listen to recordings.** They can turn recording on and off, and they
  can grant the Compliance role — but that grant is logged. This makes "who listened to that
  call" answerable, which it is not in either reference product.
- **Billing Admin has no configuration rights at all,** and approves number and licence
  purchases rather than making them.
- **Compliance / QA holds retention, legal hold and the audit log,** and cannot change
  configuration. The person who can delete recordings is not the person who can make them.

### Minimum role to reach each admin screen

Generate this from the code rather than maintaining it by hand. Genesys demonstrates the
pattern worth copying: every operation in its public API spec declares its required
permissions in an `x-inin-requires-permissions` block, and every help article opens with a
Prerequisites block naming the exact permission (for example *"Authorization > Role > Edit
permission (included in the Admin role)"* or *"Directory > Location > Edit, Directory >
Location > Add"*). A hand-maintained matrix goes stale within one release; a generated one
cannot.

---

## Sources

- Dialpad, *Admin Permissions in Dialpad* — https://help.dialpad.com/docs/admin-permissions-in-dialpad
- Dialpad, *Admin Types in Dialpad* — https://help.dialpad.com/docs/admin-types-in-dialpad
- Dialpad, *Manage User Access with Roles* — https://help.dialpad.com/docs/role-based-access-control
- Dialpad, *Add, Edit or Remove User Permissions* — https://help.dialpad.com/docs/add-remove-user-permissions
- Dialpad, *Manage Your Users* — https://help.dialpad.com/docs/manage-your-users
- Genesys, *Roles and permissions overview* — https://help.genesys.cloud/articles/about-roles-permissions/
- Genesys, *Products, roles, and permissions list* — https://help.genesys.cloud/articles/products-roles-and-permissions-list/ (table renders dynamically; not retrievable by fetch)
- Genesys, *Add roles* — https://help.genesys.cloud/articles/add-roles/
- Genesys, *Edit role page* — https://help.genesys.cloud/articles/edit-role-page/
- Genesys, *Permission conditions* — https://help.genesys.cloud/articles/permission-conditions/
- Genesys, *Divisions overview* — https://help.genesys.cloud/articles/divisions-overview/
- Genesys, *About the audit log viewer* — https://help.genesys.cloud/articles/about-the-audit-log-viewer/
- Genesys Cloud Platform API spec — https://api.mypurecloud.com/api/v2/docs/swagger (1,435 permission strings across 74 domains; retrieved 2026-09-08)
- Zoom Phone Bluepaper, *Admin Experience* — https://library.zoom.com/zoom-workplace/zoom-phone/zoom-phone-bluepaper/admin-experience (tie-breaker on admin tiers: eight roles including Phone Super Admin, Phone Site Admin and four object-scoped admins, plus custom roles)
