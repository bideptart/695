/* The call flow of a number, drawn from the forwarding form and written back
   to it. Pure - no React.

   The form (Numbers › Set number forwarding) stores one destination per SLOT:
     - the business-hours destination        callHandling.businessHours
     - the closed-hours destination          settings.operational_hours.closed_hour_action
     - one per custom day                    settings.operational_hours.holidays[i]
     - one per caller-location rule          geoRoutes[i]
   The canvas is a picture of those slots: a start step for the number, a rule
   step for each rule that is on, and a destination step for each slot that has
   one. Nothing is stored that the form does not already store, so a saved flow
   is exactly what the switch reads today. */

export type SlotId = 'open' | 'closed' | `holiday:${number}` | `geo:${number}`;

export interface SlotValue {
  type: string;
  value: string;
  label: string;
  personal?: boolean;
}

export interface FlowStep {
  id: string;
  kind: 'start' | 'rule' | 'dest';
  type: string; // 'number' | 'callerid' | 'geo' | 'hours' | a forward type
  title: string;
  sub: string;
  /* Outgoing branches, in order. Each names the slot it owns (for a rule
     step) so the panel and the connector know what a line means. */
  outs: FlowBranch[];
  /* For a destination step: the slot it is the destination of. */
  slot?: SlotId;
  warn?: string;
}

export interface FlowBranch {
  id: string;
  label: string;
  /* The slot a line out of this branch sets. A branch that leads to another
     rule (Allowed, No match) has none - the next rule is fixed by the form. */
  slot?: SlotId;
  /* Where the branch leads now: a step id, or null when open. */
  to: string | null;
}

export interface FlowEdge {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  label: string;
}

export interface FlowForm {
  didName?: string;
  siteName?: string;
  callerId?: { enabled?: boolean; value?: string[] };
  operationalHours?: {
    type?: string;
    holidays?: Array<{ title?: string; from?: string; to?: string; type?: { value?: string; label?: string }; value?: { value?: string; label?: string; name?: string }; personal?: boolean }>;
    closed_hour_action?: { type?: { value?: string; label?: string }; value?: { value?: string; label?: string }; personal?: boolean; enabled?: boolean };
    regional?: { timezone?: { label?: string; value?: string } | string };
  };
  businessHours?: { forwardType?: string; forwardValue?: { value?: string; label?: string; name?: string } };
  geoRoutes?: Array<{ prefix?: string; type?: string; value?: string; label?: string }>;
  scheduleText?: string;
}

/* The nine destinations the number form offers, in the order its radio list
   shows them (NUMBER_FORWARD_TYPES in call-handling/hours). */
export const DESTINATIONS: Array<{ type: string; label: string; needsValue: boolean }> = [
  { type: 'VOICEMAIL', label: 'Send to Voicemail', needsValue: true },
  { type: 'GREETING', label: 'Play an Announcement', needsValue: true },
  { type: 'EXTENSION', label: 'Forward to Extension', needsValue: true },
  { type: 'PHONE', label: 'Forward to External Number', needsValue: true },
  { type: 'IVR', label: 'Forward to IVR', needsValue: true },
  { type: 'QUEUE', label: 'Forward to Call Queue', needsValue: true },
  { type: 'DEPARTMENT', label: 'Forward to Group', needsValue: true },
  { type: 'AI', label: 'Forward to AI', needsValue: true },
  { type: 'HANGUP', label: 'Hangup', needsValue: false },
];
export const DESTINATION_LABEL: Record<string, string> = Object.fromEntries(DESTINATIONS.map((d) => [d.label === 'Hangup' ? 'HANGUP' : d.type, d.label]));
/* Closed hours and custom days store "Play an Announcement" as MESSAGE, the
   business-hours slot stores it as GREETING. Same greeting list either way. */
DESTINATION_LABEL.MESSAGE = 'Play an Announcement';

/* Which destinations each slot may hold. Mirrors the pickers the form shows:
   the business-hours radio list, ForwardingActions for closed hours and custom
   days, and the caller-location rule's shorter list (GEO_ROUTE_TYPES). */
