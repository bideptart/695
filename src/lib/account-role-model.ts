/* The account role model, on two axes — item C1.
 *
 * Not seven roles on a person. Administration of the company and its offices
 * lives on the PERSON; everything else is one field on a MEMBERSHIP row. This
 * file is the whole decision, pure: no imports, no database, no express, so the
 * server, the screens and the tests all read the same answer.
 *
 *   AXIS 1 — on the person
 *     is_account_owner   the whole company. Stored role ADMIN today; the
 *                        storage name is NOT renamed by this work.
 *     is_admin           this person administers something
 *     admin_office_ids   WHICH offices. A list, or the explicit token ALL.
 *                        An EMPTY list covers NOBODY. Never a default.
 *
 *   AXIS 2 — on each group membership
 *     { group_id, group_type, role }  role is one of
 *     admin | operator | supervisor | null, and `supervisor` is only
 *     meaningful where group_type is contact_centre or coaching_team.
 *
 * The scope cannot be forgotten because the scope IS the row: nobody is a
 * supervisor without being a supervisor OF something.
 *
 * WHY THE TOKEN, not an empty list. "Every office" is a decision somebody
 * makes and can be seen to have made. Reading an absent list as "all" is how
 * an administrator ends up editing somebody in another city, so absent and
 * empty both mean NOBODY here and the screen has to offer ALL explicitly.
 *
 * ID SHAPES. Offices and people are dashed uuids (users.uuid, sites.uuid are
 * varchar(36) on 181). A contact centre is a MongoDB ObjectId — 24 hex
 * characters, no dashes. Mixing the two is what made an earlier attempt refuse
 * the attack AND the control; both shapes are tested here on purpose.
 *
 * WHAT THIS FILE DOES NOT DO. It does not replace the permission tree, which
 * stays for button-level checks, and it does not re-implement decideRoleChange
 * (only an account owner grants account ownership — already enforced elsewhere).
 */

export type GroupType = "office" | "department" | "contact_centre" | "coaching_team";

export type MembershipRole = "admin" | "operator" | "supervisor" | null;

export const GROUP_TYPES: ReadonlyArray<GroupType> = ["office", "department", "contact_centre", "coaching_team"];

export const MEMBERSHIP_ROLES: ReadonlyArray<Exclude<MembershipRole, null>> = ["admin", "operator", "supervisor"];

/** The group types on which `supervisor` means anything. */
export const SUPERVISABLE_GROUP_TYPES: ReadonlyArray<GroupType> = ["contact_centre", "coaching_team"];

/** The explicit, visible "every office" choice. Never inferred from an absence. */
export const ALL_OFFICES = "ALL" as const;

export type OfficeScope = string[] | typeof ALL_OFFICES;

export interface Membership {
    group_id: string;
    group_type: GroupType;
    role: MembershipRole;
}

export interface PersonAxes {
    uuid: string;
    /** Stored today as the role string ADMIN. Storage is not renamed by C1. */
    is_account_owner: boolean;
    is_admin: boolean;
    /** A list of office uuids, or ALL_OFFICES. An empty list covers nobody. */
    admin_office_ids: OfficeScope;
    memberships: Membership[];
}

/** What the decision needs to know about the person being acted on. */
export interface TargetPerson {
    uuid: string;
    /** users.site_uuid. Null or blank when the person has no office. */
    office_id?: string | null;
    memberships?: Membership[];
}

/* ------------------------------------------------------------------ */
/* Id shapes                                                          */
/* ------------------------------------------------------------------ */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

/** sites.uuid / users.uuid — varchar(36), dashed. */
export const isOfficeIdLike = (value: unknown): boolean => UUID_RE.test(String(value ?? "").trim());

/** A contact centre's identity is a MongoDB ObjectId. Dashed ids are accepted
    too, because departments and coaching teams are uuid-keyed. */
export const isGroupIdLike = (value: unknown): boolean => {
    const v = String(value ?? "").trim();
    return OBJECT_ID_RE.test(v) || UUID_RE.test(v);
};

