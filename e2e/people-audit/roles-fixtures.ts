import type { Page, Route } from '@playwright/test';
import { installListMocks, CUSTOM_ROLE_UUID, MANAGER_ROLE_UUID, LONG_UUID, type ListFixture } from './list-fixtures';
import { ME_UUID, OTHER_UUID, COMPANY_UUID, AGENT_ROLE_UUID, OWNER_ROLE_UUID } from '../support/api-mock';

/* Admin › People › Roles fixture. Builds on the People list fixture (same
   people, same sign-in) and answers the role routes with a real plan tree:
   COMPANY_TREE is the live "Business phone Pro" plan_features record, copied
   from the plans deliverable, so the editor is exercised against real keys.
   Mocked data only: nothing here reaches a real host. */

type Json = Record<string, any>;
const ok = (result: unknown, message = 'Success') => ({ status: true, success: true, message, data: { message, result } });
const rows = (list: unknown[], total = list.length) => ok({ rows: list, total, totalPages: 1, count: total });

export { CUSTOM_ROLE_UUID, MANAGER_ROLE_UUID, LONG_UUID, ME_UUID, OTHER_UUID, AGENT_ROLE_UUID, OWNER_ROLE_UUID };
export const SUBADMIN_ROLE_UUID = 'ffffffff-0000-0000-0000-000000000009';
export const NIGHT_ROLE_UUID = 'night000-0000-0000-0000-000000000010';

export const COMPANY_TREE: Json = {"ai":{"access":{"CHAT":false,"VOICE":false},"action":{"agent":{"add":true,"edit":true,"view":true,"delete":true},"domain":{"add":true,"edit":true,"view":true,"delete":true},"knowledge_base":{"add":true,"edit":true,"view":true,"delete":true}},"IS_SHOW":false},"chat":{"access":{"CHAT_VIDEO":true,"TEAM_MESSAGE":true,"UPLOAD_FILES":true,"DIRECT_MESSAGE":true},"action":{"add":true,"edit":true,"view":true,"reply":true,"delete":true,"reaction":true,"create_note":true,"create_folder":true},"IS_SHOW":true},"video":{"access":{"CHAT":true,"GRID_VIEW":true,"RECORDING":true,"RAISE_HAND":true,"TEAM_INVITE":true,"CONFERENCING":true,"SHARED_VIDEO":true,"TRANSCRIPTION":false,"SCREEN_SHARING":true},"action":{"edit":true,"view":true,"create":true,"delete":true,"invite":true},"IS_SHOW":true},"billing":{"action":{"view":true,"renew_plan":true,"cancel_plan":true,"change_plan":true,"request_plan":true,"invoice_download":true},"IS_SHOW":true},"contact":{"action":{"add":true,"edit":true,"view":true,"delete":true},"IS_SHOW":true},"reports":{"action":{"sms":true,"call":true,"note":true,"call_recording_listen":true,"sms_report_permission":{"all":true,"team":true,"himself":true},"call_report_permission":{"all":true,"team":true,"himself":true}},"IS_SHOW":true},"campaign":{"access":{"POWER_DIALER":false,"PREDICTIVE_DIALER":false,"PROGRESSIVE_DIALER":false},"action":{"add":false,"edit":false,"view":false,"pause":false,"delete":false,"summary":false},"IS_SHOW":false},"messages":{"access":{"FAX":false,"MMS":true,"SMS":true},"action":{"send_fax":false,"send_mms":true,"send_message":true},"IS_SHOW":true},"settings":{"action":{"greeting":{"add":true,"edit":true,"view":true,"delete":true,"greeting_report_permission":{"all":true,"himself":true}}},"IS_SHOW":true},"monitoring":{"action":{"view":false},"IS_SHOW":true},"integration":{"access":{"ZOHO":true,"ZAPIER":{"mms":true,"sms":true,"google_sheet":false,"google_contact":false},"HUBSPOT":true},"action":{"view":true,"action_performed":true},"IS_SHOW":true},"omni_channel":{"access":{"VIBER":true,"FACEBOOK":true,"TELEGRAM":true,"WHATSAPP":true,"INSTAGRAM":true,"upload_files":true},"action":{"edit":true,"send":true,"view":true,"reply":true,"delete":true,"add_team":true,"reaction":true},"IS_SHOW":false},"calling_rates":{"action":{"view":true},"IS_SHOW":true},"account_setting":{"access":{"SITE":{"action":{"add":true,"edit":true,"view":true,"delete":true}},"USER":{"action":{"add":true,"edit":true,"view":true,"delete":true,"is_call":true,"is_chat":true}}},"IS_SHOW":true},"virtual_numbers":{"action":{"buy":true,"view":true,"release":true,"assign_number":true,"set_forwarding":true,"remove_forwarding":true,"update_forwarding":true},"IS_SHOW":true},"monitoring_features":{"access":{"BARGE":true,"HANGUP":true,"LISTEN":true,"WHISPER":true,"INTERCEPT":true},"action":{"barge":true,"hangup":true,"listen":true,"whisper":true,"intercept":true},"IS_SHOW":false},"phone_system_action":{"access":{"IVR":true,"QUEUE":true,"DEPARTMENT":true,"ANNOUNCEMENT":true},"action":{"add":true,"edit":true,"view":true,"delete":true},"IS_SHOW":true},"advance_call_management":{"access":{"MERGE":true,"REALTIME":true,"TRANSFER":true,"RECORDING":true,"CONFERENCE":true,"TRANSCRIPTION":false},"IS_SHOW":true}};

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/** Every leaf false, keeping IS_SHOW as the plan has it. */
const allOff = (node: Json): Json => {
  const out: Json = {};
  Object.entries(node).forEach(([k, v]) => {
    if (k === 'IS_SHOW') out[k] = v;
    else if (v && typeof v === 'object') out[k] = allOff(v);
    else out[k] = false;
  });
  return out;
};

