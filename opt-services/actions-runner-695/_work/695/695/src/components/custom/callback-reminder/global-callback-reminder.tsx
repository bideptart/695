import { useState, useRef, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import { calendarMeetingList, updateEventTaskStatus } from '@/services/api/index.tsx';
import { useDialpad } from '@/hooks/use-dialpad';
import { handleAlert } from '@/lib/utils.ts';
import callbackReminderSound from '@/assets/audio/new-notification.mp3';
import { notificationSoundVolume } from '@/lib/notification-prefs';
import { CallbackReminderItem } from './callback-reminder-item';
import { mergeCallbacks } from '@/pages/auto-dialer/callbacks/callback-model';
import { isMissingRoute, listCampaignCallbacks } from '@/pages/auto-dialer/callbacks/callbacks-api';

/* Campaign callbacks are reminded from the LEAD, not from the calendar task.

   A campaign callback can be passed on, taken back or moved on My callbacks
   (/campaign/callbacks). Those change the lead's owner and time
   (`ownerExtension`, `startExecutionDate`); the booker's calendar task stays
   where it was, and only the booker has one. So once campaign-api's callbacks
   list answers, a campaign task (source LEAD) no longer pops up by itself:
   the callback pops up for whoever OWNS the lead now, at the lead's time -
   the person it was given to, not the one who passed it on (13 Oct 2026:
   the passer was reminded at the old time and the new owner never was). The
   booker's task, when it matches, rides along so Call now still closes it.
   A callback left with the team pops up for nobody, as at wrap-up.
   Without that list (an older server, a plan without campaigns) the tasks
   pop up as before. Queue and direct-call reminders are untouched. */
const LEAD_REMINDER_PREFIX = 'lead:';

export const GlobalCallbackReminder = () => {
  const queryClient: any = useQueryClient();
  const { makeCall } = useDialpad();
  const [closedReminders, setClosedReminders] = useState<string[]>([]);
  const [exitingIds, setExitingIds] = useState<string[]>([]);
  const notifiedIdsRef = useRef<Set<string>>(new Set());
  const dismissTimersRef = useRef<Record<string, number>>({});
  const [now, setNow] = useState(() => moment());

  useEffect(() => {
    const interval = setInterval(() => setNow(moment()), 1000);
    return () => clearInterval(interval);
  }, []);

  const todayDate = now.format('YYYY-MM-DD');

  const { data: calendarMeetingListData } = useQuery({
    queryKey: ['calendarMeetingListTodayEvents', todayDate],
    queryFn: () =>
      calendarMeetingList({
        filters: [
          { key: 'from', value: todayDate },
          { key: 'to', value: todayDate },
        ],
      }),
    select: (data) => data?.data?.data?.result?.rows || [],
  });

  /* Same request and key as My callbacks and the Campaign rail. */
  const { data: leadList } = useQuery({
    queryKey: ['campaignCallbacks', 'mine'],
    queryFn: () => listCampaignCallbacks('mine'),
    retry: (count, error) => !isMissingRoute(error) && count < 1,
    refetchInterval: (q) => {
      const status = Number((q.state.error as any)?.response?.status);
      return status === 404 || status === 403 ? false : 60 * 1000;
    },
    staleTime: 30 * 1000,
  });

  const { mutate: mutateUpdateStatus } = useMutation({
    mutationFn: updateEventTaskStatus,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingList'] });
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTodayEvents'] });
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTaskList'] });
      handleAlert({ text: 'Status updated successfully', type: 'success' });
    },
  });

  const dueNotifications = useMemo(() => {
    const currentTime = now.valueOf();
    const windowMs = 10 * 60 * 1000; // 10 minutes
    const dismissedSet = new Set(closedReminders);

    const leadsLive = Boolean(leadList);
    const inWindow = (startTime: number) => currentTime - startTime >= 0 && currentTime - startTime <= windowMs;

    /* The campaign callbacks this person owns now, due in the window. */
    const leadReminders = leadsLive
      ? mergeCallbacks(
          calendarMeetingListData || [],
          leadList || null,
          { uuid: leadList?.me.user_uuid || '', extension: leadList?.me.extension || '' },
          new Date(currentTime),
        )
          .filter((r) => r.kind === 'lead' && r.owner === 'me' && r.at && inWindow(r.at.getTime()))
          .filter((r) => !dismissedSet.has(`${LEAD_REMINDER_PREFIX}${r.id}`))
          .map((r) => ({
            _id: `${LEAD_REMINDER_PREFIX}${r.id}`,
            taskId: r.taskId,
            category: 'TASK',
            name: 'Call Back Schedule',
            startTime: r.at!.toISOString(),
            timezone: r.zone,
            description: r.note || `${r.campaign?.name || 'Campaign'} callback`,
            didNumber: r.raw?.didNumber || '',
            details: { contactName: r.name, contactPhone: r.phone },
          }))
      : [];

    const seenIds = new Set();
    const taskReminders = (calendarMeetingListData || [])
      .filter((task: any) => {
        if (
          !task._id ||
          seenIds.has(task._id) ||
          task.status?.toUpperCase() === 'COMPLETED' ||
          task.category?.toUpperCase() !== 'TASK' ||
          dismissedSet.has(task._id) ||
          /* With the dialler's list, a campaign callback is reminded from its lead. */
          (leadsLive && String(task.source || '').toUpperCase() === 'LEAD')
        )
          return false;

        seenIds.add(task._id);
        const startTime = moment(task.startTime).valueOf();
        const diff = currentTime - startTime;
        // Show if it's within 10 minutes past due
        return diff >= 0 && diff <= windowMs;
      });
    return [...taskReminders, ...leadReminders].sort(
      (a: any, b: any) => moment(a.startTime).valueOf() - moment(b.startTime).valueOf(),
    );
  }, [calendarMeetingListData, leadList, now, closedReminders]);

  /* The calendar task behind a reminder: itself, or the booker's task a lead
     reminder carries (none when the callback was given to this person). */
  const taskIdOf = (reminder: any): string | null =>
    String(reminder?._id || '').startsWith(LEAD_REMINDER_PREFIX) ? reminder?.taskId || null : reminder?._id || null;

  useEffect(() => {
    const newReminders = dueNotifications.filter((n: any) => !notifiedIdsRef.current.has(n._id));
    if (newReminders.length > 0) {
      newReminders.forEach((n: any) => notifiedIdsRef.current.add(n._id));
      const audio = new Audio(callbackReminderSound);
      /* 0.8 is the level this chime always played at. "Message notification"
         on My Account › Notifications scales it (100% = 0.8); muted is 0. */
      audio.volume = notificationSoundVolume('message', 0.8);
      audio.play().catch(() => {});
    }
  }, [dueNotifications]);

  const dismissNotification = (id: string) => {
    setExitingIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    if (dismissTimersRef.current[id]) return;

    dismissTimersRef.current[id] = window.setTimeout(() => {
      setClosedReminders((prev) => (prev.includes(id) ? prev : [...prev, id]));
      setExitingIds((prev) => prev.filter((i) => i !== id));
      delete dismissTimersRef.current[id];
    }, 250);
  };

  useEffect(() => {
    return () => {
      Object.values(dismissTimersRef.current).forEach((t) => clearTimeout(t));
    };
  }, []);

  const visibleDueNotifications = dueNotifications.slice(0, 3);

  if (visibleDueNotifications.length === 0) return null;

  return (
    <div className="fixed bottom-6 right-6 z-[2000] h-[245px] w-[360px]">
      {visibleDueNotifications.map((task: any, index: any) => (
        <CallbackReminderItem
          key={task._id}
          task={task}
          stackIndex={index}
          isExiting={exitingIds.includes(task._id)}
          onClose={() => dismissNotification(task._id)}
          onCall={(phone) => {
            if (phone) {
              const taskId = taskIdOf(task);
              if (taskId) mutateUpdateStatus({ eventTaskId: taskId, status: 'COMPLETED' });
              dismissNotification(task._id);
              makeCall(phone, {
                extraHeaders: [
                  `X-ContactName: ${task?.details?.contactName || ' '}`,
                  `X-CallerId: ${task?.didNumber || ''}`,
                ],
              });
            } else {
              handleAlert({ text: 'Phone number not available', type: 'error' });
            }
          }}
          onComplete={(id) => {
            const taskId = taskIdOf(task);
            if (taskId) mutateUpdateStatus({ eventTaskId: taskId, status: 'COMPLETED' });
            dismissNotification(id);
          }}
        />
      ))}
    </div>
  );
};
