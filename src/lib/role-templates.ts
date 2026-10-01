/* A role's starter template (audit row 9.6, Section 1 item 10).
 *
 * The company can say "somebody on this role starts with this settings
 * template". The link is stored on the company record under
 * `settings.role_starter_templates` as { [roleId]: templateUuid } — the same
 * place Default permissions keeps "which role a new person starts on" — so it
 * needs no schema change and no backend release. The Add person form reads it:
 * when the form is submitted, each person whose role has a template gets that
 * template's settings sent along, and the server (which already honours
 * explicit per-person settings on add-member) seeds them with it.
 *
 * roleId is the platform role's uuid or the custom role's uuid — the same
 * value the role select puts in `users[i].role.value`.
 *
 * Pure: no React, no network. Tested in tests/role-templates-test.cjs. */

export const ROLE_TEMPLATES_KEY = 'role_starter_templates';

export type RoleTemplateMap = Record<string, string>;

export interface StarterTemplate {
  uuid: string;
  name?: string;
  /* The template row keeps settings as JSON text or as an object; both are
     accepted. */
  settings?: unknown;
  greetings?: unknown;
}

/* The stored map, cleaned: string keys and values only, blanks dropped. */
export const readRoleTemplates = (stored: unknown): RoleTemplateMap => {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {};
  const out: RoleTemplateMap = {};
  Object.entries(stored as Record<string, unknown>).forEach(([role, template]) => {
    const r = String(role || '').trim();
    const t = String(template ?? '').trim();
    if (r && t) out[r] = t;
  });
  return out;
};

/* The map with one role's answer changed. An empty template removes the link
   rather than storing an empty string. */
export const setRoleTemplate = (map: RoleTemplateMap, roleId: string, templateUuid: string | null | undefined): RoleTemplateMap => {
  const next = { ...map };
  const r = String(roleId || '').trim();
  if (!r) return next;
  const t = String(templateUuid ?? '').trim();
  if (t) next[r] = t;
  else delete next[r];
  return next;
};

/* Links whose template no longer exists are ignored, not shown as broken. */
export const templateForRole = (
  map: RoleTemplateMap,
  roleId: string | null | undefined,
  templates: StarterTemplate[],
): StarterTemplate | null => {
  const r = String(roleId || '').trim();
  if (!r) return null;
  const wanted = map[r];
  if (!wanted) return null;
  return templates.find((t) => t && String(t.uuid) === wanted) || null;
};

/* The settings object a template carries, whether stored as text or object. */
export const settingsFromTemplate = (template: StarterTemplate | null | undefined): Record<string, unknown> | null => {
  if (!template) return null;
  let value: unknown = template.settings;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  /* `role` inside a template describes the template, not the person; the
     server sets the person's role from the request, so it is not sent. */
  const { role: _role, ...rest } = value as Record<string, unknown>;
  void _role;
  return Object.keys(rest).length ? rest : null;
};

export interface NewPersonRow {
  role?: { value?: string; label?: string } | null;
  role_uuid?: string;
  custom_role_uuid?: string;
  settings?: Record<string, unknown>;
  starter_template_uuid?: string;
  [key: string]: unknown;
}

/* The Add person rows with each person's starter settings attached. A row
   that already carries settings keeps them; a role with no template sends
   none, so the server's own defaults apply as before. */
export const withStarterSettings = <T extends NewPersonRow>(
  rows: T[],
  map: RoleTemplateMap,
  templates: StarterTemplate[],
): T[] =>
  (rows || []).map((row) => {
    if (row.settings && typeof row.settings === 'object') return row;
    const roleId = row.role?.value || row.custom_role_uuid || row.role_uuid || '';
    const template = templateForRole(map, roleId, templates);
    const settings = settingsFromTemplate(template);
    if (!template || !settings) return row;
    return { ...row, settings, starter_template_uuid: template.uuid } as T;
  });

/* One line for the form: which template a role will apply, if any. */
export const describeStarter = (
  map: RoleTemplateMap,
  roleId: string | null | undefined,
  templates: StarterTemplate[],
): string => {
  const template = templateForRole(map, roleId, templates);
  return template ? `Starts with the "${template.name || 'unnamed'}" template.` : '';
};

/* ---- The EDIT path ------------------------------------------------------
 *
 * Everything above is the ADD path and has been shipped since `efc7fd93`. What
 * was missing is what happens when an EXISTING person's role changes: nothing
 * did. An admin moving somebody onto Supervisor got the role and none of the
 * settings that role is supposed to start with, and no mention that a template
 * existed.
 *
 * THREE RULES, and they are the whole design:
 *
 *   EXPLICIT   it is offered, never applied. A role change that silently
 *              rewrote somebody's phone settings is the opposite of what the
 *              lock work is for.
 *   PREVIEWED  every key that would change is listed by name before anything
 *              is sent.
 *   NEVER OVERWRITES A CHOICE  a key the person already holds is left exactly
 *              as it is and is reported as skipped. A starter template is a
 *              starting point; somebody who has been here a year is past it.
 */

/** One key a starter template would add to a person who has no answer for it. */
export interface StarterChange {
  /** The top-level settings key. */
  key: string;
  /** Plain English, for the preview list. */
  label: string;
  /** What the template would set it to. */
  to: unknown;
}

