import { createHash } from 'node:crypto';
import { ROLE_PRESETS, buildPresetPermission } from '../../src/pages/admin-settings/roles/add-new-role/role-presets';

// These five are the platform defaults. Supervisor remains an optional template.
export const DEFAULT_KEYS = ['full-access', 'people-admin', 'reports-and-monitoring', 'call-flow-builder', 'agent'];
export const defaults = DEFAULT_KEYS.map(key => {
  const preset = ROLE_PRESETS.find(row => row.id === key);
  if (!preset || preset.parent === 'ADMIN') throw new Error('Invalid predefined role catalogue');
  return preset;
});

export const roleId = (company: string, key: string): string => {
  const bytes = createHash('sha256').update('unified:predefined-roles:v1:' + company + ':' + key).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 80;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = bytes.toString('hex');
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
};
export const keyForRole = (company: string, uuid: string): string | null =>
  company && uuid ? DEFAULT_KEYS.find(key => roleId(company, key) === uuid) || null : null;

// Normalise actual plan booleans, never turning a disabled/unknown leaf on.
export function planTree(input: unknown): Record<string, any> | null {
  let node: any = input;
  for (let n = 0; n < 8; n++) {
    if (typeof node === 'string') { try { node = JSON.parse(node); } catch { return null; } }
    else if (node && typeof node === 'object' && !Array.isArray(node) && 'plan_features' in node) node = node.plan_features;
    else if (node && typeof node === 'object' && !Array.isArray(node) && 'permission' in node) node = node.permission;
    else break;
  }
  if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
  const walk = (value: any): any => {
    if (value && typeof value === 'object' && !Array.isArray(value))
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v)]));
    return value === true || value === 1 || value === '1' || value === 'true';
  };
  return walk(node);
}
export function permissionFor(key: string, ceiling: Record<string, any>) {
  const preset = defaults.find(row => row.id === key);
  if (!preset) throw new Error('Unknown predefined role');
  // Workday is not a paid feature. Mirror the role-builder's explicit group.
  const workdayKeys = ['duty_own','duty_others','breaks_reasons_manage','breaks_limits_manage',
    'campaign_timers_manage','reports_agents_view','reports_agents_export','reports_agents_schedule','duty_lock'];
  const plan = {...ceiling, agent_workday: {IS_SHOW: true, action: Object.fromEntries(workdayKeys.map(k => [k, true]))}};
  const desired = buildPresetPermission(preset, plan);
  const clamp = (wanted: any, allowed: any): any => {
    if (allowed && typeof allowed === 'object' && !Array.isArray(allowed))
      return Object.fromEntries(Object.entries(allowed).map(([k,v]) => [k, clamp(wanted?.[k], v)]));
    return allowed === true && wanted === true;
  };
  return {plan_features: clamp(desired, plan)};
}
