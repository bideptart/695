import { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import TableManager from '@/components/custom/table-manager.tsx';
import '@/components/custom/calendar-component/styles.css';
import CustomTuiCalendar from '@/components/custom/calendar-component/CustomTuiCalendar.tsx';
import { CalendarRef } from '@/components/custom/calendar-component/constants.ts';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog.js';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  assignMembers,
  calendarMeetingList,
  deleteEventAndTask,
  meetingDelete,
  saveAccessToken,
  updateEventTaskStatus,
} from '@/services/api/index.tsx';
import AssignMembersStandaloneModal from '../send-invites/assign-members-standalone';
import {
  calendars,
  colors,
  deleteMessages,
  ExtendedEvent,
  findColors,
  MeetingRawData,
  Schedule,
  SCHEDULEMEETING,
} from './constants.ts';
import moment from 'moment';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { handleAlert } from '@/lib/utils.ts';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import ScheduleModal from './Modal/index.tsx';

import {
  ArrowLeft,
  ArrowRight,
  Bell,
  CalendarClock,
  ChevronDown,
  Clipboard,
  FileText,
  ListTodo,
  List,
  LayoutGrid,
  Pencil,
  Tag,
  Trash2,
  X,
  Users,
  Video,
  MoreHorizontal,
  CheckCircle2,
  Circle,
  Phone,
  Plus,
} from 'lucide-react';
import { useUser } from '@/hooks/use-user';
import { useDialpad } from '@/hooks/use-dialpad';
import CustomTooltip from '@/components/custom/custom-tooltip.tsx';
import { CountdownTimer } from '@/components/custom/callback-reminder/countdown-timer';
import AlertConfirm from '@/components/custom/alert-confirm';
import { Button } from '@/components/ui/button.tsx';
import { FilterIcon } from '@/assets/icons/index.tsx';

const getInitials = (name: string) => {
  if (!name) return '';
  const parts = name.trim().split(' ');
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0])?.toUpperCase();
  }
  return parts[0][0].toUpperCase();
};

const getLocalScheduleMoment = (item: any, type: 'start' | 'end') => {
  const localValue = item?.[`${type}TimeLocal`];
  if (localValue) return moment(localValue);

  const utcValue = item?.[`${type}Time`];
  return utcValue ? moment.utc(utcValue).local() : null;
};

const getScheduleTimezone = (item: any): string => {
  const timezone = item?.timezone ?? item?.raw?.timezone;
  if (!timezone) return '';
  if (typeof timezone === 'string') return timezone;
  return String(timezone?.label || timezone?.value || '');
};

const formatDateTimeInTimezone = (value: unknown, timezone: string): string => {
  if (!value || !timezone) return '';

  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return '';

  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(date);
    const getPart = (type: Intl.DateTimeFormatPartTypes) =>
      parts.find((part) => part.type === type)?.value || '';

    return `${getPart('year')}/${getPart('month')}/${getPart('day')} ${getPart('hour')}:${getPart('minute')}`;
  } catch {
    return '';
  }
};

const transformEventTaskToSchedule = (item: MeetingRawData): Schedule => {
  const { _id = '', name = '', category, assignTo = [] } = item;

  const attendees = assignTo.map((m) => m.email);
  const start = getLocalScheduleMoment(item, 'start') || moment();
  const end = getLocalScheduleMoment(item, 'end') || start;
  const { meetingId = '' } = item?.meetings?.[0] || {};
  return {
    id: _id,
    calendarId: findColors[category as keyof typeof findColors] || '1',
    category: 'time',
    title: name,
    start: start.toDate(),
    end: end.toDate(),
    body: `${window.location.origin}/video-meet?meetCode=${meetingId}`,
    isVisible: true,
    attendees,
    raw: {
      ...item,
      assignTo,
      meetingId,
      category,
      _id,
    },
  };
};

// const getMonthDateRange = (date: any) => {
//   const current = moment(date);
//   return {
//     from: current.clone().startOf('month').format('YYYY-MM-DD'),
//     to: current.clone().endOf('month').format('YYYY-MM-DD'),
//   };
// };

