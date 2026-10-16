import { useMemo, useState } from 'react';
import { isFaxLine } from '@/lib/number-labels';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Globe, Hash, MapPin, Phone } from 'lucide-react';
import CustomSelect from '@/components/custom/custom-select';
import Loader from '@/components/custom/loader';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { allNumbersList, assignNumberUser } from '@/services/api';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import MultipleAssignNumber from './multiple-assign-number';
import { assignAnswerOf, includedNumberOf } from '@/lib/included-number';
import {
  countryName,
  fetchEntitlement,
  formatDid,
  includedNumberText,
  isNanpa,
  notify,
} from './number-helpers';

/**
 * Give the people just added a number: first from the numbers the company
 * already owns (any country), or a new one bought with the number their seat
 * includes. Used after every add, paid or free, so there is one assignment
 * step rather than two different ones.
 *
 * The company's numbers are its unassigned local numbers (POST /api/numbers/list,
 * type inventory, filter did_type = L), every page of them. Each person picks
 * Country, State, then (North America only) Area code, then the number, and is
 * assigned with the same call the per-person "Assign number" screen uses.
 */

type NewUser = { uuid?: string; first_name?: string; last_name?: string; extension?: string | number };
type Option = { label: string; value: string };
type Pick = { country: Option | null; state: Option | null; area: Option | null; number: Option | null };

/* +1 NXX NXX XXXX → the three-digit area code. */
const areaCodeOf = (didNumber: string) => {
  const digits = String(didNumber || '').replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  return national.length === 10 ? national.slice(0, 3) : '';
};

const countryOf = (row: any) => String(row?.did_country || '').trim() || 'Country not set';
const stateOf = (row: any) => String(row?.did_state || '').trim() || 'State not set';

const EMPTY_PICK: Pick = { country: null, state: null, area: null, number: null };
/* Where numbers are bought and managed. */
const NUMBERS_PATH = '/admin-settings/numbers/all';

export const fullName = (user: NewUser, index: number) =>
  `${user?.first_name || ''} ${user?.last_name || ''}`.trim() || `Person ${index + 1}`;

