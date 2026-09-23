/* Who reports to whom, and the three ways that goes wrong.
 *
 * A person gets one nullable field, `manager_uuid`, pointing at another person
 * in the same company. That is the whole feature on the data side. Everything
 * hard about it is in this module.
 *
 * THE THREE FAILURES THIS EXISTS TO PREVENT
 *
 * 1. A CYCLE. A reports to B, B reports to A. Or a longer one: A → B → C → A.
 *    Nothing in a foreign key stops it, and every report that walks the line
 *    upwards then runs forever. `wouldCycle` walks the chain before the save.
 *
 * 2. A MANAGER IN ANOTHER COMPANY. `manager_uuid` is a plain varchar, so
 *    anything can be written into it. `eligibleManagers` is the only list a
 *    picker may offer, and the server repeats the same check — a picker is a
 *    convenience, never a guard.
 *
 * 3. A MANAGER WHO LEAVES. Their reports must become Unassigned. They must not
 *    be deleted with their manager, and they must not be hidden from the list
 *    because their manager is gone. `groupByManager` therefore always emits the
 *    Unassigned bucket when anyone is in it, and `orphanedReports` is what the
 *    delete path calls to find who needs clearing.
 *
 * No React, no I/O. tests/manager-line-test.cjs proves it.
 */

/** The minimum a person has to carry for any of this to work. */
export interface ManagedPerson {
  uuid: string;
  name: string;
  manager_uuid?: string | null;
  company_uuid?: string | null;
  /** invited · active · suspended · removed, as the people screens use it. */
  status?: string | null;
}

/** The label the Unassigned bucket carries, in one place so it cannot drift. */
export const UNASSIGNED_LABEL = 'Unassigned';

/** A manager who can no longer manage: gone, or shut out. */
const INACTIVE_STATUSES = ['SUSPENDED', 'REMOVED', 'DELETED', 'INACTIVE', 'EXPIRED'];

export const isManagerUsable = (person?: ManagedPerson | null): boolean => {
  if (!person) return false;
  const status = String(person.status || '').toUpperCase();
  return !INACTIVE_STATUSES.includes(status);
};

const indexBy = (people: ManagedPerson[]): Map<string, ManagedPerson> => {
  const map = new Map<string, ManagedPerson>();
  people.forEach((person) => map.set(person.uuid, person));
  return map;
};

/**
 * Would making `managerUuid` the manager of `personUuid` close a loop?
 *
 * Walks upwards from the proposed manager. If the walk reaches the person, the
 * line is a circle. The step counter is not decoration: a chain that is ALREADY
 * circular in the data — because it was written before this check existed —
 * would otherwise hang the save that is trying to repair it.
 */
export const wouldCycle = (
  personUuid: string,
  managerUuid: string | null | undefined,
  people: ManagedPerson[],
): boolean => {
  if (!managerUuid) return false;
  if (managerUuid === personUuid) return true;

  const byUuid = indexBy(people);
  const seen = new Set<string>([personUuid]);
  let current: string | null | undefined = managerUuid;
  let steps = 0;

  while (current && steps <= people.length + 1) {
    if (current === personUuid) return true;
    if (seen.has(current)) return true;
    seen.add(current);
    current = byUuid.get(current)?.manager_uuid ?? null;
    steps += 1;
  }
  return false;
};

/** The chain from a person up to the top, the person first. Safe on a loop. */
export const reportingChain = (
  personUuid: string,
  people: ManagedPerson[],
): ManagedPerson[] => {
  const byUuid = indexBy(people);
  const chain: ManagedPerson[] = [];
  const seen = new Set<string>();
  let current: string | null | undefined = personUuid;

  while (current && !seen.has(current)) {
    const person = byUuid.get(current);
    if (!person) break;
    chain.push(person);
    seen.add(current);
    current = person.manager_uuid ?? null;
  }
  return chain;
};

