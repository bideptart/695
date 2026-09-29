import { toast } from 'react-toastify';
import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import AddParticipant from './add-participant';
import './console.css';
import './console-incall.css';

/**
 * The console's add-a-person screen, packaged for the overlay dialler.
 *
 * The overlay is mounted on every signed-in page and it still opened the old
 * "Add User to Call" list, so an agent got one experience on /phone and a
 * different, worse one everywhere else. This lends the console screen to the
 * overlay without the overlay having to become the console.
 *
 * Two things make that safe:
 *
 *   - Every console style is scoped under `.mcm-console`, so the stylesheets
 *     imported here cannot reach the rest of the app. The `mcm-console-embed`
 *     modifier then undoes the two things the root rule assumes about being a
 *     whole page - its ground colour and its fixed height.
 *   - This module is loaded lazily by the overlay, so the console's stylesheet
 *     is only fetched the first time somebody presses Add, not on every page.
 */
const AddParticipantEmbed = ({
  session,
  onClose,
}: {
  session: DialpadSession | null;
  onClose: () => void;
}) => {
  const dialpad = useDialpad();
  return (
    <div className="mcm-console mcm-console-embed">
      <AddParticipant
        session={session}
        onClose={onClose}
        onDialAndJoin={(target, name) => {
          /* The overlay has nowhere that outlives its own ringing screen to
             hold an automatic join (the console does - use-join-calls.ts), so
             here the call is placed and the overlay's Merge finishes it. Said
             plainly rather than promising a join that would not happen. */
          dialpad.handleTransfer('speak_first', target);
          toast.info(`Calling ${name}. When they answer, press Merge to join the calls.`);
          onClose();
        }}
      />
    </div>
  );
};

export default AddParticipantEmbed;
