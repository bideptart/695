/* The role screens' view of a permission tree, in the prototype's shape.
 *
 * WHAT THIS IS
 *
 * The owner's prototype draws a role as areas (Phone, Chat, People …), each
 * holding sections with a switch, each section holding tick boxes. The
 * product stores something else: the company's plan tree (plan_features), a
 * nested object whose leaves are booleans, and a role is a copy of that tree
 * with some leaves true. This module is the bridge, and it only ever READS
 * the shape of the real tree:
 *
 *   - a section is one object in the tree that holds boolean leaves
 *     (`chat.action`, `account_setting.access.USER.action` …);
 *   - its tick boxes are exactly those leaves, under their stored keys;
 *   - sections are grouped into the prototype's areas by the key they live
 *     under, where the mapping is obvious. Anything it cannot place goes in
 *     "Other" — a real permission is never dropped.
 *
 * Nothing is invented: no key the plan tree does not have appears, and the
 * keys a role stores are written back by path exactly as the old tree editor
 * wrote them (role-permissions/index.tsx), so the saved payload keeps its
 * shape.
 *
 * THE ONE DEPENDENCY THAT IS TRUE TODAY
 *
 * The old editor greyed out every key in an object that has a `view` key
 * (and everything nested under it) until that `view` was ticked, and cleared
 * the siblings when `view` was unticked. That is the only rule; there is no
 * server-side "needs" graph. Here the same rule reads the other way round, as
 * the prototype does it: ticking anything turns its `view` on for you, and
 * turning `view` off asks first and lists what goes with it.
 *
 * Pure: no React, no network.
 */

import { NAME_CONST } from './constants';
import { WORKDAY_TREE_LABELS, WORKDAY_TREE_MODULE } from '@/lib/workday-permissions';

export type Tree = Record<string, any>;

export type AreaGroupId = 'work' | 'cc' | 'ai' | 'insight' | 'admin' | 'other';

export const AREA_GROUPS: [AreaGroupId, string][] = [
  ['work', 'Everyday work'],
  ['cc', 'Contact centre'],
  ['ai', 'AI'],
  ['insight', 'Analytics & recordings'],
  ['admin', 'Administration'],
  ['other', 'Other'],
];

export interface PermLeaf {
  /** Dotted path in the plan tree, e.g. `chat.action.add`. */
  path: string;
  key: string;
  label: string;
  /** False when the company's own plan has this leaf switched off. */
  inPlan: boolean;
  isView: boolean;
  /** The `view` leaves this one needs (its own section's and any above it). */
  needs: string[];
}

export interface PermSection {
  /** Dotted path of the object holding the leaves. */
  id: string;
  label: string;
  leaves: PermLeaf[];
  /** The section's own `view` leaf, when it has one. */
  viewPath?: string;
}

export interface PermArea {
  id: string;
  label: string;
  desc: string;
  group: AreaGroupId;
  sections: PermSection[];
  total: number;
}

export interface AreaModel {
  areas: PermArea[];
  leaves: PermLeaf[];
  byPath: Map<string, PermLeaf>;
  sectionOf: Map<string, PermSection>;
  areaOf: Map<string, PermArea>;
  /** view path -> every leaf that needs it. */
  dependents: Map<string, string[]>;
}

/* ------------------------------------------------------------------ */
/* Areas                                                               */
/* ------------------------------------------------------------------ */

interface AreaDef {
  id: string;
  label: string;
  desc: string;
  group: AreaGroupId;
}