export function allowedTypes(slot: SlotId): string[] {
  if (slot.startsWith('geo:')) return ['EXTENSION', 'QUEUE', 'DEPARTMENT', 'IVR', 'PHONE'];
  if (slot === 'open') return DESTINATIONS.map((d) => d.type);
  return ['VOICEMAIL', 'MESSAGE', 'EXTENSION', 'PHONE', 'IVR', 'DEPARTMENT', 'QUEUE', 'HANGUP'];
}

export const AI_WARNING =
  'The call switch cannot hand a call to an AI receptionist yet. A number saved this way drops its callers.';

const holidayLabel = (h: { title?: string }, i: number) => (h?.title || '').trim() || `Custom day ${i + 1}`;
const destLabel = (type: string) => DESTINATION_LABEL[type] || type;

/* Read a slot from the form. */
export function readSlot(form: FlowForm, slot: SlotId): SlotValue {
  if (slot === 'open') {
    const bh = form.businessHours || {};
    return { type: bh.forwardType || '', value: String(bh.forwardValue?.value ?? ''), label: bh.forwardValue?.label || bh.forwardValue?.name || '' };
  }
  if (slot === 'closed') {
    const c = form.operationalHours?.closed_hour_action || {};
    return { type: c.type?.value || '', value: String(c.value?.value ?? ''), label: c.value?.label || '', personal: !!c.personal };
  }
  if (slot.startsWith('holiday:')) {
    const h = (form.operationalHours?.holidays || [])[Number(slot.slice(8))] || {};
    return { type: h.type?.value || '', value: String(h.value?.value ?? ''), label: h.value?.label || h.value?.name || '', personal: !!h.personal };
  }
  const r = (form.geoRoutes || [])[Number(slot.slice(4))] || {};
  return { type: r.type || '', value: String(r.value ?? ''), label: r.label || '' };
}

const slotHasDestination = (v: SlotValue) => !!v.type;

/* A slot that is set but not finished: a type that needs a value, with none. */
export function slotProblem(v: SlotValue): string | null {
  if (!v.type) return 'Choose where these calls go.';
  if (v.type === 'HANGUP') return null;
  if (v.type === 'VOICEMAIL' && v.personal && !v.value) return null;
  if (v.type === 'PHONE') {
    const digits = v.value.replace(/\D/g, '');
    return digits.length >= 8 ? null : 'Phone number must be at least 8 digits.';
  }
  return v.value ? null : 'Pick the destination.';
}

/* What a destination step says under its title. */
export function destSub(v: SlotValue): string {
  if (v.type === 'HANGUP') return 'End the call';
  if (v.type === 'VOICEMAIL' && v.personal && !v.value) return 'Personal mailbox';
  return v.label || v.value || 'Not chosen yet';
}

export interface Flow {
  steps: FlowStep[];
  edges: FlowEdge[];
  /* Every slot the form has right now, with its branch's owner step. */
  slots: Array<{ slot: SlotId; step: string; branch: string; label: string }>;
}

