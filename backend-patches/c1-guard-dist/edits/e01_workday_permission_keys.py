"""default-api dist/constants/workdayPermissions.js - the PE-5 permission keys.

Measured on 104.194.8.181 (`mcm-api-new`), 21 Sep 2026, md5
20fd43c75401a8d029c4a5ac20489132. The live file is BEHIND the source:

    readSupervisorDutySwitch    0 occurrences
    SUPERVISOR_DUTY_SWITCH_KEY  0 occurrences
    isSupervisorRole            0 occurrences
    readDutyLock                2 occurrences   <- positive control, same file

So the supervisor switch the source has carried since fbfdb80 is added here
along with PE-5's per-contact-centre reading. Without both, the guard would
call functions the deployed constants file does not export.

The live readDutyLock is left exactly as it is. It is behaviourally identical
to the source's readDutyPolicyFlag(settings, DUTY_LOCK_KEY), and the smallest
diff is the safest one.
"""

MARKER = "MCM_PE5_WORKDAY_KEYS_V1"

OLD_EXPORTS = 'exports.readDutyLock = exports.resolveWorkdayPermission = exports.WORKDAY_REFUSALS = exports.DUTY_POLICY_SECTION = exports.workdayTreePath = exports.WORKDAY_TREE_MODULE = exports.isWorkdayKey = exports.workdayColumnForRole = exports.WORKDAY_DEFAULTS = exports.WORKDAY_SENTENCES = exports.WORKDAY_KEYS = void 0;'
NEW_EXPORTS = ('exports.resolveSupervisorDutySwitch = exports.readQueueDutySwitch = exports.QUEUE_DUTY_SWITCH_KEY = '
               'exports.readSupervisorDutySwitch = exports.readDutyPolicyFlag = exports.SUPERVISOR_DUTY_SWITCH_KEY = '
               'exports.DUTY_LOCK_KEY = exports.isSupervisorRole = ') + OLD_EXPORTS

OLD_COLUMN = '''    if (key === "MANAGER" || key === "SUB-ADMIN")
        return "SUPERVISOR";'''
NEW_COLUMN = '''    if (key === "MANAGER" || key === "SUB-ADMIN" || key === "SUPERVISOR")
        return "SUPERVISOR";'''

OLD_COLUMN_EXPORT = 'exports.workdayColumnForRole = workdayColumnForRole;'
NEW_COLUMN_EXPORT = 'exports.workdayColumnForRole = workdayColumnForRole;\n' + \
    '/*' + MARKER + ' - the SUPERVISOR role itself, not the column admins share. */\n' + \
    'const isSupervisorRole = (role) => String(role !== null && role !== void 0 ? role : "").trim().toUpperCase().replace(/_/g, "-") === "SUPERVISOR";\n' + \
    'exports.isSupervisorRole = isSupervisorRole;'

OLD_REFUSALS = '''exports.WORKDAY_REFUSALS = {
    default: "Your role does not allow this.",
    tree: "Your role does not allow this.",
    locked: "Your supervisor sets your status.",
};'''
NEW_REFUSALS = '''exports.WORKDAY_REFUSALS = {
    default: "Your role does not allow this.",
    tree: "Your role does not allow this.",
    locked: "Your supervisor sets your status.",
    switch_off: "Supervisors may not change other people's duty here yet. The account owner can switch it on under Company Rules.",
};'''

OLD_LOCK_BRANCH = '''    if (input.key === "duty.own" && column === "AGENT" && input.lockOwnStatus) {
        return { ok: false, reason: "locked", message: exports.WORKDAY_REFUSALS.locked };
    }'''
NEW_LOCK_BRANCH = OLD_LOCK_BRANCH + '''
    /* Before the tree, so a ticked box cannot open what nobody switched on. */
    if (input.key === "duty.others" && (0, exports.isSupervisorRole)(input.role) && input.supervisorMayChangeDuty !== true) {
        return { ok: false, reason: "switch_off", message: exports.WORKDAY_REFUSALS.switch_off };
    }'''

OLD_TAIL = 'exports.readDutyLock = readDutyLock;'
NEW_TAIL = '''exports.readDutyLock = readDutyLock;
/* The supervisor switch, per company and per contact centre. */
exports.DUTY_LOCK_KEY = "lock_own_status";
exports.SUPERVISOR_DUTY_SWITCH_KEY = "supervisor_may_change_duty";
/* `1`/"1"/"true" count: JSON through MySQL and back has arrived in those shapes. */
const readDutyPolicyFlag = (policySettings, key) => {
    const section = policySettings && typeof policySettings === "object"
        ? policySettings[exports.DUTY_POLICY_SECTION]
        : undefined;
    const value = section && typeof section === "object" ? section[key] : undefined;
    return value === true || value === 1 || value === "1" || value === "true";
};
exports.readDutyPolicyFlag = readDutyPolicyFlag;
/* The company's answer. Ships off. */
const readSupervisorDutySwitch = (policySettings) => (0, exports.readDutyPolicyFlag)(policySettings, exports.SUPERVISOR_DUTY_SWITCH_KEY);
exports.readSupervisorDutySwitch = readSupervisorDutySwitch;
exports.QUEUE_DUTY_SWITCH_KEY = "supervisors_may_change_duty";
/* One contact centre's own answer, or undefined when it has not chosen. */
const readQueueDutySwitch = (queueSettings) => {
    const source = queueSettings && typeof queueSettings === "object" ? queueSettings : null;
    if (!source)
        return undefined;
    const nested = source.advanced_settings && typeof source.advanced_settings === "object" ? source.advanced_settings : null;
    const value = source[exports.QUEUE_DUTY_SWITCH_KEY] !== undefined ? source[exports.QUEUE_DUTY_SWITCH_KEY] : nested ? nested[exports.QUEUE_DUTY_SWITCH_KEY] : undefined;
    if (value === undefined || value === null || value === "")
        return undefined;
    return value === true || value === 1 || value === "1" || value === "true";
};
exports.readQueueDutySwitch = readQueueDutySwitch;
/* The contact centre's answer, else the company's, else OFF. */
const resolveSupervisorDutySwitch = (policySettings, queueSettings) => {
    const queue = (0, exports.readQueueDutySwitch)(queueSettings);
    if (queue !== undefined)
        return queue;
    return (0, exports.readSupervisorDutySwitch)(policySettings);
};
exports.resolveSupervisorDutySwitch = resolveSupervisorDutySwitch;'''

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "constants/workdayPermissions.js",
    "expected_md5": "20fd43c75401a8d029c4a5ac20489132",
    "anchors": [
        ('exports.WORKDAY_TREE_MODULE = "agent_workday";', 1),
        ('exports.DUTY_POLICY_SECTION = "duty_policy";', 1),
        (OLD_EXPORTS, 1),
        (OLD_REFUSALS, 1),
        (OLD_TAIL, 1),
    ],
    "edits": [
        ("export list", OLD_EXPORTS, NEW_EXPORTS, 1),
        ("SUPERVISOR reads as the supervisor column", OLD_COLUMN, NEW_COLUMN, 1),
        ("isSupervisorRole", OLD_COLUMN_EXPORT, NEW_COLUMN_EXPORT, 1),
        ("switch_off refusal sentence", OLD_REFUSALS, NEW_REFUSALS, 1),
        ("switch_off branch", OLD_LOCK_BRANCH, NEW_LOCK_BRANCH, 1),
        ("duty-policy flag readers and the PE-5 queue switch", OLD_TAIL, NEW_TAIL, 1),
    ],
    "install": [],
    "guard_keys": [],
}