const AREA_DEFS: AreaDef[] = [
  { id: 'phone', label: 'Phone', desc: 'What they can do on a call', group: 'work' },
  { id: 'chat', label: 'Chat', desc: 'Direct messages and team chats inside the company', group: 'work' },
  { id: 'video', label: 'Video meetings', desc: 'Meetings and the tools inside them', group: 'work' },
  { id: 'msgs', label: 'SMS and fax', desc: 'Texts, picture messages and fax', group: 'work' },
  { id: 'inbox', label: 'Social and web inbox', desc: 'Social channels and their conversations', group: 'work' },
  { id: 'contacts', label: 'Contacts', desc: 'The company contact book', group: 'work' },
  { id: 'campaign', label: 'Campaigns', desc: 'Outbound campaigns and dialler modes', group: 'cc' },
  { id: 'workday', label: 'Agent workday', desc: 'Shifts, breaks and agent reports', group: 'cc' },
  { id: 'monitor', label: 'Live monitoring', desc: 'Watching and joining live calls', group: 'cc' },
  { id: 'ai', label: 'AI and Captain', desc: 'AI agents, domains and the knowledge base', group: 'ai' },
  { id: 'reports', label: 'Reports', desc: 'Call and SMS reports, and recordings', group: 'insight' },
  { id: 'company', label: 'Company and locations', desc: 'The company’s locations', group: 'admin' },
  { id: 'rules', label: 'Company rules', desc: 'Greetings and settings', group: 'admin' },
  { id: 'people', label: 'People', desc: 'The people in the company', group: 'admin' },
  { id: 'roles', label: 'Roles', desc: 'Roles and what they allow', group: 'admin' },
  { id: 'numbers', label: 'Numbers', desc: 'Phone numbers and their forwarding', group: 'admin' },
  { id: 'phonesys', label: 'Phone system', desc: 'Menus, queues, groups and announcements', group: 'admin' },
  { id: 'integ', label: 'Integrations', desc: 'Connected apps', group: 'admin' },
  { id: 'billing', label: 'Billing', desc: 'The plan, invoices and calling rates', group: 'admin' },
  {
    id: 'other',
    label: 'Other',
    desc: 'Switches your plan has that fit none of the areas above — kept so nothing is dropped',
    group: 'other',
  },
];

/* First match wins, so the longer prefixes come first. */
const AREA_RULES: [string, string][] = [
  ['advance_call_management', 'phone'],
  ['chat', 'chat'],
  ['video', 'video'],
  ['messages', 'msgs'],
  ['omni_channel', 'inbox'],
  ['contact', 'contacts'],
  ['campaign', 'campaign'],
  ['auto_dialer', 'campaign'],
  [WORKDAY_TREE_MODULE, 'workday'],
  ['monitoring_features', 'monitor'],
  ['monitoring', 'monitor'],
  ['ai', 'ai'],
  ['reports', 'reports'],
  ['account_setting.access.SITE', 'company'],
  ['account_setting.access.USER', 'people'],
  ['account_setting.access.ROLE', 'roles'],
  ['person', 'people'],
  ['settings', 'rules'],
  ['virtual_numbers', 'numbers'],
  ['phone_system_action', 'phonesys'],
  ['phone_system_services', 'phonesys'],
  ['integration', 'integ'],
  ['billing', 'billing'],
  ['calling_rates', 'billing'],
];

