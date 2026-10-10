/**
 * Which step of the campaign wizard a field belongs to.
 *
 * The wizard is one form split over six tabs, each with its own yup schema.
 * When a step is refused, the errors are written onto fields that may live on
 * a tab the person is not looking at, and the tab strip showed nothing: the
 * only clue was a corner toast naming a field they could not see. Worse, the
 * Review step validates an empty schema, so a value edited after its own tab
 * was passed went to the server and came back as a generic refusal.
 *
 * This module is the one map from a form field path to the step that asks for
 * it. It is pure and keyed by the STABLE keys of CAMPAIGN_UPSERT_TAB_CONSTANT
 * (the labels beside them are what the tabs show and may be reworded), so a
 * renamed tab cannot silently unhook the map.
 *
 * Keep it beside the schemas: a field added to a step's schema needs a prefix
 * here, or its error will have no tab to light up.
 */

export type CampaignTabKey =
  | 'BASIC_INFORMATION'
  | 'AGENTS'
  | 'SETTING'
  | 'SETTING_PERMISSION'
  | 'INBOUND'
  | 'REVIEW';

/* The order the wizard walks, and the order a "go to the first bad step"
   jump follows. Same order as TABS_ORDER in the wizard. */
export const CAMPAIGN_TAB_ORDER: CampaignTabKey[] = [
  'BASIC_INFORMATION',
  'AGENTS',
  'SETTING',
  'SETTING_PERMISSION',
  'INBOUND',
  'REVIEW',
];

/* Top-level field names each step owns. A path matches when it is the name
   itself or starts with `name.` / `name[` - so `settings.operational_hours
   .regional.timezone.value` belongs to the step that owns `settings`. */
export const CAMPAIGN_TAB_FIELDS: Record<CampaignTabKey, readonly string[]> = {
  BASIC_INFORMATION: ['name', 'siteId', 'description', 'callerId', 'groupId'],
  AGENTS: ['members', 'allowSkipping', 'routing', 'agentScripting', 'script'],
  SETTING: ['dialerSetting', 'agentDisposition'],
  SETTING_PERMISSION: ['startDate', 'endDate', 'settings'],
  INBOUND: ['greetings', 'inbound'],
  REVIEW: [],
};

const rootOf = (path: string): string => {
  const text = String(path || '').trim();
  if (!text) return '';
  const cut = text.search(/[.[]/);
  return cut === -1 ? text : text.slice(0, cut);
};

/** The step that asks for this field, or null when no step claims it. */
export const tabKeyForField = (path: string): CampaignTabKey | null => {
  const root = rootOf(path);
  if (!root) return null;
  for (const key of CAMPAIGN_TAB_ORDER) {
    if (CAMPAIGN_TAB_FIELDS[key].includes(root)) return key;
  }
  return null;
};

/**
 * Every field path inside a react-hook-form error tree. The tree nests by
 * field, and a leaf is an object carrying `message` / `type`, so the walk
 * stops as soon as it finds one rather than descending into the message.
 */
export const errorFieldPaths = (errors: any, prefix = ''): string[] => {
  if (!errors || typeof errors !== 'object') return [];
  const paths: string[] = [];
  for (const [key, value] of Object.entries(errors)) {
    if (key === 'root') continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (!value || typeof value !== 'object') continue;
    const node = value as Record<string, unknown>;
    if (typeof node.message === 'string' || typeof node.type === 'string') {
      paths.push(path);
      continue;
    }
    paths.push(...errorFieldPaths(node, path));
  }
  return paths;
};

/** The steps that currently hold at least one error, in wizard order. */
export const tabsWithErrors = (errors: any): CampaignTabKey[] => {
  const hit = new Set<CampaignTabKey>();
  for (const path of errorFieldPaths(errors)) {
    const key = tabKeyForField(path);
    if (key) hit.add(key);
  }
  return CAMPAIGN_TAB_ORDER.filter((key) => hit.has(key));
};

/** The earliest step holding an error, or null when the form is clean. */
export const firstTabWithError = (errors: any): CampaignTabKey | null =>
  tabsWithErrors(errors)[0] ?? null;

/**
 * The step a list of validation failures points at. `paths` is what yup's
 * ValidationError.inner gives (`err.inner.map(e => e.path)`), so a blocked
 * forward jump can land on the step that actually needs attention instead of
 * leaving the person where they were.
 */
export const firstTabForPaths = (paths: Array<string | undefined | null>): CampaignTabKey | null => {
  const hit = new Set<CampaignTabKey>();
  for (const path of paths || []) {
    const key = path ? tabKeyForField(path) : null;
    if (key) hit.add(key);
  }
  return CAMPAIGN_TAB_ORDER.find((key) => hit.has(key)) ?? null;
};
