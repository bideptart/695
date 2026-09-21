/* The save every "My Account" screen should be doing.
 *
 * Read the record again. Lay this screen's own keys onto what came back. Send
 * that, with the version it was built from. If the server says somebody beat us
 * to it, re-base on the newer record and send once more. Then say what moved.
 *
 * The decisions are in `lib/account-concurrency.ts` and `lib/account-section-isolation.ts`,
 * both pure and both tested without a browser. This file is only the I/O and the
 * two pieces of state a button needs.
 *
 * WHO ELSE SHOULD USE THIS. Profile, Preferences and Notifications call it now.
 * My Phone and Greetings have the same fault and belong to the settings-engine
 * lane, which owns those two screens; adopting this hook there is a `useMutation`
 * swapped for a `useRebasedSave` and nothing else, because `ACCOUNT_PAGES`
 * already names the column and the owned keys for both.
 */

import { useCallback, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';

import { getUserDetails } from '@/services/api';
import {
  ACCOUNT_PAGES,
  checkSectionIsolation,
  type AccountPageId,
} from '@/lib/account-section-isolation';
import {
  CHANGED_ELSEWHERE_MESSAGE,
  OVERWROTE_MESSAGE,
  conflictVersionFrom,
  decideRetry,
  planColumnSave,
  sendableRecordVersion,
} from '@/lib/account-concurrency';
import { USER_DETAILS_QUERY_KEY } from '@/hooks/use-user-details';
import { STALE_UNCHECKED_REASON } from '@/lib/account-section-isolation';
import { checkPersonScope, myUuidFrom } from '@/lib/account-person-scope';

/* `/api/user/info` answers `data.data.data.result`. Same unwrap as
   `useUserDetails`; kept beside the re-read rather than imported, because this
   one is a direct call and not a query with a `select`. */
const unwrap = (raw: any) => raw?.data?.data?.result;

export interface RebasedSaveOptions {
  /** Which account page this is. Supplies the column and the owned keys. */
  page: AccountPageId;
  /** The record the screen hydrated from, as `useUserDetails` hands it back. */
  loaded: unknown;
  /** Sends the body. One of `updateUserSettings` or `updateUserProfile`. */
  send: (body: any) => Promise<any>;
  /** Builds the body from the rebased column value and the version, if any. */
  buildBody: (value: Record<string, any>, version: string | null) => any;
  /** Called once the save went through. `changed` names what moved underneath. */
  onSaved?: (changed: string[]) => void;
  /**
   * Called when nothing was sent, or when the server refused.
   *
   * Leave it out and `save` REJECTS with the reason instead. Both shapes are
   * needed: a page-level Save button wants a toast, while the voicemail PIN
   * control shows its refusal inside its own form and is awaited by a
   * `mutateAsync`, so swallowing the failure there would leave the field
   * looking as though the PIN had been accepted.
   */
  onRefused?: (reason: string) => void;
  /** Optional: refresh the caches after a save. */
  queryClient?: QueryClient | null;
}

export interface RebasedSave {
  /** Re-read, rebase, send. `proposed` is what the screen's payload builder made. */
  save: (proposed: Record<string, any>) => Promise<void>;
  saving: boolean;
  /** What moved under the screen on the last save, for an inline note. */
  changedElsewhere: string[];
  /** Of those, the ones this save could not keep both of. MA-5-a/b. */
  overwritten: string[];
}

export const useRebasedSave = ({
  page,
  loaded,
  send,
  buildBody,
  onSaved,
  onRefused,
  queryClient,
}: RebasedSaveOptions): RebasedSave => {
  const [saving, setSaving] = useState(false);
  const [changedElsewhere, setChangedElsewhere] = useState<string[]>([]);
  const [overwritten, setOverwritten] = useState<string[]>([]);

  const contract = ACCOUNT_PAGES[page];
  const column = contract.column;
  const owns = contract.owns;

  const save = useCallback(
    async (proposed: Record<string, any>) => {
      setSaving(true);
      setChangedElsewhere([]);
      setOverwritten([]);
      /* One refusal path, two shapes. See `onRefused` above for why. */
      const refuse = (reason: string) => {
        if (onRefused) {
          onRefused(reason);
          return;
        }
        throw new Error(reason);
      };
      try {
        /* The re-read. A screen that cannot re-read must not send: sending
           anyway is exactly the stale save this exists to stop, and doing it
           after an explicit failure would be worse than doing it by accident. */
        let fresh: any;
        try {
          fresh = unwrap(await getUserDetails());
        } catch {
          refuse(STALE_UNCHECKED_REASON);
          return;
        }
        if (!fresh) {
          refuse(STALE_UNCHECKED_REASON);
          return;
        }

        const freshColumn = column ? (fresh as any)?.[column] ?? (fresh as any)?.user_info?.[column] : fresh;
        const loadedColumn = column
          ? (loaded as any)?.[column] ?? (loaded as any)?.user_info?.[column]
          : loaded;

        let plan = planColumnSave({
          loadedValue: loadedColumn,
          freshValue: freshColumn,
          proposedValue: proposed,
          owns,
        });

        /* The independent check, on the value that is actually going out rather
           than on the one the builder produced. A rebase that dropped somebody
           else's key would be a new bug wearing this module's name.

           Checked against `owns`, not against `plan.edited`: the question here
           is "did this save erase anything outside this screen's business",
           and the screen's business is everything it owns whether it edited it
           this time or not. */
        const isolation = checkSectionIsolation({ stored: freshColumn, next: plan.value, owns });
        if (!isolation.ok) {
          refuse(isolation.reason || STALE_UNCHECKED_REASON);
          return;
        }

        /* MA-5-c. The version is sent ONLY when the server said it takes one.
           `sendableRecordVersion` returns null on today's live build even
           though the record may carry a timestamp, so the body built below is
           byte-identical to the one this screen sent before any of this
           existed. Inferring capability from the presence of `updated_at`
           instead is the 422 trap: the patcher's attribute edit makes a version
           appear whether or not the validator will accept it back. */
        let version = sendableRecordVersion(fresh);
        let attempts = 0;

        for (;;) {
          attempts += 1;
          const body = buildBody(plan.value, version);
          /* Whose record is this? Checked on the body as built, on every
             attempt, because the retry builds a second one. See
             lib/account-person-scope.ts for what the server does and why this
             is here anyway. */
          const scope = checkPersonScope({ payload: body, myUuid: myUuidFrom(fresh) });
          if (!scope.ok) {
            refuse(scope.reason || STALE_UNCHECKED_REASON);
            return;
          }
          try {
            await send(body);
            break;
          } catch (error: any) {
            const { retry, message, dropVersion, reread } = decideRetry(error, attempts);
            if (!retry) {
              if (message) refuse(message);
              else throw error;
              return;
            }
            if (dropVersion) {
              /* MA-5-c. The server does not take `if_updated_at` — a half
                 applied patch, a stale cached /api/user/info, or a second API
                 host behind the same name. Nothing was written, so there is
                 nothing new to read: send the same plan again with no version,
                 which is exactly the body this screen sent before versions
                 existed. */
              version = null;
              continue;
            }
            /* Refused as stale. Read again, re-base on what is there now, and
               send once. The second attempt uses the version the server handed
               back with its refusal where it gave one, so the retry cannot be
               refused for carrying the same stale version twice. */
            if (!reread) continue;
            let again: any;
            try {
              again = unwrap(await getUserDetails());
            } catch {
              refuse(STALE_UNCHECKED_REASON);
              return;
            }
            const againColumn = column
              ? again?.[column] ?? again?.user_info?.[column]
              : again;
            const retryPlan = planColumnSave({
              loadedValue: loadedColumn,
              freshValue: againColumn,
              proposedValue: proposed,
              owns,
            });
            plan = {
              ...retryPlan,
              /* Whatever moved on either read moved. Merged rather than
                 replaced: the first read's list is not undone by the second. */
              changedElsewhere: Array.from(
                new Set([...plan.changedElsewhere, ...retryPlan.changedElsewhere]),
              ).sort(),
              overwritten: Array.from(
                new Set([...plan.overwritten, ...retryPlan.overwritten]),
              ).sort(),
            };
            /* The refusal's own version, or the re-read's - but only if this
               server takes versions at all. */
            version = conflictVersionFrom(error) ?? sendableRecordVersion(again);
          }
        }

        setChangedElsewhere(plan.changedElsewhere);
        setOverwritten(plan.overwritten);
        if (queryClient) {
          queryClient.invalidateQueries({ queryKey: USER_DETAILS_QUERY_KEY });
          queryClient.invalidateQueries({ queryKey: ['getUsersDetails'] });
        }
        onSaved?.(plan.changedElsewhere);
      } finally {
        setSaving(false);
      }
    },
    [buildBody, column, loaded, onRefused, onSaved, owns, queryClient, send],
  );

  return { save, saving, changedElsewhere, overwritten };
};

export { CHANGED_ELSEWHERE_MESSAGE, OVERWROTE_MESSAGE };