const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}.`);

const areaIdFor = (sectionPath: string): string =>
  AREA_RULES.find(([prefix]) => under(sectionPath, prefix))?.[1] || 'other';

/* ------------------------------------------------------------------ */
/* Labels                                                              */
/* ------------------------------------------------------------------ */

const SECTION_LABELS: Record<string, string> = {
  'advance_call_management.access': 'Call controls',
  'chat.access': 'Conversations',
  'chat.action': 'Messages',
  'video.access': 'In-meeting tools',
  'video.action': 'Meetings',
  'messages.access': 'Channels',
  'messages.action': 'Sending',
  'omni_channel.access': 'Channels',
  'omni_channel.action': 'Conversations',
  'contact.action': 'Contacts',
  'campaign.access': 'Dialler modes',
  'campaign.action': 'Campaigns',
  [`${WORKDAY_TREE_MODULE}.action`]: 'Agent workday',
  'monitoring.action': 'Monitoring screens',
  'monitoring_features.access': 'Supervisor tools available',
  'monitoring_features.action': 'Supervisor tools',
  'ai.access': 'AI channels',
  'ai.action.agent': 'AI agents',
  'ai.action.domain': 'Domains',
  'ai.action.knowledge_base': 'Knowledge base',
  'reports.action': 'Reports',
  'reports.action.call_report_permission': 'Call reports cover',
  'reports.action.sms_report_permission': 'SMS reports cover',
  'account_setting.action': 'Account settings',
  'account_setting.access.SITE.action': 'Locations',
  'account_setting.access.USER.action': 'People',
  'account_setting.access.ROLE.action': 'Roles',
  'settings.action': 'Settings',
  'settings.action.greeting': 'Greetings',
  'settings.action.greeting.greeting_report_permission': 'Greetings cover',
  'virtual_numbers.action': 'Numbers',
  'phone_system_action.access': 'Parts of the phone system',
  'phone_system_action.action': 'Phone system',
  'integration.access': 'Apps',
  'integration.access.ZAPIER': 'Zapier',
  'integration.action': 'Integrations',
  'billing.action': 'Billing and plan',
  'calling_rates.action': 'Calling rates',
};

/* Leaf labels by full path, then by key. The stored key is always shown as
   well (as a tooltip), so a friendly label never hides what is saved. */
const LEAF_LABELS: Record<string, string> = {
  'advance_call_management.access.TRANSFER': 'Transfer',
  'advance_call_management.access.MERGE': 'Add and merge',
  'advance_call_management.access.CONFERENCE': 'Conference',
  'advance_call_management.access.RECORDING': 'Record calls',
  'advance_call_management.access.TRANSCRIPTION': 'Live transcript',
  'advance_call_management.access.REALTIME': 'Real-time AI help',
  'chat.access.DIRECT_MESSAGE': 'Direct messages',
  'chat.access.TEAM_MESSAGE': 'Team chats',
  'chat.access.UPLOAD_FILES': 'Send files',
  'chat.access.CHAT_VIDEO': 'Calls from chat',
  'chat.action.view': 'Read messages',
  'chat.action.add': 'Send messages',
  'chat.action.edit': 'Edit messages',
  'chat.action.delete': 'Delete messages',
  'chat.action.create_note': 'Create notes',
  'chat.action.create_folder': 'Create folders',
  'video.access.CHAT': 'Meeting chat',
  'video.access.RECORDING': 'Record meetings',
  'video.access.TEAM_INVITE': 'Invite the team',
  'video.access.SHARED_VIDEO': 'Share a video',
  'video.access.SCREEN_SHARING': 'Share screen',
  'video.action.view': 'See meetings',
  'video.action.create': 'Create meetings',
  'video.action.edit': 'Edit meetings',
  'video.action.delete': 'Delete meetings',
  'video.action.invite': 'Invite people',
  'messages.access.FAX': 'Fax',
  'messages.action.send_message': 'Send SMS',
  'messages.action.send_mms': 'Send MMS',
  'messages.action.send_fax': 'Send fax',
  'omni_channel.access.upload_files': 'Send files',
  'omni_channel.action.view': 'See conversations',
  'omni_channel.action.add_team': 'Add a team',
  'contact.action.view': 'See contacts',
  'contact.action.add': 'Add contacts',
  'contact.action.edit': 'Edit contacts',
  'contact.action.delete': 'Delete contacts',
  'campaign.access.POWER_DIALER': 'Power dialler',
  'campaign.access.PREDICTIVE_DIALER': 'Predictive dialler',
  'campaign.access.PROGRESSIVE_DIALER': 'Progressive dialler',
  'campaign.action.view': 'See campaigns',
  'campaign.action.add': 'Create campaigns',
  'campaign.action.edit': 'Edit campaigns',
  'campaign.action.delete': 'Delete campaigns',
  'campaign.action.pause': 'Pause campaigns',
  'campaign.action.summary': 'Read the summary',
  'monitoring.action.view': 'Open live monitoring',
  'reports.action.call': 'Call reports',
  'reports.action.sms': 'SMS reports',
  'reports.action.note': 'Notes',
  'reports.action.call_recording_listen': 'Listen to call recordings',
  'account_setting.access.USER.action.view': 'See people',
  'account_setting.access.USER.action.add': 'Add people',
  'account_setting.access.USER.action.edit': 'Edit people',
  'account_setting.access.USER.action.delete': 'Remove people',
  'account_setting.access.USER.action.is_call': 'Make and take calls',
  'account_setting.access.USER.action.is_chat': 'Chat',
  'account_setting.access.USER.action.assign_number': 'Assign numbers to people',
  'account_setting.access.SITE.action.view': 'See locations',
  'account_setting.access.SITE.action.add': 'Add locations',
  'account_setting.access.SITE.action.edit': 'Edit locations',
  'account_setting.access.SITE.action.delete': 'Delete locations',
  'account_setting.access.ROLE.action.view': 'See roles',
  'account_setting.access.ROLE.action.add': 'Add roles',
  'account_setting.access.ROLE.action.edit': 'Edit roles',
  'account_setting.access.ROLE.action.delete': 'Delete roles',
  'settings.action.greeting.view': 'See greetings',
  'settings.action.greeting.add': 'Add greetings',
  'settings.action.greeting.edit': 'Edit greetings',
  'settings.action.greeting.delete': 'Delete greetings',
  'virtual_numbers.action.view': 'See numbers',
  'virtual_numbers.action.buy': 'Buy numbers',
  'virtual_numbers.action.release': 'Release numbers',
  'virtual_numbers.action.assign_number': 'Assign numbers',
  'virtual_numbers.action.set_forwarding': 'Set forwarding',
  'virtual_numbers.action.update_forwarding': 'Change forwarding',
  'virtual_numbers.action.remove_forwarding': 'Remove forwarding',
  'phone_system_action.access.IVR': 'IVR menus',
  'phone_system_action.access.QUEUE': 'Call queues',
  'phone_system_action.access.DEPARTMENT': 'Groups',
  'phone_system_action.access.ANNOUNCEMENT': 'Announcements',
  'phone_system_action.action.view': 'See the phone system',
  'phone_system_action.action.add': 'Add to it',
  'phone_system_action.action.edit': 'Change it',
  'phone_system_action.action.delete': 'Delete from it',
  'integration.access.HUBSPOT': 'HubSpot',
  'integration.access.ZOHO': 'Zoho',
  'integration.access.ZAPIER.google_contact': 'Google contacts',
  'integration.access.ZAPIER.google_sheet': 'Google Sheets',
  'integration.action.view': 'See integrations',
  'integration.action.action_performed': 'Use integrations',
  'billing.action.view': 'See billing',
  'billing.action.renew_plan': 'Renew the plan',
  'billing.action.cancel_plan': 'Cancel the plan',
  'billing.action.change_plan': 'Change the plan',
  'billing.action.request_plan': 'Request a plan',
  'billing.action.invoice_download': 'Download invoices',
  'calling_rates.action.view': 'See calling rates',
};

const GENERIC_LABELS: Record<string, string> = {
  view: 'View',
  add: 'Add',
  edit: 'Edit',
  delete: 'Delete',
  create: 'Create',
  invite: 'Invite',
  reply: 'Reply',
  reaction: 'React',
  send: 'Send',
  all: 'Everyone',
  team: 'Their team',
  himself: 'Only themselves',
  listen: 'Listen in',
  whisper: 'Whisper',
  barge: 'Barge in',
  intercept: 'Intercept',
  hangup: 'Hang up a call',
  LISTEN: 'Listen in',
  WHISPER: 'Whisper',
  BARGE: 'Barge in',
  INTERCEPT: 'Intercept',
  HANGUP: 'Hang up a call',
};

const AI_CHANNEL_LABELS: Record<string, string> = { CHAT: 'AI chat', VOICE: 'AI voice' };

const humanise = (key: string): string => {
  const known = (NAME_CONST as Record<string, string>)[key];
  if (known) return known;
  const words = key.replace(/[_-]+/g, ' ').trim().toLowerCase();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : key;
};

export const leafLabel = (path: string): string => {
  if (WORKDAY_TREE_LABELS[path]) return WORKDAY_TREE_LABELS[path];
  if (LEAF_LABELS[path]) return LEAF_LABELS[path];
  const key = path.split('.').pop() || path;
  if (path.startsWith('ai.access.') && AI_CHANNEL_LABELS[key]) return AI_CHANNEL_LABELS[key];
  return GENERIC_LABELS[key] || humanise(key);
};

export const sectionLabel = (sectionPath: string): string => {
  if (SECTION_LABELS[sectionPath]) return SECTION_LABELS[sectionPath];
  const parts = sectionPath.split('.');
  const meaningful = parts.slice(1).filter((p) => p !== 'access' && p !== 'action');
  const last = meaningful.length ? meaningful[meaningful.length - 1] : parts[0];
  return humanise(last);
};

/* ------------------------------------------------------------------ */
/* Tree helpers                                                        */
/* ------------------------------------------------------------------ */

const isObj = (v: unknown): v is Tree => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export const readPath = (tree: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((acc, key) => (isObj(acc) ? acc[key] : undefined), tree);

/** Same write as the old tree editor: clone, create missing objects, set. */
export const writePath = (tree: Tree, path: string, value: boolean): Tree => {
  const cloned: Tree = structuredClone(tree || {});
  const parts = path.split('.');
  let current: Tree = cloned;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!isObj(current[parts[i]])) current[parts[i]] = {};
    current = current[parts[i]];
  }
  current[parts[parts.length - 1]] = value;
  return cloned;
};

export const writeMany = (tree: Tree, changes: [string, boolean][]): Tree => {
  if (!changes.length) return tree;
  const cloned: Tree = structuredClone(tree || {});
  changes.forEach(([path, value]) => {
    const parts = path.split('.');
    let current: Tree = cloned;
    for (let i = 0; i < parts.length - 1; i += 1) {
      if (!isObj(current[parts[i]])) current[parts[i]] = {};
      current = current[parts[i]];
    }
    current[parts[parts.length - 1]] = value;
  });
  return cloned;
};

/* ------------------------------------------------------------------ */
/* Building the model from the company tree                            */
/* ------------------------------------------------------------------ */

/**
 * The universe of switches: every leaf of the company's plan tree, in the
 * modules the old editor showed (it skipped a module whose IS_SHOW is false).
 */
export const buildAreaModel = (companyTree: Tree): AreaModel => {
  const sections: PermSection[] = [];

  const walk = (node: Tree, path: string[], viewsAbove: string[]) => {
    const id = path.join('.');
    const entries = Object.entries(node).filter(([key]) => key !== 'IS_SHOW');
    const hasView = typeof node.view === 'boolean';
    const ownView = hasView ? `${id}.view` : '';
    const leafEntries = entries.filter(([, v]) => typeof v === 'boolean');
    if (leafEntries.length) {
      /* view first, then the rest in the tree's order — as the old editor did. */
      const ordered = [...leafEntries].sort(([a], [b]) => (a === 'view' ? -1 : b === 'view' ? 1 : 0));
      sections.push({
        id,
        label: sectionLabel(id),
        viewPath: ownView || undefined,
        leaves: ordered.map(([key, value]) => {
          const leafPath = `${id}.${key}`;
          const needs = [...viewsAbove];
          if (ownView && key !== 'view') needs.push(ownView);
          return {
            path: leafPath,
            key,
            label: leafLabel(leafPath),
            inPlan: value === true,
            isView: key === 'view',
            needs,
          };
        }),
      });
    }
    const below = ownView ? [...viewsAbove, ownView] : viewsAbove;
    entries
      .filter(([, v]) => isObj(v))
      .forEach(([key, v]) => walk(v as Tree, [...path, key], below));
  };

  Object.entries(companyTree || {}).forEach(([moduleKey, node]) => {
    if (!isObj(node)) return;
    if (node.IS_SHOW === false) return;
    walk(node, [moduleKey], []);
  });

  const areaById = new Map<string, PermArea>();
  AREA_DEFS.forEach((def) => areaById.set(def.id, { ...def, sections: [], total: 0 }));
  sections.forEach((section) => {
    const area = areaById.get(areaIdFor(section.id)) || areaById.get('other')!;
    area.sections.push(section);
    area.total += section.leaves.length;
  });
  const areas = AREA_DEFS.map((def) => areaById.get(def.id)!).filter((a) => a.sections.length);

  const leaves: PermLeaf[] = [];
  const byPath = new Map<string, PermLeaf>();
  const sectionOf = new Map<string, PermSection>();
  const areaOf = new Map<string, PermArea>();
  const dependents = new Map<string, string[]>();
  areas.forEach((area) =>
    area.sections.forEach((section) =>
      section.leaves.forEach((leaf) => {
        leaves.push(leaf);
        byPath.set(leaf.path, leaf);
        sectionOf.set(leaf.path, section);
        areaOf.set(leaf.path, area);
        leaf.needs.forEach((need) => {
          const list = dependents.get(need) || [];
          list.push(leaf.path);
          dependents.set(need, list);
        });
      }),
    ),
  );

  return { areas, leaves, byPath, sectionOf, areaOf, dependents };
};

/* ------------------------------------------------------------------ */
/* Reading a role against the model                                    */
/* ------------------------------------------------------------------ */

export const onSet = (model: AreaModel, tree: Tree): Set<string> => {
  const set = new Set<string>();
  model.leaves.forEach((leaf) => {
    if (readPath(tree, leaf.path) === true) set.add(leaf.path);
  });
  return set;
};

export type Level = 'full' | 'most' | 'some' | 'view' | 'none';

export const LEVEL_LABEL: Record<Level, string> = {
  full: 'Full',
  most: 'Most',
  some: 'Some',
  view: 'View only',
  none: 'None',
};

export interface Counts {
  on: number;
  tot: number;
  lv: Level;
}

/** The prototype's rule: all on = Full; only `view` keys on = View only;
    60 % or more = Most; anything = Some. */
export const countLeaves = (leaves: PermLeaf[], set: Set<string>): Counts => {
  let on = 0;
  let onlyView = true;
  leaves.forEach((leaf) => {
    if (set.has(leaf.path)) {
      on += 1;
      if (!leaf.isView) onlyView = false;
    }
  });
  const tot = leaves.length;
  let lv: Level = 'none';
  if (tot && on === tot) lv = 'full';
  else if (on && onlyView) lv = 'view';
  else if (tot && on / tot >= 0.6) lv = 'most';
  else if (on) lv = 'some';
  return { on, tot, lv };
};

export const areaLeaves = (area: PermArea): PermLeaf[] => area.sections.flatMap((s) => s.leaves);

export const areaCounts = (area: PermArea, set: Set<string>): Counts => countLeaves(areaLeaves(area), set);

export const areasInUse = (model: AreaModel, set: Set<string>): number =>
  model.areas.filter((area) => areaLeaves(area).some((leaf) => set.has(leaf.path))).length;

/* ------------------------------------------------------------------ */
/* The dependency rule                                                 */
/* ------------------------------------------------------------------ */

/** Turning `path` on: it and every `view` it needs. Returns the paths that
    were off and now go on, the asked-for one first. */
export const raiseFor = (model: AreaModel, set: Set<string>, path: string): string[] => {
  const leaf = model.byPath.get(path);
  if (!leaf) return [];
  const out: string[] = [];
  if (!set.has(path)) out.push(path);
  leaf.needs.forEach((need) => {
    if (!set.has(need) && !out.includes(need)) out.push(need);
  });
  return out;
};

/** Turning `path` off: it and every leaf that is on and needs it. */
export const removalFor = (model: AreaModel, set: Set<string>, path: string): string[] => {
  const out = [path];
  (model.dependents.get(path) || []).forEach((dep) => {
    if (set.has(dep) && !out.includes(dep)) out.push(dep);
  });
  return out;
};

/** A `view` leaf that is on while something needing it is on: kept on. */
export const isNeeded = (model: AreaModel, set: Set<string>, path: string): boolean =>
  set.has(path) && (model.dependents.get(path) || []).some((dep) => set.has(dep));

/* ------------------------------------------------------------------ */
/* Differences                                                         */
/* ------------------------------------------------------------------ */

export interface Diff {
  added: string[];
  removed: string[];
}

export const diffSets = (model: AreaModel, before: Set<string>, after: Set<string>): Diff => {
  const added: string[] = [];
  const removed: string[] = [];
  model.leaves.forEach((leaf) => {
    const a = before.has(leaf.path);
    const b = after.has(leaf.path);
    if (!a && b) added.push(leaf.path);
    if (a && !b) removed.push(leaf.path);
  });
  return { added, removed };
};

/** Paths grouped under their area's label, in model order. */
export const groupByArea = (model: AreaModel, paths: string[]): [string, PermLeaf[]][] => {
  const groups = new Map<string, PermLeaf[]>();
  paths.forEach((path) => {
    const leaf = model.byPath.get(path);
    const area = model.areaOf.get(path);
    if (!leaf || !area) return;
    const list = groups.get(area.label) || [];
    list.push(leaf);
    groups.set(area.label, list);
  });
  return [...groups.entries()];
};

/** "Section › Leaf", for lists outside the editor. */
export const shortLabel = (model: AreaModel, path: string): string => {
  const leaf = model.byPath.get(path);
  const section = model.sectionOf.get(path);
  if (!leaf) return path;
  return section ? `${section.label} › ${leaf.label}` : leaf.label;
};

export const fullLabel = (model: AreaModel, path: string): string => {
  const area = model.areaOf.get(path);
  return area ? `${area.label} › ${shortLabel(model, path)}` : shortLabel(model, path);
};

/** Leaves ticked that the company's plan does not include. */
export const outsidePlan = (model: AreaModel, set: Set<string>): string[] =>
  model.leaves.filter((leaf) => !leaf.inPlan && set.has(leaf.path)).map((leaf) => leaf.path);
