import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSocketEvents } from '@/hooks/use-socket-events';
import {
  getMonitoringLiveCalls,
  isActiveMonitoringCall,
  isMonitoringCallForMember,
} from '@/pages/monitoring/live-call-helpers';
import { myCoachingTeams } from '@/services/api';
import { fmtN } from '../kit/format';
import { Kpis } from '../kit/ui';
import { normalizePresenceStatus } from '@/pages/performance/agent-rows';
import './kpi.css';

/* The headline row at the top of Coaching. Same request and key as the
   coaching screen below ('myCoachingTeams', shared cache) and the same live
   feed and status rule it uses for each trainee, so the tiles and the rows
   always agree and nothing extra is fetched. */

const CoachingSummary = () => {
  const { usersOnlineStatus, liveCalls, eventLiveCallsData } = useSocketEvents();
  const teamsQuery = useQuery({
    queryKey: ['myCoachingTeams'],
    queryFn: myCoachingTeams,
    refetchOnWindowFocus: false,
    refetchInterval: 60 * 1000,
  });
  const coaching: any[] = teamsQuery.data?.data?.data?.result?.coaching || [];

  const counts = useMemo(() => {
    const calls = getMonitoringLiveCalls(liveCalls, eventLiveCallsData).filter(isActiveMonitoringCall);
    const trainees = new Map<string, string>();
    coaching.forEach((team) =>
      (team?.trainees || []).forEach((p: any) => {
        const ext = String(p?.extension || '').trim();
        trainees.set(String(p?.user_uuid || ext), ext);
      }),
    );
    let onCall = 0;
    let free = 0;
    trainees.forEach((ext) => {
      const presence = (usersOnlineStatus || []).find((row: any) => String(row?.userId ?? '').trim() === ext);
      const call = calls.find((c: any) => isMonitoringCallForMember(c, ext));
      const status = String(call?.status || '');
      const talking = ['bridged', 'answered', 'on_hold'].includes(status) || Boolean(presence?.onCall);
      const ringing = ['ringing', 'waiting'].includes(status);
      if (talking) onCall += 1;
      /* Online on Do Not Disturb, Busy or Away is not free (same rule as the trainee rows). */
      else if (!ringing && presence?.online && normalizePresenceStatus(presence?.status) === 'Available') free += 1;
    });
    return { trainees: trainees.size, onCall, free };
  }, [coaching, usersOnlineStatus, liveCalls, eventLiveCallsData]);

  if (!teamsQuery.data || !coaching.length) return null;

  return (
    <div className="cck-block" data-testid="cc-coaching-summary">
      <Kpis
        items={[
          { label: 'Teams you coach', icon: 'users', value: fmtN(coaching.length), sub: 'set in Coaching Teams' },
          { label: 'Trainees', icon: 'user', value: fmtN(counts.trainees), sub: 'across your teams' },
          {
            label: 'On a call now',
            icon: 'headset',
            value: fmtN(counts.onCall),
            sub: counts.onCall ? 'you can listen, whisper or join' : 'no trainee on a call',
          },
          { label: 'Available', icon: 'check', value: fmtN(counts.free), sub: 'online and free' },
        ]}
      />
    </div>
  );
};

export default CoachingSummary;
