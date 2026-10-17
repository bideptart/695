import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import {
  MONITOR_ACTION_LABELS,
  getMonitorTargetCallId,
  isDialpadMonitoringSessionActiveForCall,
  normalizeMonitorDialValue,
  requestMonitorSession,
} from '@/lib/monitoring-actions';

/*
 * Listen, whisper, barge, intercept and hang up on a live call: the handler
 * and the guards Monitoring › All extensions used (one action per call at a
 * time, released when the supervisor's phone picks up the monitor leg or
 * after ten seconds; never on your own call or while you are on one).
 * Moved here unchanged so the rebuilt Calls & presence table keeps them.
 */

export type MonitorCode = '*87' | '*86' | '*88' | '*89';

export const useMonitorActions = (allowed: boolean) => {
  const { user } = useUser();
  const { features } = useCompanyFeatures();
  const { sessions } = useDialpad();
  const { socketEventsManager } = useSocketEvents();
  const plan = features?.plan_features?.monitoring_features?.action || {};
  const myExtension = String(user?.user_info?.extension || '').trim();

  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const [pending, setPending] = useState<Record<string, string>>({});

  const release = useCallback((callId: string) => {
    const id = normalizeMonitorDialValue(callId);
    if (!id) return;
    if (timers.current[id]) {
      clearTimeout(timers.current[id]);
      delete timers.current[id];
    }
    setPending((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  useEffect(() => {
    Object.keys(pending).forEach((id) => {
      if (isDialpadMonitoringSessionActiveForCall(sessions, id)) release(id);
    });
  }, [pending, sessions, release]);

  useEffect(
    () => () => {
      Object.values(timers.current).forEach((t) => clearTimeout(t));
      timers.current = {};
    },
    [],
  );

  const onACall = useMemo(
    () => Object.values(sessions || {}).some((s: any) => !['ended', 'failed'].includes(String(s?.status || '').toLowerCase())),
    [sessions],
  );

  /** Why the actions are not offered on this call, or null when they are. */
  const blocked = (call: any): string | null => {
    if (!allowed) return 'You do not have monitoring rights';
    if (!call) return 'Not on a call';
    if (!['bridged', 'answered'].includes(String(call?.status || ''))) return 'Offered once the call is answered';
    if (String(call?.called_number || '').length > 4 && String(call?.agent_extension || '').length > 4)
      return 'Both ends are outside numbers';
    if (myExtension && [call?.agent_extension, call?.called_number].map((v) => String(v ?? '')).includes(myExtension))
      return 'This is your own call';
    if (onACall) return 'Finish your own call first';
    const id = normalizeMonitorDialValue(getMonitorTargetCallId(call));
    if (!id) return 'The call has no id to join yet';
    if (pending[id] || isDialpadMonitoringSessionActiveForCall(sessions, id)) return 'Already monitoring this call';
    return null;
  };

  const start = (code: MonitorCode, call: any) => {
    const id = normalizeMonitorDialValue(getMonitorTargetCallId(call));
    if (!id) return;
    if (pending[id] || isDialpadMonitoringSessionActiveForCall(sessions, id)) {
      handleAlert({
        text: `${MONITOR_ACTION_LABELS[pending[id] || code] || 'Monitoring'} is already active for this call. Please finish it before starting another action.`,
        type: 'warning',
      });
      return;
    }
    release(id);
    setPending((prev) => ({ ...prev, [id]: code }));
    timers.current[id] = setTimeout(() => release(id), 10000);
    requestMonitorSession(socketEventsManager, code, id, (ok, error) => {
      if (!ok) {
        release(id);
        handleAlert({ text: error || 'Could not start monitoring.', type: 'error' });
      }
    });
  };

  const hangup = (call: any) => {
    const callId = call?.direction === 'outbound' ? call?.call_uuid : call?.b_leg_uuid;
    socketEventsManager?.emit('call-hangup', { data: { call_uuid: callId } });
  };

  return {
    plan: {
      listen: Boolean(plan?.listen),
      whisper: Boolean(plan?.whisper),
      barge: Boolean(plan?.barge),
      intercept: Boolean(plan?.intercept),
      hangup: Boolean(plan?.hangup),
    },
    blocked,
    start,
    hangup,
  };
};
