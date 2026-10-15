import { didGroupTypes, assignNumberQuiet, reserveDid } from '@/services/api';
import { yupResolver } from '@hookform/resolvers/yup';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFieldArray, useForm } from 'react-hook-form';
import * as yup from 'yup';
import AssignItem from './assign-item';
import { Button } from '@/components/ui/button';
import Loader from '@/components/custom/loader';
import { CloseIcon } from '@/assets/icons';
import { requiredString } from '@/schema/common';
import { useUser } from '@/hooks/use-user';
import { normalizeDidCountries } from '@/lib/did-countries';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import {
  NUMBERS_PATH,
  assignAnswerOf,
  assignReport,
  includedNumberOf,
  keepsAsking,
  personName,
  type AssignAnswer,
  type AssignOutcome,
} from '@/lib/included-number';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchEntitlement, isNanpa, notify, type Entitlement } from './number-helpers';

const assignNumberSchemaValidation = yup.object().shape({
  users: yup
    .array()
    .of(
      yup.object().shape({
        country: yup.object({ value: requiredString('Country') }),
        state: yup.object({ value: requiredString('State') }),
        /* The carrier's area-code list covers North America only; elsewhere
           the number group is chosen straight from the state. */
        city: yup
          .object({ value: yup.string().nullable() })
          .test('area-code', 'Area Code is required', function (city: any) {
            const iso = (this.parent as any)?.country?.value;
            return !isNanpa(iso) || Boolean(city?.value);
          }),
        groupId: yup.object({ value: yup.string().required(` DID Prefix is required`) }),
        did_number: yup.object({
          value: yup.string().required('DID Number is required').typeError('DID Number is required'),
        }),
      }),
    )
    .min(1, 'At least one assign number is required'),
});

/* One person's answer in this window: the server's (lib/included-number.ts),
   or the hold on the number refused before anything was ordered. */
type Outcome = AssignOutcome & { heldUntil?: string | null };

const nameOf = (user: any) => personName(user, '');

/* A seat known to have no included number left: from the counts on the row
   (the answer to adding a person carries them) or from the seat's own
   entitlement once it has been read. Not known is not "none". */
const seatHasNone = (row: any, entitlement: Entitlement | null | undefined) =>
  includedNumberOf(row) === 'none' || (entitlement ? entitlement.remaining <= 0 : false);

/* Give each of these people a new number.
 *
 * The number is ordered at the carrier with no payment, which the server
 * allows only for the number a seat includes (lib/included-number.ts). So:
 *
 *   - a person whose seat is known to have none left is not offered the step:
 *     they are named, with where a number is bought for them;
 *   - each person is asked for in a request of their own, so each answer is
 *     that person's, and a 200 that carries a refusal for them is a refusal;
 *   - a refusal is shown beside the person it is about, in the server's words,
 *     and nobody refused is said to have been given a number;
 *   - when nobody answers (a dropped connection, a gateway that gave up) that
 *     is what is said, the asking stops there, and that person is not offered
 *     the same press again - it could order a second number.
 *
 * The people themselves are untouched either way.
 */