const AssignOwnNumbers = ({ users, onDone }: { users: NewUser[]; onDone: () => void }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [saving, setSaving] = useState(false);
  /* Refused, in the server's words; and the people nobody answered for, which
     is not the same thing - the number may have been given. */
  const [failed, setFailed] = useState<string[]>([]);
  const [noAnswer, setNoAnswer] = useState<string[]>([]);
  /* People who have a number now, from here or from buying one. */
  const [done, setDone] = useState<Set<string>>(new Set());
  const [buyFor, setBuyFor] = useState<NewUser[] | null>(null);

  const { data: inventory = [], isLoading, isError } = useQuery({
    queryKey: ['allNumbersListInInventory', 'invite-own-numbers'],
    queryFn: () =>
      fetchAllPages(allNumbersList, {
        type: 'inventory',
        /* The key the server reads (DidController.list: filter[].key/value). */
        filter: [{ key: 'did_type', value: 'L' }],
      }),
    select: (list: any[]) =>
      (list || []).filter(
        /* An unassigned fax line is local and in inventory too. It is not a
           number a new person can be given to call from. */
        (row) => !row?.user_uuid && !isFaxLine(row),
      ),
  });

  const keyOf = (user: NewUser, index: number) => String(user?.uuid || index);
  const people = (users || []).map((user, index) => ({ user, index, key: keyOf(user, index) }));
  const waiting = people.filter((p) => !done.has(p.key));

  const entitlements = useQueries({
    queries: people.map(({ user }) => ({
      queryKey: ['numberEntitlement', user?.uuid],
      queryFn: () => fetchEntitlement(user?.uuid),
      enabled: Boolean(user?.uuid),
      staleTime: 30 * 1000,
    })),
  });

  const pickOf = (key: string) => picks[key] || EMPTY_PICK;
  const chosenElsewhere = (key: string) =>
    new Set(
      Object.entries(picks)
        .filter(([other, pick]) => other !== key && pick.number && !done.has(other))
        .map(([, pick]) => pick.number!.value),
    );

  const countryOptions: Option[] = useMemo(() => {
    const codes = new Set<string>();
    inventory.forEach((row: any) => codes.add(countryOf(row)));
    return [...codes]
      .map((code) => ({ label: countryName(code), value: code }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [inventory]);
  const onlyCountry = countryOptions.length === 1 ? countryOptions[0] : null;

  const setPick = (key: string, next: Partial<Pick>) =>
    setPicks((current) => ({ ...current, [key]: { ...(current[key] || EMPTY_PICK), ...next } }));

  const picked = waiting.filter((p) => pickOf(p.key).number);
  const notEnough = !isLoading && !isError && inventory.length < waiting.length;

  const finishIfAllDone = (nowDone: Set<string>) => {
    if (people.every((p) => nowDone.has(p.key))) onDone();
  };

  const assignPicked = async () => {
    if (!picked.length || saving) return;
    setSaving(true);
    setFailed([]);
    setNoAnswer([]);
    const problems: string[] = [];
    const unanswered: string[] = [];
    const nowDone = new Set(done);
    for (const { user, index, key } of picked) {
      /* Each person's own answer (lib/included-number.ts): a 200 that carries
         a refusal is a refusal, and no answer at all is said as that. */
      let answer;
      try {
        const response = await assignNumberUser({ user_uuid: user?.uuid, did_number: pickOf(key).number!.value });
        answer = assignAnswerOf({ ok: true, response });
      } catch (error) {
        answer = assignAnswerOf({ ok: false, error });
      }
      if (answer.assigned) nowDone.add(key);
      else if (answer.unknown) unanswered.push(fullName(user, index));
      else problems.push(`${fullName(user, index)} (${answer.message})`);
    }
    setSaving(false);
    setDone(nowDone);
    invalidateNumberLists(queryClient);
    queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
    queryClient.invalidateQueries({ queryKey: ['directoryPeople'] });
    if (problems.length || unanswered.length) {
      setFailed(problems);
      setNoAnswer(unanswered);
      return;
    }
    const count = picked.length;
    notify(count === 1 ? 'Number assigned.' : `${count} numbers assigned.`);
    finishIfAllDone(nowDone);
  };

  const unpicked = waiting.filter((p) => !pickOf(p.key).number).map((p) => p.user);

  return (
    <div className="mcm-assign">
      <div className="mcm-step-lede">
        <h3>Give {people.length === 1 ? 'them a number' : 'each person a number'}</h3>
        <p>
          Pick from the numbers your company already owns, or get a new one with the number each
          seat includes. Calls to a person only connect once they have a number.
        </p>
      </div>

      {isLoading ? (
        <div className="mcm-assign-state">
          <Loader variant="blue" />
        </div>
      ) : isError ? (
        <p className="mcm-note is-warn is-block">
          Your numbers could not be loaded. You can still get new numbers, or do this later from People.
        </p>
      ) : notEnough ? (
        <div className="mcm-note is-warn is-block" data-testid="own-numbers-short">
          <p>
            Your company has {inventory.length} unassigned{' '}
            {inventory.length === 1 ? 'number' : 'numbers'} and {waiting.length}{' '}
            {waiting.length === 1 ? 'person needs' : 'people need'} one. Get new numbers with the
            numbers their seats include, or buy more under Numbers.
          </p>
          <div className="flex flex-wrap gap-2" style={{ marginTop: 10 }}>
            <button type="button" className="btn primary" onClick={() => setBuyFor(waiting.map((p) => p.user))}>
              Get new numbers
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                onDone();
                navigate(NUMBERS_PATH);
              }}
            >
              Go to Numbers
            </button>
          </div>
        </div>
      ) : null}

      {!isLoading && !isError && inventory.length > 0 ? (
        <ol className="mcm-assign-list">
          {people.map(({ user, index, key }) => {
            const pick = pickOf(key);
            const country = pick.country || onlyCountry;
            const taken = chosenElsewhere(key);
            const inCountry = country ? inventory.filter((row: any) => countryOf(row) === country.value) : [];
            const stateOptions: Option[] = [...new Set(inCountry.map(stateOf))]
              .sort((a, b) => a.localeCompare(b))
              .map((name) => ({ label: name, value: name }));
            const inState = pick.state ? inCountry.filter((row: any) => stateOf(row) === pick.state!.value) : [];
            const nanpa = isNanpa(country?.value);
            const areaOptions: Option[] = nanpa
              ? [...new Set(inState.map((row: any) => areaCodeOf(row?.did_number)).filter(Boolean))]
                  .sort()
                  .map((code) => ({ label: code, value: code }))
              : [];
            const numberOptions: Option[] = inState
              .filter((row: any) => !nanpa || (pick.area && areaCodeOf(row?.did_number) === pick.area.value))
              .filter((row: any) => !taken.has(row?.did_number))
              .map((row: any) => ({ label: formatDid(row?.did_number), value: row?.did_number }));
            const name = fullName(user, index);
            const included = includedNumberText(entitlements[index]?.data);
            const isDone = done.has(key);
            return (
              <li key={key} className={`mcm-assign-row${pick.number || isDone ? ' is-done' : ''}`}>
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
                    {included ? (
                      <span className="d" data-testid="included-number">
                        {included}
                      </span>
                    ) : null}
                  </span>
                </div>
                {isDone ? (
                  <p className="text-sm font-medium text-green-700">Has a number now</p>
                ) : (
                  <div className="mcm-assign-fields">
                    {!onlyCountry ? (
                      <CustomSelect
                        label={
                          <span className="mcm-assign-label">
                            <Globe className="h-3.5 w-3.5" /> Country
                          </span>
                        }
                        options={countryOptions}
                        placeholder="Select country"
                        value={pick.country}
                        handleChange={(value: Option | null) =>
                          setPick(key, { country: value, state: null, area: null, number: null })
                        }
                      />
                    ) : null}
                    <CustomSelect
                      label={
                        <span className="mcm-assign-label">
                          <MapPin className="h-3.5 w-3.5" /> State
                        </span>
                      }
                      options={stateOptions}
                      placeholder={country ? 'Select state' : 'Pick a country first'}
                      isDisabled={!country}
                      value={pick.state}
                      handleChange={(value: Option | null) =>
                        setPick(key, { country, state: value, area: null, number: null })
                      }
                    />
                    {nanpa ? (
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
                    ) : null}
                    <CustomSelect
                      label={
                        <span className="mcm-assign-label">
                          <Phone className="h-3.5 w-3.5" /> Number
                        </span>
                      }
                      options={numberOptions}
                      placeholder={
                        nanpa && !pick.area
                          ? 'Pick an area code first'
                          : !pick.state
                            ? 'Pick a state first'
                            : numberOptions.length
                              ? 'Select number'
                              : 'None left here'
                      }
                      isDisabled={(nanpa ? !pick.area : !pick.state) || !numberOptions.length}
                      value={pick.number}
                      handleChange={(value: Option | null) => setPick(key, { number: value })}
                    />
                    {/* A new number is ordered against the seat's included
                        number. A seat known to have none left is not offered
                        one: it is told where a number is bought. */}
                    {includedNumberOf(user) === 'none' || (entitlements[index]?.data && entitlements[index].data!.remaining <= 0) ? (
                      <button
                        type="button"
                        className="btn ghost self-start text-sm"
                        data-testid="buy-in-numbers"
                        onClick={() => {
                          onDone();
                          navigate(NUMBERS_PATH);
                        }}
                      >
                        No included number left: buy one in Numbers
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn ghost self-start text-sm"
                        onClick={() => setBuyFor([user])}
                      >
                        Get a new number instead
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      ) : null}

      {failed.length ? (
        <p className="mcm-note is-warn is-block" role="alert">
          Not given a number: {failed.join('; ')}. Anybody not named here has theirs. Try again, or do
          it later from People.
        </p>
      ) : null}
      {noAnswer.length ? (
        <p className="mcm-note is-warn is-block" role="alert" data-testid="own-number-no-answer">
          No answer from the server for {noAnswer.join(', ')}: the number may or may not have been
          given. Check People before trying again.
        </p>
      ) : null}

      <div className="mcm-invite-foot">
        <p className="mcm-invite-foot-summary">
          <strong>
            {picked.length + done.size} of {people.length}
          </strong>
          <span>{people.length === 1 ? 'person has' : 'people have'} a number picked</span>
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn ghost" onClick={onDone}>
            Do it later
          </button>
          {unpicked.length && !notEnough ? (
            <button type="button" className="btn ghost" onClick={() => setBuyFor(unpicked)}>
              Get new numbers
            </button>
          ) : null}
          {inventory.length > 0 ? (
            <button
              type="button"
              className="btn primary"
              disabled={!picked.length || saving || isLoading}
              title={!picked.length ? 'Pick a number for somebody first' : undefined}
              onClick={assignPicked}
            >
              {saving ? (
                <Loader variant="white" />
              ) : picked.length <= 1 ? (
                'Assign number'
              ) : (
                `Assign ${picked.length} numbers`
              )}
            </button>
          ) : null}
        </div>
      </div>

      {buyFor ? (
        <Dialog open={Boolean(buyFor)} onOpenChange={(open) => !open && setBuyFor(null)}>
          <DialogContent
            className="w-full md:w-3/6 max-w-[calc(100%-1rem)] p-0 gap-0 overflow-hidden"
            showCloseButton={false}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onPointerDownOutside={(e) => e.preventDefault()}
          >
            <MultipleAssignNumber
              users={buyFor}
              handleClose={() => setBuyFor(null)}
              onAssigned={(uuids: string[]) => {
                const nowDone = new Set(done);
                people.forEach((p) => {
                  if (uuids.includes(String(p.user?.uuid))) nowDone.add(p.key);
                });
                setDone(nowDone);
                finishIfAllDone(nowDone);
              }}
            />
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
};

export default AssignOwnNumbers;
