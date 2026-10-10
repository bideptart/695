import { useMemo } from 'react';
import { isGroupCallerIdOption } from '@/hooks/use-group-caller-id-options';
import {
  isCompanyCallerIdOption,
  useCompanyCallerIdOptions,
} from '@/hooks/use-company-caller-id-options';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { useGetAssignedDIDNumbers } from './common';
import { useUser } from './use-user';
import type { CallerIdOption } from '@/components/dialpad/types';
import { updateUserDID } from '@/services/api';

type AssignedDid = {
  uuid?: string;
  did_number?: string;
  did_country?: string;
};

const toCallerIdOptions = (assignedDIDList: AssignedDid[]): CallerIdOption[] =>
  assignedDIDList
    .filter((item) => item?.did_number && item?.uuid)
    .map((item, index) => ({
      id: item.uuid as string,
      label: index === 0 ? 'Main DID' : `DID ${index + 1}`,
      country: (item.did_country || 'US').toUpperCase(),
      number: item.did_number as string,
    }));

const normalizeDidNumber = (value?: string | null) => (value || '').replace(/[^\d+]/g, '');

/**
 * Comparison key for matching a stored caller ID against an assigned number.
 *
 * Deliberately more forgiving than `normalizeDidNumber`, which keeps the '+'.
 * The same number is written both ways in different places — '+12568081010'
 * here, '12568081010' there — and an exact comparison silently failed to match,
 * dropping the caller ID to whichever number happened to be first in the
 * assigned list. The person then places calls from a number they never chose,
 * with nothing on screen explaining why.
 */
const callerIdMatchKey = (value?: string | null) => (value || '').replace(/\D/g, '');

/** True when two numbers are the same, allowing for a missing country code. */
const sameNumber = (left?: string | null, right?: string | null) => {
  const a = callerIdMatchKey(left);
  const b = callerIdMatchKey(right);
  if (!a || !b) return false;
  if (a === b) return true;
  /* '2568081010' and '12568081010' are the same number written with and
     without the country code. Require a decent overlap so short extensions
     cannot accidentally match a long DID. */
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  return shorter.length >= 7 && longer.endsWith(shorter);
};

/* `number` must be empty, not a placeholder sentence — every caller checks
   `option.number` (or `.number || fallback`) to tell "there is a real number"
   from "there is not", and a non-empty string here reads as the former. That
   silently sent the literal text "No caller id" as an outbound X-CallerId
   header on a callback with no assigned DID (index.tsx's callbackCallerId
   fallback never ran), and rendered it — whitespace stripped by
   formatPhoneNumber, since it looked like a number — as "Nocallerid" in the
   stage column's "Calling as" chip and Ready state row. `id: 'no-caller-id'`
   is the actual sentinel; every consumer already checks it (or now can) and
   none of them need `number` to be truthy. */
const EMPTY_CALLER_ID_OPTION: CallerIdOption = {
  id: 'no-caller-id',
  label: 'Caller ID',
  country: 'US',
  number: '',
};

const getCallerIdErrorMessage = (error: unknown) => {
  if (!error || typeof error !== 'object') return 'Failed to update Caller ID';
  return (
    (error as { response?: { data?: { message?: string } } }).response?.data?.message ||
    'Failed to update Caller ID'
  );
};

export const useDialpadCallerIdOptions = () => {
  const { user } = useUser();
  const queryClient = useQueryClient();
  const { data: assignedDIDList = [], isLoading } = useGetAssignedDIDNumbers();

  const { mutateAsync: mutateCallerId, isPending: isCallerIdUpdating } = useMutation({
    mutationFn: updateUserDID,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['getUsersDetails'] });
      toast.success('Caller ID updated successfully');
    },
    onError: (error) => {
      toast.error(getCallerIdErrorMessage(error));
    },
  });

  const assignedOptions = useMemo(
    () => toCallerIdOptions(assignedDIDList as AssignedDid[]),
    [assignedDIDList],
  );
  const hasAssignedNumber = assignedOptions.length > 0;
  /* A person with no number of their own gets the company's spare numbers,
     here rather than in one screen, so the dialpad, the console's "Calling
     as" chip and the header sent on the call all agree. Nothing is fetched
     while their own list is still loading, or once it is known to have one. */
  const { companyCallerIdOptions } = useCompanyCallerIdOptions(!isLoading && !hasAssignedNumber);

  const { callerIdOptions, defaultCallerIdOption, isCallerIdFallback } = useMemo(() => {
    const noCallerIdOption: CallerIdOption = {
      ...EMPTY_CALLER_ID_OPTION,
      country: user?.countryInfo?.alpha2code || 'US',
    };
    const userCallerId = user?.user_info?.caller_id;
    const matchedCallerIdOption = userCallerId
      ? assignedOptions.find((option) => sameNumber(option.number, userCallerId)) || null
      : null;

    /* Falling through to the first assigned number is a real behaviour change
       for the person making the call, so say so rather than doing it quietly.
       Both cases warn: a stored value that matches nothing, and no stored value
       at all — the second is easy to miss precisely because nothing looks wrong. */
    if (!matchedCallerIdOption && assignedOptions.length) {
      console.warn(
        userCallerId
          ? `[caller-id] stored caller_id "${userCallerId}" matches none of the assigned numbers ` +
              `(${assignedOptions.map((o) => o.number).join(', ')}); using the first instead.`
          : '[caller-id] no caller_id is set on this account; using the first assigned number. ' +
              'Pick one from the dialpad to make it stick.',
      );
    }

    if (matchedCallerIdOption) {
      return {
        callerIdOptions: assignedOptions,
        defaultCallerIdOption: matchedCallerIdOption,
        isCallerIdFallback: false,
      };
    }

    if (assignedOptions.length === 0) {
      if (companyCallerIdOptions.length > 0) {
        return {
          callerIdOptions: companyCallerIdOptions,
          defaultCallerIdOption: companyCallerIdOptions[0],
          /* Nobody chose this number for them either - flagged the same way
             as an unchosen first-in-list number. */
          isCallerIdFallback: true,
        };
      }
      return {
        callerIdOptions: [noCallerIdOption],
        defaultCallerIdOption: noCallerIdOption,
        isCallerIdFallback: false,
      };
    }

    return {
      callerIdOptions: assignedOptions,
      defaultCallerIdOption: assignedOptions[0],
      /* Nothing on this account chose this number — it is simply first in the
         list. Surfaces in the UI so a wrong outbound number is visible before
         the call rather than after it. */
      isCallerIdFallback: true,
    };
  }, [
    assignedOptions,
    companyCallerIdOptions,
    user?.countryInfo?.alpha2code,
    user?.user_info?.caller_id,
  ]);

  return {
    callerIdOptions,
    defaultCallerIdOption,
    isCallerIdFallback,
    isCallerIdLoading: isLoading,
    /* False when the list is only the 'no caller id' placeholder. The dialpad
       uses it to decide whether to go looking for a company number instead. */
    hasAssignedNumber,
    isCallerIdUpdating,
    updateCallerIdSelection: async (option: CallerIdOption) => {
      if (!option || option.id === EMPTY_CALLER_ID_OPTION.id) return;
      /* A shared group number is for one call, never someone's saved default.
         The dialer already skips this call for those, but the guard lives here
         too so a future caller cannot persist one by accident. */
      if (isGroupCallerIdOption(option) || isCompanyCallerIdOption(option)) return;
      await mutateCallerId({ caller_id: normalizeDidNumber(option.number) });
    },
  };
};
