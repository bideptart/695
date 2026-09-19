import { FilterIcon, PhoneIcon, VideocameraAdd } from '@/assets/icons';
import { useEffect, useMemo, useState } from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { notificationFilters, notificationIconLookup, notificationSources } from '../constants';
import { useNavigate } from 'react-router-dom';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useUser } from '@/hooks/use-user';
import { NOTIFICATION_TYPE_CONST } from '@/constants/common-const';
import moment from 'moment';
import { formatNotificationDate, handleAlert, removeEnvPrefix } from '@/lib/utils';
import Loader from '../../loader';
import { useQuery } from '@tanstack/react-query';
import { meetingList } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Icon as IconComponent } from '@/assets/icons/icon';
import { useDialpad } from '@/hooks/use-dialpad';
import { BellOff, Check, CheckCheck, ChevronRight, Trash2, X } from 'lucide-react';

const ALL_FILTER = notificationFilters?.[0];

/* Which day heading a notification falls under. The list arrives newest
   first, so consecutive items share a heading. */
const dayGroup = (createdAt: string) => {
  const date = moment(createdAt);
  if (!date.isValid()) return 'Earlier';
  const now = moment();
  if (date.isSame(now, 'day')) return 'Today';
  if (date.isSame(now.clone().subtract(1, 'day'), 'day')) return 'Yesterday';
  if (date.isAfter(now.clone().subtract(7, 'days'))) return 'This week';
  return 'Earlier';
};

/* Hidden notifications live in this browser only: the server has no delete,
   so the list would come back on the next refresh (and on another device).
   The panel says so, and every hidden item can be brought back. */
const hiddenKey = (uuid?: string) => `mcm.notifications.hidden.${uuid || 'me'}`;

