/**
 * Who places the call in each campaign mode.
 *
 *   Preview      the agent sees the record, then dials from their own phone.
 *   Progressive  the server dials one contact per idle agent and rings the
 *                agent through the campaign's queue when someone answers.
 *   Predictive   as progressive, but the server dials ahead of the agents
 *                becoming free, corrected by the measured answer and abandon
 *                rates.
 *
 * Until the dialer engine and the switch route were deployed, progressive
 * campaigns were dialled from the agent's browser like preview without the
 * countdown. SERVER_DIALS_PROGRESSIVE is the switch between the two
 * behaviours: leave it false until campaign-api runs the engine and the
 * switch has the campaign route (backend-patches/campaign-api/
 * apply-outbound-dialer.sh and backend-patches/fs-xml-api/
 * apply-campaign-context.sh), or a progressive agent will sit waiting for a
 * call that nothing places.
 */
/* 6 Sep 2026: the engine is deployed (campaign-api, DIALER_ENGINE_ENABLED),
   the switch has the campaign context and the originator reaches the rate
   service, so progressive agents now wait for the server's call. */
export const SERVER_DIALS_PROGRESSIVE = true;

export const normalizeDialMode = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toUpperCase();

/** True when the server, not the agent's browser, places this campaign's calls. */
export const isServerDialed = (dialMethod: unknown): boolean => {
  const mode = normalizeDialMode(dialMethod);
  if (mode.includes('PREDICTIVE')) return true;
  if (mode === 'PROGRESSIVE') return SERVER_DIALS_PROGRESSIVE;
  return false;
};

/** Modes where the pacing controls (lines, calls per agent, abandon cap) mean something. */
export const hasPacingControls = (dialMethod: unknown): boolean => {
  const mode = normalizeDialMode(dialMethod);
  return mode === 'PREDICTIVE' || mode === 'PROGRESSIVE';
};

export const HEALTH_LABEL: Record<
  string,
  { label: string; tone: 'good' | 'warn' | 'crit' | 'neu' }
> = {
  running: { label: 'Dialling normally', tone: 'good' },
  waiting_for_agents: { label: 'Waiting for agents', tone: 'crit' },
  waiting_for_contacts: { label: 'Waiting for contacts', tone: 'crit' },
  outside_hours: { label: 'Outside calling hours', tone: 'warn' },
  line_limit: { label: 'At the line limit', tone: 'warn' },
  predictive_floor: { label: 'Too few agents to dial ahead', tone: 'warn' },
  /* The abandon cap is a pacing knob, never a stop: over it the dialer places
     one call per free agent until the windowed rate is back under. */
  abandon_cap: { label: 'Over the abandon cap', tone: 'warn' },
  /* "Agents dial from their records" is accurate but it was the widest thing
     in the campaign table's status column by a distance, and it set the width
     of a column that every other row filled with one short word. The sentence
     lives in the chip's tooltip instead. */
  agent_driven: { label: 'Agents dial', tone: 'neu' },
  paused: { label: 'Paused', tone: 'neu' },
  stopping: { label: 'Stopping', tone: 'warn' },
  completed: { label: 'Completed', tone: 'neu' },
  not_started: { label: 'Not started', tone: 'neu' },
};

export const CALL_STATUS_LABEL: Record<string, string> = {
  dialing: 'Dialling',
  ringing: 'Ringing',
  answered: 'Answered, waiting for agent',
  offering: 'Ringing agent',
  talking: 'Talking',
  ended: 'Ended',
};

export const OUTCOME_LABEL: Record<string, string> = {
  ANSWERED: 'Answered',
  ABANDONED: 'Abandoned',
  MACHINE: 'Answering machine',
  NO_ANSWER: 'No answer',
  BUSY: 'Busy',
  FAILED: 'Failed',
  CANCEL: 'Cancelled',
};

/**
 * The small print under the campaign summary's "Waited over Ns for an agent"
 * figure.
 *
 * What was seen on 15 Sep 2026: every answered progressive call in the log
 * (46 of 46) carried the compliance flag, and the figure read the same as
 * "Answered". Not a fault in the count - the platform rings its agents AFTER
 * the customer picks up (the 09:30 call: answered 09:30:55, agent on at
 * 09:31:04, 8.7 s), so a 2 s clock started at the answer is passed by every
 * call that reached an agent at all. The figure is honest; without this line
 * it reads as an abandon count, which it is not.
 *
 * Empty for preview campaigns: the agent dials from their own phone, nobody
 * waits for an agent.
 */
export const agentWaitNote = (input: {
  dialMethod?: unknown;
  complianceSeconds?: unknown;
  ringSeconds?: unknown;
}): string => {
  if (!isServerDialed(input.dialMethod)) return '';
  const wait = Number(input.complianceSeconds);
  const ring = Number(input.ringSeconds);
  const waitText = Number.isFinite(wait) && wait > 0 ? `${wait} s` : '2 s';
  const ringText = Number.isFinite(ring) && ring > 0 ? `up to ${ring} s` : 'for a while';
  return (
    `Counted from the moment the customer picks up. Agents are rung ${ringText} after that, ` +
    `so a call that took more than ${waitText} to reach an agent is here even when it was answered and talked. ` +
    'It is not the abandoned count.'
  );
};

