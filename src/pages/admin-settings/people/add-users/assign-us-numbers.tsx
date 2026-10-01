import { useMemo, useState } from 'react';
import { isFaxLine } from '@/lib/number-labels';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Hash, MapPin, Phone } from 'lucide-react';
import CustomSelect from '@/components/custom/custom-select';
import Loader from '@/components/custom/loader';
import { allNumbersList, assignNumberUser } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';

/**
 * Invite people, step 4 — give each new person a US number the company
 * already owns.
 *
 * Nothing is bought here. The numbers are the company's own unassigned US
 * numbers (the Numbers inventory, the same list Assign DID reads), narrowed by
 * State, then Area code, then the number. Each person is assigned with the
 * same call the per-person "Assign number" screen uses for inventory numbers.
 *
 * It only appears after an invite that needed payment has gone through, and it
 * has no skip: the people exist now, and a person without a number cannot take
 * a call. When the company does not own enough US numbers it says so and links
 * to Numbers, rather than trapping the admin.
 */

type NewUser = { uuid?: string; first_name?: string; last_name?: string; extension?: string | number };
type Option = { label: string; value: string };
type Pick = { state: Option | null; area: Option | null; number: Option | null };

/* +1 NXX NXX XXXX → the three-digit area code. */
const areaCodeOf = (didNumber: string) => {
  const digits = String(didNumber || '').replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return national.length === 10 ? national.slice(0, 3) : '';
};

const prettyUs = (didNumber: string) => {
  const digits = String(didNumber || '').replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return national.length === 10
    ? `+1 (${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`
    : didNumber;
};

const EMPTY_PICK: Pick = { state: null, area: null, number: null };
/* Where numbers are bought and managed. */
const NUMBERS_PATH = '/admin-settings/numbers/all';