const setPaths = (tree: Json, paths: string[], value = true): Json => {
  const out = clone(tree);
  paths.forEach((path) => {
    const parts = path.split('.');
    let cur = out;
    parts.slice(0, -1).forEach((p) => {
      cur[p] = cur[p] && typeof cur[p] === 'object' ? cur[p] : {};
      cur = cur[p];
    });
    cur[parts[parts.length - 1]] = value;
  });
  return out;
};

/* A location admin: the plan, minus billing and plan changes. */
export const MANAGER_TREE = setPaths(clone(COMPANY_TREE), [
  'billing.action.view', 'billing.action.renew_plan', 'billing.action.cancel_plan', 'billing.action.change_plan',
  'billing.action.request_plan', 'billing.action.invoice_download',
], false);

export const SUBADMIN_TREE = setPaths(allOff(COMPANY_TREE), [
  'account_setting.access.USER.action.view', 'account_setting.access.USER.action.edit',
  'phone_system_action.action.view', 'phone_system_action.action.edit', 'phone_system_action.access.DEPARTMENT',
  'chat.action.view', 'chat.action.add', 'chat.access.DIRECT_MESSAGE', 'video.action.view', 'reports.action.call',
]);

export const AGENT_TREE = setPaths(allOff(COMPANY_TREE), [
  'chat.action.view', 'chat.action.add', 'chat.action.reply', 'chat.action.reaction',
  'chat.access.DIRECT_MESSAGE', 'chat.access.TEAM_MESSAGE',
  'advance_call_management.access.TRANSFER', 'advance_call_management.access.CONFERENCE',
  'video.action.view', 'contact.action.view', 'reports.action.call',
]);

/* The custom role Maximiliana holds: an agent plus contacts editing. */
export const CUSTOM_TREE = setPaths(AGENT_TREE, ['contact.action.add', 'contact.action.edit', 'messages.action.send_message']);

export const NIGHT_TREE = setPaths(allOff(COMPANY_TREE), ['chat.action.view', 'chat.action.add', 'monitoring.action.view']);

export const roleRows = (): Json[] => [
  { uuid: 'perm-manager-000-0000-000000000008', role_uuid: MANAGER_ROLE_UUID, name: 'MANAGER', company_uuid: 'PREDEFINED', type: 'system', description: 'This is test description', permission: { plan_features: MANAGER_TREE } },
  { uuid: 'perm-subadm-0000-0000-000000000009', role_uuid: SUBADMIN_ROLE_UUID, name: 'SUB-ADMIN', company_uuid: 'PREDEFINED', type: 'system', permission: { plan_features: SUBADMIN_TREE } },
  { uuid: 'perm-agent-0000-0000-000000000003', role_uuid: AGENT_ROLE_UUID, name: 'AGENT', company_uuid: 'PREDEFINED', type: 'system', permission: { plan_features: AGENT_TREE } },
  { uuid: CUSTOM_ROLE_UUID, role_uuid: AGENT_ROLE_UUID, name: 'Sales team lead (EMEA night shift, weekend cover)', company_uuid: COMPANY_UUID, type: 'custom', description: 'Leads the EMEA night shift sales desk.', permission: { plan_features: CUSTOM_TREE } },
  { uuid: NIGHT_ROLE_UUID, role_uuid: MANAGER_ROLE_UUID, name: 'Night shift lead', company_uuid: COMPANY_UUID, type: 'custom', description: 'Watches the night queues.', permission: { plan_features: NIGHT_TREE } },
];

