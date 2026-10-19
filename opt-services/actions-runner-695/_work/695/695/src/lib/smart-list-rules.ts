/* Smart lists in Leads: a list that fills itself from a rule (contact-api
 * MCM_SMART_LISTS_V1, server/services-104/apply-smart-lists.sh). The server
 * validates the rule; this is what the editor offers and how a typed value
 * becomes the request. Pure; smart-list-rules.test.ts. */

export type SmartOp =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'starts_with'
  | 'in'
  | 'not_in'
  | 'exists'
  | 'not_exists'
  | 'before'
  | 'after'
  | 'gt'
  | 'lt';

export const OP_LABEL: Record<SmartOp, string> = {
  eq: 'is',
  neq: 'is not',
  contains: 'contains',
  starts_with: 'starts with',
  in: 'is any of',
  not_in: 'is none of',
  exists: 'is set',
  not_exists: 'is empty',
  before: 'before',
  after: 'after',
  gt: 'more than',
  lt: 'less than',
};

type Kind = 'text' | 'choice' | 'bool' | 'date' | 'number';
export type SmartField = { key: string; label: string; ops: SmartOp[]; kind: Kind; choices?: string[]; hint?: string };

const TEXT_OPS: SmartOp[] = ['eq', 'neq', 'contains', 'starts_with', 'in', 'not_in', 'exists', 'not_exists'];
const CODE_OPS: SmartOp[] = ['eq', 'neq', 'in', 'not_in', 'exists', 'not_exists'];

export const SMART_FIELDS: SmartField[] = [
  { key: 'name', label: 'Name', ops: TEXT_OPS, kind: 'text' },
  { key: 'company', label: 'Company', ops: TEXT_OPS, kind: 'text' },
  { key: 'city', label: 'City', ops: TEXT_OPS, kind: 'text' },
  { key: 'state', label: 'State / region', ops: TEXT_OPS, kind: 'text' },
  { key: 'zipcode', label: 'Postcode / ZIP', ops: TEXT_OPS, kind: 'text' },
  { key: 'country', label: 'Country', ops: CODE_OPS, kind: 'text', hint: 'ISO code or name, e.g. IN' },
  { key: 'phone_country_code', label: 'Phone country code', ops: CODE_OPS, kind: 'text', hint: 'digits, e.g. 44' },
  { key: 'email_domain', label: 'Email domain', ops: ['eq', 'neq', 'contains', 'in', 'not_in', 'exists', 'not_exists'], kind: 'text', hint: 'e.g. gmail.com' },
  { key: 'source', label: 'Source (CRM)', ops: CODE_OPS, kind: 'text', hint: 'e.g. HUBSPOT' },
  { key: 'gender', label: 'Gender', ops: CODE_OPS, kind: 'text' },
  { key: 'tag', label: 'Tag', ops: ['eq', 'neq', 'in', 'not_in'], kind: 'choice', choices: ['STANDARD', 'VIP', 'BLOCK', 'DNC'] },
  { key: 'consent', label: 'Consent to call', ops: ['eq', 'neq', 'in', 'not_in'], kind: 'choice', choices: ['GIVEN', 'REFUSED', 'UNKNOWN'] },
  { key: 'created', label: 'Added on', ops: ['before', 'after'], kind: 'date' },
  { key: 'created_days_ago', label: 'Added (days ago)', ops: ['gt', 'lt'], kind: 'number' },
  { key: 'is_vip', label: 'VIP', ops: ['eq', 'neq'], kind: 'bool' },
  { key: 'is_dnc', label: 'Do not call', ops: ['eq', 'neq'], kind: 'bool' },
  { key: 'is_blocked', label: 'Blocked', ops: ['eq', 'neq'], kind: 'bool' },
];

export const fieldOf = (key: string): SmartField => SMART_FIELDS.find((f) => f.key === key) || SMART_FIELDS[0];

export type RuleDraft = { field: string; op: SmartOp; value: string };
export const MAX_RULES = 20;

export const needsValue = (op: SmartOp) => op !== 'exists' && op !== 'not_exists';

/** A draft row as the server takes it, or a sentence saying what is missing. */
export const ruleToRequest = (draft: RuleDraft): { field: string; op: SmartOp; value?: unknown } | string => {
  const field = fieldOf(draft.field);
  if (!field.ops.includes(draft.op)) return `“${OP_LABEL[draft.op]}” does not apply to ${field.label}.`;
  if (!needsValue(draft.op)) return { field: field.key, op: draft.op };
  const raw = String(draft.value ?? '').trim();
  if (!raw) return `Give a value for ${field.label}.`;
  if (draft.op === 'in' || draft.op === 'not_in') {
    const values = raw
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean)
      .slice(0, 50);
    if (!values.length) return `Give at least one value for ${field.label}.`;
    return { field: field.key, op: draft.op, value: values };
  }
  if (field.kind === 'bool') return { field: field.key, op: draft.op, value: raw === 'true' };
  if (field.kind === 'number') {
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) return `${field.label} needs a number.`;
    return { field: field.key, op: draft.op, value: Math.floor(n) };
  }
  return { field: field.key, op: draft.op, value: raw.slice(0, 200) };
};

export const rulesToCriteria = (
  match: 'all' | 'any',
  drafts: RuleDraft[],
): { filterCriteria: { match: 'all' | 'any'; rules: unknown[] } } | { error: string } => {
  if (!drafts.length) return { error: 'Add at least one rule.' };
  if (drafts.length > MAX_RULES) return { error: `At most ${MAX_RULES} rules.` };
  const rules: unknown[] = [];
  for (const draft of drafts) {
    const out = ruleToRequest(draft);
    if (typeof out === 'string') return { error: out };
    rules.push(out);
  }
  return { filterCriteria: { match, rules } };
};

/** Back from a saved list into the editor's rows. */
export const criteriaToDrafts = (criteria: any): { match: 'all' | 'any'; drafts: RuleDraft[] } => {
  const rules = Array.isArray(criteria?.rules) ? criteria.rules : [];
  return {
    match: criteria?.match === 'any' ? 'any' : 'all',
    drafts: rules.map((r: any) => ({
      field: String(r?.field || 'name'),
      op: (r?.op || 'eq') as SmartOp,
      value: Array.isArray(r?.value) ? r.value.join(', ') : r?.value === undefined || r?.value === null ? '' : String(r.value),
    })),
  };
};

export const isSmartList = (group: any): boolean => String(group?.groupMode || '').toUpperCase() === 'SMART';

/** Before a campaign starts: bring each smart list it dials up to date. The
    server answers 422 for a list that is not smart and 404 before its update
    is installed; both, and any failure, are ignored - the campaign still
    starts with the members its lists have. */
export const refreshSmartListsOf = async (
  groupIds: unknown,
  refresh: (data: { groupId: string }) => Promise<unknown>,
  isSmart: (id: string) => boolean = () => true,
): Promise<void> => {
  const ids = (Array.isArray(groupIds) ? groupIds : [])
    .map((id: any) => String(id?._id ?? id ?? '').trim())
    .filter(Boolean)
    .filter(isSmart);
  await Promise.all(ids.map((groupId) => refresh({ groupId }).catch(() => null)));
};