/* The picture of the form. Deterministic: same form, same ids. */
export function buildFlow(form: FlowForm): Flow {
  const steps: FlowStep[] = [];
  const edges: FlowEdge[] = [];
  const slots: Flow['slots'] = [];

  const number: FlowStep = { id: 'number', kind: 'start', type: 'number', title: form.didName || 'Number', sub: form.siteName || '', outs: [{ id: 'in', label: 'Incoming call', to: null }] };
  steps.push(number);
  let prev: { step: FlowStep; branch: FlowBranch } = { step: number, branch: number.outs[0] };
  const link = (to: FlowStep) => {
    prev.branch.to = to.id;
    edges.push({ id: `${prev.step.id}.${prev.branch.id}>${to.id}`, source: prev.step.id, sourceHandle: prev.branch.id, target: to.id, label: prev.branch.label });
  };

  if (form.callerId?.enabled) {
    const codes = (form.callerId.value || []).filter(Boolean);
    const step: FlowStep = { id: 'callerid', kind: 'rule', type: 'callerid', title: 'Allow Caller ID', sub: codes.length ? `Codes ${codes.join(', ')}` : 'No codes yet', outs: [{ id: 'allowed', label: 'Allowed', to: null }] };
    steps.push(step); link(step); prev = { step, branch: step.outs[0] };
  }

  const rules = form.geoRoutes || [];
  if (rules.length) {
    const step: FlowStep = { id: 'geo', kind: 'rule', type: 'geo', title: 'Route by caller location', sub: 'Longest match wins', outs: [] };
    rules.forEach((r, i) => {
      const slot: SlotId = `geo:${i}`;
      const prefix = (r.prefix || '').trim();
      step.outs.push({ id: `rule-${i}`, label: prefix ? `Starts with ${prefix}` : `Rule ${i + 1}`, slot, to: null });
    });
    step.outs.push({ id: 'nomatch', label: 'No match', to: null });
    steps.push(step); link(step); prev = { step, branch: step.outs[step.outs.length - 1] };
  }

  const oh = form.operationalHours || {};
  const weekly = oh.type === 'weekly';
  const hours: FlowStep = { id: 'hours', kind: 'rule', type: 'hours', title: 'Business Hours', sub: weekly ? `Weekly · ${form.scheduleText || 'see schedule'}` : '24 Hours, all times', outs: [] };
  hours.outs.push({ id: 'open', label: weekly ? 'Open' : 'All calls', slot: 'open', to: null });
  if (weekly) hours.outs.push({ id: 'closed', label: 'Closed', slot: 'closed', to: null });
  (oh.holidays || []).forEach((h, i) => hours.outs.push({ id: `hol-${i}`, label: holidayLabel(h, i), slot: `holiday:${i}`, to: null }));
  steps.push(hours); link(hours);

  /* One destination step per slot that has one. */
  for (const step of steps) {
    for (const branch of step.outs) {
      if (!branch.slot) continue;
      slots.push({ slot: branch.slot, step: step.id, branch: branch.id, label: branch.label });
      const v = readSlot(form, branch.slot);
      if (!slotHasDestination(v)) continue;
      const id = `dest:${branch.slot}`;
      const dest: FlowStep = { id, kind: 'dest', type: v.type, title: destLabel(v.type), sub: destSub(v), outs: [], slot: branch.slot };
      if (v.type === 'AI') dest.warn = AI_WARNING;
      steps.push(dest);
      branch.to = id;
      edges.push({ id: `${step.id}.${branch.id}>${id}`, source: step.id, sourceHandle: branch.id, target: id, label: branch.label });
    }
  }
  return { steps, edges, slots };
}

/* Branches that still need a destination, or have an unfinished one. */
export function openBranches(form: FlowForm): Array<{ slot: SlotId; label: string; problem: string }> {
  const flow = buildFlow(form);
  const out: Array<{ slot: SlotId; label: string; problem: string }> = [];
  for (const s of flow.slots) {
    const problem = slotProblem(readSlot(form, s.slot));
    if (problem) out.push({ slot: s.slot, label: s.label, problem });
  }
  return out;
}

/* Form writes, as [path, value] pairs for react-hook-form's setValue. */
export type FormPatch = Array<[string, unknown]>;

/* Point a slot at a destination. `type` '' clears it. */
export function setSlot(form: FlowForm, slot: SlotId, next: Partial<SlotValue> & { type: string }): FormPatch {
  const type = next.type || '';
  const value = type && type !== 'HANGUP' ? String(next.value ?? '') : '';
  const label = type && type !== 'HANGUP' ? next.label ?? '' : '';
  const personal = type === 'VOICEMAIL' ? !!next.personal : false;
  if (slot === 'open') {
    return [
      ['callHandling.businessHours.forwardType', type],
      ['callHandling.businessHours.forwardValue', { label, value, name: label, type }],
    ];
  }
  if (slot === 'closed') {
    return [
      ['settings.operational_hours.closed_hour_action.type', { label: type ? destLabel(type) : '', value: type }],
      ['settings.operational_hours.closed_hour_action.value', { label, value }],
      ['settings.operational_hours.closed_hour_action.enabled', !!type],
      ['settings.operational_hours.closed_hour_action.personal', personal],
    ];
  }
  if (slot.startsWith('holiday:')) {
    const i = Number(slot.slice(8));
    const list = [...(form.operationalHours?.holidays || [])];
    if (!list[i]) return [];
    list[i] = { ...list[i], type: { label: type ? destLabel(type) : '', value: type }, value: { label, value, name: label }, personal };
    return [['settings.operational_hours.holidays', list]];
  }
  const i = Number(slot.slice(4));
  const rows = [...(form.geoRoutes || [])];
  if (!rows[i]) return [];
  rows[i] = { ...rows[i], type, value, label };
  return [['geoRoutes', rows]];
}