export const DUTY_LABEL: Record<string, string> = {
  idle: 'Idle',
  on_call: 'On a call',
  wrap_up: 'Wrapping up',
  break: 'On break',
  offline: 'Offline',
};

/* A finer word for the agent row when the board says why: not joined to this
   campaign (so the dialer will not ring them), or in the wait after a call. */
export const AGENT_PHASE_LABEL: Record<string, string> = {
  not_joined: 'Not joined',
  wait_after_call: 'Waiting after call',
};

export const agentDutyLabel = (
  agent: { duty?: string; phase?: string | null; status?: string } | null | undefined,
): string =>
  (agent?.phase && AGENT_PHASE_LABEL[agent.phase]) ||
  DUTY_LABEL[agent?.duty || ''] ||
  agent?.status ||
  '—';

/* ------------------------------------------------------------------ *
 * Which mode a campaign IS, as opposed to what it does.
 *
 * The wizard used to answer this with `campaign.dialMethod || 'PREVIEW'`
 * in two places: once to decide which card to light up when the drawer
 * opens, and once more to decide what to write back on save. Both reads
 * happen before the campaign's own record has arrived - the list row the
 * drawer is handed does not always carry the field - so a predictive
 * campaign opened on the Preview card, and a save made from that state
 * would have written PREVIEW over PREDICTIVE without a word.
 *
 * The rules below never invent a mode. Unknown stays unknown, which the
 * screen can show honestly ("still loading") and the save can refuse.
 * ------------------------------------------------------------------ */

export const DIAL_MODE_LABEL: Record<string, string> = {
  PREVIEW: 'Preview',
  PROGRESSIVE: 'Progressive',
  PREDICTIVE: 'Predictive',
  INBOUND: 'Inbound',
};

/** The mode as one of the four the product has, or '' when it is anything else. */
export const knownDialMode = (value: unknown): string => {
  const mode = normalizeDialMode(value);
  return mode in DIAL_MODE_LABEL ? mode : '';
};

/** 'Predictive' for PREDICTIVE; '' when the mode is not known yet. */
export const dialModeLabel = (value: unknown): string =>
  DIAL_MODE_LABEL[knownDialMode(value)] || '';

/* What each dialler DOES, in one sentence, for the line under a campaign's
   name. The word "Predictive" on its own in a small grey pill told the owner
   nothing (13 Sep 2026); the mode is the single most important fact about a
   campaign and it should read like one. */
export const DIAL_MODE_SENTENCE: Record<string, string> = {
  PREVIEW: 'Agents see each contact first and place the call themselves.',
  PROGRESSIVE: 'The system dials one contact per free agent and connects whoever answers.',
  PREDICTIVE:
    'The system dials ahead of the agents, paced by the measured answer and abandon rates.',
  INBOUND: "Customers call in and this campaign's team answers.",
};

/** 'Predictive dialler' for PREDICTIVE; 'Inbound campaign' for INBOUND; '' when unknown. */
export const dialModeTitle = (value: unknown): string => {
  const mode = knownDialMode(value);
  if (!mode) return '';
  return mode === 'INBOUND' ? 'Inbound campaign' : `${DIAL_MODE_LABEL[mode]} dialler`;
};

/** The one-sentence explanation of the mode; '' when unknown. */
export const dialModeSentence = (value: unknown): string =>
  DIAL_MODE_SENTENCE[knownDialMode(value)] || '';

/**
 * Which card the wizard opens on.
 *
 * A new campaign starts on Preview, the mode most teams want first. An
 * existing one opens on the mode it was saved with - and on NOTHING at all
 * until that mode is known, because guessing here is what put a predictive
 * campaign on the Preview card.
 */
export const openingDialMethod = (input: {
  isEditMode: boolean;
  campaignDialMethod?: unknown;
}): string => (input.isEditMode ? knownDialMode(input.campaignDialMethod) : 'PREVIEW');

/**
 * Which mode a save is allowed to write.
 *
 * Editing cannot change a campaign's mode - the cards are locked once it
 * exists - so the saved mode wins over anything the form is holding. When
 * the campaign's own mode has not arrived, the form's value stands in, and
 * if that is unknown too the answer is '' : the save is refused by the
 * server rather than quietly converting the campaign to Preview.
 *
 * Creating has no saved mode to protect, so it may fall back to Preview.
 */
export const savedDialMethodForUpsert = (input: {
  isEdit: boolean;
  savedDialMethod?: unknown;
  chosenDialMethod?: unknown;
  formDialMethod?: unknown;
}): string => {
  const saved = knownDialMode(input.savedDialMethod);
  const chosen = knownDialMode(input.chosenDialMethod);
  const form = knownDialMode(input.formDialMethod);
  if (input.isEdit) return saved || chosen || form || '';
  return chosen || form || 'PREVIEW';
};
