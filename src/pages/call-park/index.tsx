/* Call Park: the company's park lot on a page of its own.
 *
 * Reached from the Interactions rail by everybody who has a phone - an agent
 * and an admin see the same lot, because a parked caller is waiting for
 * whoever can take them. The board itself (slots, timers, tap to retrieve) is
 * the shared component; this page only gives it room.
 */
import CallParkBoard from '@/components/call-park-board';
import './call-park-page.css';

const CallParkPage = () => (
  <div className="call-park-page">
    <CallParkBoard />
    <p className="call-park-help">
      Park a call from the Phone screen with the Park button. Anyone in the company can pick it
      up here, or by dialling the slot code (for example *71) from their phone.
    </p>
  </div>
);

export default CallParkPage;
