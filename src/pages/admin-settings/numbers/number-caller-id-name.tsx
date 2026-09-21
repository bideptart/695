import { FC, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import {
  CALLER_ID_DISPLAY_CAVEAT,
  CALLER_ID_NAME_PRECEDENCE,
  CALLER_ID_NAME_MAX,
  callerIdNameOrigin,
  checkCallerIdName,
  normaliseCallerIdName,
  resolveCallerIdName,
} from '@/lib/caller-id-name';
import {
  C12_AVAILABILITY_QUERY_KEY,
  NOT_YET_LABEL,
  describeC12Error,
  probeC12,
  readCompanyCallerIdName,
  writeNumberCallerIdName,
} from '@/lib/c12-api';

/**
 * The name calls from ONE number carry: this number's own name, else the
 * company default, else today's behaviour, which is to send no name at all.
 *
 * `did_numbers` has no such column on a server without the C12 service half,
 * and this app meets both kinds, so it asks once. Present: the name saves
 * against the number. Absent: the field is read-only and says so.
 *
 * The switch half has never been installed anywhere, so even where the name
 * saves no call carries it yet, and the amber note says exactly that.
 *
 * The grey caveat never comes off: whether the person called SEES the name is
 * their carrier's decision, and in the US and Canada it does not travel at all.
 */

const NOT_LIVE_NO_API =
  'Shown here, and not saved anywhere yet. The part of the system that keeps a '
  + 'name against one number has been written and has not been installed, so this '
  + 'field can only be read. Calls from this number go out exactly as they do today.';

const NOT_LIVE_NO_SWITCH =
  'Saved where a call would read it, and not on calls yet. The last piece - the '
  + 'part of the phone system that puts the name on an outbound call - has been '
  + 'written and has not been installed. Calls from this number go out exactly as '
  + 'they do today.';

interface NumberCallerIdNameProps {
  did: any;
}

const NumberCallerIdName: FC<NumberCallerIdNameProps> = ({ did }) => {
  const queryClient = useQueryClient();
  const uuid = String(did?.uuid || '');

  const availability = useQuery({
    queryKey: C12_AVAILABILITY_QUERY_KEY,
    queryFn: probeC12,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const hasApi = availability.data?.present === true;

  /* The company default, so an empty field is not read as "no name sent". */
  const company = useQuery({
    queryKey: ['c12CompanyCallerIdName'],
    queryFn: readCompanyCallerIdName,
    enabled: hasApi,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const [saved, setSaved] = useState<string>(() => normaliseCallerIdName(did?.caller_id_name));
  const [value, setValue] = useState<string>(() => normaliseCallerIdName(did?.caller_id_name));
  const [failure, setFailure] = useState('');

  const verdict = checkCallerIdName(value);
  const trimmed = normaliseCallerIdName(value);
  const unchanged = trimmed === saved;

  /* From the SAVED name: this sentence describes what a call would carry now. */
  const resolution = resolveCallerIdName({
    number_name: saved,
    company_name: company.data?.name || '',
  });

  const { mutate, isPending } = useMutation({
    mutationFn: () => writeNumberCallerIdName(uuid, trimmed),
    onSuccess: () => {
      setFailure('');
      setSaved(trimmed);
      invalidateNumberLists(queryClient);
    },
    /* The server refuses in this field's own words, so its sentence goes beside it. */
    onError: (error: any) =>
      setFailure(describeC12Error(error, 'The name could not be saved. Nothing was changed.')),
  });

  return (
    <div className="mt-4 flex flex-col gap-2 border-t border-gray-200 pt-4">
      <Input
        id="number-caller-id-name"
        label="Name to show on calls from this number"
        placeholder="Acme Ltd"
        value={value}
        /* Read-only, not disabled: a disabled field cannot be focused or read out. */
        readOnly={!hasApi}
        aria-readonly={!hasApi || undefined}
        disabled={isPending}
        maxLength={CALLER_ID_NAME_MAX + 5}
        aria-describedby="number-caller-id-name-state number-caller-id-name-caveat"
        error={verdict.ok ? undefined : verdict.message}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setValue(e.target.value)}
      />
      <div className="flex items-center justify-between text-xs text-gray-500">
        <span>Leave it empty to use the company default.</span>
        <span>
          {trimmed.length}/{CALLER_ID_NAME_MAX}
        </span>
      </div>

      <p id="number-caller-id-name-state" className="text-xs text-gray-700">
        {callerIdNameOrigin(resolution)}
        {resolution.name ? ` Calls would carry the name ${resolution.name}.` : ''}
      </p>

      {failure ? (
        <p
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          role="alert"
        >
          {failure}
        </p>
      ) : null}

      <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-2.5">
        <p className="text-xs text-amber-900">
          <strong>{hasApi ? NOT_LIVE_NO_SWITCH : NOT_LIVE_NO_API}</strong>
        </p>
        {!hasApi ? <p className="mt-1 text-[11px] text-amber-800">{NOT_YET_LABEL}</p> : null}
      </div>

      <div
        id="number-caller-id-name-caveat"
        className="mt-2 rounded-md border border-gray-200 bg-gray-50 p-2.5"
      >
        <p className="text-xs text-gray-700">{CALLER_ID_DISPLAY_CAVEAT}</p>
          <p className="text-xs text-gray-700">{CALLER_ID_NAME_PRECEDENCE}</p>
      </div>

      {hasApi ? (
        <div className="mt-2 flex justify-end">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            disabled={!uuid || !verdict.ok || unchanged || isPending}
            onClick={() => mutate()}
          >
            {isPending ? 'Saving...' : 'Save name'}
          </Button>
        </div>
      ) : null}
    </div>
  );
};

export default NumberCallerIdName;
