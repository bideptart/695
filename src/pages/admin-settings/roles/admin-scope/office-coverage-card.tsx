/* "Which offices each administrator covers", read from the same saved scopes
 * the card above edits and the server enforces. A location admin covers the
 * offices ticked for them (or every office); a group admin covers people
 * wherever they sit, so their offices are where their groups' people are; a
 * supervisor's reach is the groups they belong to. Change opens the same editor
 * as the card above, because that is the only scope the server stores.
 */
import { Building2 } from 'lucide-react';

import { PaxCard, PaxRow } from '@/pages/admin-settings/roles/access-control/access-parts';
import { roleDisplayName } from '@/pages/admin-settings/roles/role-names';
import {
  reachOf,
  SUPERVISOR_REACH_REASON,
  type Decision,
  type Directory,
  type EffectiveScope,
  type Person,
  type SystemRole,
} from '@/lib/admin-scope';

export interface CoverageAdmin {
  uuid: string;
  name: string;
  system_role: SystemRole;
  supervisor: boolean;
  effective: EffectiveScope | null;
  decision: Decision;
}

interface Props {
  admins: CoverageAdmin[];
  directory: Directory;
  roster: Person[];
  editing: string;
  onChange: (uuid: string) => void;
}

const list = (names: string[]): string =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The office uuids an effective scope covers, or 'all'. */
export const coveredOffices = (
  effective: EffectiveScope | null,
  roster: Person[],
): 'all' | string[] => {
  if (!effective) return [];
  const { scope } = effective;
  if (scope.level === 'company') return 'all';
  if (scope.level === 'location') return [...new Set(scope.location_uuids)];
  const offices = roster
    .filter((person) =>
      (person.groupUuids || []).some((group) => scope.group_uuids.includes(group)),
    )
    .map((person) => person.locationUuid)
    .filter((uuid): uuid is string => Boolean(uuid));
  return [...new Set(offices)];
};

/** Offices that no location or company-wide administrator covers. Group
    admins do not count: they look after people, not an office. */
export const officesWithoutAdmin = (admins: CoverageAdmin[], directory: Directory): string[] => {
  const covered = new Set<string>();
  for (const admin of admins) {
    if (admin.supervisor || !admin.effective) continue;
    const { scope } = admin.effective;
    if (scope.level === 'company') return [];
    if (scope.level === 'location') scope.location_uuids.forEach((uuid) => covered.add(uuid));
  }
  return directory.locations
    .filter((office) => !covered.has(office.uuid))
    .map((office) => office.uuid);
};

const OfficeCoverageCard = ({ admins, directory, roster, editing, onChange }: Props) => {
  const officeName = (uuid: string) =>
    directory.locations.find((office) => office.uuid === uuid)?.name ||
    'an office that no longer exists';

  const describe = (admin: CoverageAdmin): string => {
    const covered = coveredOffices(admin.effective, roster);
    const scope = admin.effective?.scope;
    if (!scope) return 'Covers nobody yet.';
    const reach = reachOf(scope, roster);
    const people = ` Reaches ${reach.people} of ${reach.totalPeople} people.`;
    if (covered === 'all') return `Every office (${directory.locations.length}).${people}`;
    if (scope.level === 'location') {
      return covered.length
        ? `${covered.length === 1 ? 'One office' : `${covered.length} offices`}: ${list(covered.map(officeName))}.${people}`
        : 'No office ticked, so they cover nobody.';
    }
    const groups = scope.group_uuids
      .map((uuid) => directory.groups.find((group) => group.uuid === uuid)?.name)
      .filter((name): name is string => Boolean(name));
    if (!groups.length) {
      return admin.supervisor
        ? 'In no group yet, so they reach nobody.'
        : 'Runs no group yet, so they reach nobody.';
    }
    const where = covered.length
      ? ` Those people sit in ${list(covered.map(officeName))}.`
      : ' Nobody in those groups has an office set.';
    return `The people in ${list(groups)}, not an office of their own.${where}${people}`;
  };

  const uncovered = officesWithoutAdmin(admins, directory);

  return (
    <PaxCard
      title="Which offices each administrator covers"
      icon={<Building2 aria-hidden="true" />}
      testId="office-coverage-card"
      sub="Read from the scopes above, so it always matches what the server checks. A location admin covers the offices ticked for them, a group admin the people in their groups wherever they sit, and the account owner every office."
    >
      {admins.length === 0 ? (
        <PaxRow
          label="Nobody administers an office yet"
          desc="Only the account owner covers the offices. Give somebody a location admin role under Roles to share the work."
        />
      ) : (
        admins.map((admin) => (
          <PaxRow
            key={admin.uuid}
            label={admin.name}
            desc={
              <>
                {roleDisplayName(admin.system_role || '')} · {describe(admin)}
              </>
            }
            control={
              admin.supervisor ? undefined : (
                <button
                  type="button"
                  className={`pk-btn sm${editing === admin.uuid ? ' primary' : ''}`}
                  disabled={!admin.decision.allowed}
                  title={admin.decision.allowed ? undefined : admin.decision.reason}
                  aria-label={`Change which offices ${admin.name} covers`}
                  onClick={() => onChange(admin.uuid)}
                >
                  {editing === admin.uuid ? 'Editing' : 'Change'}
                </button>
              )
            }
          />
        ))
      )}

      {directory.locations.length ? (
        <PaxRow
          label={
            uncovered.length
              ? 'Offices only the account owner covers'
              : 'Every office has an administrator'
          }
          desc={
            uncovered.length
              ? `${list(uncovered.map(officeName))}. Give a location admin these offices if somebody besides the owner should look after them.`
              : 'Each office is covered by at least one location admin or a company-wide administrator.'
          }
        />
      ) : null}
      {admins.some((admin) => admin.supervisor) ? (
        <PaxRow label="Supervisors" desc={SUPERVISOR_REACH_REASON} />
      ) : null}
    </PaxCard>
  );
};

export default OfficeCoverageCard;
