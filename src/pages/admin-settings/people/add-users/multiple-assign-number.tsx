import { capitalizeFirstLetter, handleAlert } from '@/lib/utils';
import { assignNumberQuiet, reserveDid } from '@/services/api';
import { yupResolver } from '@hookform/resolvers/yup';
import { useMutation, useQueryClient } from '@tanstack/react-query';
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
  keepsAsking,
  personName,
  splitByIncludedNumber,
  type AssignAnswer,
  type AssignOutcome,
  type AssignReport,
} from '@/lib/included-number';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { RequiredFieldsProvider } from '@/components/ui/required-fields';

const assignNumberSchemaValidation = yup.object().shape({
  users: yup
    .array()
    .of(
      yup.object().shape({
        country: yup.object({ value: requiredString('Country') }),
        state: yup.object({ value: requiredString('State') }),
        city: yup.object({ value: requiredString('Area Code') }),
        groupId: yup.object({ value: yup.string().required(` DID Prefix is required`) }),
        did_number: yup.object({
          value: yup
            .number()
            .required(`DID Number is required`)
            .typeError('DID Number is required'),
        }),
      }),
    )
    .min(1, 'At least one assign number is required'),
});

/* Give each of these people a new number.
 *
 * The number is ordered at the carrier with no payment, which the server
 * allows only for the number a seat includes (lib/included-number.ts). So:
 *
 *   - a person whose seat is already known to have none left is not offered
 *     the step: they are named, with where a number is bought for them;
 *   - each person is asked for in a request of their own, so each answer is
 *     that person's. The route takes several people at once but answers with
 *     counts and a list of sentences, and "Partial success" told nobody who;
 *   - a refusal is shown beside the person it is about, in the server's words,
 *     and nobody refused is said to have been given a number. The people
 *     themselves are untouched either way.
 */
