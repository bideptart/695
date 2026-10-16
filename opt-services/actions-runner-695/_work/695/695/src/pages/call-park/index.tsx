/* Call Park: the company's full park board (all nine slots).
 *
 * Part of Phone, not a channel of its own: everyday parked calls are on the
 * Phone screen's Parked tab, and the history is under Analytics › Reports ›
 * Call Park. This page stays for the full board and for old links.
 */
import { Link } from 'react-router-dom';
import { useCompanyFeatures } from '@/hooks/rbac';
import CallParkBoard from '@/components/call-park-board';
import './call-park-page.css';

const CallParkPage = () => {
  const { features } = useCompanyFeatures();
  /* Same rule as the Reports item in the menu: no Reports, no report link. */
  const canSeeReports = Boolean(features?.plan_features?.reports?.IS_SHOW);
  return (
    <div className="call-park-page">
      <nav className="call-park-tabs" aria-label="Call Park">
        <Link to="/phone?view=parked">Back to Phone</Link>
        {canSeeReports ? <Link to="/analytics/phone/park">Call Park report</Link> : null}
      </nav>
      <CallParkBoard />
      <p className="call-park-help">
        Park a call from the Phone screen with the Park button. Anyone in the company can pick it up
        from Phone › Parked, here, or by dialling the slot code (for example *71) from their phone.
        A call nobody picks up rings the person who parked it again.
      </p>
    </div>
  );
};

export default CallParkPage;
