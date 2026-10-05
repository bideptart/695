import { didGroupTypes, reserveDid } from '@/services/api';
import { apiClient } from '@/services/api/axios';
import { routes } from '@/services/api/routes';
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
import { useMemo, useState } from 'react';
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

type Outcome = { uuid: string; name: string; ok: boolean; message?: string; heldUntil?: string | null };

const nameOf = (user: any) => `${user?.first_name || ''} ${user?.last_name || ''}`.trim();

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

  const entitlements = useQueries({
    queries: (users || []).map((person: any) => ({
      queryKey: ['numberEntitlement', person?.uuid],
      queryFn: () => fetchEntitlement(person?.uuid),
      enabled: Boolean(person?.uuid),
      staleTime: 30 * 1000,
    })),
  });

  const formInstance = useForm({
    defaultValues: {
      users: users || [],
    },
    resolver: yupResolver(assignNumberSchemaValidation) as any,
  });

  const { handleSubmit, control } = formInstance;

  const { fields }: any = useFieldArray({
    control,
    name: 'users',
  });

  /* Who has a number from this window, and what went wrong for the others. */
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [isWorking, setIsWorking] = useState(false);

  const people = fields?.length || 0;
  const title =
    people === 1 && nameOf(fields?.[0])
      ? `Assign a number to ${nameOf(fields?.[0])}`
      : `Assign numbers to ${people} ${people === 1 ? 'person' : 'people'}`;

  const onSubmit = async (data: any) => {
    setIsWorking(true);
    const next: Record<string, Outcome> = { ...outcomes };
    const rows = (data?.users || []) as any[];
    /* One person at a time, so a failure can be named. The server's own
       partial-success answer only counts them. */
    for (const row of rows) {
      const uuid = String(row?.uuid || '');
      if (next[uuid]?.ok) continue;
      const name = nameOf(row) || 'This person';
      const didId = String(row?.did_number?.value || '');
      const countryIso = row?.country?.value;
      let heldUntil: string | null = null;
      try {
        const reserved: any = await reserveDid(
          { available_did_id: [didId], country_iso: countryIso },
          { hideToastOnError: true },
        );
        heldUntil = reserved?.data?.data?.result?.rows?.[0]?.expire_at || null;
      } catch (error: any) {
        next[uuid] = {
          uuid,
          name,
          ok: false,
          message: error?.response?.data?.message || 'The number could not be held. Pick another one.',
        };
        continue;
      }
      try {
        /* Errors stay in this window rather than a toast over its close button. */
        await apiClient({
          method: routes.ASSIGN_NUMBER.METHOD,
          url: routes.ASSIGN_NUMBER.URL,
          hideToastOnError: true,
          data: {
          users: [
            {
              id: didId,
              name,
              country: row?.country?.label || '',
              state: row?.state?.value || '',
              /* add-member's assign validator needs a city: the area code in
                 North America, the number group's area elsewhere. */
              city: row?.city?.value || row?.groupId?.area || row?.groupId?.name || row?.state?.label || '',
              extension: row?.extension,
              user_uuid: uuid,
            },
          ],
          },
        } as any);
        next[uuid] = { uuid, name, ok: true };
      } catch (error: any) {
        next[uuid] = {
          uuid,
          name,
          ok: false,
          message: error?.response?.data?.message || 'The number could not be assigned.',
          heldUntil,
        };
      }
    }
    setOutcomes(next);
    setIsWorking(false);
    queryClient.invalidateQueries({ queryKey: ['fetchUsersList'], exact: false, type: 'all' });
    queryClient.invalidateQueries({ queryKey: ['directoryPeople'] });
    queryClient.invalidateQueries({ queryKey: ['numberEntitlement'] });

    const okUuids = Object.values(next)
      .filter((o) => o.ok)
      .map((o) => o.uuid);
    const failedNow = Object.values(next).filter((o) => !o.ok);
    if (okUuids.length) onAssigned?.(okUuids);
    if (!failedNow.length) {
      notify(okUuids.length === 1 ? 'Number assigned.' : `${okUuids.length} numbers assigned.`);
      handleClose();
    }
  };

  const failures = Object.values(outcomes).filter((o) => !o.ok);
  const successes = Object.values(outcomes).filter((o) => o.ok);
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
          onClick={() => handleClose(false)}
          className="cursor-pointer text-gray-500 opacity-70 transition-opacity hover:opacity-100"
        >
          <CloseIcon className="w-3 h-3" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pb-3">
        {failures.length ? (
          <div role="alert" className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            {successes.length ? (
              <p>Assigned: {successes.map((o) => o.name).join(', ')}.</p>
            ) : null}
            {failures.map((o) => (
              <p key={o.uuid}>
                Not assigned: {o.name} — {o.message}
                {heldTime(o.heldUntil) ? ` The number stays held for you until ${heldTime(o.heldUntil)}.` : ''}
              </p>
            ))}
          </div>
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
              entitlement: entitlements[index]?.data as Entitlement | null | undefined,
              assigned: Boolean(outcomes[String(field?.uuid || '')]?.ok),
            }}
          />
        ))}
      </div>

      <div className="flex shrink-0 justify-end gap-2 border-t border-gray-200 px-4 py-3">
        <Button type="button" variant={'transparent'} onClick={() => handleClose()}>
          {successes.length ? 'Close' : 'Cancel'}
        </Button>
        <Button className="min-w-[138px]" variant={'primary'} type="submit" disabled={isWorking}>
          {isWorking ? <Loader variant="blue" /> : people === 1 ? 'Assign number' : `Assign ${people} numbers`}
        </Button>
      </div>
    </form>
  );
};

export default MultipleAssignNumber;
