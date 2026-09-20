import type { DialpadSession } from '@/context/dialpad-context';
import { useDialpad } from '@/hooks/use-dialpad';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useUser } from '@/hooks/use-user';
import CustomAvatar from '@/components/custom/custom-avatar';
import { handleAlert } from '@/lib/utils';
import { getUserList } from '@/services/api';
import { useQuery } from '@tanstack/react-query';
import { AsYouType, parsePhoneNumber } from 'libphonenumber-js/max';
import { ChevronLeft, Delete, Phone, Search, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { KEYPAD_KEYS, MAX_DIAL_LENGTH } from '../constants';
import { getDialpadSessionDisplayInfo } from '../session-display';
import DialpadKeypad from './dialpad-keypad';

/* ---------------------------------------------------------------------------
 * Add a call — rebuilt 20 Sep 2026 to work like a phone.
 *
 * What it was: a thin text box with a small "person +" icon tucked in the
 * corner. No number keys, nothing that looked like a Call button, and no word
 * anywhere about the call you were already on going to hold. People typed a
 * number and then hunted for what to press.
 *
 * What it is now: a keypad with a green Call button, and a People tab for
 * dialling a colleague by name. The plumbing underneath is untouched — a
 * "speak first" consult call before a merge, or add-call-conf when the call is
 * already a conference.
 * ------------------------------------------------------------------------- */

type AddUserListItem = {
  uuid: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  extension?: string;
  profile?: string | null;
};

type DialpadAddUserMode = 'conference' | 'pre-conference';

type DialpadAddUserListProps = {
  onBack: () => void;
  session: DialpadSession | null;
  mode: DialpadAddUserMode;
};

const getUserDisplayName = (user: AddUserListItem) => {
  const fullName = `${user.first_name || ''} ${user.last_name || ''}`.trim();
  return fullName || user.email || 'Unknown User';
};

const normalizeNumber = (value?: string | null) => (value || '').replace(/\s+/g, '').trim();

const isFeatureCode = (value: string) => value.startsWith('*') || value.startsWith('#');

const sanitizeExternalDialInput = (value: string): string =>
  String(value || '')
    .replace(/[^0-9*#+]/g, '')
    .slice(0, MAX_DIAL_LENGTH);

const formatExternalDialInput = (value: string): string => {
  const trimmedValue = value.trim();
  const typedDigits = value.replace(/\D/g, '');

  // Keep short entries and feature codes untouched (usually extension/internal dialing).
  if (!trimmedValue || typedDigits.length <= 4 || isFeatureCode(trimmedValue)) {
    return value;
  }

  const hasExplicitCountryCode = trimmedValue.startsWith('+');
  const normalizedPhone = `+${typedDigits}`;
  const candidates = hasExplicitCountryCode
    ? [normalizedPhone]
    : [normalizedPhone, `+1${typedDigits}`];

  for (const candidate of candidates) {
    try {
      const parsed = parsePhoneNumber(candidate);
      if (parsed?.country) return parsed.formatInternational();
    } catch {
      // no-op
    }
  }

  for (const candidate of candidates) {
    try {
      const asYouTypeValue = new AsYouType().input(candidate);
      if (asYouTypeValue) return asYouTypeValue;
    } catch {
      // no-op
    }
  }

  return value;
};

const normalizeTargetForMatch = (value?: string | null) => {
  const normalizedValue = normalizeNumber(value).toLowerCase();
  if (!normalizedValue) return '';

  const withoutSipPrefix = normalizedValue.startsWith('sip:')
    ? normalizedValue.slice(4)
    : normalizedValue;
  const userPart = withoutSipPrefix.split('@')[0] || '';
  if (!userPart) return '';

  if (/^\+?\d+$/.test(userPart)) {
    return userPart.replace(/^\+/, '');
  }

  return userPart;
};

const isSessionLive = (session: DialpadSession) =>
  !['ended', 'failed'].includes(String(session.status || '').toLowerCase());

const DialpadAddUserList = ({ onBack, session, mode }: DialpadAddUserListProps) => {
  const { socketEventsManager } = useSocketEvents();
  const { user } = useUser();
  const { handleTransfer, sessions } = useDialpad();
  const [externalNumber, setExternalNumber] = useState('');
  const formattedExternalNumber = formatExternalDialInput(externalNumber);
  const [addedUserIds, setAddedUserIds] = useState<Record<string, boolean>>({});
  const [addedTargets, setAddedTargets] = useState<Record<string, boolean>>({});
  const [tab, setTab] = useState<'keypad' | 'people'>('keypad');
  const [peopleSearch, setPeopleSearch] = useState('');

  const isConferenceMode = mode === 'conference';
  const sessionStatus = String(session?.status || '').toLowerCase();
  const conferenceId = String(session?.conferenceData?.conference_id || '').trim();
  const canAddToConference = isConferenceMode && Boolean(conferenceId);
  const currentCallName = getDialpadSessionDisplayInfo(session).contactName;

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['dialpadConferenceAddUserList'],
    queryFn: () => getUserList({ page: 1, limit: 99999999, displayType: 'dropdown' }),
    select: (response: any) => (response?.data?.data?.result?.rows || []) as AddUserListItem[],
  });

  const usersWithExtension = useMemo(
    () => users.filter((listUser) => Boolean(listUser?.uuid && listUser?.extension)),
    [users],
  );
  const visibleUsers = useMemo(() => {
    const query = peopleSearch.trim().toLowerCase();
    if (!query) return usersWithExtension;
    return usersWithExtension.filter((listUser) =>
      `${getUserDisplayName(listUser)} ${listUser.extension || ''}`.toLowerCase().includes(query),
    );
  }, [peopleSearch, usersWithExtension]);
  const firstUserIdByTarget = useMemo(() => {
    const nextMap = new Map<string, string>();
    usersWithExtension.forEach((listUser) => {
      const normalizedTarget = normalizeNumber(listUser.extension);
      if (!normalizedTarget || nextMap.has(normalizedTarget)) return;
      nextMap.set(normalizedTarget, listUser.uuid);
    });
    return nextMap;
  }, [usersWithExtension]);
  const userListTargetSet = useMemo(
    () =>
      new Set(
        usersWithExtension
          .map((listUser) => normalizeTargetForMatch(listUser.extension))
          .filter(Boolean),
      ),
    [usersWithExtension],
  );
  const conferenceMemberTargetSet = useMemo(() => {
    const members = Array.isArray(session?.conferenceData?.conference_members)
      ? session.conferenceData.conference_members
      : [];
    const nextSet = new Set<string>();

    members.forEach((member: any) => {
      if (member?.left) return;

      const normalizedUserNumber = normalizeNumber(member?.number);
      const normalizedExtension = normalizeNumber(member?.extension);
      if (normalizedUserNumber) nextSet.add(normalizedUserNumber);
      if (normalizedExtension) nextSet.add(normalizedExtension);
    });

    return nextSet;
  }, [session?.conferenceData?.conference_members]);
  const liveSessions = useMemo(
    () => Object.values(sessions).filter((liveSession) => isSessionLive(liveSession)),
    [sessions],
  );
  const activeSessionTargetSet = useMemo(() => {
    const nextSet = new Set<string>();
    liveSessions.forEach((liveSession) => {
      const normalizedRemoteNumber = normalizeNumber(liveSession.remoteNumber);
      const normalizedExtension = normalizeNumber(liveSession.extension);
      if (normalizedRemoteNumber) nextSet.add(normalizedRemoteNumber);
      if (normalizedExtension) nextSet.add(normalizedExtension);
    });
    return nextSet;
  }, [liveSessions]);

  const sanitizedExternalNumber = sanitizeExternalDialInput(externalNumber);
  const normalizedExternalNumber = normalizeNumber(sanitizedExternalNumber);
  const effectiveExternalTarget = normalizedExternalNumber;
  const isExternalNumberValid = effectiveExternalTarget.length >= 3;
  const showDuplicateTargetAlert = () => {
    handleAlert({
      text: 'This extension or number already exists in the list or was already added.',
      type: 'error',
    });
  };

  useEffect(() => {
    setExternalNumber('');
    setAddedUserIds({});
    setAddedTargets({});
  }, [session?.id, mode]);

  useEffect(() => {
    if (!['ended', 'failed'].includes(sessionStatus)) return;
    setExternalNumber('');
    setAddedUserIds({});
    setAddedTargets({});
  }, [sessionStatus]);

  const handleConferenceAddUser = (
    number: string,
    options?: { clearInput?: boolean; markAddedUserId?: string },
  ) => {
    const normalizedTarget = normalizeNumber(number);
    if (!normalizedTarget || !canAddToConference) return;

    const firstUserIdForTarget = firstUserIdByTarget.get(normalizedTarget) || '';
    const isDuplicateTargetInList = Boolean(
      options?.markAddedUserId &&
      firstUserIdForTarget &&
      firstUserIdForTarget !== options.markAddedUserId,
    );
    const isAlreadyAdded =
      Boolean(addedTargets[normalizedTarget]) || conferenceMemberTargetSet.has(normalizedTarget);

    if (isDuplicateTargetInList || isAlreadyAdded) {
      showDuplicateTargetAlert();
      return;
    }

    const sipUser = String(
      user?.user_info?.extension || user?.sip_credentials?.extension || '',
    ).trim();
    const domain = String(user?.sip_credentials?.domain || user?.user_info?.domain || '').trim();

    socketEventsManager?.emit('add-call-conf', {
      data: {
        confId: conferenceId,
        sipUser,
        newcall: normalizedTarget,
        domain,
      },
    });

    const markAddedUserId = options?.markAddedUserId;
    if (markAddedUserId) {
      setAddedUserIds((previousState) => ({
        ...previousState,
        [markAddedUserId]: true,
      }));
    }

    setAddedTargets((previousState) => ({
      ...previousState,
      [normalizedTarget]: true,
    }));

    if (options?.clearInput) {
      setExternalNumber('');
    }
  };

  const isDuplicateExternalPreConferenceTarget = (target: string) => {
    if (!target) return false;
    return userListTargetSet.has(target) || activeSessionTargetSet.has(target);
  };

  const isDuplicateInternalPreConferenceTarget = (target: string) => {
    if (!target) return false;
    return activeSessionTargetSet.has(target);
  };

  const handlePreConferenceSpeakFirst = (
    target: string,
    options?: { markAddedUserId?: string; clearInput?: boolean; source?: 'internal' | 'external' },
  ) => {
    const normalizedTarget = normalizeNumber(target);
    if (!normalizedTarget) return;

    const firstUserIdForTarget = firstUserIdByTarget.get(normalizedTarget) || '';
    const isDuplicateTargetInList = Boolean(
      options?.markAddedUserId &&
      firstUserIdForTarget &&
      firstUserIdForTarget !== options.markAddedUserId,
    );

    const isDuplicateBySource =
      options?.source === 'external'
        ? isDuplicateExternalPreConferenceTarget(normalizedTarget)
        : isDuplicateInternalPreConferenceTarget(normalizedTarget);

    if (isDuplicateTargetInList || isDuplicateBySource) {
      showDuplicateTargetAlert();
      return;
    }

    handleTransfer('speak_first', normalizedTarget);
    if (options?.clearInput) {
      setExternalNumber('');
    }
    onBack();
  };

  const handleExternalAction = () => {
    if (!isExternalNumberValid) return;

    if (isConferenceMode) {
      handleConferenceAddUser(effectiveExternalTarget, { clearInput: true });
      return;
    }

    handlePreConferenceSpeakFirst(effectiveExternalTarget, {
      clearInput: true,
      source: 'external',
    });
  };

  const callButtonLabel = isConferenceMode ? 'Add to conference' : 'Call';
  const isCallButtonDisabled = isConferenceMode
    ? !isExternalNumberValid || !canAddToConference
    : !isExternalNumberValid;

  return (
    <div className="flex h-full min-h-0 flex-col w-full">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="flex items-center gap-1 rounded-full bg-white px-2 py-1 text-[11px] font-semibold text-[#2d466b] transition max-[380px]:px-1.5 max-[380px]:py-0.5 max-[380px]:text-[10px] sm:px-2.5 sm:py-1.5 sm:text-xs md:text-[13px] hover:bg-[#edf3ff]"
        >
          <ChevronLeft className="h-3.5 w-3.5 max-[380px]:h-3 max-[380px]:w-3 sm:h-4 sm:w-4" />
          Back
        </button>
        <p className="truncate text-[12px] font-semibold text-[#1f2f47] sm:text-[13px]">
          {isConferenceMode ? 'Add to conference' : 'Add a call'}
        </p>
      </div>

      {/* Said before anything is dialled, because the phone really does hold
          the first person the moment the new call starts ringing. */}
      <p className="mt-1 text-[10px] font-medium text-[#6f809a] sm:text-[11px]">
        {isConferenceMode
          ? 'The new person is rung and joins the conference when they answer.'
          : `Your call with ${currentCallName} goes on hold while the new call rings. Merge them afterwards to talk to both.`}
      </p>

      <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl bg-[#eef3fa] p-1">
        {(
          [
            ['keypad', 'Keypad'],
            ['people', 'People'],
          ] as const
        ).map(([tabValue, tabLabel]) => (
          <button
            key={tabValue}
            type="button"
            onClick={() => setTab(tabValue)}
            className={`rounded-lg px-2 py-1 text-[12px] font-semibold transition ${
              tab === tabValue ? 'bg-white text-[#1f2f47] shadow-sm' : 'text-[#6f809a]'
            }`}
          >
            {tabLabel}
          </button>
        ))}
      </div>

      {tab === 'keypad' ? (
        <div className="mt-2 flex min-h-0 flex-1 flex-col">
          <div className="flex items-center gap-1.5 rounded-xl border border-[#d2ddef] bg-white px-2 py-1.5">
            <input
              value={formattedExternalNumber}
              onChange={(event) => setExternalNumber(sanitizeExternalDialInput(event.target.value))}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                event.preventDefault();
                handleExternalAction();
              }}
              inputMode="tel"
              autoFocus
              placeholder="Enter number"
              aria-label="Number to call"
              className="min-w-0 flex-1 bg-transparent text-center text-[18px] font-semibold tracking-[0.02em] text-[#1f2f47] outline-none placeholder:text-[15px] placeholder:font-medium placeholder:tracking-normal placeholder:text-[#90a0b8] sm:text-[20px]"
            />
            <button
              type="button"
              onClick={() => setExternalNumber((previous) => previous.slice(0, -1))}
              disabled={!externalNumber}
              title="Delete the last digit"
              aria-label="Delete the last digit"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#6f809a] transition hover:bg-[#edf3ff] disabled:opacity-40"
            >
              <Delete className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-2">
            <DialpadKeypad
              keys={KEYPAD_KEYS}
              wide
              onPressKey={(value) =>
                setExternalNumber((previous) => sanitizeExternalDialInput(previous + value))
              }
            />
          </div>

          <button
            type="button"
            disabled={isCallButtonDisabled}
            onClick={handleExternalAction}
            className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#1f9d55] px-3 py-2.5 text-[14px] font-semibold text-white transition hover:bg-[#1b8a4b] disabled:cursor-not-allowed disabled:bg-ucass-active-bg disabled:text-[#93a3bb]"
          >
            {isConferenceMode ? <UserPlus className="h-4 w-4" /> : <Phone className="h-4 w-4" />}
            {callButtonLabel}
          </button>

          {isConferenceMode && !canAddToConference ? (
            <p className="mt-1 text-[10px] font-medium text-[#9a6270] sm:text-[11px]">
              Conference is unavailable for this session.
            </p>
          ) : !isExternalNumberValid ? (
            <p className="mt-1 text-center text-[10px] font-medium text-[#8394ad] sm:text-[11px]">
              Type at least three digits.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="mt-2 flex min-h-0 flex-1 flex-col">
          <div className="flex items-center gap-1.5 rounded-xl border border-[#d2ddef] bg-white px-2 py-1.5">
            <Search className="h-3.5 w-3.5 shrink-0 text-[#90a0b8]" />
            <input
              value={peopleSearch}
              onChange={(event) => setPeopleSearch(event.target.value)}
              placeholder="Search name or extension"
              aria-label="Search people"
              className="min-w-0 flex-1 bg-transparent text-[13px] font-medium text-[#1f2f47] outline-none placeholder:text-[#90a0b8]"
            />
          </div>

          {isLoading ? (
            <div className="py-3 text-center text-[12px] text-[#6f809a] sm:py-4 sm:text-sm">
              Loading users...
            </div>
          ) : visibleUsers.length === 0 ? (
            <div className="py-3 text-center text-[12px] text-[#6f809a] sm:py-4 sm:text-sm">
              {usersWithExtension.length === 0 ? 'No users found' : 'Nobody matches that search'}
            </div>
          ) : (
            <div className="mt-2 min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain touch-pan-y pr-1">
              {visibleUsers.map((listUser) => {
                const displayName = getUserDisplayName(listUser);
                const normalizedListUserTarget = normalizeNumber(listUser.extension);
                const isConferenceMember = Boolean(
                  normalizedListUserTarget &&
                    conferenceMemberTargetSet.has(normalizedListUserTarget),
                );
                const isAdded =
                  Boolean(addedUserIds[listUser.uuid]) ||
                  Boolean(normalizedListUserTarget && addedTargets[normalizedListUserTarget]) ||
                  isConferenceMember;
                const shouldHideConferenceActionButton = isConferenceMode && isAdded;
                const isUserActionDisabled = isConferenceMode ? !canAddToConference : false;
                const callThisPerson = () => {
                  if (isUserActionDisabled) return;
                  if (isConferenceMode) {
                    handleConferenceAddUser(listUser?.extension || '', {
                      markAddedUserId: listUser.uuid,
                    });
                    return;
                  }
                  handlePreConferenceSpeakFirst(listUser?.extension || '', {
                    markAddedUserId: listUser.uuid,
                    source: 'internal',
                  });
                };

                return (
                  <div
                    key={listUser.uuid}
                    className="rounded-xl border border-ucass-active-bg bg-[#f8fbff] p-2 max-[380px]:p-1.5 sm:p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2.5 sm:gap-3">
                      {/* The whole row dials, so nobody has to find the small
                          button on the right. */}
                      <button
                        type="button"
                        onClick={callThisPerson}
                        disabled={isUserActionDisabled || shouldHideConferenceActionButton}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-not-allowed"
                      >
                        <CustomAvatar
                          name={displayName}
                          image={listUser?.profile || ''}
                          size="34"
                          extension={String(listUser?.extension || '').trim()}
                          showPresence={Boolean(String(listUser?.extension || '').trim())}
                          isActivityInfo={false}
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-[12px] font-semibold text-[#1f2f47] max-[380px]:text-[11px] sm:text-sm md:text-[13px]">
                            {displayName}
                          </span>
                          <span className="block truncate text-[11px] text-[#6f809a] max-[380px]:text-[10px] sm:text-xs">
                            Ext. {listUser.extension}
                          </span>
                        </span>
                      </button>
                      <div className="shrink-0 inline-flex items-center gap-1">
                        {shouldHideConferenceActionButton ? (
                          <span className="inline-flex h-7 items-center justify-center rounded-lg bg-[#5f7392] px-2 text-[10px] font-semibold text-white max-[380px]:h-6 sm:h-8">
                            Added
                          </span>
                        ) : (
                          <button
                            type="button"
                            title={isConferenceMode ? 'Add to conference' : 'Call'}
                            aria-label={isConferenceMode ? 'Add to conference' : 'Call'}
                            disabled={isUserActionDisabled}
                            onClick={callThisPerson}
                            className="inline-flex h-7 items-center justify-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-white transition max-[380px]:h-6 sm:h-8 bg-[#1f9d55] hover:bg-[#1b8a4b] disabled:cursor-not-allowed disabled:bg-ucass-active-bg"
                          >
                            {isConferenceMode ? (
                              <UserPlus className="h-3 w-3" />
                            ) : (
                              <Phone className="h-3 w-3" />
                            )}
                            {isConferenceMode ? 'Add' : 'Call'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DialpadAddUserList;