/** Trim, drop blanks and wrong shapes, de-duplicate, keep order. */
export function cleanIdList(list: unknown, shape: (v: unknown) => boolean): string[] {
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of list) {
        const value = String(item ?? "").trim();
        if (!value || !shape(value) || seen.has(value)) continue;
        seen.add(value);
        out.push(value);
    }
    return out;
}

/* ------------------------------------------------------------------ */
/* Reading what is stored                                             */
/* ------------------------------------------------------------------ */

const asObject = (value: unknown): Record<string, unknown> | null => {
    if (typeof value === "string") {
        try {
            return asObject(JSON.parse(value));
        } catch {
            return null;
        }
    }
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
};

/** Is this the explicit ALL token, however it was spelled? */
export const isAllOffices = (value: unknown): boolean => String(value ?? "").trim().toUpperCase() === ALL_OFFICES;

/**
 * `users.settings.admin_scope.admin_office_ids` as stored -> an office scope.
 *
 * The three readings are kept apart on purpose:
 *   ALL           the explicit choice. Every office.
 *   []            a real, empty list. NOBODY. This is a configuration error a
 *                 screen should show, not a reason to widen anybody.
 *   absent/junk   also NOBODY — same answer as empty, so a corrupted blob can
 *                 never be read as company-wide.
 */
export function readOfficeScope(raw: unknown): OfficeScope {
    if (isAllOffices(raw)) return ALL_OFFICES;
    if (Array.isArray(raw)) {
        if (raw.some((item) => isAllOffices(item))) return ALL_OFFICES;
        return cleanIdList(raw, isOfficeIdLike);
    }
    return [];
}