/* Adding and removing rules, the way the form does it. */
export function addGeoRule(form: FlowForm, prefix = ''): FormPatch {
  return [['geoRoutes', [...(form.geoRoutes || []), { prefix: prefix.replace(/\D/g, ''), type: '', value: '', label: '' }]]];
}
export function removeGeoRule(form: FlowForm, i: number): FormPatch {
  return [['geoRoutes', (form.geoRoutes || []).filter((_, j) => j !== i)]];
}
export function setGeoPrefix(form: FlowForm, i: number, prefix: string): FormPatch {
  const rows = [...(form.geoRoutes || [])];
  if (!rows[i]) return [];
  rows[i] = { ...rows[i], prefix: prefix.replace(/\D/g, '') };
  return [['geoRoutes', rows]];
}
export function addHoliday(form: FlowForm): FormPatch {
  const list = [...(form.operationalHours?.holidays || [])];
  list.push({ title: '', from: '', to: '', type: { label: '', value: '' }, value: { label: '', value: '', name: '' }, personal: false });
  return [['settings.operational_hours.holidays', list]];
}
export function removeHoliday(form: FlowForm, i: number): FormPatch {
  return [['settings.operational_hours.holidays', (form.operationalHours?.holidays || []).filter((_, j) => j !== i)]];
}
export function setHolidayTitle(form: FlowForm, i: number, title: string): FormPatch {
  const list = [...(form.operationalHours?.holidays || [])];
  if (!list[i]) return [];
  list[i] = { ...list[i], title };
  return [['settings.operational_hours.holidays', list]];
}
export function setCallerId(form: FlowForm, enabled: boolean, codes?: string[]): FormPatch {
  const value = enabled ? (codes ?? form.callerId?.value ?? []).map((c) => String(c).replace(/\D/g, '').slice(0, 3)).filter(Boolean) : [];
  return [['settings.callerId', { enabled, value }]];
}

/* Simple left-to-right layout: rules in a chain, destinations in a column
   beside the rule that owns them, spaced so branches do not cross. */
export function layoutFlow(flow: Flow): Record<string, { x: number; y: number }> {
  const COL = 290;
  const ROW = 112;
  const pos: Record<string, { x: number; y: number }> = {};
  const chain = flow.steps.filter((s) => s.kind !== 'dest');
  const destOf = (stepId: string) => flow.steps.filter((s) => s.kind === 'dest' && flow.slots.find((x) => x.slot === s.slot)?.step === stepId);
  /* Rows of destinations hang off each rule; the chain itself is centred on
     the tallest column so the picture reads left to right. */
  const heights = chain.map((s) => Math.max(1, destOf(s.id).length));
  const maxRows = Math.max(...heights, 1);
  const mid = ((maxRows - 1) * ROW) / 2;
  chain.forEach((s, i) => {
    pos[s.id] = { x: i * COL, y: mid };
    const dests = destOf(s.id);
    const top = mid - ((dests.length - 1) * ROW) / 2;
    dests.forEach((d, j) => { pos[d.id] = { x: (i + 1) * COL, y: top + j * ROW }; });
  });
  /* Destinations of the last rule share the column after it with nothing
     else; destinations of an earlier rule share their column with the next
     rule, so push the next rule's chain step below them when they collide. */
  for (let i = 1; i < chain.length; i++) {
    const prevDests = destOf(chain[i - 1].id);
    const next = chain[i];
    const taken = prevDests.map((d) => pos[d.id].y);
    if (taken.some((y) => Math.abs(y - pos[next.id].y) < ROW)) {
      const below = Math.max(...taken) + ROW;
      const shift = below - pos[next.id].y;
      pos[next.id].y = below;
      destOf(next.id).forEach((d) => { pos[d.id].y += shift; });
      for (let k = i + 1; k < chain.length; k++) { pos[chain[k].id].y += shift; destOf(chain[k].id).forEach((d) => { pos[d.id].y += shift; }); }
    }
  }
  return pos;
}

