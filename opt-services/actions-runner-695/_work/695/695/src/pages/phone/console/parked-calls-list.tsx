/* The Phone screen's Parked tab: the company's park lot and colleagues' held
 * calls, in the same cards the stage shows. The full nine-slot board stays on
 * /call-park. */
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useConsoleDialer } from './dial-number';
import ParkedCallsStrip from './parked-calls-strip';
import { Ic } from './icons';
import './parked-calls-list.css';

interface Props {
  socketEventsManager: any;
  ownExtension?: string;
}

const ParkedCallsList = ({ socketEventsManager, ownExtension = '' }: Props) => {
  const { dial } = useConsoleDialer();
  return (
    <section className="parked-list" aria-label="Parked calls">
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
        renderEmpty={() => (
          <div className="empty parked-empty" role="status">
            <Ic n="park" size={30} />
            <p>
              <strong>No parked calls</strong>
              During a call, press Park. Anyone in the company can then pick it up here, or by
              dialling *71 to *79.
            </p>
          </div>
        )}
      />
      <Link to="/call-park" className="parked-list-board">
        <Ic n="grid" size={14} />
        Open the park board
      </Link>
    </section>
  );
};

export default ParkedCallsList;