export interface ManagerRefusal {
  ok: boolean;
  code?: 'SELF' | 'CYCLE' | 'OTHER_COMPANY' | 'NOT_FOUND' | 'NOT_USABLE';
  message?: string;
}

/**
 * The one server-side decision. The picker calls it too, so the screen and the
 * server refuse for the same reason in the same words.
 */
export const checkManager = (
  person: ManagedPerson,
  managerUuid: string | null | undefined,
  people: ManagedPerson[],
): ManagerRefusal => {
  if (!managerUuid) return { ok: true }; // Clearing a manager is always allowed.

  if (managerUuid === person.uuid) {
    return { ok: false, code: 'SELF', message: 'Somebody cannot be their own manager.' };
  }

  const manager = people.find((entry) => entry.uuid === managerUuid);
  if (!manager) {
    return { ok: false, code: 'NOT_FOUND', message: 'That manager is not on this company.' };
  }

  if (person.company_uuid && manager.company_uuid && person.company_uuid !== manager.company_uuid) {
    return { ok: false, code: 'OTHER_COMPANY', message: 'A manager has to be somebody in this company.' };
  }

  if (!isManagerUsable(manager)) {
    return {
      ok: false,
      code: 'NOT_USABLE',
      message: `${manager.name} is suspended or removed and cannot be somebody's manager.`,
    };
  }

  if (wouldCycle(person.uuid, managerUuid, people)) {
    const chain = reportingChain(managerUuid, people)
      .map((entry) => entry.name)
      .join(' → ');
    return {
      ok: false,
      code: 'CYCLE',
      message: `That would make a loop in the reporting line: ${person.name} → ${chain}.`,
    };
  }

  return { ok: true };
};

/** Who a picker may offer: same company, usable, not the person, no loop. */
export const eligibleManagers = (
  person: ManagedPerson,
  people: ManagedPerson[],
): ManagedPerson[] =>
  people.filter(
    (candidate) => checkManager(person, candidate.uuid, people).ok,
  );

/* ---- Grouping, and the bucket that must never be dropped ----------------- */

export interface ManagerGroup {
  manager_uuid: string | null;
  label: string;
  people: ManagedPerson[];
}

/**
 * The People list grouped by manager.
 *
 * The Unassigned bucket is emitted whenever anybody is in it, and it is emitted
 * LAST. The failure this guards against is the obvious one: a grouping built by
 * iterating managers never produces a group for people who have none, so they
 * vanish from a list that claims to show everybody. That is the control the
 * spec asks for — a person with no manager is LISTED as Unassigned, not hidden.
 *
 * A manager who has been removed is treated as no manager at all, for the same
 * reason: the report must not grow a group headed by somebody who has left.
 */
export const groupByManager = (people: ManagedPerson[]): ManagerGroup[] => {
  const byUuid = indexBy(people);
  const groups = new Map<string, ManagerGroup>();
  const unassigned: ManagedPerson[] = [];

  people.forEach((person) => {
    const managerUuid = person.manager_uuid || null;
    const manager = managerUuid ? byUuid.get(managerUuid) : undefined;
    if (!managerUuid || !manager || !isManagerUsable(manager)) {
      unassigned.push(person);
      return;
    }
    const group = groups.get(managerUuid)
      || { manager_uuid: managerUuid, label: manager.name, people: [] };
    group.people.push(person);
    groups.set(managerUuid, group);
  });

  const out = Array.from(groups.values()).sort((a, b) => a.label.localeCompare(b.label));
  if (unassigned.length) {
    out.push({ manager_uuid: null, label: UNASSIGNED_LABEL, people: unassigned });
  }
  return out;
};

/**
 * Whose manager has gone, so the delete or suspend path can clear the field.
 *
 * It returns the REPORTS, never the manager, because the only correct action is
 * to null one column on each of them. Anything that cascades from here deletes
 * a team because their boss left.
 */
export const orphanedReports = (
  goneUuid: string,
  people: ManagedPerson[],
): ManagedPerson[] => people.filter((person) => person.manager_uuid === goneUuid);