const MultipleAssignNumber = ({ users, handleClose }: { users: any; handleClose: any }) => {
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

  /* Decided once, from the rows this dialog was opened with. */
  const [{ offer, none }] = useState(() => splitByIncludedNumber((users || []) as any[]));

  const formInstance = useForm({
    defaultValues: {
      users: offer,
    },
    resolver: yupResolver(assignNumberSchemaValidation),
  });

  const { handleSubmit, control } = formInstance;

  const { fields, remove }: any = useFieldArray({
    control,
    name: 'users',
  });

  const [saving, setSaving] = useState(false);
  const [report, setReport] = useState<AssignReport | null>(null);
  /* Set when this dialog is taken off the page. The asking stops there. */
  const closedRef = useRef(false);
  useEffect(() => {
    closedRef.current = false;
    return () => {
      closedRef.current = true;
    };
  }, []);

  const showName =
    (users?.length || 0) === 1
      ? `${capitalizeFirstLetter(users?.[0]?.first_name)} ${capitalizeFirstLetter(users?.[0]?.last_name)}`
      : null;

  const { mutateAsync: reserveNumbers, isPending: reserveLoading } = useMutation({
    mutationKey: ['reserveDid'],
    mutationFn: reserveDid,
  });

  const onSubmit = async (data: any) => {
    if (saving) return;
    const asked: any[] = data?.users || [];
    if (!asked.length) return;

    const reservationsByCountry: Map<string, string[]> = asked.reduce(
      (groups: Map<string, string[]>, item: any) => {
        const countryIso = item?.country?.value;
        const didId = item?.did_number?.value;

        if (countryIso && didId) {
          groups.set(countryIso, [...(groups.get(countryIso) || []), didId]);
        }

        return groups;
      },
      new Map<string, string[]>(),
    );

    setSaving(true);
    try {
      await Promise.all(
        Array.from(reservationsByCountry.entries()).map(([countryIso, availableDidIds]) =>
          reserveNumbers({
            available_did_id: availableDidIds,
            country_iso: countryIso,
          }),
        ),
      );
    } catch (error: any) {
      setSaving(false);
      handleAlert({
        text: error?.response?.data?.data?.message || 'Unable to reserve the selected number.',
        type: 'error',
      });
      return;
    }

    /* One person, one request, one answer - in the order they are listed.

       The asking STOPS when nobody answers (a dropped connection, a gateway
       that gave up): what the server did with that request is not known, and
       each further one is another number that may be ordered unseen. It also
       stops if this dialog is closed part way: the people not yet asked for
       are left alone, and how many were asked is said. */
    const outcomes: AssignOutcome[] = [];
    const notAsked: { uuid: string; name: string }[] = [];
    let stopped = false;
    for (const item of asked) {
      if (stopped || closedRef.current) {
        notAsked.push({ uuid: String(item?.uuid || ''), name: personName(item) });
        continue;
      }
      const payload = {
        id: String(item?.did_number?.value) || '',
        name: `${item?.first_name || ''} ${item?.last_name || ''}`,
        country: item?.country?.label || '',
        state: item?.state?.value || '',
        city: item?.city?.value || '',
        extension: item?.extension ?? null,
        user_uuid: item?.uuid || '',
      };
      const who = { uuid: String(item?.uuid || ''), name: personName(item), number: String(item?.did_number?.label || '') };
      let answer: AssignAnswer;
      try {
        const response = await assignNumberQuiet({ users: [payload] });
        answer = assignAnswerOf({ ok: true, response });
      } catch (error) {
        answer = assignAnswerOf({ ok: false, error });
      }
      outcomes.push({ ...who, ...answer });
      if (!keepsAsking(answer)) stopped = true;
    }

    queryClient.invalidateQueries({ queryKey: ['fetchUsersList'], exact: false, type: 'all' });
    invalidateNumberLists(queryClient);

    const next = assignReport(outcomes, notAsked);
    if (closedRef.current) {
      /* The dialog is gone, so its report has nowhere to be shown. What was
         sent is said where it can be: how many, and to look before retrying. */
      handleAlert({
        text: `${outcomes.length} of ${asked.length} ${asked.length === 1 ? 'request was' : 'requests were'} sent before this was closed. ${next.headline} Check People before assigning again.`,
        type: next.allAssigned ? 'success' : 'error',
      });
      return;
    }
    setSaving(false);

    if (next.allAssigned && !none.length) {
      handleAlert({ text: next.headline, type: 'success' });
      handleClose();
      return;
    }
    setReport(next);
    /* Who leaves the form: those given a number, who must not be asked for
       twice (that would order a second one); those whose seat has no included
       number, for whom asking again gets the same answer; and those nobody
       answered for - the order may have gone through, so they are not asked
       for again from here. Somebody the server refused for another reason -
       the carrier, say - stays, to be tried again, and so does anybody who
       was not asked for at all. Highest index first, so the positions do not
       shift. */
    remove(
      outcomes
        .map((outcome, index) => (outcome.assigned || outcome.noIncludedNumber || outcome.unknown ? index : -1))
        .filter((index) => index >= 0)
        .reverse(),
    );
  };

  const busy = saving || reserveLoading;
  const offerBuy = Boolean(report?.offerBuy) || none.length > 0;

  return (
    <div className="w-full overflow-x-hidden overflow-y-auto">
      <div className="flex flex-col gap-1.5  text-900/80 ">
        <div className="font-semibold truncate text-md flex items-center justify-between">
          Assign Number to {showName ? `${showName}` : ''}
          <div
            onClick={() => {
              /* Not while requests are going out: see Cancel below. */
              if (!busy) handleClose(false);
            }}
            aria-disabled={busy}
            className="cursor-pointer text-gray-500 ring-offset-background focus:ring-ring data-[state=open]:bg-accent data-[state=open]:text-muted-foreground opacity-70 transition-opacity hover:opacity-100 focus:ring-2 focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none"
          >
            <CloseIcon className="w-3 h-3" />
          </div>
        </div>
      </div>

      {report ? (
        <div className="mt-3 flex flex-col gap-2 rounded-xl border border-gray-200 p-3" data-testid="assign-number-report">
          <p className="text-sm font-semibold text-gray-900" role="status">
            {report.headline}
          </p>
          <ul className="flex flex-col gap-1">
            {report.lines.map((line) => (
              <li
                key={line.uuid || line.text}
                data-testid="assign-number-outcome"
                data-ok={line.ok ? 'yes' : 'no'}
                data-state={line.state}
                className={`text-sm ${line.state === 'given' ? 'text-green-800' : line.state === 'unknown' ? 'text-amber-800' : 'text-red-700'}`}
              >
                {line.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {none.length ? (
        <p className="mt-3 text-sm text-gray-700" data-testid="assign-number-not-offered">
          Not offered here: {none.map((person: any) => personName(person)).join(', ')}.{' '}
          {none.length === 1 ? 'This seat has' : 'These seats have'} no included number left.
        </p>
      ) : null}

      {offerBuy ? (
        <p className="mt-2 text-sm text-gray-700" data-testid="assign-number-buy">
          A new number can only be given here when the seat still has its included number. The people
          themselves are unchanged. To give them a number, buy one in Numbers, or assign one the company
          already owns.
        </p>
      ) : null}

      <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4 ">
        <RequiredFieldsProvider schema={assignNumberSchemaValidation}>
          {fields?.map((field: any, index: number) => {
            return (
              <AssignItem
                key={field?.id || field?.uuid || index}
                {...{
                  field,
                  index,
                  countryOptions,
                  formInstance,
                }}
              />
            );
          })}

          <div className="mt-3 flex justify-end gap-2">
            {/* Not while requests are going out. Closing would not stop the one
                in flight, and its answer - the only word on whether a number
                was ordered - would have nowhere to be shown. */}
            <Button type="button" variant={'transparent'} onClick={handleClose} disabled={busy}>
              {report || !fields?.length ? 'Close' : 'Cancel'}
            </Button>
            {offerBuy ? (
              <Button
                type="button"
                variant={fields?.length ? 'outline' : 'primary'}
                onClick={() => {
                  handleClose();
                  navigate(NUMBERS_PATH);
                }}
              >
                Go to Numbers
              </Button>
            ) : null}
            {fields?.length ? (
              <Button className="min-w-[138px]" variant={'primary'} type="submit" disabled={busy}>
                {busy ? <Loader variant="blue" /> : 'Assign Number'}
              </Button>
            ) : null}
          </div>
        </RequiredFieldsProvider>
      </form>
    </div>
  );
};

export default MultipleAssignNumber;
