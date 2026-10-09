/* ============================================================
   Who may do what in the Campaign area.

   Three tiers, taken from the owner's campaigns-role prototype:

   owner       the account owner (ADMIN, SUPER-ADMIN). Sees every campaign in
               the company and can do everything, including the company-wide
               limits (abandon rate, lines, recording).
   supervisor  MANAGER, SUB-ADMIN, SUPERVISOR - also the campaign manager.
               Builds, edits, runs and watches campaigns for the teams they
               supervise. Only the company-wide limits stay with the owner.
   agent       AGENT. Never opens a campaign: going on duty in My campaigns is
               what brings its calls. No admin screens, no start or stop.

   A company's own role (a custom name) has no tier in its name, so it is read
   from its permission tree: a role that may add or edit campaigns works as a
   supervisor, anything else as an agent.

   The tier only ever NARROWS what the role tree already allows. A key that
   has a `campaign.action.*` permission behind it still needs that permission;
   the tier cannot hand out something the tree refuses. The server stays the
   real gate - this decides what the screens offer and why.
   ============================================================ */

export type CampaignTier = 'owner' | 'supervisor' | 'agent';

export type CampaignAbility =
  | 'list'
  | 'create'
  | 'edit'
  | 'del'
  | 'run'
  | 'monitor'
  | 'move'
  | 'leadsView'
  | 'leadsEdit'
  | 'reports'
  | 'scriptsView'
  | 'scriptsEdit'
  | 'outView'
  | 'outEdit'
  | 'dncView'
  | 'dncAdd'
  | 'dncRemove'
  | 'compView'
  | 'compEdit'
  | 'ceilings'
  | 'leadBook'
  | 'leadReset'
  | 'teamCallbacks';

const OWNER_ROLES = ['ADMIN', 'SUPER-ADMIN', 'SUPER_ADMIN', 'SUPERADMIN'];
const SUPERVISOR_ROLES = ['MANAGER', 'SUB-ADMIN', 'SUB_ADMIN', 'SUPERVISOR', 'CONTACT-CENTER-ADMIN'];
const AGENT_ROLES = ['AGENT'];

const roleKey = (role: unknown): string =>
  String(role ?? '')
    .trim()
    .toUpperCase();

type Tree = Record<string, any> | undefined | null;

/** The tier a role string (and, for a custom role, its campaign tree) works as. */
export const campaignTierFor = (role: unknown, campaignTree?: Tree): CampaignTier => {
  const key = roleKey(role);
  if (OWNER_ROLES.includes(key)) return 'owner';
  if (SUPERVISOR_ROLES.includes(key)) return 'supervisor';
  if (AGENT_ROLES.includes(key)) return 'agent';
  const action = (campaignTree && (campaignTree as any).action) || {};
  return action.add === true || action.edit === true ? 'supervisor' : 'agent';
};

const ALL: CampaignAbility[] = [
  'list', 'create', 'edit', 'del', 'run', 'monitor', 'move', 'leadsView', 'leadsEdit',
  'reports', 'scriptsView', 'scriptsEdit', 'outView', 'outEdit', 'dncView', 'dncAdd',
  'dncRemove', 'compView', 'compEdit', 'ceilings', 'leadBook', 'leadReset', 'teamCallbacks',
];

const TIER_CAN: Record<CampaignTier, Set<CampaignAbility>> = {
  owner: new Set(ALL),
  supervisor: new Set(ALL.filter((k) => k !== 'ceilings')),
  agent: new Set<CampaignAbility>([]),
};

/** What the tier allows, before the role tree is consulted. */
export const tierAllows = (tier: CampaignTier, key: CampaignAbility): boolean =>
  TIER_CAN[tier].has(key);

/* The `campaign.action.*` permission each ability also needs. Abilities not
   listed here have no permission of their own and follow the tier alone. */
export const ABILITY_PERMISSION: Partial<Record<CampaignAbility, string>> = {
  list: 'view',
  create: 'add',
  edit: 'edit',
  del: 'delete',
  run: 'pause',
  leadsView: 'view',
  leadsEdit: 'add',
  scriptsEdit: 'edit',
  outEdit: 'edit',
};

/** The tier AND the role tree. `isAdmin` users read the company plan, which
    has no per-action boxes for most keys, so a missing box is not a refusal
    for them - the same rule the old pages used. */
export const campaignCan = (
  tier: CampaignTier,
  key: CampaignAbility,
  campaignTree: Tree,
  isAdmin = false,
): boolean => {
  if (!tierAllows(tier, key)) return false;
  const perm = ABILITY_PERMISSION[key];
  if (!perm) return true;
  const action = (campaignTree && (campaignTree as any).action) || {};
  if (isAdmin) return action[perm] !== false;
  return action[perm] === true;
};

