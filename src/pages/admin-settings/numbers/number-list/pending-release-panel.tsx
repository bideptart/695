import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { handleAlert } from '@/lib/utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { pendingReleaseList, undoRelease } from '@/services/api';
import { coolingOffDaysOf, daysLeftText, pendingReleaseIntro, undoReleaseFailure } from '@/lib/number-row-actions';

/* Numbers that have been released and can still be brought back.
 *
 * Release does not hand a number straight back to the carrier: it is taken
 * out of service at once and kept for a time, and this panel is where it can
 * be brought back. How long that is, and how long each row has left, are the
 * server's figures (`cooling_off_days` and each row's `days_left` on
 * `GET /api/did/pending-release`); neither is typed in here, and a figure the
 * server did not send is said in words.
 *
 * Nothing here promises that bringing a number back will work. The server
 * checks with the carrier first and refuses when the number is gone or has
 * been given out again; whatever it says is shown as it came, and after such a
 * refusal the list is read again, because the row was no longer true.
 *
 * On a server without these endpoints the request 404s and the panel shows
 * nothing, so the tab reads as before. */

interface PendingRow {
  uuid: string;
  did_number: string;
  did_name?: string | null;
  released_at?: string;
  release_on?: string;
  days_left?: number | null;
}

const unwrap = (res: any) => res?.data?.data?.result ?? res?.data?.result ?? res?.data ?? {};

const PendingReleasePanel = ({ canUndo }: { canUndo: boolean }) => {
  const queryClient = useQueryClient();
  const { data, isError } = useQuery({
    queryKey: ['pendingReleaseNumbers'],
    queryFn: pendingReleaseList,
    select: (res: any) => unwrap(res) as { rows?: PendingRow[]; cooling_off_days?: number },
    retry: false,
  });
  const rows = data?.rows || [];
  const coolingOffDays = coolingOffDaysOf(data);

  const { mutate, isPending, variables } = useMutation({
    mutationFn: (uuid: string) => undoRelease(uuid),
    onSuccess: (res: any) => {
      handleAlert({ text: res?.data?.data?.message || res?.data?.message || 'The number is back on the account.', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['pendingReleaseNumbers'] });
      invalidateNumberLists(queryClient);
    },
    onError: (error: any) => {
      /* The server's own sentence: it says whether the number is gone for
         good or whether trying again is worth it. */
      const failure = undoReleaseFailure(error);
      handleAlert({ text: failure.text, type: 'error' });
      if (failure.refetch) {
        queryClient.invalidateQueries({ queryKey: ['pendingReleaseNumbers'] });
        invalidateNumberLists(queryClient);
      }
    },
  });

  if (isError || !rows.length) return null;

  return (
    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/60 p-3" data-testid="pending-release">
      <p className="text-sm font-semibold text-gray-900">Can still be brought back</p>
      <p className="mb-2 text-xs text-gray-600" data-testid="pending-release-intro">
        {pendingReleaseIntro(coolingOffDays)}
      </p>
      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-gray-500">
          <tr>
            <th className="py-1 pr-3 font-medium">Number</th>
            <th className="py-1 pr-3 font-medium">Label</th>
            <th className="py-1 pr-3 font-medium">Time left to bring it back</th>
            <th className="py-1 pr-3 font-medium" />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.uuid} className="border-t border-amber-100" data-testid="pending-release-row">
              <td className="py-1.5 pr-3 font-mono">{row.did_number}</td>
              <td className="py-1.5 pr-3">{row.did_name || <span className="text-gray-500">—</span>}</td>
              <td className="py-1.5 pr-3" data-testid="pending-release-left">
                {daysLeftText(row.days_left)}
              </td>
              <td className="py-1.5 text-right">
                {canUndo ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isPending && variables === row.uuid}
                    onClick={() => mutate(row.uuid)}
                  >
                    <Undo2 className="mr-1 h-3.5 w-3.5" />
                    {isPending && variables === row.uuid ? 'Bringing back…' : 'Bring back'}
                  </Button>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default PendingReleasePanel;
