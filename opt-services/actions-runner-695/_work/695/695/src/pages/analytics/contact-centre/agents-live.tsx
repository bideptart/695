import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useViewerReach } from '../reach';
import AgentsPage from '@/pages/performance/agents';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { LIVE_CALLS_BACKGROUND_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { useAnalyticsRange } from '../kit/range';
import { ScopeChip } from '../kit/ui';
import { HeaderChipSlot } from '@/pages/performance/queues/qp-header';
import FindPerson from './find-person';
import StatusNow from './status-now';
import { viewPath } from './view-links';
import { navLabel } from '../nav';
import { usePersonHref } from '../people/person-link';

/* Live agents: who is free, on a call or away, with the day's figures. The
   screen draws its own header, so none is added here. */
const CcAgentsLivePage = () => {
  useLiveCallsRefresh(LIVE_CALLS_BACKGROUND_REFRESH_MS);
  const navigate = useNavigate();
  const range = useAnalyticsRange();
  const live = useLiveContactCentre(range.value);
  const personHref = usePersonHref();
  /* The agents list is the company's; only the people in the viewer's reach are shown. */
  const reach = useViewerReach();
  const agentRows = useMemo(
    () => (reach.all ? live.agentRows : reach.ready ? live.agentRows.filter((r: any) => reach.hasUser(r)) : []),
    [live.agentRows, reach],
  );

  return (
    <div className="ab-page lv-order">
      <div className="lv-slot cck-live2">
        <StatusNow
          agentRows={agentRows}
          queues={live.queues}
          usersOnlineStatus={live.usersOnlineStatus || []}
          activeQueueCalls={live.activeQueueCalls}
        />
        <FindPerson
          agentRows={agentRows}
          queues={live.queues}
          usersOnlineStatus={live.usersOnlineStatus || []}
          activeQueueCalls={live.activeQueueCalls}
        />
      </div>
      <HeaderChipSlot.Provider value={<ScopeChip />}>
      <AgentsPage
        agentRows={agentRows}
        usersOnlineStatus={live.usersOnlineStatus || []}
        activeQueueCalls={live.activeQueueCalls}
        queues={live.queues}
        isLoading={live.isAgentsLoading || !reach.ready}
        dropdownVal={range.dropdownVal}
        setDropdownVal={range.setDropdownVal}
        onView={(key: string) => {
          const to = viewPath(key);
          if (to) navigate(to);
        }}
        hideBoards
        title={navLabel('cc-agents-live')}
        personHref={(r) => personHref({ uuid: r.uuid, extension: r.extension })}
      />
      </HeaderChipSlot.Provider>
    </div>
  );
};

export default CcAgentsLivePage;
