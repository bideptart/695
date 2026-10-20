import { useNavigate } from 'react-router-dom';
import AgentsPage from '@/pages/performance/agents';
import { useLiveContactCentre } from '@/hooks/use-live-contact-centre';
import { LIVE_CALLS_BACKGROUND_REFRESH_MS, useLiveCallsRefresh } from '@/hooks/use-live-calls-refresh';
import { useAnalyticsRange } from '../kit/range';
import FindPerson from './find-person';
import StatusNow from './status-now';
import { viewPath } from './view-links';
import { usePersonHref } from '../people/person-link';

/* Live agents: who is free, on a call or away, with the day's figures. The
   screen draws its own header, so none is added here. */
const CcAgentsLivePage = () => {
  useLiveCallsRefresh(LIVE_CALLS_BACKGROUND_REFRESH_MS);
  const navigate = useNavigate();
  const range = useAnalyticsRange();
  const live = useLiveContactCentre(range.value);
  const personHref = usePersonHref();

  return (
    <div className="ab-page lv-order">
      <div className="lv-slot cck-live2">
        <StatusNow
          agentRows={live.agentRows}
          queues={live.queues}
          usersOnlineStatus={live.usersOnlineStatus || []}
          activeQueueCalls={live.activeQueueCalls}
        />
        <FindPerson
          agentRows={live.agentRows}
          queues={live.queues}
          usersOnlineStatus={live.usersOnlineStatus || []}
          activeQueueCalls={live.activeQueueCalls}
        />
      </div>
      <AgentsPage
        agentRows={live.agentRows}
        usersOnlineStatus={live.usersOnlineStatus || []}
        activeQueueCalls={live.activeQueueCalls}
        queues={live.queues}
        isLoading={live.isAgentsLoading}
        dropdownVal={range.dropdownVal}
        setDropdownVal={range.setDropdownVal}
        onView={(key: string) => {
          const to = viewPath(key);
          if (to) navigate(to);
        }}
        hideBoards
        personHref={(r) => personHref({ uuid: r.uuid, extension: r.extension })}
      />
    </div>
  );
};

export default CcAgentsLivePage;