export const AUDIT_ROWS: Json[] = [
  { uuid: 'au-1', action: 'people.role.bulk', entity_type: 'person', entity_uuid: OTHER_UUID, summary: 'Changed the role of Grace Hopper', changes: { role: { from: 'MANAGER', to: 'AGENT' } }, before_recorded: true, actor_name: 'Ada Lovelace', created_at: '2026-10-08T09:12:00.000Z', outcome: 'succeeded' },
  { uuid: 'au-2', action: 'role.custom.upsert', entity_type: 'role', entity_uuid: NIGHT_ROLE_UUID, summary: 'Changed the role "Night shift lead"', changes: { description: { from: 'Night queues', to: 'Watches the night queues.' } }, before_recorded: true, actor_name: 'Ada Lovelace', created_at: '2026-10-07T16:40:00.000Z', outcome: 'succeeded' },
  { uuid: 'au-3', action: 'people.role.bulk', summary: 'Changed the role of 2 people — refused: Only an administrator can change a role.', actor_name: 'Alan Turing', created_at: '2026-10-06T11:05:00.000Z', outcome: 'rejected', status_code: 422 },
  { uuid: 'au-4', action: 'numbers.assign', entity_type: 'number', summary: 'Assigned a number', actor_name: 'Ada Lovelace', created_at: '2026-10-05T10:00:00.000Z', outcome: 'succeeded' },
];

export type RolesFixture = ListFixture & {
  /** GET /api/audit/log answers 404, as on a server without the trail. */
  auditMissing?: boolean;
};

export type RolesMock = {
  calls: { url: string; method: string; body: Json | null }[];
  roles: Json[];
};

export async function installRolesMocks(page: Page, fx: RolesFixture = {}): Promise<RolesMock> {
  await installListMocks(page, fx);
  const mock: RolesMock = { calls: [], roles: roleRows() };
  const myRole = fx.myRole || 'ADMIN';

  /* Registered after the list fixture, so these answer first; anything else
     falls through to it. */
  await page.route('**/api/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const p = url.pathname;
    let body: Json | null = null;
    try { body = request.postDataJSON(); } catch { body = null; }
    const json = (payload: Json, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(payload) });

    if (p.endsWith('/api/user/info')) {
      return json(ok({
        uuid: ME_UUID, first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid', extension: '1001',
        role: myRole, company_uuid: COMPANY_UUID, device_token: 'eeeeeeee-0000-0000-0000-000000000005',
        plan_info: { dataValues: { licenses: 500 } },
        company_info: {
          uuid: COMPANY_UUID, name: 'Test company', free_did: true, is_trial: 'N',
          plan_features: COMPANY_TREE,
          allow_country: [{ country_name: 'United States', country_prefix: '1', country_code_iso2: 'US', country_code_iso3: 'USA' }],
        },
        user_info: {
          uuid: ME_UUID, extension: '1001', first_name: 'Ada', last_name: 'Lovelace', email: 'ada@example.invalid',
          site_uuid: 'site-1', site_detail: { name: 'Head office' },
          role: myRole, role_data: { name: myRole, permission: { plan_features: myRole === 'ADMIN' ? COMPANY_TREE : AGENT_TREE } },
        },
        greetings: {}, call_forwarding: { busy_action: 'voicemail', outgoing_calls: { enabled: true, default_caller_id: '', ring_out: false, region: 'GB' } },
        settings: {},
      }));
    }
    if (p.endsWith('/api/user/role/list') || p.endsWith('/api/user/roles')) {
      return json(rows(mock.roles));
    }
    if (p.endsWith('/api/user/role/custom/upsert')) {
      mock.calls.push({ url: p, method: request.method(), body });
      if (body?.uuid) {
        const row = mock.roles.find((r) => r.uuid === body!.uuid);
        if (row) Object.assign(row, { name: body.name, description: body.description, permission: body.permission });
        return json(ok({ uuid: body.uuid }, 'Custom role updated successfully!'));
      }
      const uuid = 'new-role-0000-0000-0000-000000000099';
      mock.roles.push({ uuid, role_uuid: body?.role_uuid, name: body?.name, description: body?.description, company_uuid: COMPANY_UUID, type: 'custom', permission: body?.permission });
      return json(ok({ uuid }, 'Custom role created successfully!'));
    }
    if (p.includes('/api/user/role/custom/remove/')) {
      mock.calls.push({ url: p, method: request.method(), body });
      const id = p.split('/').pop();
      mock.roles = mock.roles.filter((r) => r.uuid !== id);
      return json(ok({}, 'Role deleted'));
    }
    if (p.endsWith('/api/user/assign-role-bulk-users')) {
      mock.calls.push({ url: p, method: request.method(), body });
      return json(ok({}, 'Role assigned successfully.'));
    }
    if (p.endsWith('/api/audit/log')) {
      if (fx.auditMissing) return json({ success: false, message: 'Not found' }, 404);
      return json(ok({ rows: AUDIT_ROWS, total: AUDIT_ROWS.length }));
    }
    return route.fallback();
  });
  return mock;
}

export const callsTo = (mock: RolesMock, suffix: string) => mock.calls.filter((c) => c.url.includes(suffix));