const MultipleAssignNumber = ({
  users,
  handleClose,
  onAssigned,
}: {
  users: any;
  handleClose: any;
  /** Called with the uuids of the people who got a number. */
  onAssigned?: (uuids: string[]) => void;
}) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { user } = useUser();
  const countryOptions = useMemo(() => {
    return normalizeDidCountries(user?.company_info?.allow_country)
      .sort((a, b) => a.country_name.localeCompare(b.country_name))
      .map((country) => ({
        label: country.country_name,
        value: country.country_code_iso2,
      }));
  }, [user?.company_info?.allow_country]);

  /* The carrier's number types (Local, Mobile, Toll-free ...) by id. "Mobile"
     used to be sent by name, which the carrier does not filter by. */
  const { data: groupTypes = [] } = useQuery({
    queryKey: ['didGroupTypes'],
    queryFn: () => didGroupTypes(undefined, { hideToastOnError: true }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as Array<{ id: string; name: string }>,
    staleTime: 60 * 60 * 1000,
  });

  const everybody: any[] = useMemo(() => (Array.isArray(users) ? users : []), [users]);
  const entitlements = useQueries({
    queries: everybody.map((person: any) => ({
      queryKey: ['numberEntitlement', person?.uuid],
      queryFn: () => fetchEntitlement(person?.uuid),
      enabled: Boolean(person?.uuid),
      staleTime: 30 * 1000,
    })),
  });
  const entitlementOf = (uuid: unknown): Entitlement | null | undefined => {
    const index = everybody.findIndex((person) => String(person?.uuid || '') === String(uuid || ''));
    return index >= 0 ? (entitlements[index]?.data as Entitlement | null | undefined) : undefined;
  };

  /* Decided from the rows this window was opened with, and again as each
     seat's own count arrives: a seat with none left leaves the form. */
  const [notOffered, setNotOffered] = useState<any[]>(() =>
    everybody.filter((person) => includedNumberOf(person) === 'none'),
  );

  const formInstance = useForm({
    defaultValues: {
      users: everybody.filter((person) => includedNumberOf(person) !== 'none'),
    },
    resolver: yupResolver(assignNumberSchemaValidation) as any,
  });

  const { handleSubmit, control } = formInstance;

  const { fields, remove }: any = useFieldArray({
    control,
    name: 'users',
  });

  /* Who has a number from this window, and what was said for the others. */
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [notAsked, setNotAsked] = useState<{ uuid: string; name: string }[]>([]);
  const [isWorking, setIsWorking] = useState(false);
  /* Set when this window is taken off the page. The asking stops there. */
  const closedRef = useRef(false);
  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
    };
  }, []);

  const entitlementKey = entitlements
    .map((query) => String((query.data as Entitlement | null | undefined)?.remaining ?? ''))
    .join(',');
  useEffect(() => {
    if (isWorking) return;
    const leaving: number[] = [];
    const named: any[] = [];
    (fields || []).forEach((field: any, index: number) => {
      const uuid = String(field?.uuid || '');
      if (outcomes[uuid]) return;
      if (seatHasNone(field, entitlementOf(uuid))) {
        leaving.push(index);
        named.push(field);
      }
    });
    if (!leaving.length) return;
    remove(leaving);
    setNotOffered((current) => [
      ...current,
      ...named.filter((person) => !current.some((other) => String(other?.uuid) === String(person?.uuid))),
    ]);
  }, [entitlementKey, fields?.length, isWorking]);

  /* A person is not asked for again from here once they were given a number
     (that would order a second), refused for having no included number (the
     same answer again), or nobody answered (the order may have gone through). */
  const settled = (uuid: string) => {
    const outcome = outcomes[uuid];
    return Boolean(outcome && (outcome.assigned || outcome.noIncludedNumber || outcome.unknown));
  };
  const askable = (fields || []).filter((field: any) => !settled(String(field?.uuid || ''))).length;

  const people = everybody.length;
  const title =
    people === 1 && nameOf(everybody[0])
      ? `Assign a number to ${nameOf(everybody[0])}`
      : `Assign numbers to ${people} ${people === 1 ? 'person' : 'people'}`;

  const onSubmit = async (data: any) => {
    if (isWorking) return;
    setIsWorking(true);
    const next: Record<string, Outcome> = { ...outcomes };
    const rows = (data?.users || []) as any[];
    const skipped: { uuid: string; name: string }[] = [];
    let stopped = false;
    /* One person, one request, one answer - in the order they are listed.

       The asking STOPS when nobody answers: what the server did with that
       request is not known, and each further one is another number that may
       be ordered unseen. It also stops if this window is closed part way. */
    for (const row of rows) {
      const uuid = String(row?.uuid || '');
      if (settled(uuid)) continue;
      const name = nameOf(row) || 'This person';
      if (stopped || closedRef.current) {
        skipped.push({ uuid, name });
        continue;
      }
      const didId = String(row?.did_number?.value || '');
      const number = String(row?.did_number?.label || '');
      const countryIso = row?.country?.value;
      let heldUntil: string | null = null;
      try {
        const reserved: any = await reserveDid(
          { available_did_id: [didId], country_iso: countryIso },
          { hideToastOnError: true },
        );
        heldUntil = reserved?.data?.data?.result?.rows?.[0]?.expire_at || null;
      } catch (error: any) {
        /* Nothing was ordered: the number could not be held. */
        const said = error?.response?.data?.message;
        next[uuid] = {
          uuid,
          name,
          number,
          assigned: false,
          noIncludedNumber: false,
          message: typeof said === 'string' && said.trim() ? said : 'The number could not be held. Pick another one.',
        };
        continue;
      }
      let answer: AssignAnswer;
      try {
        const response = await assignNumberQuiet({
          users: [
            {
              id: didId,
              name,
              country: row?.country?.label || '',
              state: row?.state?.value || '',
              /* add-member's assign validator needs a city: the area code in
                 North America, the number group's area elsewhere. */
              city: row?.city?.value || row?.groupId?.area || row?.groupId?.name || row?.state?.label || '',
              extension: row?.extension ?? null,
              user_uuid: uuid,
            },
          ],
        });
        answer = assignAnswerOf({ ok: true, response });
      } catch (error) {
        answer = assignAnswerOf({ ok: false, error });
      }
      next[uuid] = { uuid, name, number, ...answer, heldUntil: answer.assigned ? null : heldUntil };
      if (!keepsAsking(answer)) stopped = true;
    }

    queryClient.invalidateQueries({ queryKey: ['fetchUsersList'], exact: false, type: 'all' });
    queryClient.invalidateQueries({ queryKey: ['directoryPeople'] });
    queryClient.invalidateQueries({ queryKey: ['numberEntitlement'] });
    invalidateNumberLists(queryClient);

    const okUuids = Object.values(next)
      .filter((o) => o.assigned)
      .map((o) => o.uuid);
    if (okUuids.length) onAssigned?.(okUuids);
    const pressReport = assignReport(Object.values(next), skipped);

    if (closedRef.current) {
      /* The window is gone, so its report has nowhere to be shown. What was
         sent is said where it can be, and to look before trying again. */
      notify(`${pressReport.headline} Check People before assigning again.`, pressReport.allAssigned ? 'success' : 'error');
      return;
    }
    setOutcomes(next);
    setNotAsked(skipped);
    setIsWorking(false);
    if (pressReport.allAssigned && !notOffered.length) {
      notify(pressReport.headline);
      handleClose();
    }
  };

  const report =
    Object.keys(outcomes).length || notAsked.length ? assignReport(Object.values(outcomes), notAsked) : null;
  const offerBuy = Boolean(report?.offerBuy) || notOffered.length > 0;
  const heldTime = (iso?: string | null) => {
    if (!iso) return '';
    const when = new Date(iso);
    return Number.isNaN(when.getTime())
      ? ''
      : when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  /* One scrolling body between a fixed title and a fixed footer, so the
     buttons stay on screen however many people there are. */
  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="flex max-h-[calc(100dvh-3rem)] min-h-0 w-full flex-col overflow-hidden"
      data-testid="assign-numbers-dialog"
    >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-200 px-4 py-3">
        <h2 className="truncate text-md font-semibold text-gray-900">{title}</h2>
        <button
          type="button"
          aria-label="Close"
          /* Not while requests are going out: see Cancel below. */
          disabled={isWorking}
          onClick={() => {
            if (!isWorking) handleClose(false);
          }}
          className="cursor-pointer text-gray-500 opacity-70 transition-opacity hover:opacity-100 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <CloseIcon className="w-3 h-3" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-3">
        {report && !report.allAssigned ? (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
            data-testid="assign-number-report"
          >
            <p className="font-semibold">{report.headline}</p>
            <ul className="flex flex-col gap-1">
              {report.lines.map((line) => {
                const held = heldTime(outcomes[line.uuid]?.heldUntil);
                return (
                  <li
                    key={line.uuid || line.text}
                    data-testid="assign-number-outcome"
                    data-ok={line.ok ? 'yes' : 'no'}
                    data-state={line.state}
                    className={
                      line.state === 'given' ? 'text-green-800' : line.state === 'unknown' ? 'text-amber-800' : 'text-red-700'
                    }
                  >
                    {line.text}
                    {line.state === 'refused' && held ? ` The number stays held for you until ${held}.` : ''}
                  </li>
                );
              })}
              {notAsked.map((person) => (
                <li key={`not-asked-${person.uuid}`} data-testid="assign-number-outcome" data-ok="no" data-state="not-asked">
                  {person.name}: not asked for.
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {notOffered.length ? (
          <p className="mt-3 text-sm text-gray-700" data-testid="assign-number-not-offered">
            Not offered here: {notOffered.map((person: any) => personName(person)).join(', ')}.{' '}
            {notOffered.length === 1 ? 'This seat has' : 'These seats have'} no included number left.
          </p>
        ) : null}

        {offerBuy ? (
          <p className="mt-2 text-sm text-gray-700" data-testid="assign-number-buy">
            A new number can only be given here when the seat still has its included number. The people
            themselves are unchanged. To give them a number, buy one in Numbers, or assign one the company
            already owns.
          </p>
        ) : null}

        {fields?.map((field: any, index: number) => (
          <AssignItem
            key={field?.id || field?.uuid || index}
            {...{
              field,
              index,
              countryOptions,
              formInstance,
              groupTypes,
              entitlement: entitlementOf(field?.uuid),
              assigned: Boolean(outcomes[String(field?.uuid || '')]?.assigned),
            }}
          />
        ))}
      </div>

      <div className="flex shrink-0 justify-end gap-2 border-t border-gray-200 px-4 py-3">
        {/* Not while requests are going out. Closing would not stop the one in
            flight, and its answer - the only word on whether a number was
            ordered - would have nowhere to be shown. */}
        <Button type="button" variant={'transparent'} onClick={() => handleClose()} disabled={isWorking}>
          {report || !askable ? 'Close' : 'Cancel'}
        </Button>
        {offerBuy ? (
          <Button
            type="button"
            variant={askable ? 'outline' : 'primary'}
            disabled={isWorking}
            onClick={() => {
              handleClose();
              navigate(NUMBERS_PATH);
            }}
          >
            Go to Numbers
          </Button>
        ) : null}
        {askable ? (
          <Button className="min-w-[138px]" variant={'primary'} type="submit" disabled={isWorking}>
            {isWorking ? <Loader variant="blue" /> : askable === 1 ? 'Assign number' : `Assign ${askable} numbers`}
          </Button>
        ) : null}
      </div>
    </form>
  );
};

export default MultipleAssignNumber;
