import { roleDisplayName } from '../pages/admin-settings/roles/role-names';
type RoleRow = {name?: string; uuid?: string; role_uuid?: string; type?: string};
type Selection = {label: string; value: string};
// Labels are presentation only. Preserve the server's original key/name in the form.
export function storedRoleSelection(role: RoleRow | null | undefined): Selection {
  const value = role?.type === 'custom' ? role.uuid : role?.role_uuid;
  return role?.name && value ? {label:role.name, value} : {label:'',value:''};
}
export function displayedRoleSelection(value: Selection | null | undefined): Selection | null {
  return value ? {...value, label:roleDisplayName(value.label)} : null;
}