const readHidden = (uuid?: string): string[] => {
  try {
    const raw = window.localStorage.getItem(hiddenKey(uuid));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
};

const writeHidden = (uuid: string | undefined, ids: string[]) => {
  try {
    /* Keep the newest few hundred: the list itself is capped, and an
       ever-growing key would outlive every notification in it. */
    window.localStorage.setItem(hiddenKey(uuid), JSON.stringify(ids.slice(-500)));
  } catch {
    /* A browser with storage blocked simply forgets on reload. */
  }
};

const NotificationContent = ({ setNotificationState }: { setNotificationState: any }) => {
  const { user } = useUser();
  const { makeCall } = useDialpad();
  const navigate = useNavigate();
  const { IS_ADMIN } = useCompanyFeatures();
  const {
    getNotifications,
    notificationArr = [],
    markReadNotification,
    notificationLoading,
    unreadCount = 0,
  } = useSocketEvents();

  const [notificationFilterValue, setNotificationFilterValue] = useState<any>(ALL_FILTER);
  /* The switch above the list: everything, or only what the bell is counting.
     It filters what is already loaded; nothing is fetched differently. */
  const [showUnreadOnly, setShowUnreadOnly] = useState(false);

  /* Read the moment you click. Marking read goes to the server over the
     socket and the list only refreshed about two seconds later, so a click
     looked like it did nothing. These ids are shown as read straight away;
     the server's answer replaces them when it lands. The call that marks
     them read is the same one as before. */
  const [locallyRead, setLocallyRead] = useState<Set<string>>(() => new Set());
  const [markedAll, setMarkedAll] = useState(false);

  const { data: ongoingMeetingData } = useQuery({
    queryKey: ['ongoingMeetingList', 'notification-content'],
    queryFn: () => meetingList({ listType: 'ongoing', page: 1, limit: 100 }),
  });
  const ongoingMeetingList =
    ongoingMeetingData?.data?.data?.result?.rows &&
    Array.isArray(ongoingMeetingData?.data?.data?.result?.rows)
      ? ongoingMeetingData?.data?.data?.result?.rows
      : [];

  useEffect(() => {
    getNotifications();
  }, []);

  /* Once the server's list shows nothing unread, "mark all" has landed; drop
     the local flag so anything that arrives afterwards shows as new. */
  useEffect(() => {
    if (markedAll && Array.isArray(notificationArr) && !notificationArr.some((n: any) => n?.unread)) {
      setMarkedAll(false);
    }
  }, [notificationArr]);

  const isUnread = (notification: any) =>
    Boolean(notification?.unread) && !markedAll && !locallyRead.has(notification?._id);

  const [hidden, setHidden] = useState<string[]>(() => readHidden(user?.uuid));
  const [lastHidden, setLastHidden] = useState<{ id: string; description: string } | null>(null);

  const all: any[] = Array.isArray(notificationArr) ? notificationArr : [];
  const hiddenSet = new Set(hidden);
  const hiddenHere = all.filter((n: any) => hiddenSet.has(String(n?._id))).length;
  const list: any[] = all.filter((n: any) => !hiddenSet.has(String(n?._id)));

  const filteredNotifications = useMemo(() => {
    const filterValues: string[] = notificationFilterValue?.value || ['all'];
    const byType =
      filterValues[0] === 'unread'
        ? list.filter(({ unread }) => unread)
        : filterValues[0] !== 'all'
          ? list.filter(({ type }) => filterValues.includes(type))
          : list;
    /* In the Unread view, something you have just clicked stays where it is
       (now shown as read) instead of vanishing from under the pointer. */
    return showUnreadOnly
      ? byType.filter((n: any) => n?.unread || locallyRead.has(n?._id))
      : byType;
  }, [list, notificationFilterValue, showUnreadOnly, locallyRead]);

  const loadedUnread = list.filter((n: any) => n?.unread).length;
  const pendingLocal = list.filter((n: any) => n?.unread && locallyRead.has(n?._id)).length;
  // The bell's number comes from the server; never show less than the list
  // can see, and take off what was clicked but not yet confirmed.
  const newCount = markedAll
    ? 0
    : Math.max(0, Math.max(Number(unreadCount) || 0, loadedUnread) - pendingLocal);

  const markOneRead = (notification: any) => {
    if (!isUnread(notification)) return;
    setLocallyRead((prev) => new Set(prev).add(notification?._id));
    markReadNotification(notification?._id);
  };


  const hide = (notification: any) => {
    const id = String(notification?._id || '');
    if (!id) return;
    const next = [...hidden.filter((value) => value !== id), id];
    setHidden(next);
    writeHidden(user?.uuid, next);
    setLastHidden({ id, description: String(notification?.description || 'Notification') });
    /* Hiding something unread would leave the bell counting it for ever. */
    if (isUnread(notification)) markOneRead(notification);
  };

  /* Clears the list on this device: every notification currently loaded is
     hidden at once, and "Show them" brings the lot back. */
  const hideAll = () => {
    const ids = (Array.isArray(notificationArr) ? notificationArr : [])
      .map((n: any) => String(n?._id || ''))
      .filter(Boolean);
    if (!ids.length) return;
    const next = [...new Set([...hidden, ...ids])];
    setHidden(next);
    writeHidden(user?.uuid, next);
    setLastHidden(null);
    if (newCount > 0) markAllRead();
  };

  const unhide = (ids: string[]) => {
    const next = hidden.filter((value) => !ids.includes(value));
    setHidden(next);
    writeHidden(user?.uuid, next);
    setLastHidden(null);
  };


  /* Stays open now. It used to close the window, so you never saw the list
     turn read. */
  const markAllRead = () => {
    markReadNotification('all');
    setMarkedAll(true);
    handleAlert({ text: 'All notifications marked as read.', type: 'success' });
  };

  const isFiltered = notificationFilterValue?.value?.[0] !== 'all';

  const tabClass = (active: boolean) =>
    `inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
      active ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
    }`;

  let lastGroup = '';

  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {/* Header: the title, and Close on the same line and centred with it.
          Close used to float in the window's corner on its own, off the
          title's line. */}
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <h2 className="text-[17px] font-semibold text-gray-900">Notifications</h2>
        <div className="flex items-center gap-1">
          {newCount > 0 ? (
            <button
              type="button"
              onClick={markAllRead}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-primary transition-colors hover:bg-primary/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <CheckCheck className="h-4 w-4" />
              Mark all as read
            </button>
          ) : null}
          {list.length ? (
            <button
              type="button"
              onClick={hideAll}
              title="Hide every notification on this device"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-medium text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            >
              <Trash2 className="h-4 w-4" />
              Clear all
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setNotificationState(false)}
            aria-label="Close notifications"
            className="flex size-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X className="h-[18px] w-[18px]" />
          </button>
        </div>
      </div>

      {/* Controls: All / Unread on the left, the type filter on the right. */}
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 pb-3 pt-3">
        <div
          role="tablist"
          aria-label="Show notifications"
          className="inline-flex items-center gap-0.5 rounded-lg bg-gray-100 p-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!showUnreadOnly}
            className={tabClass(!showUnreadOnly)}
            onClick={() => setShowUnreadOnly(false)}
          >
            All
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={showUnreadOnly}
            className={tabClass(showUnreadOnly)}
            onClick={() => setShowUnreadOnly(true)}
          >
            Unread
            {newCount > 0 ? (
              <span
                className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10.5px] font-semibold tabular-nums ${
                  showUnreadOnly ? 'bg-primary text-white' : 'bg-gray-200 text-gray-700'
                }`}
              >
                {newCount > 99 ? '99+' : newCount}
              </span>
            ) : null}
          </button>
        </div>

        <div className="flex min-w-0 items-center gap-1">
          {isFiltered ? (
            <button
              type="button"
              onClick={() => setNotificationFilterValue(ALL_FILTER)}
              aria-label={`Clear filter: ${notificationFilterValue?.label}`}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
          <DropdownMenu>
            {/* The button says what it is filtering by, so a filtered list is
                never mistaken for an empty inbox. */}
            <DropdownMenuTrigger
              className={`inline-flex h-8 min-w-0 max-w-[13rem] items-center gap-2 rounded-lg border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${
                isFiltered
                  ? 'border-primary/40 bg-primary/5 text-primary'
                  : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50 data-[state=open]:bg-gray-100'
              }`}
            >
              {isFiltered ? (
                <span className="flex h-4 w-4 shrink-0">{notificationFilterValue?.icon}</span>
              ) : (
                <FilterIcon className="h-4 w-4 shrink-0" />
              )}
              <span className="truncate">
                {isFiltered ? notificationFilterValue?.label : 'All types'}
              </span>
            </DropdownMenuTrigger>
            {/* Right-aligned under its button, with a tick on the current
                choice. It opened centred on the button, with a blue border,
                and hung past the window's edge. */}
            <DropdownMenuContent
              align="end"
              sideOffset={6}
              /* Capped and scrolling, and kept 16px inside the screen: all
                 eleven types at full height ran past the bottom of the page. */
              collisionPadding={16}
              className="z-[60] max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] w-60 overflow-y-auto rounded-xl border border-gray-200 bg-white p-1.5 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.25)]"
            >
              <DropdownMenuLabel className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                Show
              </DropdownMenuLabel>
              {notificationFilters?.map((filter: any) => {
                const active = notificationFilterValue?.label === filter?.label;
                return (
                  <DropdownMenuItem
                    key={filter?.label}
                    className={`flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-[13px] ${
                      active ? 'bg-primary/15 font-semibold text-primary' : 'text-gray-700'
                    }`}
                    onClick={() => setNotificationFilterValue(filter)}
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-gray-50">
                      <span className="flex h-4 w-4">{filter?.icon}</span>
                    </span>
                    <span className="flex-1 truncate">{filter?.label}</span>
                    {active ? <Check className="h-4 w-4 shrink-0 text-primary" /> : null}
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {lastHidden ? (
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 bg-gray-50 px-5 py-2 text-[12.5px] text-gray-600">
          <span className="truncate">Hidden on this device.</span>
          <button
            type="button"
            onClick={() => unhide([lastHidden.id])}
            className="shrink-0 font-semibold text-primary hover:underline"
          >
            Undo
          </button>
        </div>
      ) : null}
      {!lastHidden && hiddenHere > 0 ? (
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-2 text-[12.5px] text-gray-500">
          <span className="truncate">
            {hiddenHere} hidden on this device
          </span>
          <button
            type="button"
            onClick={() => unhide(hidden)}
            className="shrink-0 font-semibold text-primary hover:underline"
          >
            Show them
          </button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {notificationLoading && filteredNotifications?.length == 0 ? (
          <div className="flex h-full items-center justify-center">
            <Loader variant="blue" />
          </div>
        ) : filteredNotifications && filteredNotifications?.length > 0 ? (
          filteredNotifications?.map((notification: any) => {
            const unread = isUnread(notification);
            const group = dayGroup(notification?.createdAt);
            const showGroup = group !== lastGroup;
            lastGroup = group;

            const notificationtype =
              notification?.type === NOTIFICATION_TYPE_CONST.EVENT_REMINDER ||
              notification?.type === 'calendar_task'
                ? notification?.details?.category || NOTIFICATION_TYPE_CONST.EVENT
                : notification?.type;

            /* Where it came from: the product area that raised it, the
               caller for calls and texts when the record names one, and a
               link to that page. */
            const source = notificationSources[notification?.type];
            const sourceLabel =
              notification?.type === 'calendar_task' || notification?.type === NOTIFICATION_TYPE_CONST.EVENT_REMINDER
                ? notification?.details?.category === NOTIFICATION_TYPE_CONST.TASK
                  ? 'Calendar · Task'
                  : 'Calendar · Event'
                : source?.label || 'Notification';
            const senderRaw = ['sms', 'voicemail', 'voicemailgroup', 'missedcall'].includes(notification?.type)
              ? String(notification?.name || notification?.value || '').trim()
              : '';
            const sender = senderRaw && senderRaw.toUpperCase() !== 'INTERNAL' ? senderRaw : '';
            const sourceTo = source?.to && (!source.adminOnly || IS_ADMIN) ? source.to : undefined;
            const openSource = (event: React.MouseEvent) => {
              event.stopPropagation();
              if (!sourceTo) return;
              markOneRead(notification);
              setNotificationState(false);
              navigate(sourceTo);
            };
            const Icon =
              notificationIconLookup?.[notificationtype] || notificationIconLookup?.['default'];
            const eventStartTime =
              notification?.details?.startUtc &&
              (notification?.type === NOTIFICATION_TYPE_CONST.CALL_BACK_SCHEDULE ||
                notification?.details?.category === NOTIFICATION_TYPE_CONST.EVENT)
                ? moment.utc(notification?.details?.startUtc)
                : null;

            const eventEndTime =
              notification?.details?.endUtc &&
              notification?.details?.category === NOTIFICATION_TYPE_CONST.EVENT
                ? moment.utc(notification?.details?.endUtc)
                : null;

            const now = moment.utc();

            let actionIcon = null;
            let actionButton = null;

            const notificationChatId =
              notification?.chatId ||
              notification?.details?.chatId ||
              notification?.details?.meetingId ||
              notification?.value ||
              '';
            const matchedOngoingMeeting = notificationChatId
              ? ongoingMeetingList?.find(
                  (meeting: any) =>
                    meeting?.meetingId === notificationChatId ||
                    meeting?.chatId === notificationChatId ||
                    meeting?.meetingId === removeEnvPrefix(notificationChatId),
                )
              : null;
            const currentUserMember = matchedOngoingMeeting?.members?.find(
              (member: any) =>
                member?.userId === user?.uuid ||
                member?.user_uuid === user?.uuid ||
                member?.email === user?.user_info?.email,
            );
            const isCurrentUserJoined = currentUserMember?.joinStatus?.toUpperCase() === 'YES';
            const shouldShowJoinNowForInvite =
              notification?.type === 'meeting_invite' &&
              !!matchedOngoingMeeting &&
              !isCurrentUserJoined;
            // Call back schedule → show call icon if startUtc >= now
            if (
              notification?.type === NOTIFICATION_TYPE_CONST.CALL_BACK_SCHEDULE &&
              eventStartTime &&
              now.isSameOrAfter(eventStartTime)
            ) {
              actionIcon = (
                <button
                  type="button"
                  aria-label="Call back"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-green-100 text-green-600 transition-colors hover:bg-green-500 hover:text-white"
                  onClick={() => {
                    const number = String(notification?.value || '').trim();
                    if (!number) return;
                    const extraHeaders = notification?.didNumber
                      ? [`X-CallerId: ${notification?.didNumber}`]
                      : [];
                    makeCall(number, { extraHeaders });
                  }}
                >
                  <PhoneIcon className="w-4 h-4" />
                </button>
              );
            }

            // Event → show video icon only within start and end time
            if (
              notification?.details?.category === NOTIFICATION_TYPE_CONST.EVENT &&
              eventStartTime &&
              eventEndTime &&
              now.isBetween(eventStartTime, eventEndTime)
            ) {
              actionIcon = (
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ucass-primary-200 text-primary">
                  <VideocameraAdd className="w-5 h-5" />
                </span>
              );
            }

            if (shouldShowJoinNowForInvite) {
              actionButton = (
                <Button
                  variant="outline"
                  className="min-h-8 h-8 px-3 text-xs text-primary border-primary bg-white hover:bg-primary/10 hover:text-primary"
                  onClick={(e) => {
                    e.stopPropagation();
                    markReadNotification(notification?._id);
                    setNotificationState(false);
                    window.open(`/video-meet?meetCode=${matchedOngoingMeeting?.meetingId}`);
                  }}
                >
                  <IconComponent name="VideoIcon" className="w-4 h-4" />
                  Join Now
                </Button>
              );
            }

            return (
              <div key={notification?._id}>
                {showGroup ? (
                  <p className="px-2 pb-1.5 pt-4 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                    {group}
                  </p>
                ) : null}
                {/* One row per notification. Unread: a faint blue wash, darker
                    text and a dot on the right. Read: plain white. Clicking an
                    unread row (or pressing Enter on it) marks it read at once. */}
                <div
                  role="button"
                  tabIndex={0}
                  aria-label={`${unread ? 'Unread: ' : ''}${sourceLabel}${sender ? ` from ${sender}` : ''}: ${notification?.description || 'Notification'}`}
                  onClick={() => markOneRead(notification)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      markOneRead(notification);
                    }
                  }}
                  className={`group/notif relative mb-1.5 flex w-full cursor-pointer items-start gap-3.5 rounded-xl px-3.5 py-3.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary ${
                    unread ? 'bg-primary/[0.05] hover:bg-primary/[0.09]' : 'bg-white hover:bg-gray-50'
                  }`}
                >
                  <div
                    aria-hidden="true"
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border p-2 ${
                      unread ? 'border-primary/20 bg-white' : 'border-gray-200 bg-gray-50'
                    }`}
                  >
                    {Icon ? <div className="flex h-[18px] w-[18px]">{Icon}</div> : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    {/* Room to read: a looser line height and a clear gap
                        before the time, which is set smaller and lighter so the
                        message is what the eye lands on. */}
                    <p className="mb-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] leading-[1.4]">
                      <span
                        className={`inline-flex h-[20px] items-center rounded-md px-1.5 font-semibold ${
                          unread ? 'bg-primary/10 text-primary' : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {sourceLabel}
                      </span>
                      {sender ? (
                        <span className="min-w-0 truncate text-gray-500">
                          from <span className="font-medium tabular-nums text-gray-700">{sender}</span>
                        </span>
                      ) : null}
                    </p>
                    <p
                      className={`break-words text-[13px] leading-[1.5] ${
                        unread ? 'font-medium text-gray-900' : 'text-gray-600'
                      }`}
                    >
                      {notification?.description}
                    </p>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] tabular-nums text-gray-400">
                      <span>{formatNotificationDate(notification?.createdAt)}</span>
                      {sourceTo ? (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={openSource}
                            className="inline-flex items-center gap-0.5 rounded font-medium text-primary hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
                          >
                            Open {source?.page}
                            <ChevronRight className="h-3 w-3" />
                          </button>
                        </>
                      ) : null}
                    </p>
                    {actionButton ? <div className="pt-2">{actionButton}</div> : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <button
                      type="button"
                      aria-label="Hide this notification"
                      title="Hide this notification on this device"
                      onClick={(e) => {
                        e.stopPropagation();
                        hide(notification);
                      }}
                      className="flex size-6 items-center justify-center rounded-md text-gray-400 opacity-0 transition-opacity hover:bg-gray-100 hover:text-gray-700 focus-visible:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary group-hover/notif:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                    {unread ? (
                      <span
                        className="mt-1.5 h-2 w-2 rounded-full bg-primary"
                        aria-hidden="true"
                        title="Unread"
                      />
                    ) : null}
                    {actionIcon}
                  </div>
                </div>
              </div>
            );
          })
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-12 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-gray-100 text-gray-400">
              {showUnreadOnly ? <CheckCheck className="h-6 w-6" /> : <BellOff className="h-6 w-6" />}
            </span>
            <div>
              <p className="text-[14px] font-semibold text-gray-900">
                {showUnreadOnly ? "You're all caught up" : 'No notifications'}
              </p>
              <p className="mt-1 text-[12.5px] text-gray-500">
                {isFiltered
                  ? `Nothing under ${notificationFilterValue?.label}${showUnreadOnly ? ' that is unread' : ''}.`
                  : showUnreadOnly
                    ? 'New notifications will show up here.'
                    : 'When something needs your attention, it will show up here.'}
              </p>
            </div>
            {isFiltered ? (
              <button
                type="button"
                onClick={() => setNotificationFilterValue(ALL_FILTER)}
                className="text-[12.5px] font-medium text-primary hover:underline"
              >
                Show all types
              </button>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
};

export default NotificationContent;
