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
