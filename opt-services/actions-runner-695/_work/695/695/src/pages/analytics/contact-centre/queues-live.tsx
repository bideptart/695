import { useNavigate } from 'react-router-dom';
import QueuesPage from '@/pages/performance/queues';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { LIVE_CALLS_BACKGROUND_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { useAnalyticsRange } from '../kit/range';
import { ScopeChip } from '../kit/ui';
import { HeaderChipSlot } from '@/pages/performance/queues/qp-header';
import CallersWaiting from './callers-waiting';
import { viewPath } from './view-links';
import { navLabel } from '../nav';
import { useAnalyticsAccess } from '../access';

/* Live queues: waiting callers, longest wait, service level, who is free.
   The screen draws its own header (title, live line, range), so none is added. */
const CcQueuesLivePage = () => {
  useLiveCallsRefresh(LIVE_CALLS_BACKGROUND_REFRESH_MS);
  const navigate = useNavigate();
  const range = useAnalyticsRange();
  const live = useLiveContactCentre(range.value);
  const { isAgent } = useAnalyticsAccess();

  return (
    <div className="ab-page lv-order">
      <div className="lv-slot">
        <CallersWaiting waitingCalls={live.waitingCalls} queues={live.queues} />
      </div>
      <HeaderChipSlot.Provider value={<ScopeChip />}>
      <QueuesPage
        live={live}
        dropdownVal={range.dropdownVal}
        setDropdownVal={range.setDropdownVal}
        onOpenQueue={(uuid: string) => navigate(`/analytics/contact-centre/queues/${uuid}`)}
        onView={(key: string) => {
          const to = viewPath(key);
          if (to) navigate(to);
        }}
        hideBoards
        title={navLabel('cc-queues-live', isAgent)}
      />
      </HeaderChipSlot.Provider>
    </div>
  );
};

export default CcQueuesLivePage;