const CalendarPage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const [modal, setModal] = useState(false);
  const [showFilter, setShowFilter] = useState(false);
  const [detailsModal, setDetailsModal] = useState<any | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [event, setEvent] = useState<ExtendedEvent | null>(null);
  console.log(event, detailsModal);

  const [mainView, setMainView] = useState<'calendar' | 'task-list'>('calendar');
  const [taskViewMode, setTaskViewMode] = useState<'list' | 'grid'>('list');
  const childRef = useRef<CalendarRef | null>(null);
  const lastCreateTriggerAtRef = useRef<number>(0);
  const suppressNextCreationRef = useRef(false);
  const [category, setCategory] = useState<string>('ALL');
  const [dateRange, setDateRange] = useState<{ from: string; to: string } | null>(null);
  const queryClient: any = useQueryClient();
  const { user } = useUser();
  const { makeCall, sessions } = useDialpad();

  const iamOnCall = Object.values(sessions || {}).some((session: any) => {
    const status = String(session?.status || '').toLowerCase();
    return ['ringing', 'connecting', 'confirmed', 'calling'].includes(status);
  });

  const userId = user?.user_info?.uuid || '';
  const { from, to } = dateRange || {};
  const todayDate = moment().format('YYYY-MM-DD');
  const [gridData, setGridData] = useState([]);
  const [miniCurrentDate, setMiniCurrentDate] = useState<any>(moment());
  const [miniPickerOpen, setMiniPickerOpen] = useState(false);
  const [miniPickerMode, setMiniPickerMode] = useState<'year' | 'month'>('year');
  const [miniPickerSelectedYear, setMiniPickerSelectedYear] = useState<number>(moment().year());
  const [taskListDateRange, setTaskListDateRange] = useState<{ from: string; to: string }>({
    from: '',
    to: '',
  });
  const [createdDateRange, setCreatedDateRange] = useState<{
    from_created: string;
    to_created: string;
  }>({
    from_created: '',
    to_created: '',
  });

  const filters = [
    ...(category !== 'ALL' ? [{ key: 'category', value: category }] : []),
    ...(from && to
      ? [
          { key: 'from', value: from },
          { key: 'to', value: to },
        ]
      : []),
  ];
  //calendar
  const { data: calendarMeetingListData } = useQuery({
    queryKey: ['calendarMeetingList', dateRange, category],
    queryFn: () => calendarMeetingList({ page: 1, limit: 999, filters }),
    select: (data) => data?.data?.data?.result?.rows || [],
    enabled: !!dateRange,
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

  //today scheudle
  const { data: todayTaskListData = [], isLoading: isTodayTaskListLoading } = useQuery({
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

  const todayEventSchedules = useMemo(
    () =>
      todayTaskListData
        ?.filter((item: MeetingRawData) => String(item.category || '')?.toUpperCase() === 'EVENT')
        ?.map((item: MeetingRawData) => transformEventTaskToSchedule(item))
        ?.sort(
          (a: Schedule, b: Schedule) => moment(a.start).valueOf() - moment(b.start).valueOf(),
        ) || [],
    [todayTaskListData],
  );
  const { from: taskListFrom, to: taskListTo } = taskListDateRange;
  const { from_created, to_created } = createdDateRange;
  // const taskListFilters = [
  //   { key: 'category', value: 'TASK' },
  //   ...(taskListFrom && taskListTo
  //     ? [
  //       { key: 'from', value: taskListFrom },
  //       { key: 'to', value: taskListTo },
  //     ]
  //     : []),
  // ];
  // const { data: taskListData = [], isLoading: isTaskListLoading } = useQuery({
  //   queryKey: ['calendarMeetingListTaskList', taskListDateRange],
  //   queryFn: () => calendarMeetingList({ filters: taskListFilters }),
  //   select: (data) => data?.data?.data?.result?.rows || [],
  //   enabled: mainView === 'task-list' && !!taskListFrom && !!taskListTo,
  // });
  // const taskListSchedules = useMemo(
  //   () =>
  //     taskListData
  //       ?.map((item: MeetingRawData) => transformEventTaskToSchedule(item))
  //       ?.sort(
  //         (a: Schedule, b: Schedule) => moment(a.start).valueOf() - moment(b.start).valueOf(),
  //       ) || [],
  //   [taskListData],
  // );

  const miniCalendarDays = useMemo(() => {
    const start = miniCurrentDate.clone().startOf('month').startOf('week');
    const end = miniCurrentDate.clone().endOf('month').endOf('week');
    const days: { date: any; isCurrentMonth: boolean; isToday: boolean }[] = [];
    const cursor = start.clone();

    while (cursor.isSameOrBefore(end, 'day')) {
      days.push({
        date: cursor.clone(),
        isCurrentMonth: cursor.month() === miniCurrentDate.month(),
        isToday: cursor.isSame(moment(), 'day'),
      });
      cursor.add(1, 'day');
    }
    return days;
  }, [miniCurrentDate]);
  const miniMonthOptions = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  const miniYearOptions = useMemo(() => {
    const centerYear = miniCurrentDate.year();
    return Array.from({ length: 31 }, (_, index) => centerYear - 15 + index);
  }, [miniCurrentDate]);

  const { mutate: mutateSaveAccessToken } = useMutation({
    mutationKey: ['saveAccessToken'],
    mutationFn: saveAccessToken,
    onSuccess: () => queryClient.invalidateQueries(['getCalendarAccessToken'], { exact: true }),
    onSettled: () => navigate(window.location.pathname, { replace: true }),
  });

  useEffect(() => {
    const code = searchParams.get('code');
    const error = searchParams.get('error');
    const hasScope = searchParams.has('scope');
    const hasClientInfo = searchParams.has('client_info');
    if (error) {
      handleAlert({
        text: 'Calendar sync was cancelled.',
        type: 'warning',
      });
      navigate('/calendar?view=calendar', { replace: true });
      return;
    }
    if (code) {
      const type = hasScope ? 'google' : hasClientInfo ? 'outlook' : 'unknown';
      mutateSaveAccessToken({ type, token: code });
    }
  }, [searchParams]);

  useEffect(() => {
    const view = searchParams.get('view');
    if (view === 'task-list') {
      setMainView('task-list');
    } else if (view === 'calendar') {
      setMainView('calendar');
    }
  }, [searchParams]);

  const { mutateAsync: mutateEventTaskDelete, isPending: isDeleting } = useMutation({
    mutationFn: deleteEventAndTask,
    onSuccess: (data) => {
      const category = data?.data?.data?.result?.category?.toLowerCase();
      const newText = deleteMessages[category] || 'Item deleted successfully';
      handleAlert({ text: newText, type: 'success' });
    },
  });

  const { mutateAsync: mutateMeetingDelete, isPending: isMeetingDeleting } = useMutation({
    mutationFn: meetingDelete,
  });

  const toggle = () => {
    setModal(!modal);
    setEvent(null);
  };
  useEffect(() => {
    if (!calendarMeetingListData) return;

    if (calendarMeetingListData?.length === 0) {
      setSchedules([]);
      return;
    }

    const transformedSchedules = calendarMeetingListData?.map((item: MeetingRawData) =>
      transformEventTaskToSchedule(item),
    );

    setSchedules(transformedSchedules);
  }, [calendarMeetingListData]);
  useEffect(() => {
    setMiniPickerSelectedYear(miniCurrentDate.year());
  }, [miniCurrentDate]);
  // Disable automatic date range selection from the mini calendar so the user can choose themselves
  // useEffect(() => {
  //   setTaskListDateRange(getMonthDateRange(miniCurrentDate));
  // }, [miniCurrentDate]);
  useEffect(() => {
    if (mainView !== 'calendar') return;
    const timer = window.setTimeout(() => {
      childRef.current?.refreshCalendar?.();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [mainView]);

  const [assignMemberState, setAssignMemberState] = useState<{ open: boolean; schedule: any }>({
    open: false,
    schedule: null,
  });
  const [deleteConfirmState, setDeleteConfirmState] = useState<{ open: boolean; schedule: any }>({
    open: false,
    schedule: null,
  });

  const [selectedMembers, setSelectedMembers] = useState<any[]>([]);

  const { mutate: mutateAssignMembers, isPending: isAssigningMembers } = useMutation({
    mutationFn: assignMembers,
    onSuccess: () => {
      handleAlert({ text: 'Members assigned successfully', type: 'success' });
      setAssignMemberState({ open: false, schedule: null });
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingList'] });
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTodayEvents'] });
      queryClient.invalidateQueries({ queryKey: ['calendarMeetingListTaskList'] });
    },
    onError: (error: any) => {
      const errMsg = error?.response?.data?.error?.message || 'Failed to assign members';
      handleAlert({ text: errMsg, type: 'error' });
    },
  });

  const onOpenAssignMember = (schedule: any) => {
    const members = (schedule?.assignTo || []).map((m: any) => ({
      user_uuid: m.userId || m.user_uuid,
      email: m.email,
      name: m.name,
      type: m.type,
    }));
    setSelectedMembers(members);
    setAssignMemberState({ open: true, schedule });
  };

  const assignFormInstance = {
    watch: (key: string) => (key === 'members' ? selectedMembers : []),
    setValue: (key: string, value: any) => {
      if (key === 'members') setSelectedMembers(value);
    },
    formState: { errors: {} },
  };

  const onBeforeCreateSchedule = useCallback((event: any) => {
    const nowTs = Date.now();
    if (nowTs - lastCreateTriggerAtRef.current < 150) return;
    lastCreateTriggerAtRef.current = nowTs;

    setDetailsModal(null);
    if (suppressNextCreationRef.current) {
      suppressNextCreationRef.current = false;
      event?.guide?.clearGuideElement?.();
      return;
    }
    const startDate =
      typeof event?.start?.toDate === 'function' ? event.start.toDate() : event?.start;
    const start = moment(startDate);
    const now = moment();
    if (start.isBefore(now, 'day')) {
      event?.guide?.clearGuideElement?.();
      return;
    }

    event?.guide?.clearGuideElement?.();
    setModal(true);
    setEvent(event);
  }, []);

  const onBeforeUpdateSchedule = useCallback((event: any) => {
    const { schedule, changes } = event;
    if (changes?.start || changes?.end) {
      return;
    }

    const result = true;
    if (result) {
      childRef.current?.updateSchedule(schedule, changes);
    }

    setModal(true);
    setEvent(event);
  }, []);

  const onBeforeDeleteSchedule = useCallback(
    async (event: any) => {
      const { schedule } = event;
      const eventTaskId = schedule?._id || schedule?.id;

      const category = schedule?.raw?.category || schedule?.category;
      const referenceId = schedule?.raw?.referenceId || schedule?.referenceId;

      if (category !== 'TASK' && referenceId) {
        await mutateMeetingDelete(referenceId);
      }

      if (eventTaskId) {
        const response = await mutateEventTaskDelete({ eventTaskId });
        const result = response?.status === 200;

        if (result) {
          childRef.current?.deleteSchedule(schedule);
          queryClient.invalidateQueries({ queryKey: ['calendarMeetingList'], refetchType: 'all' });
          queryClient.invalidateQueries({
            queryKey: ['calendarMeetingListTodayEvents'],
            refetchType: 'all',
          });
          queryClient.invalidateQueries({
            queryKey: ['calendarMeetingListTaskList'],
            refetchType: 'all',
          });
        }
      }

      return true;
    },
    [mutateEventTaskDelete, mutateMeetingDelete, queryClient],
  );

  const formatCalendars = calendars.map((element) => ({
    ...colors?.find((element2) => element2?.id === element?.id),
    ...element,
  }));

  const handleCategoryFilter = (category: string) => setCategory(category);
  const handleTaskListDateFilterChange = (field: 'from' | 'to', value: string) => {
    setTaskListDateRange((prev) => {
      const next = { ...prev, [field]: value };
      if (next.from && next.to && next.from > next.to) {
        if (field === 'from') {
          next.to = value;
        } else {
          next.from = value;
        }
      }
      return next;
    });
  };
  const handleCreatedDateFilterChange = (field: 'from_created' | 'to_created', value: string) => {
    setCreatedDateRange((prev) => {
      const next = { ...prev, [field]: value };
      if (next.from_created && next.to_created && next.from_created > next.to_created) {
        if (field === 'from_created') {
          next.to_created = value;
        } else {
          next.from_created = value;
        }
      }
      return next;
    });
  };
  const getScheduleDate = (value: any) => {
    if (!value) return null;
    if (typeof value?.toDate === 'function') return value.toDate();
    return value instanceof Date ? value : new Date(value);
  };
  const openCustomDetailsPopup = useCallback((schedule: any) => {
    console.log(schedule, 'schedule????');

    setCopiedLink(false);
    setDetailsModal(schedule);
  }, []);

  const handleTodayTaskClick = useCallback(
    (schedule: Schedule) => {
      openCustomDetailsPopup(schedule);
    },
    [openCustomDetailsPopup],
  );

  const handleCopyLink = () => {
    if (!detailsModal?.raw?.referenceId && !detailsModal?.referenceId) return;
    const meetUrl = `${window.location.origin}/video-meet?meetCode=${detailsModal?.raw?.referenceId || detailsModal?.referenceId}`;
    navigator.clipboard.writeText(meetUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };
  const detailsStartDate = getScheduleDate(detailsModal?.start);
  const detailsEndDate = getScheduleDate(detailsModal?.end);
  const detailsTimezone = getScheduleTimezone(detailsModal?.raw || detailsModal);
  const detailsCategory = String(detailsModal?.raw?.category || '')?.toUpperCase();
  const isEvent = detailsCategory === 'EVENT';
  const loggedInUserTimezone = user?.settings?.operational_hours?.regional?.timezone?.value || '';
  const detailsRaw = detailsModal?.raw || detailsModal;
  const detailsStartInUserTimezone = formatDateTimeInTimezone(
    detailsRaw?.startTime || detailsRaw?.startUtc,
    loggedInUserTimezone,
  );
  const detailsEndInUserTimezone = formatDateTimeInTimezone(
    detailsRaw?.endTime || detailsRaw?.endUtc,
    loggedInUserTimezone,
  );
  const validAttendees = Array.isArray(detailsModal?.attendees)
    ? detailsModal?.attendees?.filter(
        (email: string): email is string => typeof email === 'string' && email.trim() !== '',
      )
    : [];

  console.log(validAttendees);

  const isExpired = detailsEndDate ? moment(detailsEndDate).isBefore(moment()) : false;
  const isOngoing =
    detailsStartDate && detailsEndDate
      ? moment().isSameOrAfter(moment(detailsStartDate)) &&
        moment().isBefore(moment(detailsEndDate))
      : false;
  const syncBigCalendarToDate = (targetDate: any) => {
    setMiniCurrentDate(targetDate.clone());
    childRef.current?.setCurrentDate(targetDate.toDate());
  };
  const handleMiniYearClick = () => {
    setMiniPickerSelectedYear(miniCurrentDate.year());
    setMiniPickerMode('year');
    setMiniPickerOpen((prev) => !prev);
  };
  const handleMiniMonthClick = () => {
    setMiniPickerSelectedYear(miniCurrentDate.year());
    setMiniPickerMode('month');
    setMiniPickerOpen((prev) => !prev);
  };
  const handleMiniYearSelect = (year: number) => {
    setMiniPickerSelectedYear(year);
    setMiniPickerMode('month');
  };
  const handleMiniMonthSelect = (monthIndex: number) => {
    const targetDate = miniCurrentDate
      .clone()
      .year(miniPickerSelectedYear)
      .month(monthIndex)
      .date(1);
    syncBigCalendarToDate(targetDate);
    setMiniPickerOpen(false);
  };
  const handleMiniDateClick = (targetDate: any) => {
    setMiniPickerOpen(false);
    syncBigCalendarToDate(targetDate);
    setMainView('calendar');
    setSearchParams((prev) => {
      prev.set('view', 'calendar');
      return prev;
    });
    const now = moment();
    const roundedMinute = now.minute() <= 30 ? 0 : 30;
    const startMoment = targetDate
      .clone()
      .hour(now.hour())
      .minute(roundedMinute)
      .second(0)
      .millisecond(0);
    const endMoment = startMoment.clone().add(1, 'hour');
    const asTzLikeDate = (dateValue: Date) => ({
      toDate: () => dateValue,
    });

    setDetailsModal(null);
    setEvent({
      start: asTzLikeDate(startMoment.toDate()),
      end: asTzLikeDate(endMoment.toDate()),
      isAllDay: false,
      triggerEventName: 'click',
    });
    setModal(true);
  };
  const isMiniDateDisabled = (targetDate: any) => targetDate.isBefore(moment(), 'day');

  const columns = useMemo(
    () => [
      {
        header: 'Created On',
        accessorKey: 'createdAt',
        cell: ({ row }: any) => {
          const createdAt = row.original?.createdAt;
          return (
            <div
              className="flex flex-col cursor-pointer"
              // onClick={() => handleTodayTaskClick(row.original)}
            >
              <span className="text-xs text-slate-600 dark:text-muted-foreground">
                {moment(createdAt).format('MMM DD, YYYY')}
              </span>
              <span className="text-[10px] text-slate-500 dark:text-muted-foreground uppercase">
                {moment(createdAt).format('hh:mm A')}
              </span>
            </div>
          );
        },
      },
      {
        header: 'Title',
        accessorKey: 'name',
        cell: ({ row }: any) => (
          <span
            className="min-w-0 truncate inline-block sm:max-w-25 xl:max-w-40 xxl:max-w-50 text-xs font-medium text-slate-900 dark:text-foreground cursor-pointer"
            // onClick={() => handleTodayTaskClick(row.original)}
          >
            {row.original.name}
          </span>
        ),
      },
      {
        header: 'Category',
        accessorKey: 'category',
        cell: ({ row }: any) => (
          <span
            className="text-xs text-slate-600 dark:text-muted-foreground cursor-pointer"
            // onClick={() => handleTodayTaskClick(row.original)}
          >
            {String(row.original?.category || '-')?.toUpperCase()}
          </span>
        ),
      },
      // {
      //   header: "Scheduled At",
      //   accessorKey: "startTime",
      //   cell: ({ row }: any) => {
      //     const date = row?.original?.startTime;
      //     return (
      //       <div className="flex flex-col">
      //         <span className="text-stone-900 dark:text-foreground">
      //           {moment(date).format("MMM D, YYYY")}
      //         </span>
      //         <span className="text-xs text-stone-500 dark:text-muted-foreground">
      //           {moment(date).format("hh:mm A")}
      //           {row?.original?.end &&
      //             row?.original?.raw?.category !== "TASK" &&
      //             ` - ${moment(row?.original?.end).format("hh:mm A")}`}
      //         </span>
      //       </div>
      //     );
      //   },
      // },
      {
        header: 'Scheduled At',
        accessorKey: 'startTimeLocal',
        cell: ({ row }: any) => {
          const start = getLocalScheduleMoment(row.original, 'start');
          const timezone = getScheduleTimezone(row.original);
          const isToday = start?.isSame(moment(), 'day');
          return (
            <div
              className="flex flex-col cursor-pointer"
              // onClick={() => handleTodayTaskClick(row.original)}
            >
              <span className="text-xs font-medium text-slate-700 dark:text-foreground">
                {start?.isValid() ? start.format('MMM DD, YYYY') : '-'}
              </span>
              <span className="text-[10px] text-slate-500 dark:text-muted-foreground">
                {start?.isValid() ? start.format('hh:mm A') : '-'}
                {timezone ? ` (${timezone})` : ''}
              </span>
              {isToday &&
                row.original.status !== 'COMPLETED' &&
                row.original.category === 'TASK' &&
                start?.isAfter(moment()) && <CountdownTimer targetDate={start.toISOString()} />}
            </div>
          );
        },
      },
      {
        header: 'Created By',
        accessorKey: 'createdById.name',
        cell: ({ row }: any) => (
          <span
            className="text-xs text-slate-600 dark:text-muted-foreground cursor-pointer"
            // onClick={() => handleTodayTaskClick(row.original)}
          >
            {row.original?.createdByDetails?.name || ''}
          </span>
        ),
      },
      {
        header: 'Source',
        // accessorKey: 'source',
        cell: ({ row }: any) => (
          <span className="text-xs text-slate-600 dark:text-muted-foreground capitalize ">
            {row.original?.source === 'CALENDAR' ? 'Meeting' : row?.original?.source?.toLowerCase()}
          </span>
        ),
      },
      {
        header: 'Assigned to',
        accessorKey: 'assignTo',
        cell: ({ row }: any) => {
          const assignTo = row?.original?.assignTo || [];
          return (
            <div className="flex items-center">
              {assignTo.length > 0 ? (
                <div className="flex -space-x-2.5 overflow-hidden">
                  {assignTo.slice(0, 4).map((member: any, i: number) => {
                    const name = member.name || member.email || 'Unknown';
                    return (
                      <CustomTooltip key={i} text={name} side="top">
                        <div className="w-8 h-8 flex items-center justify-center border border-white dark:border-white/10 rounded-full bg-slate-100 dark:bg-muted cursor-pointer shadow-sm">
                          <div className="w-full h-full flex items-center justify-center rounded-full border border-slate-300 dark:border-border bg-slate-50 dark:bg-muted text-slate-600 dark:text-muted-foreground text-[10px] font-bold uppercase">
                            {getInitials(name)}
                          </div>
                        </div>
                      </CustomTooltip>
                    );
                  })}
                  {assignTo.length > 4 && (
                    <div className="w-8 h-8 flex items-center justify-center border border-white dark:border-white/10 rounded-full bg-slate-100 dark:bg-muted shadow-sm">
                      <div className="w-full h-full flex items-center justify-center rounded-full border border-slate-300 dark:border-border bg-slate-200 dark:bg-muted text-slate-700 dark:text-foreground text-[10px] font-bold">
                        +{assignTo.length - 4}
                      </div>
                    </div>
                  )}
                </div>
              ) : row.original?.category === 'TASK' ? (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenAssignMember(row.original);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--primary)]/10 text-[var(--primary)] text-[11px] font-bold uppercase tracking-wider hover:bg-[var(--primary)]/20 transition-all active:scale-95 border border-[var(--primary)]/20"
                >
                  <Plus className="w-3 h-3" />
                  Assign
                </button>
              ) : (
                <span>--</span>
              )}
            </div>
          );
        },
      },
      {
        header: 'Status',
        accessorKey: '_id',
        cell: ({ row }: any) => {
          const isCompleted = row?.original?.status?.toUpperCase() === 'COMPLETED';
          const isPast = getLocalScheduleMoment(row?.original, 'start')?.isBefore(moment());
          const isOverdue = !isCompleted && isPast;

          return (
            <div>
              <span
                className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                  isCompleted
                    ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                    : isOverdue
                      ? 'bg-rose-50 text-rose-600 border border-rose-100'
                      : 'bg-amber-50 text-amber-600 border border-amber-100'
                }`}
              >
                {isCompleted ? 'Completed' : isOverdue ? 'Overdue' : 'Scheduled'}
              </span>
            </div>
          );
        },
      },
      // {
      //   id: 'makeCall',
      //   header: 'Make Call',
      //   cell: ({ row }: any) => {
      //     const schedule = row.original;
      //     if (schedule.mode !== 'CALL') return <span className="text-xs text-slate-400 dark:text-muted-foreground">--</span>;
      //     return (
      //       <button
      //         onClick={() => {
      //           if (schedule.contactPhone) {
      //             makeCall(schedule.contactPhone, {
      //               extraHeaders: [`X-ContactName: ${schedule.contactName || ' '}`],
      //             });
      //           } else {
      //             handleAlert({ text: 'Phone number not available', type: 'error' });
      //           }
      //         }}
      //         className="h-8 w-8 inline-flex items-center justify-center rounded-full bg-ucass-active-bg text-ucass-active hover:bg-ucass-active-bg transition-colors"
      //         title="Make Call"
      //       >
      //         <Phone className="h-4 w-4" />
      //       </button>
      //     );
      //   },
      // },
      {
        id: 'makeCall',
        header: 'Call',
        cell: ({ row }: any) => {
          const schedule = row.original;
          const isCompleted = schedule.status === 'COMPLETED';
          if (!schedule.details?.contactPhone)
            return <span className="text-xs text-slate-400 dark:text-muted-foreground">--</span>;

          const isDisabled = isCompleted || iamOnCall;

          return (
            <CustomTooltip
              text={isCompleted ? 'Task Completed' : iamOnCall ? 'Already on call' : 'Make Call'}
            >
              <button
                disabled={isDisabled}
                onClick={() => {
                  if (schedule.details?.contactPhone) {
                    makeCall(schedule?.details?.contactPhone, {
                      extraHeaders: [`X-ContactName: ${schedule?.details?.contactName || ' '}`],
                    });
                  } else {
                    handleAlert({ text: 'Phone number not available', type: 'error' });
                  }
                }}
                className={`cursor-pointer h-8 w-8 inline-flex items-center justify-center rounded-full transition-all shadow-sm ${
                  isDisabled
                    ? 'bg-slate-100 dark:bg-muted text-slate-400 dark:text-muted-foreground cursor-not-allowed opacity-60'
                    : 'bg-[var(--primary)]/10 text-[var(--primary)] hover:bg-[var(--primary)]/20 dark:hover:bg-[var(--primary)]/20 active:scale-90'
                }`}
              >
                <Phone className="h-4 w-4" />
              </button>
            </CustomTooltip>
          );
        },
      },
      {
        id: 'action',
        header: 'Actions',
        meta: { textAlign: 'right' },
        cell: ({ row }: any) => {
          const schedule = row.original;
          return (
            <div className="text-right" onClick={(e) => e.stopPropagation()}>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button className="h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-slate-100 dark:hover:bg-muted text-slate-500 dark:text-muted-foreground">
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-48">
                  <DropdownMenuItem
                    onClick={() => setDetailsModal(transformEventTaskToSchedule(schedule))}
                  >
                    <FileText className="mr-2 h-4 w-4" />
                    <span>View Details</span>
                  </DropdownMenuItem>

                  {schedule.details?.contactPhone && schedule?.status !== 'COMPLETED' && (
                    <DropdownMenuItem
                      disabled={iamOnCall}
                      onClick={() => {
                        console.log(schedule, 'scheduleschedule dropdown');
                        if (schedule.details?.contactPhone) {
                          makeCall(schedule.details.contactPhone, {
                            extraHeaders: [`X-ContactName: ${schedule.details.contactName || ' '}`],
                          });
                        } else {
                          handleAlert({ text: 'Phone number not available', type: 'error' });
                        }
                      }}
                    >
                      <Phone className="mr-2 h-4 w-4" />
                      <span>Make Call</span>
                    </DropdownMenuItem>
                  )}

                  {schedule.mode === 'VIDEO' && schedule?.referenceId && (
                    <DropdownMenuItem
                      onClick={() => {
                        if (schedule.referenceId) {
                          window.open(`/video-meet?meetCode=${schedule.referenceId}`, '_blank');
                        } else {
                          handleAlert({ text: 'Meeting code not available', type: 'error' });
                        }
                      }}
                    >
                      <Video className="mr-2 h-4 w-4 text-[var(--primary)]" />
                      <span>Join Meet</span>
                    </DropdownMenuItem>
                  )}

                  {schedule?.category === 'TASK' && (
                    <DropdownMenuItem
                      onClick={() =>
                        mutateUpdateStatus({
                          eventTaskId: schedule._id,
                          status: schedule.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED',
                        })
                      }
                    >
                      {schedule.status === 'COMPLETED' ? (
                        <>
                          <Circle className="mr-2 h-4 w-4" />
                          <span className="whitespace-nowrap">Mark as Uncompleted</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                          <span>Mark as Completed</span>
                        </>
                      )}
                    </DropdownMenuItem>
                  )}

                  <div className="h-px bg-slate-100 dark:bg-muted my-1" />
                  {schedule?.createdById === userId ? (
                    <>
                      {schedule?.status !== 'COMPLETED' ? (
                        <DropdownMenuItem
                          className=""
                          onClick={() => {
                            console.log(schedule, 'scheduleschedule');

                            setDetailsModal(null);
                            setModal(true);
                            setEvent({ schedule: schedule });
                          }}
                        >
                          <Pencil className="mr-2 h-4 w-4" />
                          <span>Reschedule</span>
                        </DropdownMenuItem>
                      ) : null}

                      <DropdownMenuItem
                        className="text-red-600 focus:text-red-600"
                        onClick={() => setDeleteConfirmState({ open: true, schedule })}
                      >
                        <Trash2 className="mr-2 h-4 w-4 text-red-600" />
                        <span>Delete</span>
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [
      mutateUpdateStatus,
      makeCall,
      onBeforeDeleteSchedule,
      setDetailsModal,
      handleTodayTaskClick,
      userId,
      sessions,
    ],
  );
  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-y-auto overflow-x-hidden p-3 lg:overflow-hidden">
      <div className="rounded-lg bg-white dark:bg-card border border-slate-200 dark:border-border overflow-visible lg:overflow-hidden">
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] min-h-[calc(100vh-88px)] overflow-visible lg:overflow-hidden">
          <aside className="border-r border-slate-200 dark:border-border bg-slate-50 dark:bg-muted p-4">
            <div className="relative mb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleMiniMonthClick}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card px-2 py-1 text-sm font-semibold text-slate-900 dark:text-foreground hover:bg-slate-100 dark:hover:bg-muted"
                  >
                    {miniCurrentDate.format('MMMM')}
                    <ChevronDown className="w-3.5 h-3.5 text-slate-600 dark:text-muted-foreground" />
                  </button>
                  <button
                    type="button"
                    onClick={handleMiniYearClick}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card px-2 py-1 text-sm font-semibold text-slate-900 dark:text-foreground hover:bg-slate-100 dark:hover:bg-muted"
                  >
                    {miniCurrentDate.format('YYYY')}
                    <ChevronDown className="w-3.5 h-3.5 text-slate-600 dark:text-muted-foreground" />
                  </button>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className="h-7 w-7 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card grid place-items-center hover:bg-slate-100 dark:hover:bg-muted cursor-pointer"
                    onClick={() => {
                      syncBigCalendarToDate(miniCurrentDate.clone().subtract(1, 'month'));
                      setMiniPickerOpen(false);
                    }}
                  >
                    <ArrowLeft className="w-4 h-4 text-slate-700 dark:text-foreground" />
                  </button>
                  <button
                    type="button"
                    className="h-7 w-7 rounded-md border border-slate-200 dark:border-border bg-white dark:bg-card grid place-items-center hover:bg-slate-100 dark:hover:bg-muted cursor-pointer"
                    onClick={() => {
                      syncBigCalendarToDate(miniCurrentDate.clone().add(1, 'month'));
                      setMiniPickerOpen(false);
                    }}
                  >
                    <ArrowRight className="w-4 h-4 text-slate-700 dark:text-foreground" />
                  </button>
                </div>
              </div>

              {miniPickerOpen && (
                <div className="absolute z-30 mt-2 w-full rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-lg">
                  {miniPickerMode === 'year' ? (
                    <div className="p-2">
                      <p className="px-1 pb-2 text-sm font-semibold text-slate-500 dark:text-muted-foreground  tracking-wide">
                        Select Year
                      </p>
                      <div className="grid grid-cols-3 gap-1 max-h-48 overflow-y-auto pr-1">
                        {miniYearOptions.map((year) => (
                          <button
                            key={year}
                            type="button"
                            onClick={() => handleMiniYearSelect(year)}
                            className={`cursor-pointer rounded-md px-2 py-1.5 text-sm font-medium transition ${
                              miniPickerSelectedYear === year
                                ? 'bg-[var(--primary)] text-primary-foreground'
                                : 'text-slate-700 dark:text-foreground hover:bg-slate-100 dark:hover:bg-muted'
                            }`}
                          >
                            {year}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="p-2">
                      <div className="mb-2 flex items-center justify-between">
                        <button
                          type="button"
                          onClick={() => setMiniPickerMode('year')}
                          className="cursor-pointer text-sm font-semibold text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground"
                        >
                          Change Year
                        </button>
                        <span className="text-sm font-semibold text-slate-800 dark:text-foreground">
                          {miniPickerSelectedYear}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {miniMonthOptions.map((monthName, monthIndex) => (
                          <button
                            key={monthName}
                            type="button"
                            onClick={() => handleMiniMonthSelect(monthIndex)}
                            className={`cursor-pointer rounded-md px-2 py-1.5 text-sm font-medium transition ${
                              miniCurrentDate.year() === miniPickerSelectedYear &&
                              miniCurrentDate.month() === monthIndex
                                ? 'bg-[var(--primary)] text-primary-foreground'
                                : 'text-slate-700 dark:text-foreground hover:bg-slate-100 dark:hover:bg-muted'
                            }`}
                          >
                            {monthName.slice(0, 3)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-7 gap-1 text-[11px] text-slate-500 dark:text-muted-foreground mb-2">
              {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                <span key={day} className="text-center font-medium">
                  {day}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1 mb-5">
              {miniCalendarDays.map((item) => {
                const isDisabled = isMiniDateDisabled(item.date);
                return (
                  <button
                    key={item.date.format('YYYY-MM-DD')}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => handleMiniDateClick(item.date)}
                    className={`h-7 w-7 rounded-full grid place-items-center text-xs transition ${
                      item.isToday
                        ? 'bg-[var(--primary)] text-primary-foreground font-semibold'
                        : item.isCurrentMonth
                          ? 'text-slate-800 dark:text-foreground'
                          : 'text-slate-400 dark:text-muted-foreground'
                    } ${
                      isDisabled
                        ? 'opacity-45 cursor-not-allowed'
                        : 'cursor-pointer hover:bg-[var(--primary)]/10 hover:text-[var(--primary)] dark:hover:text-[var(--primary)]'
                    }`}
                  >
                    {item.date.date()}
                  </button>
                );
              })}
            </div>

            <button
              onClick={() => {
                setMainView('task-list');
                setSearchParams((prev) => {
                  prev.set('view', 'task-list');
                  return prev;
                });
              }}
              className="mt-4 flex w-full items-center justify-between rounded-xl bg-[var(--primary)]  px-4 py-3 text-sm font-semibold text-primary-foreground shadow-lg transition-all hover:opacity-90 active:scale-95 cursor-pointer"
            >
              <span>Tasks List View</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <div className="flex items-center justify-between mb-3 mt-4">
              <p className="text-sm font-semibold text-slate-800 dark:text-foreground">Today Events</p>
              <span className="text-xs text-slate-500 dark:text-muted-foreground">{todayEventSchedules?.length || 0}</span>
            </div>
            <div className="space-y-2 max-h-[calc(100vh-474px)] overflow-y-auto pr-1">
              {todayEventSchedules?.map((schedule: Schedule) => {
                const itemCategory = String(schedule?.raw?.category || '')?.toUpperCase();
                const isEvent = itemCategory === 'EVENT';
                return (
                  <button
                    key={schedule.id}
                    type="button"
                    onClick={() => handleTodayTaskClick(schedule)}
                    className="w-full cursor-pointer rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-3.5 text-left hover:border-[var(--primary)] dark:hover:border-[var(--primary)] hover:shadow-md transition-all duration-200 group"
                  >
                    <div className="flex items-start gap-2">
                      {isEvent ? (
                        <CalendarClock className="w-4 h-4 mt-0.5 text-[var(--primary)] shrink-0" />
                      ) : (
                        <ListTodo className="w-4 h-4 mt-0.5 text-[var(--primary)] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-foreground truncate">
                          {schedule.title}
                        </p>
                        <p className="text-[11px] text-[var(--primary)]">
                          {moment(schedule.start).format('hh:mm A')} -{' '}
                          {moment(schedule.end).format('hh:mm A')}
                        </p>
                      </div>
                    </div>
                  </button>
                );
              })}
              {!isTodayTaskListLoading && todayEventSchedules?.length === 0 && (
                <div className="rounded-lg border border-dashed border-slate-300 dark:border-border p-3 text-xs text-slate-500 dark:text-muted-foreground text-center bg-white dark:bg-card">
                  No events for today.
                </div>
              )}
            </div>
          </aside>

          <section className="min-h-0 p-2">
            <div
              className={
                mainView === 'calendar' ? 'block h-auto lg:h-full' : 'hidden h-auto lg:h-full'
              }
            >
              <CustomTuiCalendar
                ref={childRef}
                {...{
                  schedules,
                  category,
                  showMenu: true,
                  showFilters: true,
                  handleCategoryFilter,
                  calendars: formatCalendars,
                  onBeforeCreateSchedule,
                  onBeforeUpdateSchedule,
                  onBeforeDeleteSchedule,
                  onEditSchedule: onBeforeUpdateSchedule,
                  onDeleteSchedule: onBeforeDeleteSchedule,
                  suppressNextCreationRef,
                  useInternalDetailsPopup: false,
                  onScheduleClick: ({ schedule }: { schedule: Schedule }) =>
                    openCustomDetailsPopup(schedule),
                  onCurrentDateChange: (currentDate: string) =>
                    setMiniCurrentDate(moment(currentDate, 'YYYY-MM-DD')),
                  onRangeChange: (range) => setDateRange(range),
                }}
              />
            </div>

            <div className={mainView === 'task-list' ? 'block p-1 pt-0' : 'hidden p-3'}>
              <div className="">
                <div className="flex flex-col sm:flex-row gap-4 sm:items-center sm:justify-between pb-1">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setMainView('calendar');
                          setSearchParams((prev) => {
                            prev.set('view', 'calendar');
                            return prev;
                          });
                        }}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-border hover:bg-slate-50 dark:hover:bg-muted transition cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4 text-slate-600 dark:text-muted-foreground" />
                      </button>
                      <h2 className="text-xl font-bold text-slate-900 dark:text-foreground tracking-tight">
                        Task Listing
                      </h2>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                    <Button
                      type="button"
                      onClick={() => {
                        setEvent({ category: 'task', start: new Date() });
                        setModal(true);
                      }}
                      className="cursor-pointer flex items-center justify-center gap-1.5 px-4 h-9 bg-[var(--primary)] hover:bg-[var(--primary)]/90 text-primary-foreground rounded-lg text-sm font-semibold shadow-sm transition-all"
                    >
                      <Plus className="w-4 h-4 shrink-0" />
                      <span>Add Task</span>
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowFilter(!showFilter)}
                      className="cursor-pointer flex items-center justify-center min-h-9 min-w-9 max-w-9 max-h-9 rounded-lg w-9 h-9 bg-white dark:bg-card border border-primary text-primary hover:bg-primary dark:hover:bg-primary hover:text-primary-foreground"
                    >
                      <FilterIcon className="w-5 h-5" />
                    </Button>

                    <div className="inline-flex h-11 items-center rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-1">
                      <button
                        type="button"
                        aria-label="List view"
                        title="List view"
                        onClick={() => setTaskViewMode('list')}
                        className={`cursor-pointer inline-flex h-9 w-9 items-center justify-center rounded-lg text-sm font-medium transition ${
                          taskViewMode === 'list'
                            ? 'bg-[var(--primary)] text-primary-foreground'
                            : 'text-slate-700 dark:text-foreground hover:bg-slate-100 dark:hover:bg-muted'
                        }`}
                      >
                        <List className="h-4 w-4 shrink-0" />
                      </button>
                      <button
                        type="button"
                        aria-label="Grid view"
                        title="Grid view"
                        onClick={() => setTaskViewMode('grid')}
                        className={`cursor-pointer inline-flex h-9 w-9 items-center justify-center rounded-lg text-sm font-medium transition ${
                          taskViewMode === 'grid'
                            ? 'bg-[var(--primary)] text-primary-foreground'
                            : 'text-slate-700 dark:text-foreground hover:bg-slate-100 dark:hover:bg-muted'
                        }`}
                      >
                        <LayoutGrid className="h-4 w-4 shrink-0" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* {isTaskListLoading && (
                <div className="rounded-xl border border-slate-200 dark:border-border bg-white dark:bg-card p-4 space-y-2">
                  <div className="h-10 bg-slate-100 dark:bg-muted rounded animate-pulse" />
                  <div className="h-10 bg-slate-100 dark:bg-muted rounded animate-pulse" />
                  <div className="h-10 bg-slate-100 dark:bg-muted rounded animate-pulse" />
                </div>
              )} */}
              {/* {!isTaskListLoading && taskListSchedules?.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-border bg-white dark:bg-card p-10 text-center text-slate-500 dark:text-muted-foreground">
                  No tasks found
                </div>
              )} */}
              {showFilter ? (
                <div className="flex flex-wrap items-center justify-end gap-3 pb-3">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 dark:text-muted-foreground">Created On:</span>
                    <div className="sm:h-11 flex flex-col sm:flex-row items-center gap-4 rounded-xl border border-slate-200 dark:border-border bg-slate-50/30 dark:bg-muted/30 px-4 py-1.5 sm:py-0 transition-all hover:border-[var(--primary)]/30 dark:hover:border-[var(--primary)]/30 hover:bg-white dark:hover:bg-card">
                      <div className="inline-flex items-center gap-2.5">
                        <label
                          className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-muted-foreground"
                          htmlFor="task-created-from-date"
                        >
                          From
                        </label>
                        <div
                          className="relative flex items-center gap-1 cursor-pointer"
                          onClick={(e) => {
                            const input = e.currentTarget.querySelector('input');
                            input?.showPicker?.();
                          }}
                        >
                          <input
                            id="task-created-from-date"
                            type="date"
                            value={from_created}
                            max={to_created}
                            onChange={(e) =>
                              handleCreatedDateFilterChange('from_created', e.target.value)
                            }
                            className="h-8 w-[95px] bg-transparent text-xs font-semibold text-slate-700 dark:text-foreground outline-none transition-all cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                          />
                          <CalendarClock className="h-4 w-4 text-[var(--primary)] pointer-events-none" />
                        </div>
                      </div>
                      <div className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-muted" />
                      <div className="inline-flex items-center gap-2.5">
                        <label
                          className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-muted-foreground"
                          htmlFor="task-created-to-date"
                        >
                          To
                        </label>
                        <div
                          className="relative flex items-center gap-1 cursor-pointer"
                          onClick={(e) => {
                            const input = e.currentTarget.querySelector('input');
                            input?.showPicker?.();
                          }}
                        >
                          <input
                            id="task-created-to-date"
                            type="date"
                            value={to_created}
                            min={from_created}
                            onChange={(e) =>
                              handleCreatedDateFilterChange('to_created', e.target.value)
                            }
                            className="h-8 w-[95px] bg-transparent text-xs font-semibold text-slate-700 dark:text-foreground outline-none transition-all cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                          />
                          <CalendarClock className="h-4 w-4 text-[var(--primary)] pointer-events-none" />
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-500 dark:text-muted-foreground">Schedule Date:</span>
                    <div className="sm:h-11 flex flex-col sm:flex-row items-center gap-4 rounded-xl border border-slate-200 dark:border-border bg-slate-50/30 dark:bg-muted/30 px-4 py-1.5 sm:py-0 transition-all hover:border-[var(--primary)]/30 dark:hover:border-[var(--primary)]/30 hover:bg-white dark:hover:bg-card">
                      <div className="inline-flex items-center gap-2.5">
                        <label
                          className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-muted-foreground"
                          htmlFor="task-from-date"
                        >
                          From
                        </label>
                        <div
                          className="relative flex items-center gap-1 cursor-pointer"
                          onClick={(e) => {
                            const input = e.currentTarget.querySelector('input');
                            input?.showPicker?.();
                          }}
                        >
                          <input
                            id="task-from-date"
                            type="date"
                            value={taskListFrom}
                            max={taskListTo}
                            onChange={(e) => handleTaskListDateFilterChange('from', e.target.value)}
                            className="h-8 w-[95px] bg-transparent text-xs font-semibold text-slate-700 dark:text-foreground outline-none transition-all cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                          />
                          <CalendarClock className="h-4 w-4 text-[var(--primary)] pointer-events-none" />
                        </div>
                      </div>
                      <div className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-muted" />
                      <div className="inline-flex items-center gap-2.5">
                        <label
                          className="text-[10px] font-bold uppercase tracking-widest text-slate-400 dark:text-muted-foreground"
                          htmlFor="task-to-date"
                        >
                          To
                        </label>
                        <div
                          className="relative flex items-center gap-1 cursor-pointer"
                          onClick={(e) => {
                            const input = e.currentTarget.querySelector('input');
                            input?.showPicker?.();
                          }}
                        >
                          <input
                            id="task-to-date"
                            type="date"
                            value={taskListTo}
                            min={taskListFrom}
                            onChange={(e) => handleTaskListDateFilterChange('to', e.target.value)}
                            className="h-8 w-[95px] bg-transparent text-xs font-semibold text-slate-700 dark:text-foreground outline-none transition-all cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0 [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:cursor-pointer"
                          />
                          <CalendarClock className="h-4 w-4 text-[var(--primary)] pointer-events-none" />
                        </div>
                      </div>
                    </div>
                  </div>

                  {(taskListFrom || taskListTo || from_created || to_created) && (
                    <button
                      type="button"
                      onClick={() => {
                        setTaskListDateRange({ from: '', to: '' });
                        setCreatedDateRange({ from_created: '', to_created: '' });
                      }}
                      className="h-11 inline-flex items-center gap-1.5 px-4 rounded-xl border border-slate-200 dark:border-border bg-slate-50 dark:bg-muted text-slate-600 dark:text-muted-foreground text-xs font-semibold hover:bg-slate-100 dark:hover:bg-muted hover:text-slate-900 dark:hover:text-foreground transition-all active:scale-95 cursor-pointer animate-fade-in"
                    >
                      <X className="w-3.5 h-3.5" />
                      Reset
                    </button>
                  )}
                </div>
              ) : null}

              <div className={taskViewMode === 'list' ? '' : 'hidden'}>
                <TableManager
                  {...{
                    columns,
                    fetcherKey: 'calendarMeetingListTaskList',
                    fetcherFn: calendarMeetingList,
                    onSuccess: (data: any) => {
                      setGridData(data?.data?.data?.result?.rows || []);
                    },
                    extraParams: {
                      filters: [
                        { key: 'category', value: 'TASK' },
                        ...(taskListFrom && taskListTo
                          ? [
                              { key: 'from', value: taskListFrom },
                              { key: 'to', value: taskListTo },
                            ]
                          : []),
                        ...(from_created && to_created
                          ? [
                              { key: 'from_created', value: from_created },
                              { key: 'to_created', value: to_created },
                            ]
                          : []),
                      ],
                    },
                    getRowClassName: (row: any) => {
                      const isNotCompleted = row.original?.status?.toUpperCase() !== 'COMPLETED';
                      if (isNotCompleted) {
                        return 'bg-ucass-active-bg/50 hover:bg-ucass-active-bg/50 transition-colors';
                      }
                      return 'hover:bg-slate-50/80 dark:hover:bg-muted/80 transition-colors';
                    },
                  }}
                />
              </div>
              {taskViewMode === 'grid' && (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 max-h-[calc(100vh-160px)] overflow-y-auto pr-1">
                  {gridData?.map((schedule: any) => {
                    const itemCategory = String(schedule?.category || '-')?.toUpperCase();
                    const isEventItem = itemCategory === 'EVENT';
                    return (
                      <div
                        key={schedule._id}
                        // type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          setDetailsModal(transformEventTaskToSchedule(schedule));
                        }}
                        className={`cursor-pointer rounded-xl border border-slate-200 dark:border-border  p-4 text-left hover:border-cyan-300 dark:hover:border-cyan-300 hover:shadow-sm transition ${schedule?.category === 'TASK' && schedule?.status?.toUpperCase() !== 'COMPLETED' ? 'bg-ucass-active-bg/50 hover:bg-ucass-active-bg/5' : ''}`}
                      >
                        <div className="mb-3 flex items-start justify-between gap-2">
                          <h3 className="text-sm font-semibold text-slate-900 dark:text-foreground line-clamp-2">
                            {schedule.name || ''}
                          </h3>

                          <div className="flex align-center gap-4">
                            {schedule.details?.contactPhone && (
                              <CustomTooltip text="Make Call">
                                <div
                                  className="cursor-pointer"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (schedule?.status === 'COMPLETED' || iamOnCall) {
                                      return;
                                    }

                                    if (schedule.details?.contactPhone) {
                                      makeCall(schedule.details.contactPhone, {
                                        extraHeaders: [
                                          `X-ContactName: ${schedule.details.contactName || ' '}`,
                                        ],
                                      });
                                    } else {
                                      handleAlert({
                                        text: 'Phone number not available',
                                        type: 'error',
                                      });
                                    }
                                  }}
                                >
                                  <Phone
                                    className={
                                      schedule?.status === 'COMPLETED' || iamOnCall
                                        ? 'w-4 h-4 text-emerald-600 shrink-0 opacity-30'
                                        : 'w-4 h-4 text-emerald-600 shrink-0 '
                                    }
                                  />
                                </div>
                              </CustomTooltip>
                            )}

                            <CustomTooltip
                              text={
                                schedule.status === 'COMPLETED'
                                  ? 'Mark as Uncompleted'
                                  : 'Mark as Completed'
                              }
                            >
                              <div
                                className="cursor-pointer"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  mutateUpdateStatus({
                                    eventTaskId: schedule._id,
                                    status:
                                      schedule.status === 'COMPLETED' ? 'PENDING' : 'COMPLETED',
                                  });
                                }}
                              >
                                {schedule.status === 'COMPLETED' ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                ) : (
                                  <Circle className="w-4 h-4 text-slate-400 dark:text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-600 transition-colors shrink-0" />
                                )}
                              </div>
                            </CustomTooltip>

                            {/* <DropdownMenuItem
                      
                      >
                        {schedule.status === 'COMPLETED' ? (
                          <>
                            <Circle className="mr-2 h-4 w-4" />
                            <span>Mark as Uncompleted</span>
                          </>
                        ) : (
                          <>
                            <CheckCircle2 className="mr-2 h-4 w-4" />
                            <span>Mark as Completed</span>
                          </>
                        )}
                      </DropdownMenuItem> */}

                            {isEventItem ? (
                              <CalendarClock className="w-4 h-4 text-sky-600 shrink-0" />
                            ) : (
                              <CustomTooltip text="Open Details">
                                <div
                                  className="cursor-pointer"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    handleTodayTaskClick(schedule);
                                  }}
                                >
                                  <ListTodo className="w-4 h-4 text-emerald-600 shrink-0" />
                                </div>
                              </CustomTooltip>
                            )}
                          </div>
                        </div>
                        <div className="space-y-2 text-xs text-slate-600 dark:text-muted-foreground">
                          <div>
                            <span className="font-medium text-slate-800 dark:text-foreground">Scheduled: </span>
                            {getLocalScheduleMoment(schedule, 'start')?.format(
                              'DD MMM YYYY hh:mm A',
                            ) || '-'}
                            {getScheduleTimezone(schedule)
                              ? ` (${getScheduleTimezone(schedule)})`
                              : ''}
                          </div>

                          <div>
                            <span className="font-medium text-slate-800 dark:text-foreground">Created: </span>
                            {moment(schedule?.createdAt).format('DD MMM YYYY')}
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                              isEventItem
                                ? 'bg-[var(--primary)]/10 text-[var(--primary)]'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}
                          >
                            {itemCategory}
                          </span>
                          {/* <span className="text-[11px] font-medium text-slate-500 dark:text-muted-foreground">
                            Open details
                          </span> */}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        {detailsModal && (
          <div
            className="fixed inset-0 z-[1200] bg-black/30 grid place-items-center p-4"
            onClick={() => setDetailsModal(null)}
          >
            <div
              className="w-full max-w-2xl rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border shadow-2xl overflow-hidden p-4 space-y-3"
              // className="w-full max-w-md rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border shadow-xl p-4 space-y-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-base font-semibold text-slate-900 dark:text-foreground">
                  {detailsModal?.title || detailsModal?.name}
                </h4>
                <button
                  type="button"
                  onClick={() => setDetailsModal(null)}
                  className="cursor-pointer rounded-md p-1 hover:bg-slate-100 dark:hover:bg-muted"
                  aria-label="Close details popup"
                >
                  <X className="w-4 h-4 text-slate-600 dark:text-muted-foreground shrink-0" />
                </button>
              </div>

              <div className="flex items-center gap-2 text-sm text-slate-700 dark:text-foreground">
                <CalendarClock className="w-4 h-4 text-slate-500 dark:text-muted-foreground shrink-0" />
                <span>
                  {detailsStartDate
                    ? moment(detailsStartDate).format('YYYY/MM/DD HH:mm')
                    : getLocalScheduleMoment(detailsModal, 'start')?.format('YYYY/MM/DD HH:mm') ||
                      '-'}
                  {isEvent && detailsEndDate
                    ? ` - ${moment(detailsEndDate).format('YYYY/MM/DD HH:mm')}`
                    : ''}
                  {detailsTimezone ? ` (${detailsTimezone})` : ''}
                  {detailsStartInUserTimezone
                    ? ` (Your time: ${detailsStartInUserTimezone}${
                        isEvent && detailsEndInUserTimezone ? ` - ${detailsEndInUserTimezone}` : ''
                      } ${loggedInUserTimezone})`
                    : ''}
                </span>
              </div>

              {/* {validAttendees?.length > 0 && (
                <div className="flex items-start gap-2">
                  <Users className="w-4 h-4 mt-0.5 text-slate-500 dark:text-muted-foreground shrink-0" />
                  <div className="flex flex-wrap gap-1 text-xs">
                    {validAttendees.map((email: string, idx: number) => (
                      <span key={`${email}-${idx}`} className="bg-slate-100 dark:bg-muted px-2 py-1 rounded">
                        {email}
                      </span>
                    ))}
                  </div>
                </div>
              )} */}

              {detailsModal?.raw?.assignTo?.length ? (
                <div className="flex items-start gap-2">
                  <Users className="w-4 h-4 mt-1 text-slate-500 dark:text-muted-foreground shrink-0" />

                  <div className="flex flex-wrap gap-2">
                    {detailsModal.raw.assignTo.map((item: any, idx: number) => (
                      <div
                        key={`${item?.userId}-${idx}`}
                        className="bg-slate-100 dark:bg-muted px-3 py-2 rounded-lg text-xs flex flex-col"
                      >
                        <span className="font-medium text-slate-800 dark:text-foreground">{item?.name || 'N/A'}</span>
                        <span className="text-slate-500 dark:text-muted-foreground text-[11px]">{item?.email || ''}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {detailsModal?.assignTo?.length ? (
                <div className="flex items-start gap-2">
                  <Users className="w-4 h-4 mt-1 text-slate-500 dark:text-muted-foreground shrink-0" />

                  <div className="flex flex-wrap gap-2">
                    {detailsModal.assignTo.map((item: any, idx: number) => (
                      <div
                        key={`${item?.userId}-${idx}`}
                        className="bg-slate-100 dark:bg-muted px-3 py-2 rounded-lg text-xs flex flex-col"
                      >
                        <span className="font-medium text-slate-800 dark:text-foreground">{item?.name || 'N/A'}</span>
                        <span className="text-slate-500 dark:text-muted-foreground text-[11px]">{item?.email || ''}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              <div className="flex items-center gap-2">
                <Tag className="w-4 h-4 text-slate-500 dark:text-muted-foreground shrink-0" />
                <span
                  className={`text-[11px] px-2 py-1 rounded font-semibold ${isEvent ? 'bg-sky-100 text-sky-700' : 'bg-emerald-100 text-emerald-700'}`}
                >
                  {detailsCategory || detailsModal?.category || '-'}
                </span>
              </div>

              {isEvent && detailsModal?.raw?.referenceId && !isExpired && (
                <div className="flex items-center justify-between gap-2">
                  <Link
                    to={`/video-meet?meetCode=${detailsModal?.raw?.referenceId}`}
                    target="_blank"
                  >
                    <button className="cursor-pointer inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-border px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-muted">
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      Join Meet
                    </button>
                  </Link>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-muted"
                  >
                    <Clipboard className="w-3.5 h-3.5 shrink-0" />
                    {copiedLink ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}

              {detailsModal?.category === 'EVENT' && detailsModal?.referenceId && (
                <div className="flex items-center justify-between gap-2">
                  <Link to={`/video-meet?meetCode=${detailsModal?.referenceId}`} target="_blank">
                    <button className="cursor-pointer inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-border px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-muted">
                      <Video className="w-3.5 h-3.5 shrink-0" />
                      Join Meet
                    </button>
                  </Link>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-muted"
                  >
                    <Clipboard className="w-3.5 h-3.5 shrink-0" />
                    {copiedLink ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}

              {detailsModal?.raw?.reminderMode?.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-foreground">
                  <Bell className="w-4 h-4 text-slate-500 dark:text-muted-foreground shrink-0" />
                  <span>
                    {Array.isArray(detailsModal?.raw?.reminderMode)
                      ? detailsModal?.raw?.reminderMode.join(', ')
                      : detailsModal?.raw?.reminderMode}
                  </span>
                </div>
              )}

              {detailsModal?.raw?.description || detailsModal?.description ? (
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-muted-foreground uppercase tracking-wider">
                    <FileText className="w-3.5 h-3.5 text-slate-400 dark:text-muted-foreground" />
                    <span>Description</span>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-muted border border-slate-100 dark:border-border p-4 min-h-[80px] max-h-[180px] overflow-y-auto custom-scrollbar flex items-start w-full">
                    <p className="text-slate-600 dark:text-muted-foreground text-sm leading-relaxed w-full text-left break-words whitespace-pre-wrap">
                      {detailsModal?.raw?.description || detailsModal?.description}
                    </p>
                  </div>
                </div>
              ) : null}

              {(detailsModal?.raw?.createdById === userId ||
                detailsModal?.createdById === userId) && (
                <div className="pt-2 border-t border-slate-200 dark:border-border flex items-center justify-between">
                  <button
                    type="button"
                    disabled={isExpired || isOngoing}
                    onClick={() => {
                      setDetailsModal(null);
                      setModal(true);
                      setEvent({ schedule: detailsModal });
                    }}
                    className="cursor-pointer inline-flex items-center gap-1 text-sm font-medium text-slate-700 dark:text-foreground hover:text-slate-900 dark:hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Pencil className="w-4 h-4 shrink-0" />
                    Reschedule
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteConfirmState({ open: true, schedule: detailsModal });
                      setDetailsModal(null);
                    }}
                    className="cursor-pointer inline-flex items-center gap-1 text-sm font-medium text-red-600 hover:text-red-700"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* {detailsDescriptionModal && (
          <div
            className="fixed inset-0 z-[1200] bg-black/40 grid place-items-center p-4 backdrop-blur-sm"
            onClick={() => setDetailsDescriptionModal(null)}
          >
            <div
              className="w-full max-w-2xl rounded-2xl bg-white dark:bg-card border border-slate-200 dark:border-border shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-6 py-4">
                <h4 className="text-xl font-bold text-slate-800 dark:text-foreground">
                  {detailsDescriptionModal?.name || ''}
                </h4>
                <button
                  type="button"
                  onClick={() => setDetailsDescriptionModal(null)}
                  className="cursor-pointer rounded-full p-2 hover:bg-slate-100 dark:hover:bg-muted text-slate-400 dark:text-muted-foreground hover:text-slate-600 dark:hover:text-muted-foreground transition"
                >
                  <X className="w-5 h-5 shrink-0" />
                </button>
              </div>

              <div className="h-px bg-slate-100 dark:bg-muted mx-6" />

              <div className="p-6">
                <div className="flex items-center gap-2 text-slate-500 dark:text-muted-foreground font-bold text-xs tracking-wider mb-4 uppercase">
                  <FileText className="w-4 h-4" />
                  Description
                </div>

                <div
                  className={`rounded-2xl bg-slate-50 dark:bg-muted border border-slate-100 dark:border-border p-8 min-h-[160px] flex ${detailsDescriptionModal?.description ? 'items-start' : 'items-center justify-center'}`}
                >
                  {detailsDescriptionModal?.description ? (
                    <p className="text-slate-600 dark:text-muted-foreground text-sm leading-relaxed w-full text-left">
                      {detailsDescriptionModal?.description}
                    </p>
                  ) : (
                    <p className="text-slate-400 dark:text-muted-foreground text-sm italic">No description available</p>
                  )}
                </div>

                <div className="flex justify-end pt-6">
                  <button
                    onClick={() => setDetailsDescriptionModal(null)}
                    className="px-8 py-2 rounded-lg border border-slate-200 dark:border-border text-slate-600 dark:text-muted-foreground font-bold hover:bg-slate-50 dark:hover:bg-muted transition"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )} */}

        <Dialog modal open={modal} onOpenChange={toggle}>
          <DialogContent className="max-h-[90vh] max-w-3xl w-full flex flex-col overflow-hidden p-6 bg-white dark:bg-card">
            <DialogTitle className="shrink-0">Schedule</DialogTitle>
            <ScheduleModal
              {...{
                toggle: toggle,
                event: event,
              }}
            />
          </DialogContent>
        </Dialog>

        <AssignMembersStandaloneModal
          formInstance={assignFormInstance}
          modalState={assignMemberState.open}
          setModalState={(open) => setAssignMemberState((prev) => ({ ...prev, open }))}
          handleSendInvite={(members: any) => {
            mutateAssignMembers({
              eventTaskId: assignMemberState.schedule?._id,
              members: members || selectedMembers,
            });
          }}
          type={SCHEDULEMEETING.task}
          isPending={isAssigningMembers}
        />

        <AlertConfirm
          open={deleteConfirmState.open}
          setOpen={(open) => setDeleteConfirmState((prev) => ({ ...prev, open }))}
          apiLoading={isDeleting || isMeetingDeleting}
          onConfirm={async () => {
            await onBeforeDeleteSchedule({ schedule: deleteConfirmState.schedule });
            setDeleteConfirmState({ open: false, schedule: null });
            if (detailsModal) setDetailsModal(null);
          }}
        />
      </div>
    </div>
  );
};

export default CalendarPage;
