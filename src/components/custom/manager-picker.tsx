/* The Manager field on a person.
 *
 * The list is the server's and only the server's: /api/c12/people/search has
 * already dropped this person, the other companies, the suspended and anybody
 * who would close a loop, so every name offered is one the save will take. The
 * picker filters nothing of its own - two filters is two places to disagree.
 * A refusal is shown beside the field, in the server's own words.
 */
import { FC, useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import CustomSelect from '@/components/custom/custom-select';
import useDebounce from '@/hooks/use-debounce';
import { handleAlert } from '@/lib/utils';
import { describeC12Error, searchManagers, writePersonManager } from '@/lib/c12-api';

/** The explicit "nobody" option. It sends manager_uuid: null. */
export const NO_MANAGER_VALUE = '__no_manager__';

/** Shown for a name the form already had before the server answered. */
const NAME_ONLY_VALUE = '__current_manager__';

interface ManagerOptionValue {
  label: string;
  value: string;
  email?: string | null;
}

interface ManagerPickerProps {
  personUuid: string;
  /** The manager's name as the form has it, shown until the server answers. */
  currentManagerName?: string;
  /** The id of the <Label> beside the field. */
  labelledBy?: string;
  /** The id of the note under the field. */
  describedBy?: string;
  onSaved?: (managerName: string) => void;
}

const ManagerOptionRow = ({ option, context }: any) => (
  <div className="flex w-full min-w-0 flex-col">
    <span className="truncate">{option?.label}</span>
    {context === 'menu' && option?.email ? (
      <span className="truncate text-[11px] text-gray-500">{option.email}</span>
    ) : null}
  </div>
);

const ManagerPicker: FC<ManagerPickerProps> = ({
  personUuid,
  currentManagerName = '',
  labelledBy,
  describedBy,
  onSaved,
}) => {
  const queryClient: any = useQueryClient();
  const [term, setTerm] = useState('');
  const debouncedTerm = useDebounce(term, 300);
  const [selected, setSelected] = useState<ManagerOptionValue | null>(
    currentManagerName ? { label: currentManagerName, value: NAME_ONLY_VALUE } : null,
  );
  const [refusal, setRefusal] = useState('');

  const search = useQuery({
    queryKey: ['c12ManagerCandidates', personUuid, debouncedTerm],
    queryFn: () => searchManagers(personUuid, debouncedTerm),
    enabled: Boolean(personUuid),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });

  const candidates = useMemo(
    () =>
      (search.data?.candidates || []).filter((candidate) => {
        if (candidate.uuid !== personUuid) return true;
        // The server drops the person themselves; one arriving here is a server bug.
        console.error('[c12 manager] the search offered this person as their own manager');
        return false;
      }),
    [search.data, personUuid],
  );

  /* The server marks the manager in force and sorts it first. That is the one
     reliable source for what the field should show. */
  useEffect(() => {
    const current = candidates.find((candidate) => candidate.is_current);
    if (current) setSelected({ label: current.name, value: current.uuid, email: current.email });
  }, [candidates]);

  const options = useMemo(
    () => [
      { label: 'No manager', value: NO_MANAGER_VALUE },
      ...candidates.map((candidate) => ({
        label: candidate.name,
        value: candidate.uuid,
        email: candidate.email,
      })),
    ],
    [candidates],
  );

  const { mutate: save, isPending } = useMutation<unknown, any, ManagerOptionValue>({
    mutationFn: (option) =>
      writePersonManager(personUuid, option.value === NO_MANAGER_VALUE ? null : option.value),
    onSuccess: (_result, option) => {
      const cleared = option.value === NO_MANAGER_VALUE;
      setSelected(cleared ? null : option);
      setRefusal('');
      /* Every cached search still carries the old is_current, and one of them
         would put the old manager back in the field. */
      queryClient.invalidateQueries({ queryKey: ['c12ManagerCandidates', personUuid] });
      queryClient.invalidateQueries({ queryKey: ['c12PeopleByManager'] });
      handleAlert({
        type: 'success',
        text: cleared ? 'Manager cleared.' : `Manager set to ${option.label}.`,
      });
      onSaved?.(cleared ? '' : option.label);
    },
    onError: (error) => {
      setRefusal(describeC12Error(error, 'The manager could not be saved. Nothing was changed.'));
    },
  });

  const searching = search.isLoading || search.isFetching;
  const nobodyOffered = !searching && !search.isError && candidates.length === 0;

  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      aria-busy={isPending || undefined}
      className="flex w-full min-w-0 flex-col gap-1.5"
    >
      <CustomSelect
        options={options}
        value={selected}
        handleChange={(option: ManagerOptionValue | null) => {
          if (!option) return;
          setRefusal('');
          save(option);
        }}
        FormatOptionLabel={ManagerOptionRow}
        isLoading={searching || isPending}
        isDisabled={isPending}
        onInputChange={setTerm}
        placeholder={isPending ? 'Saving…' : 'Search by name or e-mail'}
      />

      {refusal ? (
        <div
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          role="alert"
        >
          {refusal}
        </div>
      ) : null}

      {search.isError ? (
        <div
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          role="alert"
        >
          {describeC12Error(search.error, 'The list of people could not be loaded.')}{' '}
          <button type="button" className="underline" onClick={() => search.refetch()}>
            Try again
          </button>
        </div>
      ) : null}

      {nobodyOffered ? (
        <span className="mcm-field-note">
          {debouncedTerm.trim()
            ? 'Nobody matches that search.'
            : "Nobody here can be this person's manager."}
        </span>
      ) : null}

      {search.data?.truncated ? (
        <span className="mcm-field-note">
          Showing the first {candidates.length} of {search.data.total}. Type to narrow the list.
        </span>
      ) : null}
    </div>
  );
};

export default ManagerPicker;
