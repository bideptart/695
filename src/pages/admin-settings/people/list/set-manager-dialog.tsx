/* Admin › People › By manager › Set manager — the prototype's `setmgr` dialog.
 *
 * The prototype keeps the manager in memory. Here it is the manager line the
 * person's own drawer already edits (ManagerPicker → /api/c12/people/manager),
 * so the two can never disagree: the candidates are the server's, the save is
 * the server's, and a refusal is shown in the server's words. The picker saves
 * the moment a name is chosen, which is why the footer only has Close.
 */
import { FC } from 'react';
import { X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import ManagerPicker from '@/components/custom/manager-picker';

interface SetManagerDialogProps {
  person: { uuid: string; name: string } | null;
  /** The manager the grouping shows today, until the server answers. */
  currentManagerName?: string;
  onClose: () => void;
}

const SetManagerDialog: FC<SetManagerDialogProps> = ({ person, currentManagerName, onClose }) => (
  <Dialog open={Boolean(person)} onOpenChange={(value) => (value ? null : onClose())}>
    <DialogContent
      className="flex w-[480px] max-w-[calc(100%-2rem)] flex-col gap-0 overflow-visible p-0"
      showCloseButton={false}
    >
      <div className="mcm-page ppl-dlg ppl-dlg-visible">
        <div className="ppl-dlg-h">
          <DialogTitle asChild>
            <h2>Set manager</h2>
          </DialogTitle>
          <button type="button" className="pk-ib" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="ppl-dlg-b">
          <DialogDescription asChild>
            <p className="ppl-dlg-p">
              Who does <b>{person?.name}</b> report to? People is grouped by this line. It is saved as soon as you
              choose a name.
            </p>
          </DialogDescription>
          <span id="ppl-mgr-label" className="ppl-fl">
            Manager
          </span>
          {person ? (
            <ManagerPicker
              key={person.uuid}
              personUuid={person.uuid}
              currentManagerName={currentManagerName}
              labelledBy="ppl-mgr-label"
            />
          ) : null}
        </div>
        <div className="ppl-dlg-f">
          <span className="ppl-dlg-sel" />
          <button type="button" className="pk-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </DialogContent>
  </Dialog>
);

export default SetManagerDialog;