export interface StarterOffer {
  /** The template the new role links to, or null when it links to none. */
  template: StarterTemplate | null;
  /** Keys the person has no answer for. These are what would be added. */
  adds: StarterChange[];
  /** Keys the person has already chosen. These are never touched. */
  keeps: StarterChange[];
  /**
   * RE-AUDIT R-9. Keys a company or office rule has LOCKED. Never offered, and
   * named in the preview so the admin is told why rather than just not shown
   * them. A LOCKED KEY THE PERSON HAS NO VALUE FOR IS NOT "SAFE TO FILL" — that
   * is precisely the state a valueless lock creates, and it was the one this
   * function used to treat as the safest possible add.
   */
  locked: StarterChange[];
  /**
   * How far the lock check could see. `full` means a reader was supplied;
   * `company-only` means the office tier was not read for THIS person;
   * `not-performed` means no reader was supplied at all and the offer has NOT
   * been checked against any lock. An honesty label, not a status.
   */
  lockCheck: 'full' | 'company-only' | 'not-performed';
  /**
   * The settings blob to send, or null when there is nothing to add. It is the
   * person's own settings with only the `adds` merged in, so a save built from
   * it cannot lose anything the person already had.
   */
  settings: Record<string, unknown> | null;
}

/* The same prettifier the rest of the product uses for a settings key, without
   importing the policy tables: this module is pure and has no dependencies, and
   a template may carry keys no policy table knows about. */
const KEY_LABELS: Record<string, string> = {
  recording: 'call recording',
  transcription: 'automatic transcription',
  ai_call_monitoring: 'AI call monitoring',
  display_number: 'the number people show',
  operational_hours: 'opening hours',
  voicemail_pin: 'the voicemail rule',
  international_calling: 'international dialling',
};

const labelFor = (key: string): string => KEY_LABELS[key] || String(key).replace(/_/g, ' ');

/**
 * What the new role's template would do to this person, without doing it.
 *
 * `currentSettings` is the person's settings blob as the drawer loaded it. A key
 * the person holds — including one they explicitly set to `false` — counts as an
 * answer and is never replaced. A key stored as `null` is not an answer, which
 * is the same reading the C5 resolver takes of a person's node.
 */
export const offerStarterOnRoleChange = ({
  currentSettings,
  map,
  roleId,
  templates,
  isLocked,
  lockCheck,
}: {
  currentSettings: unknown;
  map: RoleTemplateMap;
  roleId: string | null | undefined;
  templates: StarterTemplate[];
  /**
   * RE-AUDIT R-9. Whether a company or office rule has locked this key for this
   * person. Omitting it is allowed and is recorded as `not-performed` rather
   * than silently treated as "nothing is locked" — a caller that forgets says
   * so on the screen instead of offering to write a locked value.
   */
  isLocked?: (key: string) => boolean;
  /** How far that reader could see. See `StarterOffer.lockCheck`. */
  lockCheck?: 'full' | 'company-only';
}): StarterOffer => {
  const template = templateForRole(map, roleId, templates);
  const starter = settingsFromTemplate(template);
  const current =
    currentSettings && typeof currentSettings === 'object' && !Array.isArray(currentSettings)
      ? (currentSettings as Record<string, unknown>)
      : {};
  const reach: StarterOffer['lockCheck'] = isLocked ? (lockCheck || 'full') : 'not-performed';

  if (!template || !starter)
    return { template, adds: [], keeps: [], locked: [], lockCheck: reach, settings: null };

  const adds: StarterChange[] = [];
  const keeps: StarterChange[] = [];
  const locked: StarterChange[] = [];

  Object.keys(starter).forEach((key) => {
    const change = { key, label: labelFor(key), to: starter[key] };
    /* R-9, and the ORDER MATTERS. The lock is asked FIRST, before "does the
       person hold a value". Under a valueless lock the person holds nothing,
       which is exactly the condition the `adds` branch below treats as safe to
       fill — so asking about the value first is what let a role change write a
       person-level value for a rule the company had locked. The person's own
       screen then read "Set by you" for a setting they never touched and could
       not change. */
    if (isLocked && isLocked(key)) {
      locked.push(change);
      return;
    }
    const held = current[key];
    if (held === undefined || held === null) adds.push(change);
    else keeps.push(change);
  });

  if (adds.length === 0) return { template, adds, keeps, locked, lockCheck: reach, settings: null };

  const settings: Record<string, unknown> = { ...current };
  adds.forEach((change) => {
    settings[change.key] = change.to;
  });
  return { template, adds, keeps, locked, lockCheck: reach, settings };
};

/** The sentence above the preview. Never a bare "a template will be applied". */
export const describeStarterOffer = (offer: StarterOffer): string => {
  if (!offer.template) return '';
  const name = offer.template.name || 'unnamed';
  const join = (items: string[]) =>
    items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
  /* R-9. Said in the preview, not silently dropped. An admin who is not told
     why a setting is missing from the list assumes the template does not cover
     it, and goes and sets it by hand. */
  const held =
    offer.locked.length > 0
      ? ` ${join(offer.locked.map((change) => change.label))} ${offer.locked.length === 1 ? 'is' : 'are'} set by a company rule and would not be changed.`
      : '';
  /* The honesty label. A check nobody ran is not a check that passed. */
  const caveat =
    offer.lockCheck === 'not-performed'
      ? ' This has not been checked against your company rules.'
      : offer.lockCheck === 'company-only'
        ? ' Office rules for this person were not read, so an office lock would not show here.'
        : '';
  if (offer.adds.length === 0) {
    if (offer.locked.length > 0 && offer.keeps.length === 0) {
      return `This role starts with the "${name}" template, and everything in it is set by a company rule. Nothing would change.${caveat}`;
    }
    return `This role starts with the "${name}" template, and this person already has a setting of their own for everything in it. Nothing would change.${held}${caveat}`;
  }
  const list = join(offer.adds.map((change) => change.label));
  const kept =
    offer.keeps.length > 0
      ? ` ${offer.keeps.length} setting${offer.keeps.length === 1 ? '' : 's'} they chose themselves would be left alone.`
      : '';
  return `This role starts with the "${name}" template. It would set ${list} for this person.${kept}${held}${caveat}`;
};