export const TIER_LABEL: Record<CampaignTier, string> = {
  owner: 'Account owner',
  supervisor: 'Supervisor',
  agent: 'Agent',
};

/** Why a button is greyed out, in the words the prototype uses. */
export const campaignWhy = (tier: CampaignTier, key: CampaignAbility): string => {
  const r = TIER_LABEL[tier];
  if (tier !== 'agent' && tierAllows(tier, key)) return 'Your role does not allow this.';
  switch (key) {
    case 'create':
      return `${r}s can't create campaigns — ask your supervisor.`;
    case 'edit':
      return `${r}s can view settings but not change them.`;
    case 'del':
      return 'Only owners and supervisors can delete.';
    case 'run':
      return "Agents don't start or stop campaigns. Go on duty to receive calls.";
    case 'leadsEdit':
      return 'View only — lists are changed by owners and supervisors.';
    case 'scriptsEdit':
      return 'View only — scripts are written by owners and supervisors.';
    case 'outEdit':
      return 'View only — outcomes are set by owners and supervisors.';
    case 'dncAdd':
      return 'Agents add numbers from the wrap-up screen, not here.';
    case 'dncRemove':
      return 'Only owners and supervisors can remove a number, and a reason is recorded.';
    case 'compEdit':
      return 'View only for your role.';
    case 'ceilings':
      return "Set by the account owner for the whole company. A limit you could raise yourself wouldn't be a limit.";
    case 'leadReset':
      return 'Only owners and supervisors can reset attempts.';
    case 'move':
      return 'Only owners and supervisors move people between campaigns.';
    default:
      return 'Not available for your role.';
  }
};

/* ---- campaign states, in the prototype's words ------------------------- */

export type CampaignState = 'run' | 'pause' | 'sched' | 'done' | 'draft' | 'block';

export const STATE_LABEL: Record<CampaignState, string> = {
  run: 'Running',
  pause: 'Paused',
  sched: 'Scheduled',
  done: 'Completed',
  block: 'Not ready',
  draft: 'Draft',
};

/** The server's campaignStatus (PROCESSING, PAUSE, NEW, RESCHEDULED,
    COMPLETED/COMPLETE, DRAFT) as one of the prototype's six states. A campaign
    that has never started and has nothing to call reads as Not ready. */
export const campaignState = (
  status: unknown,
  opts: { leadsTotal?: number | null; isInbound?: boolean } = {},
): CampaignState => {
  const s = roleKey(status);
  if (s === 'PROCESSING' || s === 'RUNNING' || s === 'ACTIVE') return 'run';
  if (s === 'PAUSE' || s === 'PAUSED') return 'pause';
  if (s === 'COMPLETED' || s === 'COMPLETE' || s === 'STOPPED' || s === 'ENDED') return 'done';
  if (s === 'DRAFT') return 'draft';
  if (!opts.isInbound && opts.leadsTotal === 0) return 'block';
  return 'sched';
};

/** Why Start is refused, or '' when it may start. */
export const campaignRunBlock = (state: CampaignState): string => {
  if (state === 'done') return "A finished campaign can't restart. Copy it to run again.";
  if (state === 'block')
    return "Can't start: this campaign has no callable leads. Add leads to its contact list first.";
  if (state === 'draft') return 'Finish the draft before starting — contact list and team are missing.';
  return '';
};

/* ---- dial modes ------------------------------------------------------- */

export type DialMode = 'Preview' | 'Progressive' | 'Predictive' | 'Inbound';

export const dialModeOf = (dialMethod: unknown): DialMode => {
  const m = roleKey(dialMethod);
  if (m === 'PREVIEW') return 'Preview';
  if (m === 'PREDICTIVE') return 'Predictive';
  if (m === 'INBOUND' || m === 'QUEUE') return 'Inbound';
  return 'Progressive';
};

/** What each kind of dialler means for the agent working it. */
export const MODE_HOW: Record<DialMode, string> = {
  Preview:
    'You see each person first and decide: call now, or skip with a reason. It dials by itself when the timer runs out.',
  Progressive:
    "One call per free agent. The dialler rings the next person only when you're ready, and connects you the moment they answer — with a short tone.",
  Predictive:
    "Several lines dial at once for the team. Answering machines are screened out; when a person answers you're connected straight away — they're already on the line.",
  Inbound:
    "Customers call the campaign's number. The next caller is offered to you; if you reject it, it goes to the next free agent.",
};

export const MODE_VERB: Record<DialMode, string> = {
  Preview: 'previewing',
  Progressive: 'calling',
  Predictive: 'calling',
  Inbound: 'taking calls',
};