/** One membership row as stored -> a Membership, or null when unusable. */
export function readMembership(raw: unknown): Membership | null {
    const source = asObject(raw);
    if (!source) return null;
    const group_id = String(source.group_id ?? source.group_uuid ?? source._id ?? "").trim();
    if (!isGroupIdLike(group_id)) return null;
    const typeRaw = String(source.group_type ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    /* The reference platform spells a contact centre `callcenter`; ours is a
       call queue. Both arrive here and mean contact_centre. */
    const group_type = (typeRaw === "callcenter" || typeRaw === "call_centre" || typeRaw === "call_center" || typeRaw === "queue"
        ? "contact_centre"
        : typeRaw) as GroupType;
    if (!GROUP_TYPES.includes(group_type)) return null;
    const roleRaw = String(source.role ?? "").trim().toLowerCase();
    const role = (MEMBERSHIP_ROLES as ReadonlyArray<string>).includes(roleRaw) ? (roleRaw as MembershipRole) : null;
    return { group_id, group_type, role };
}

/** A stored list of memberships -> the ones we can read, in order. */
export function readMemberships(raw: unknown): Membership[] {
    if (!Array.isArray(raw)) return [];
    const out: Membership[] = [];
    const seen = new Set<string>();
    for (const item of raw) {
        const row = readMembership(item);
        if (!row || seen.has(row.group_id)) continue;
        seen.add(row.group_id);
        out.push(row);
    }
    return out;
}

/* ------------------------------------------------------------------ */
/* C6's server half: a role has to fit the group it is written on      */
/* ------------------------------------------------------------------ */

export type RoleFitProblem = { field: "role" | "group_type"; message: string };

export const ROLE_FIT_MESSAGES = {
    UNKNOWN_TYPE: "That is not a kind of group we have. Choose an office, a department, a contact centre or a coaching team.",
    UNKNOWN_ROLE: "A role on a group is Admin, Operator, Supervisor, or none.",
    SUPERVISOR_NOT_HERE: "Supervisor belongs to a contact centre or a coaching team. A department has an admin and operators.",
} as const;

/**
 * May `role` be written on a membership of `group_type`? This is the server
 * half of C6. It is a fact about the data rather than a rule somebody has to
 * remember: `supervisor` only means something where there are calls to watch.
 */
export function checkRoleFitsGroup(group_type: unknown, role: unknown): RoleFitProblem | null {
    const type = String(group_type ?? "").trim().toLowerCase() as GroupType;
    if (!GROUP_TYPES.includes(type)) return { field: "group_type", message: ROLE_FIT_MESSAGES.UNKNOWN_TYPE };
    const wanted = String(role ?? "").trim().toLowerCase();
    if (wanted === "" || wanted === "null" || wanted === "none") return null;
    if (!(MEMBERSHIP_ROLES as ReadonlyArray<string>).includes(wanted)) {
        return { field: "role", message: ROLE_FIT_MESSAGES.UNKNOWN_ROLE };
    }
    if (wanted === "supervisor" && !SUPERVISABLE_GROUP_TYPES.includes(type)) {
        return { field: "role", message: ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE };
    }
    return null;
}

/** The roles a screen may offer for this kind of group. */
export function rolesOfferedFor(group_type: GroupType): Array<Exclude<MembershipRole, null>> {
    return MEMBERSHIP_ROLES.filter((role) => !checkRoleFitsGroup(group_type, role));
}

/* ------------------------------------------------------------------ */
/* Axis 1 — the office decision                                        */
/* ------------------------------------------------------------------ */

export type OfficeDenyReason =
    | "not_an_admin" /* the caller administers nothing */
    | "empty_office_list" /* a real, empty list covers nobody */
    | "target_has_no_office" /* refused rather than guessed */
    | "outside_office";

export type OfficeAllowReason = "account_owner" | "self" | "all_offices" | "office";

export type OfficeDecision =
    | { ok: true; reason: OfficeAllowReason }
    | { ok: false; reason: OfficeDenyReason; message: string };

export const OFFICE_DENY_MESSAGES: Record<OfficeDenyReason, string> = {
    not_an_admin: "You do not administer anybody, so this was not allowed.",
    empty_office_list: "Your admin scope has no offices in it, so it covers nobody. Ask the account owner to check it.",
    target_has_no_office: "That person has no office set, so an office admin cannot change them. Set their office first.",
    outside_office: "That person is at an office you do not manage.",
};

/**
 * May this administrator act on this person at all, on the office axis?
 *
 * In order:
 *   1. the account owner is never scoped
 *   2. acting on yourself is never scoped
 *   3. not an admin at all -> nobody but themselves
 *   4. ALL -> the whole company (an explicit choice somebody made)
 *   5. an EMPTY list covers NOBODY
 *   6. a target with NO office is REFUSED, never guessed
 *   7. otherwise the target's office must be in the list
 */
export function decideOfficeAccess(caller: PersonAxes, target: TargetPerson): OfficeDecision {
    if (caller.is_account_owner) return { ok: true, reason: "account_owner" };
    if (String(caller.uuid ?? "").trim() === String(target.uuid ?? "").trim()) return { ok: true, reason: "self" };
    if (!caller.is_admin) return { ok: false, reason: "not_an_admin", message: OFFICE_DENY_MESSAGES.not_an_admin };

    const scope = caller.admin_office_ids;
    if (scope === ALL_OFFICES) return { ok: true, reason: "all_offices" };

    const offices = cleanIdList(scope, isOfficeIdLike);
    if (offices.length === 0) return { ok: false, reason: "empty_office_list", message: OFFICE_DENY_MESSAGES.empty_office_list };

    const office = String(target.office_id ?? "").trim();
    if (!office) return { ok: false, reason: "target_has_no_office", message: OFFICE_DENY_MESSAGES.target_has_no_office };

    return offices.includes(office)
        ? { ok: true, reason: "office" }
        : { ok: false, reason: "outside_office", message: OFFICE_DENY_MESSAGES.outside_office };
}

/* ------------------------------------------------------------------ */
/* Axis 2 — what a membership grants                                   */
/* ------------------------------------------------------------------ */

/**
 * CONFIGURE and LISTEN are separate grants, always. Setting a team's opening
 * hours must not hand over every recording it ever made. These are two
 * permission keys, not one, and C10's mailbox split uses the same pair.
 */
export const GROUP_CONFIGURE_KEY = "contact_centre.action.configure";
export const GROUP_LISTEN_KEY = "contact_centre.action.listen";
export const MAILBOX_CONFIGURE_KEY = "voicemail.action.configure";
export const MAILBOX_LISTEN_KEY = "voicemail.action.listen";

/** Every capability a membership can carry, and which role carries it. */
export type GroupCapability =
    | "configure" /* hours, handling, queue settings, members, alerts */
    | "listen" /* recordings, transcripts, live monitor, whisper, barge */
    | "analytics" /* queue and agent reporting */
    | "duty" /* set somebody available / unavailable */
    | "answer"; /* take that queue's calls */

export const GROUP_CAPABILITIES: ReadonlyArray<GroupCapability> = ["configure", "listen", "analytics", "duty", "answer"];

/** A supervisor watches and helps. They configure nothing — that is the line. */
const CAPABILITY_BY_ROLE: Record<Exclude<MembershipRole, null>, ReadonlyArray<GroupCapability>> = {
    admin: ["configure", "listen", "analytics", "duty", "answer"],
    supervisor: ["listen", "analytics", "duty"],
    operator: ["answer"],
};

export const capabilitiesOf = (role: MembershipRole): ReadonlyArray<GroupCapability> =>
    role ? CAPABILITY_BY_ROLE[role] ?? [] : [];

export type GroupDenyReason =
    | "not_a_member" /* no membership row for that group at all */
    | "role_may_not" /* member, but the role does not carry the capability */
    | "wrong_group_type" /* asked a contact-centre question of a department */
    | "reach_unresolved"; /* the membership lookup failed - fail closed */

export type GroupAllowReason = "company_admin" | "account_owner" | "membership";

export type GroupDecision =
    | { ok: true; reason: GroupAllowReason }
    | { ok: false; reason: GroupDenyReason; message: string };

export const GROUP_DENY_MESSAGES: Record<GroupDenyReason, string> = {
    not_a_member: "That contact centre is not one of yours.",
    role_may_not: "Your role in that group does not allow this.",
    wrong_group_type: "That group is not a contact centre, so this does not apply to it.",
    reach_unresolved: "We could not work out which contact centres are yours, so nothing was changed. Try again in a moment.",
};

export interface GroupAccessInput {
    caller: PersonAxes;
    group_id: string;
    capability: GroupCapability;
    /** Set when the caller's membership rows could not be read. Fails closed. */
    reachUnresolved?: boolean;
    /** Restrict the answer to one kind of group; omit to accept any. */
    expectGroupType?: GroupType;
}

/**
 * May this person do `capability` inside this one group?
 *
 * The account owner and a company-wide admin (ALL offices) pass without a
 * membership. Everybody else needs a row, and the row's role decides. A person
 * with no rows reaches NOTHING — empty is never everything.
 */
export function decideGroupAccess(input: GroupAccessInput): GroupDecision {
    const { caller, capability } = input;
    const group_id = String(input.group_id ?? "").trim();

    if (caller.is_account_owner) return { ok: true, reason: "account_owner" };
    if (caller.is_admin && caller.admin_office_ids === ALL_OFFICES) return { ok: true, reason: "company_admin" };

    if (input.reachUnresolved) {
        return { ok: false, reason: "reach_unresolved", message: GROUP_DENY_MESSAGES.reach_unresolved };
    }

    const row = (caller.memberships ?? []).find((m) => m.group_id === group_id);
    if (!row) return { ok: false, reason: "not_a_member", message: GROUP_DENY_MESSAGES.not_a_member };
    if (input.expectGroupType && row.group_type !== input.expectGroupType) {
        return { ok: false, reason: "wrong_group_type", message: GROUP_DENY_MESSAGES.wrong_group_type };
    }
    return capabilitiesOf(row.role).includes(capability)
        ? { ok: true, reason: "membership" }
        : { ok: false, reason: "role_may_not", message: GROUP_DENY_MESSAGES.role_may_not };
}

/** The contact centres this person reaches for `capability`. Never null. */
export function groupsReachedFor(caller: PersonAxes, capability: GroupCapability, group_type?: GroupType): string[] {
    return (caller.memberships ?? [])
        .filter((m) => (group_type ? m.group_type === group_type : true))
        .filter((m) => capabilitiesOf(m.role).includes(capability))
        .map((m) => m.group_id);
}

/** Is the caller's reach the whole company? Used to tell `null` (everything)
    from `[]` (nothing) at the call sites that narrow a list. */
export const reachesEveryGroup = (caller: PersonAxes): boolean =>
    caller.is_account_owner || (caller.is_admin && caller.admin_office_ids === ALL_OFFICES);

/* ------------------------------------------------------------------ */
/* PE-5 — the per-contact-centre duty switch                           */
/* ------------------------------------------------------------------ */

/** Where the switch lives on a contact centre. Shipped OFF. */
export const DUTY_SWITCH_FIELD = "supervisors_may_change_duty";

export const DUTY_SWITCH_DEFAULT = false;

/** Read the switch off one contact centre's settings. Absent means OFF. */
export function readDutySwitch(queueSettings: unknown): boolean {
    const source = asObject(queueSettings);
    if (!source) return DUTY_SWITCH_DEFAULT;
    const direct = source[DUTY_SWITCH_FIELD];
    if (direct !== undefined) return direct === true || String(direct).trim().toLowerCase() === "true" || direct === 1 || direct === "1";
    const nested = asObject(source.advanced_settings) ?? asObject(source.settings);
    if (nested && nested[DUTY_SWITCH_FIELD] !== undefined) {
        const v = nested[DUTY_SWITCH_FIELD];
        return v === true || String(v).trim().toLowerCase() === "true" || v === 1 || v === "1";
    }
    return DUTY_SWITCH_DEFAULT;
}

export type DutyDenyReason = GroupDenyReason | "switch_off" | "target_not_in_group";

export const DUTY_DENY_MESSAGES: Record<"switch_off" | "target_not_in_group", string> = {
    switch_off: "Supervisors cannot change duty in this contact centre. An admin can switch that on in its settings.",
    target_not_in_group: "You can change duty only for people in the contact centres you supervise.",
};

export type DutyDecision = { ok: true; reason: GroupAllowReason } | { ok: false; reason: DutyDenyReason; message: string };

export interface DutyChangeInput {
    caller: PersonAxes;
    target: TargetPerson;
    group_id: string;
    /** That one contact centre's settings, for the switch. */
    queueSettings?: unknown;
    reachUnresolved?: boolean;
}

/**
 * May the caller change this person's duty in this contact centre?
 *
 * Three questions, all of them, in order: does the caller reach that contact
 * centre with the duty capability; is the target actually in it; and — for a
 * supervisor only — is that contact centre's switch on. Admins are not read
 * against the switch: it exists to hold supervisors back, not admins.
 */
export function decideDutyChange(input: DutyChangeInput): DutyDecision {
    const { caller, target, group_id } = input;

    const access = decideGroupAccess({
        caller,
        group_id,
        capability: "duty",
        reachUnresolved: input.reachUnresolved,
        expectGroupType: "contact_centre",
    });
    if (!access.ok) return access;

    /* An owner or company-wide admin passed without a membership row; there is
       no supervisor switch to read for them, and no group to check twice. */
    if (access.reason !== "membership") return access;

    const inGroup = (target.memberships ?? []).some((m) => m.group_id === String(group_id ?? "").trim());
    if (!inGroup) return { ok: false, reason: "target_not_in_group", message: DUTY_DENY_MESSAGES.target_not_in_group };

    const row = (caller.memberships ?? []).find((m) => m.group_id === String(group_id ?? "").trim());
    if (row?.role === "supervisor" && !readDutySwitch(input.queueSettings)) {
        return { ok: false, reason: "switch_off", message: DUTY_DENY_MESSAGES.switch_off };
    }
    return access;
}

/* ------------------------------------------------------------------ */
/* PE-6 — what a group-scoped admin may NOT do                         */
/* ------------------------------------------------------------------ */

/**
 * A group admin owns membership and duty, never identity, never licensing,
 * never where somebody works. Every reference platform draws this line; ours
 * did not. Keys a group admin is refused whoever the target is.
 */
export const GROUP_ADMIN_FORBIDDEN_KEYS: ReadonlyArray<string> = [
    "account_setting.access.USER.action.delete",
    "account_setting.access.USER.action.restore",
    "person.suspend",
    "person.reactivate",
    "person.signout",
    "licence.assign",
    "licence.remove",
    "office.assign",
];

/** Body fields that change who a person is, where they work, or what they pay
    for. An edit carrying any of them is not a membership verb. */
export const GROUP_ADMIN_FORBIDDEN_FIELDS: ReadonlyArray<string> = [
    "first_name",
    "last_name",
    "email",
    "phone",
    "extension",
    "site_uuid",
    "office_id",
    "role_uuid",
    "custom_role_uuid",
    "caller_id",
    "licence",
    "license",
    "plan_uuid",
    "is_admin",
    "is_account_owner",
    "admin_office_ids",
];

/** Keys whose BODY decides: an edit is a membership verb unless it carries one
    of the fields above. Other keys are not read against the body, so a duty
    call that happens to carry an extension is not mistaken for an identity edit. */
export const GROUP_ADMIN_BODY_DECIDES_KEYS: ReadonlyArray<string> = ["account_setting.access.USER.action.edit"];

const carries = (body: Record<string, unknown>, field: string): boolean => {
    const value = body[field];
    return value !== undefined && value !== null && String(value).trim() !== "";
};

/** The forbidden fields a request body carries, in table order. */
export function forbiddenFieldsIn(body: unknown): string[] {
    const source = asObject(body);
    if (!source) return [];
    return GROUP_ADMIN_FORBIDDEN_FIELDS.filter((field) => carries(source, field));
}

/** Is this beyond a group-scoped admin — identity, licensing or office? */
export function isBeyondGroupAdmin(action: { key: string; body?: unknown } | null | undefined): boolean {
    if (!action) return false;
    if (GROUP_ADMIN_FORBIDDEN_KEYS.includes(action.key)) return true;
    if (!GROUP_ADMIN_BODY_DECIDES_KEYS.includes(action.key)) return false;
    return forbiddenFieldsIn(action.body).length > 0;
}

/* ------------------------------------------------------------------ */
/* MA-4 — whose sessions may this caller end?                          */
/* ------------------------------------------------------------------ */

export type SignOutDenyReason = "not_self" | "outside_office" | "not_an_admin" | "no_target";

export const SIGN_OUT_MESSAGES: Record<SignOutDenyReason, string> = {
    not_self: "You can only sign out your own sessions.",
    outside_office: "That person is at an office you do not manage.",
    not_an_admin: "Signing somebody else out needs an administrator.",
    no_target: "We could not tell whose sessions to end, so nothing was signed out.",
};

export type SignOutDecision = { ok: true; reason: "self" | "admin_action" } | { ok: false; reason: SignOutDenyReason; message: string };

export interface SignOutInput {
    caller: PersonAxes;
    /** Whatever the request named. Ignored entirely on the ordinary route. */
    requestedUuid?: unknown;
    target?: TargetPerson;
    /** True only on the explicit, audited "sign out this person" admin route. */
    adminAction?: boolean;
}

/**
 * The ordinary sign-out route ends YOUR sessions and nobody else's — whatever
 * the body says. Ending a colleague's sessions is a different, explicit,
 * audited admin action, and it is scoped on the office axis like every other
 * admin verb.
 */
export function decideSignOut(input: SignOutInput): SignOutDecision {
    const self = String(input.caller?.uuid ?? "").trim();
    const asked = String(input.requestedUuid ?? "").trim();

    if (!input.adminAction) {
        if (!asked || asked === self) return { ok: true, reason: "self" };
        return { ok: false, reason: "not_self", message: SIGN_OUT_MESSAGES.not_self };
    }

    if (!asked) return { ok: false, reason: "no_target", message: SIGN_OUT_MESSAGES.no_target };
    if (asked === self) return { ok: true, reason: "self" };
    if (!input.caller?.is_account_owner && !input.caller?.is_admin) {
        return { ok: false, reason: "not_an_admin", message: SIGN_OUT_MESSAGES.not_an_admin };
    }
    const office = decideOfficeAccess(input.caller, input.target ?? { uuid: asked });
    if (!office.ok) return { ok: false, reason: "outside_office", message: office.message };
    return { ok: true, reason: "admin_action" };
}

/* ------------------------------------------------------------------ */
/* The grant rule                                                      */
/* ------------------------------------------------------------------ */

export type GrantDenyReason =
    | "not_held" /* granting something the caller does not hold */
    | "outside_scope" /* granting inside a group or office they do not reach */
    | "owner_only" /* only an account owner makes an account owner */
    | "role_misfit"; /* supervisor on a department, and the like */

export const GRANT_MESSAGES: Record<GrantDenyReason, string> = {
    not_held: "You cannot give somebody a role you do not hold yourself.",
    owner_only: "Only the account owner can make somebody an account owner.",
    outside_scope: "You can only change roles inside the offices and groups you manage.",
    role_misfit: ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE,
};

export type GrantDecision = { ok: true } | { ok: false; reason: GrantDenyReason; message: string };

export interface MembershipGrantInput {
    caller: PersonAxes;
    group_id: string;
    group_type: GroupType;
    role: MembershipRole;
}

/**
 * Nobody grants a role they do not hold, or outside their own scope.
 *
 * Deliberately NOT a rebuild of decideRoleChange, which owns the account-owner
 * rule for the stored role string. This is the membership half only.
 */
export function decideMembershipGrant(input: MembershipGrantInput): GrantDecision {
    const { caller, group_id, group_type, role } = input;

    const misfit = checkRoleFitsGroup(group_type, role);
    if (misfit) return { ok: false, reason: "role_misfit", message: misfit.message };

    if (reachesEveryGroup(caller)) return { ok: true };

    const row = (caller.memberships ?? []).find((m) => m.group_id === String(group_id ?? "").trim());
    if (!row) return { ok: false, reason: "outside_scope", message: GRANT_MESSAGES.outside_scope };
    /* Only a group admin hands out roles in that group: a supervisor watches
       and helps, and an operator answers calls. */
    if (row.role !== "admin") return { ok: false, reason: "not_held", message: GRANT_MESSAGES.not_held };
    return { ok: true };
}

/** May the caller give somebody the office-axis flags they are asking for? */
export function decideAdminFlagGrant(args: {
    caller: PersonAxes;
    wants: { is_account_owner?: boolean; is_admin?: boolean; admin_office_ids?: OfficeScope };
}): GrantDecision {
    const { caller, wants } = args;

    if (wants.is_account_owner) {
        return caller.is_account_owner ? { ok: true } : { ok: false, reason: "owner_only", message: GRANT_MESSAGES.owner_only };
    }
    if (caller.is_account_owner) return { ok: true };
    if (!caller.is_admin) return { ok: false, reason: "not_held", message: GRANT_MESSAGES.not_held };

    const asked = wants.admin_office_ids;
    if (asked === undefined) return { ok: true };
    if (asked === ALL_OFFICES) {
        /* Company-wide reach is granted by somebody who has it. */
        return caller.admin_office_ids === ALL_OFFICES ? { ok: true } : { ok: false, reason: "not_held", message: GRANT_MESSAGES.not_held };
    }
    if (caller.admin_office_ids === ALL_OFFICES) return { ok: true };

    const mine = cleanIdList(caller.admin_office_ids, isOfficeIdLike);
    const theirs = cleanIdList(asked, isOfficeIdLike);
    if (mine.length === 0) return { ok: false, reason: "not_held", message: GRANT_MESSAGES.not_held };
    return theirs.every((id) => mine.includes(id)) ? { ok: true } : { ok: false, reason: "outside_scope", message: GRANT_MESSAGES.outside_scope };
}

/* ------------------------------------------------------------------ */
/* The migration fingerprint                                           */
/* ------------------------------------------------------------------ */

/**
 * One short, stable string per person describing the role they effectively
 * hold. The migration prints it for every person BEFORE and AFTER, so
 * "existing people are unchanged" is a diff somebody can read rather than a
 * claim somebody makes.
 */
export function fingerprintPerson(person: PersonAxes): string {
    const offices = person.admin_office_ids === ALL_OFFICES ? "ALL" : cleanIdList(person.admin_office_ids, isOfficeIdLike).slice().sort().join("+") || "-";
    const memberships = (person.memberships ?? [])
        .map((m) => `${m.group_type}:${m.group_id}:${m.role ?? "none"}`)
        .sort()
        .join(",");
    return [
        String(person.uuid ?? "").trim(),
        person.is_account_owner ? "owner" : "-",
        person.is_admin ? "admin" : "-",
        offices,
        memberships || "-",
    ].join("|");
}

export default decideOfficeAccess;
