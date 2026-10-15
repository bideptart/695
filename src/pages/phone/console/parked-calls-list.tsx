/* The Phone screen's Parked tab: the company's park lot, in the same cards the
 * stage shows (colleagues' held calls are off until the call manager answers
 * them; see HELD_CALLS_FEED in parked-calls-strip.tsx). The full nine-slot
 * board stays on /call-park. */
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useConsoleDialer } from './dial-number';
import ParkedCallsStrip from './parked-calls-strip';
import './parked-calls-list.css';

interface Props {
  socketEventsManager: any;
  ownExtension?: string;
}

const ParkedCallsList = ({ socketEventsManager, ownExtension = '' }: Props) => {
  const { dial } = useConsoleDialer();
  return (
    <section className="parked-list" aria-label="Parked calls">
      <p className="parked-list-note">
        Anyone in the company can pick these up, here or by dialling the slot code (*71 to *79).
      </p>
      <ParkedCallsStrip
        socketEventsManager={socketEventsManager}
        ownExtension={ownExtension}
        onPickup={(code) => {
          dial(code);
        }}
        onTaken={(ok, error) => {
          if (ok)
            toast.info('Taking the call. Your phone will ring; answer it to talk to the caller.');
          else toast.error(error || 'That call could not be taken.');
        }}
        emptyText="No calls are parked right now. During a call, press Park: the call waits here for whoever takes it."
      />
      <Link to="/call-park" className="parked-list-board">
        Open the full park board
      </Link>
    </section>
  );
};

export default ParkedCallsList;
