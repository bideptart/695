import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import { handleAlert } from '@/lib/utils';
import { invalidateNumberLists } from '@/lib/number-list-cache';
import { PEOPLE_MAX_PAGES, fetchAllPages } from '@/lib/fetch-all-pages';
import { faxRefusalOf } from '@/lib/fax-licence';
import {
  FAX_LINE_NOBODY,
  holderName,
  isAssigned,
  reassignFaxLineBody,
  reassignFaxLineIntro,
  reassignedFaxLineText,
} from '@/lib/number-row-actions';
import { faxReassignLine, getUserList } from '@/services/api';

/* Change whose fax line it is.
 *
 * One call - `POST /api/fax/reassign-line` - which changes the person the line
 * belongs to and nothing else. It is NOT the number-assign a call number uses:
 * that one writes call handling onto the number, and a fax line takes no
 * calls. The same dialog gives an unassigned line to somebody, and takes a
 * line off somebody by choosing nobody; the licence is used either way, since
 * the number is still on the account.
 */

interface ReassignFaxLineDialogProps {
  open: boolean;
  /* The row from the numbers table. */
  number: any;
  onClose: () => void;
}

const ReassignFaxLineDialog = ({ open, number, onClose }: ReassignFaxLineDialogProps) => {
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState('');
  const [refusal, setRefusal] = useState('');
  const assigned = isAssigned(number);
  const currentUuid = String(number?.user_uuid ?? '').trim();

  useEffect(() => {
    if (open) return;
    setChoice('');
    setRefusal('');
  }, [open]);

  /* Everybody, not the first page of them. */
  const { data: people = [], isLoading } = useQuery({
    queryKey: ['faxLinePeople'],
    queryFn: () => fetchAllPages(getUserList, {}, { maxPages: PEOPLE_MAX_PAGES }),
    select: (rows: any[]) =>
      (rows || [])
        .map((row) => ({
          uuid: String(row?.uuid || ''),
          name: [row?.first_name, row?.last_name].filter(Boolean).join(' ') || String(row?.name || row?.email || ''),
        }))
        .filter((row) => row.uuid && row.name),
    enabled: open,
    staleTime: 60_000,
  });
  /* Whoever has it now is not a choice: giving somebody the line they already
     have changes nothing. */
  const options = people.filter((row) => row.uuid !== currentUuid);
  const chosenName = options.find((row) => row.uuid === choice)?.name ?? null;

  const { mutate, isPending } = useMutation({
    mutationFn: () => faxReassignLine(reassignFaxLineBody(number, choice)),
    onSuccess: () => {
      handleAlert({ text: reassignedFaxLineText(number, chosenName), type: 'success' });
      invalidateNumberLists(queryClient);
      /* The line's usage is listed under its person, and the person's own fax
         lines decide whether they see a Fax tab. */
      queryClient.invalidateQueries({ queryKey: ['faxUsage'] });
      queryClient.invalidateQueries({ queryKey: ['faxAssignedDidNumbers'] });
      onClose();
    },
    /* The server's sentence, where it applies: "That person is not on this
       account.", "That fax line is not on this account." */
    onError: (error: any) =>
      setRefusal(faxRefusalOf(error) || 'The fax line could not be changed. Nothing about it has changed.'),
  });

  const title = assigned ? 'Reassign fax line' : 'Assign fax line';

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !isPending && onClose()}>
      <DialogContent className="sm:max-w-md" data-testid="reassign-fax-line">
        <DialogTitle>{title}</DialogTitle>
        <p className="text-sm text-muted-foreground">{reassignFaxLineIntro(number)}</p>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-medium">{assigned ? 'Give it to' : 'Who is it for?'}</span>
          <select
            aria-label={assigned ? 'Give it to' : 'Who is it for?'}
            className="min-h-10 w-full rounded-lg border border-gray-200 px-3"
            value={choice}
            onChange={(event) => {
              setChoice(event.target.value);
              setRefusal('');
            }}
            disabled={isLoading || isPending}
          >
            <option value="">{isLoading ? 'Loading people…' : 'Choose a person…'}</option>
            {options.map((row) => (
              <option key={row.uuid} value={row.uuid}>
                {row.name}
              </option>
            ))}
            {assigned ? (
              <option value={FAX_LINE_NOBODY}>
                Nobody — take it off {holderName(number) || 'its owner'} and leave it unassigned
              </option>
            ) : null}
          </select>
        </label>
        {refusal ? (
          <p role="alert" className="text-sm text-red-700" data-testid="reassign-refusal">
            {refusal}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="button" variant="primary" onClick={() => mutate()} disabled={!choice || isPending}>
            {isPending ? 'Saving…' : title}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ReassignFaxLineDialog;