const AssignUsNumbers = ({ users, onDone }: { users: NewUser[]; onDone: () => void }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);

  const { data: inventory = [], isLoading, isError } = useQuery({
    queryKey: ['allNumbersListInInventory', 'invite-us-numbers'],
    queryFn: () =>
      allNumbersList({ type: 'inventory', filters: [{ did_type: 'L' }], page: 1, limit: 500 }),
    select: (res: any) =>
      ((res?.data?.data?.result?.rows || []) as any[]).filter(
        /* An unassigned fax line is US, local and in inventory too. It is not
           a number a new person can be given to call from, and counting it
           would promise one more spare number than there is. */
        (row) =>
          String(row?.did_country || '').toUpperCase() === 'US' && !row?.user_uuid && !isFaxLine(row),
      ),
  });

  const keyOf = (user: NewUser, index: number) => String(user?.uuid || index);
  const pickOf = (key: string) => picks[key] || EMPTY_PICK;
  const chosenElsewhere = (key: string) =>
    new Set(
      Object.entries(picks)
        .filter(([other, pick]) => other !== key && pick.number)
        .map(([, pick]) => pick.number!.value),
    );

  const stateOptions: Option[] = useMemo(() => {
    const names = new Set<string>();
    inventory.forEach((row: any) => names.add(String(row?.did_state || '').trim() || 'State not set'));
    return [...names].sort((a, b) => a.localeCompare(b)).map((name) => ({ label: name, value: name }));
  }, [inventory]);

  const rowsInState = (state: string) =>
    inventory.filter((row: any) => (String(row?.did_state || '').trim() || 'State not set') === state);

  const setPick = (key: string, next: Partial<Pick>) =>
    setPicks((current) => ({ ...current, [key]: { ...(current[key] || EMPTY_PICK), ...next } }));

  const people = users || [];
  const allChosen = people.length > 0 && people.every((user, index) => pickOf(keyOf(user, index)).number);
  const notEnough = !isLoading && !isError && inventory.length < people.length;

  const assignAll = async () => {
    if (!allChosen || saving) return;
    setSaving(true);
    setFailed([]);
    const problems: string[] = [];
    for (let index = 0; index < people.length; index += 1) {
      const user = people[index];
      const pick = pickOf(keyOf(user, index));
      try {
        await assignNumberUser({ user_uuid: user?.uuid, did_number: pick.number!.value });
      } catch {
        problems.push(`${user?.first_name || ''} ${user?.last_name || ''}`.trim() || `Person ${index + 1}`);
      }
    }
    setSaving(false);
    invalidateNumberLists(queryClient);
    queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
    if (problems.length) {
      setFailed(problems);
      return;
    }
    handleAlert({
      text: people.length === 1 ? 'Number assigned.' : `${people.length} numbers assigned.`,
      type: 'success',
    });
    onDone();
  };

  return (
    <div className="mcm-assign">
      <div className="mcm-step-lede">
        <h3>Give {people.length === 1 ? 'them a number' : 'each person a number'}</h3>
        <p>
          Pick from the US numbers your company already owns. Nothing is bought here. Calls to a
          person only connect once they have a number.
        </p>
      </div>

      {isLoading ? (
        <div className="mcm-assign-state">
          <Loader variant="blue" />
        </div>
      ) : isError ? (
        <p className="mcm-note is-warn is-block">Your numbers could not be loaded. Close this window and try again from People.</p>
      ) : notEnough ? (
        <div className="mcm-note is-warn is-block">
          <p>
            Your company has {inventory.length} unassigned US{' '}
            {inventory.length === 1 ? 'number' : 'numbers'} and {people.length}{' '}
            {people.length === 1 ? 'person needs' : 'people need'} one. Buy more US numbers, then assign
            them from People.
          </p>
          <button
            type="button"
            className="btn primary"
            style={{ marginTop: 10 }}
            onClick={() => {
              onDone();
              navigate(NUMBERS_PATH);
            }}
          >
            Go to Numbers
          </button>
        </div>
      ) : (
        <ol className="mcm-assign-list">
          {people.map((user, index) => {
            const key = keyOf(user, index);
            const pick = pickOf(key);
            const taken = chosenElsewhere(key);
            const inState = pick.state ? rowsInState(pick.state.value) : [];
            const areaOptions: Option[] = [...new Set(inState.map((row: any) => areaCodeOf(row?.did_number)).filter(Boolean))]
              .sort()
              .map((code) => ({ label: code, value: code }));
            const numberOptions: Option[] = inState
              .filter((row: any) => pick.area && areaCodeOf(row?.did_number) === pick.area.value)
              .filter((row: any) => !taken.has(row?.did_number))
              .map((row: any) => ({ label: prettyUs(row?.did_number), value: row?.did_number }));
            const name = `${user?.first_name || ''} ${user?.last_name || ''}`.trim() || `Person ${index + 1}`;
            return (
              <li key={key} className={`mcm-assign-row${pick.number ? ' is-done' : ''}`}>
                <div className="mcm-assign-who">
                  <span className="mcm-invitee-avatar" aria-hidden="true">
                    {name
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase())
                      .join('')}
                  </span>
                  <span>
                    <span className="t">{name}</span>
                    {user?.extension ? <span className="d">Ext {user.extension}</span> : null}
                  </span>
                </div>
                <div className="mcm-assign-fields">
                  <CustomSelect
                    label={
                      <span className="mcm-assign-label">
                        <MapPin className="h-3.5 w-3.5" /> State
                      </span>
                    }
                    options={stateOptions}
                    placeholder="Select state"
                    value={pick.state}
                    handleChange={(value: Option | null) => setPick(key, { state: value, area: null, number: null })}
                  />
                  <CustomSelect
                    label={
                      <span className="mcm-assign-label">
                        <Hash className="h-3.5 w-3.5" /> Area code
                      </span>
                    }
                    options={areaOptions}
                    placeholder={pick.state ? 'Select area code' : 'Pick a state first'}
                    isDisabled={!pick.state}
                    value={pick.area}
                    handleChange={(value: Option | null) => setPick(key, { area: value, number: null })}
                  />
                  <CustomSelect
                    label={
                      <span className="mcm-assign-label">
                        <Phone className="h-3.5 w-3.5" /> Number
                      </span>
                    }
                    options={numberOptions}
                    placeholder={
                      !pick.area
                        ? 'Pick an area code first'
                        : numberOptions.length
                          ? 'Select number'
                          : 'None left in this area code'
                    }
                    isDisabled={!pick.area || !numberOptions.length}
                    value={pick.number}
                    handleChange={(value: Option | null) => setPick(key, { number: value })}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {failed.length ? (
        <p className="mcm-note is-warn is-block" role="alert">
          These could not be assigned: {failed.join(', ')}. The others are done. Try these again from People.
        </p>
      ) : null}

      <div className="mcm-invite-foot">
        <p className="mcm-invite-foot-summary">
          <strong>
            {people.filter((user, index) => pickOf(keyOf(user, index)).number).length} of {people.length}
          </strong>
          <span>{people.length === 1 ? 'person has' : 'people have'} a number picked</span>
        </p>
        <div className="flex gap-2">
          {failed.length ? (
            <button type="button" className="btn ghost" onClick={onDone}>
              Close
            </button>
          ) : null}
          {!notEnough ? (
            <button
              type="button"
              className="btn primary"
              disabled={!allChosen || saving || isLoading}
              title={!allChosen ? 'Pick a number for everyone first' : undefined}
              onClick={assignAll}
            >
              {saving ? (
                <Loader variant="white" />
              ) : people.length === 1 ? (
                'Assign number'
              ) : (
                `Assign ${people.length} numbers`
              )}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default AssignUsNumbers;