/* A number as the list endpoint returns it (forward_call_actions is the stored
   blob, as a JSON string or an object) -> the form the flow is drawn from.
   Same mapping the wizard makes when it opens a number. */
export function flowFormFromStored(did: any): FlowForm {
  let stored: any = did?.forward_call_actions;
  if (typeof stored === 'string') { try { stored = JSON.parse(stored); } catch { stored = null; } }
  stored = stored && typeof stored === 'object' ? stored : {};
  const condition = stored.condition || {};
  const oh = condition.operational_hours || {};
  const bh = stored.call_handling?.business_hours || {};
  const callerId = Array.isArray(condition.caller_id) ? condition.caller_id : [];
  return {
    didName: did?.did_name || did?.did_number || '',
    siteName: did?.Site?.name || '',
    callerId: { enabled: callerId.length > 0, value: callerId },
    operationalHours: {
      type: oh.type || '24_hours',
      holidays: (Array.isArray(oh.holidays) ? oh.holidays : []).map((h: any) => ({
        title: h?.title || '', from: h?.from || '', to: h?.to || '',
        type: { label: h?.type_label || '', value: h?.type || '' },
        value: { label: h?.name || '', value: h?.value || '', name: h?.name || '' },
        personal: !!h?.personal,
      })),
      closed_hour_action: {
        type: { label: oh.closed_hour_action?.type_label || '', value: oh.closed_hour_action?.type || '' },
        value: { label: oh.closed_hour_action?.value_label || '', value: oh.closed_hour_action?.value || '' },
        personal: !!oh.closed_hour_action?.personal,
        enabled: !!oh.closed_hour_action?.enabled,
      },
    },
    businessHours: { forwardType: bh.type || '', forwardValue: { value: bh.value || '', label: bh.label || bh.name || '', name: bh.name || '' } },
    geoRoutes: (Array.isArray(stored.geo_routes) ? stored.geo_routes : []).map((r: any) => ({ prefix: String(r?.prefix ?? ''), type: String(r?.type ?? ''), value: String(r?.value ?? ''), label: r?.label ? String(r.label) : undefined })),
  };
}

/* One line for a list: where a number's calls go, and whether the flow is
   finished. `state` is for a chip, `text` for the row. */
export function flowSummary(did: any): { state: 'complete' | 'open' | 'unrouted'; text: string; openCount: number } {
  const form = flowFormFromStored(did);
  const open = openBranches(form);
  const main = readSlot(form, 'open');
  const parts: string[] = [];
  if (form.geoRoutes?.length) parts.push(`${form.geoRoutes.length} location rule${form.geoRoutes.length > 1 ? 's' : ''}`);
  if (main.type) parts.push(`${destLabel(main.type)}${main.type !== 'HANGUP' && (main.label || main.value) ? `: ${main.label || main.value}` : ''}`);
  if (form.operationalHours?.type === 'weekly') {
    const closed = readSlot(form, 'closed');
    parts.push(`closed → ${closed.type ? destLabel(closed.type) : 'not set'}`);
  }
  const days = form.operationalHours?.holidays?.length || 0;
  if (days) parts.push(`${days} custom day${days > 1 ? 's' : ''}`);
  if (!main.type && !form.geoRoutes?.length) return { state: 'unrouted', text: 'Not routed', openCount: open.length };
  return { state: open.length ? 'open' : 'complete', text: parts.join(' · '), openCount: open.length };
}
