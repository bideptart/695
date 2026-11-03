import { useUser } from '@/hooks/use-user';
import { canSeeCompanyFunds } from '@/lib/funds-access';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useMyPresence, presenceQualifier, PRESENCE_LABEL } from '@/hooks/use-my-presence';
import { useMyDnd } from '@/hooks/use-my-dnd';
import { useMyPresenceControl } from '@/hooks/use-presence-control';
import { statusImageLookup } from '../constants';
import CustomAvatar from '../../custom-avatar';
import packageJson from '../../../../../package.json';
import { logoutThisSession } from '@/services/api';
import { tellServerSignedOut } from '@/lib/sign-out';
import { SIGN_OUT_DURING_CALL, signOutAsksFirst } from '@/lib/session-end';
import { useDialpad } from '@/hooks/use-dialpad';
import { useAvCall } from '@/hooks/use-av-call';
import { getRoutePrefetchHandlers } from '@/router/route-prefetch';
import { handleAlert } from '@/lib/utils';
import { Check, Copy, KeyRound, LogOut, UserRound, Wallet } from 'lucide-react';

const AvatarContent = ({ setProfileState }: any) => {
  const { user, handleRemoveUser } = useUser();
  const firstName = user?.user_info?.first_name || '';
  const lastName = user?.user_info?.last_name || '';
  const fullName = `${firstName} ${lastName}`.trim();
  const phone = user?.user_info?.phone ? String(user.user_info.phone) : '';
  const displayPhone = phone.startsWith('+') ? phone : phone ? `+${phone}` : '';

  /* Everything below is read from the signed-in user as it already is - no
     new request. The role prefers the named role (a custom role's own name)
     over the stored system string, the same order People uses, and a bare
     system string like "ADMIN" is shown as "Admin" rather than shouted. */
  const info: any = user?.user_info || {};
  const rawRole = String(
    info?.custom_role_data?.name || info?.role_data?.name || info?.role || '',
  ).trim();
  const roleName =
    rawRole && rawRole === rawRole.toUpperCase()
      ? rawRole.charAt(0) + rawRole.slice(1).toLowerCase().replace(/[_-]+/g, ' ')
      : rawRole;
  const companyName = String(
    user?.company_info?.company_name || info?.company_name || user?.company_info?.name || '',
  ).trim();
  const isTrial = user?.company_info?.is_trial === 'Y';
  const callerIdRaw = String(info?.caller_id || '').trim();
  const callerId = callerIdRaw
    ? callerIdRaw.startsWith('+')
      ? callerIdRaw
      : `+${callerIdRaw}`
    : '';

  /* Copy for the three things people are asked for most: their e-mail, their
     extension and their number. One row shows a tick for a moment so the
     click visibly did something. */
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyValue = (key: string, value: string) => {
    if (!value) return;
    navigator?.clipboard?.writeText(value);
    setCopiedKey(key);
    handleAlert({ text: 'Copied', type: 'success' });
    setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1500);
  };

  const detailRows = [
    { key: 'email', label: 'Email', value: String(info?.email || '') },
    { key: 'extension', label: 'Extension', value: String(info?.extension || '') },
    { key: 'phone', label: 'Phone', value: displayPhone },
    { key: 'caller', label: 'Caller ID', value: callerId },
  ].filter((row) => row.value);

  const { disconnectSocket } = useSocketEvents();
  const navigate = useNavigate();
  const { features } = useCompanyFeatures();
  // Resolved in one place so the header chip and this menu always agree.
  const { status: effectiveSocketStatus, label: presenceLabel } = useMyPresence();

  /* Read for `isOnCall` only, so "On a call" still shows beside the status.
     This menu no longer writes presence. If a status control ever comes back
     here, it must go through this same shared hook: a copy that once lived in
     this file sent neither `greetings` nor `settings`, and `/api/user/update`
     treats a missing field as cleared - every status change silently erased
     the person's voicemail greeting and personal settings. */
  const { isOnCall } = useMyPresenceControl();
  const presenceNote = presenceQualifier(effectiveSocketStatus, { onCall: isOnCall });

  /* Do Not Disturb that your status does not show: the My Phone switch, or
     the schedule while it is in force. Calls to you go to voicemail either
     way, so the row says so rather than "Available". */
  const myDnd = useMyDnd();
  const showDnd = myDnd.on && myDnd.source !== 'status';
  const shownStatus = showDnd ? 'dnd' : effectiveSocketStatus;
  const shownLabel = showDnd ? PRESENCE_LABEL.dnd : presenceLabel;
  const shownNote = showDnd
    ? [isOnCall ? 'On a call' : null, myDnd.reason].filter(Boolean).join(' · ')
    : presenceNote;

  const handleAddFunds = () => {
    navigate('/admin-settings/billing/purchase');
    setProfileState(false);
  };

  /* Signing out, in the order that actually ends the session.

     The server is told first - it holds the session, and the request is
     authorised by the token the next step deletes. Only then is the socket
     stopped and the local session cleared. The wait is bounded (lib/sign-out.ts):
     a slow or failing server delays leaving by a few seconds at most and never
     prevents it, and no outcome of the call changes what happens next.

     It used to wait on the request for as long as the request took, and to
     put the request's error on screen as the person left. */
  const [signingOut, setSigningOut] = useState(false);
  const signOutStarted = useRef(false);

  /* SIGN OUT DURING A CALL ASKS FIRST. Signing out reloads the page, which
     ends a call in progress and takes the person out of a meeting - and the
     press may be a slip. So with either in progress the row turns into the
     question, in the menu itself, and nothing is ended until it is answered
     yes (lib/session-end.ts: signOutAsksFirst). */
  const { sessions: phoneCalls, endCall } = useDialpad();
  const { isRoomJoined } = useAvCall();
  const liveCalls = Object.values(phoneCalls || {}).filter(
    (call) => !['ended', 'failed'].includes(String(call?.status || '').toLowerCase()),
  );
  const [askingAboutCall, setAskingAboutCall] = useState(false);
  const pressSignOut = () => {
    if (signOutAsksFirst({ calls: liveCalls.length, meeting: Boolean(isRoomJoined) })) {
      setAskingAboutCall(true);
      return;
    }
    void logoutDevice();
  };
  const endCallsAndSignOut = () => {
    /* The calls are ended here, by the softphone, rather than left to the
       reload: the browser would otherwise stop the reload to ask the same
       question a second time. */
    liveCalls.forEach((call) => endCall(call.id));
    setAskingAboutCall(false);
    void logoutDevice();
  };

  const logoutDevice = async () => {
    /* A ref as well as the state: two presses inside one render would both see
       the state as false, and the server would be told twice. */
    if (signOutStarted.current) return;
    signOutStarted.current = true;
    setSigningOut(true);
    await tellServerSignedOut(user, logoutThisSession);
    // Disconnect socket first to prevent any socket events from firing
    disconnectSocket();
    // Small delay to ensure socket cleanup completes before clearing user data
    setTimeout(() => {
      handleRemoveUser();
    }, 100);
  };
  const menuItem =
    'group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium text-gray-700 transition-colors hover:bg-gray-100 hover:text-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary';
  const menuIcon = 'h-4 w-4 shrink-0 text-gray-400 transition-colors group-hover:text-gray-600';

  /* A profile card, not a list of loose lines. Who you are and where you sit
     at the top; your current status; the details people ask you for, each
     copyable; then the actions, with Sign out on its own at the bottom so it is
     never the thing you hit by accident. */
  return (
    <div className="flex w-full flex-col text-gray-900">
      {/* Identity */}
      <div className="flex items-center gap-3 border-b border-gray-100 bg-gradient-to-b from-gray-50 to-white px-4 pb-4 pt-4">
        {/* Clickable on purpose, and the only avatar in this flow that is.
            The one in the header is the button that opens this menu, so its
            preview is switched off there - it was stealing that click. Here
            the menu is already open and there is nothing to steal: clicking
            your picture shows it full size, which is what a picture in an
            open panel should do. */}
        <div className="shrink-0 rounded-full ring-2 ring-white shadow-sm">
          <CustomAvatar
            name={fullName}
            size="48"
            extension={user?.user_info?.extension}
            image={user?.user_info?.profile}
            isActivityInfo={false}
          />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight text-gray-900">
            {fullName || 'Your account'}
          </p>
          {roleName || companyName ? (
            <p className="mt-0.5 truncate text-xs text-gray-500">
              {[roleName, companyName].filter(Boolean).join(' · ')}
            </p>
          ) : null}
          {isTrial ? (
            <span className="mt-1.5 inline-flex items-center rounded-md bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-amber-700 ring-1 ring-inset ring-amber-200">
              Trial
            </span>
          ) : null}
        </div>
      </div>

      {/* Presence - shown, not changed here. The owner asked for no dropdown
          in this menu: the list that popped out to the left sat outside the
          card, over the page. So this reads the current state only.
          Changing it now happens on your own row in Directory > People
          (pages/directory/people.tsx), through the same shared presence
          control, so nothing about how a change is written is different. */}
      <div className="flex items-center gap-3 border-b border-gray-100 px-4 py-2.5">
        <span className="w-[68px] shrink-0 text-xs text-gray-500">Status</span>
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden="true">
            {statusImageLookup[shownStatus] ?? statusImageLookup['online']}
          </span>
          {/* The label, not the stored value, and "On a call" beside it rather
              than instead of it: the declared state comes back when the call
              ends, so hiding it would misreport what is stored. */}
          {/* The reason sits on its own line: "Do not disturb · On a schedule
              until 11:20 AM" does not fit beside the label in this card. */}
          <span className="min-w-0 text-[13px] font-medium leading-tight text-gray-800">
            <span className="block truncate">{shownLabel}</span>
            {shownNote && shownNote !== shownLabel ? (
              <span className="block text-xs font-normal text-gray-500">{shownNote}</span>
            ) : null}
          </span>
        </span>
        {/* Where to turn it off: the switch and the schedule live on My Phone. */}
        {showDnd ? (
          <button
            type="button"
            className="shrink-0 rounded-md px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            {...getRoutePrefetchHandlers('/admin-settings/account/phone')}
            onClick={() => {
              navigate('/admin-settings/account/phone');
              setProfileState(false);
            }}
          >
            Change
          </button>
        ) : null}
      </div>

      {/* Details */}
      {detailRows.length ? (
        <dl className="flex flex-col border-b border-gray-100 px-4 py-2">
          {detailRows.map((row) => (
            <div key={row.key} className="group/row flex items-center gap-3 py-1.5">
              <dt className="w-[68px] shrink-0 text-xs text-gray-500">{row.label}</dt>
              <dd className="min-w-0 flex-1 truncate text-[13px] font-medium tabular-nums text-gray-800" title={row.value}>
                {row.value}
              </dd>
              {row.key !== 'caller' ? (
                <button
                  type="button"
                  onClick={() => copyValue(row.key, row.value)}
                  aria-label={`Copy ${row.label.toLowerCase()}`}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-gray-400 opacity-0 transition hover:bg-gray-100 hover:text-gray-700 focus-visible:opacity-100 group-hover/row:opacity-100"
                >
                  {copiedKey === row.key ? (
                    <Check className="h-3.5 w-3.5 text-green-600" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : (
                <span className="h-6 w-6 shrink-0" aria-hidden="true" />
              )}
            </div>
          ))}
        </dl>
      ) : null}

      {/* Actions */}
      <div className="flex flex-col gap-0.5 border-b border-gray-100 p-1.5">
        <button
          type="button"
          className={menuItem}
          {...getRoutePrefetchHandlers('/admin-settings/account/basic-info')}
          onClick={() => {
            navigate('/admin-settings/account/basic-info');
            setProfileState(false);
          }}
        >
          <UserRound className={menuIcon} />
          My profile
        </button>
        <button
          type="button"
          className={menuItem}
          onClick={(val) => setProfileState(val ? 'changePassword' : null)}
        >
          <KeyRound className={menuIcon} />
          Change password
        </button>
        {canSeeCompanyFunds(user?.user_info?.role, Boolean(features?.plan_features?.billing?.action?.view)) && (
          <button
            type="button"
            className={menuItem}
            {...getRoutePrefetchHandlers('/admin-settings/billing/purchase')}
            onClick={handleAddFunds}
          >
            <Wallet className={menuIcon} />
            Add funds
          </button>
        )}
      </div>

      {/* Sign out, and the version */}
      <div className="flex items-center justify-between gap-2 p-1.5">
        {askingAboutCall ? (
          <div className="flex flex-col gap-2 px-2.5 py-2" role="alertdialog" aria-label={SIGN_OUT_DURING_CALL.title} data-testid="sign-out-during-call">
            <p className="text-[13px] font-medium text-gray-900">{SIGN_OUT_DURING_CALL.text}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={endCallsAndSignOut}
                className="rounded-lg bg-red-600 px-2.5 py-1.5 text-[13px] font-medium text-white hover:bg-red-700"
              >
                {SIGN_OUT_DURING_CALL.confirm}
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => setAskingAboutCall(false)}
                className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-[13px] font-medium text-gray-700 hover:bg-gray-100"
              >
                {SIGN_OUT_DURING_CALL.cancel}
              </button>
            </div>
          </div>
        ) : (
        <button
          type="button"
          onClick={pressSignOut}
          disabled={signingOut}
          className="group flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-red-600 transition-colors hover:bg-red-50 hover:text-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500 disabled:opacity-70"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {/* Said while the server is being told, so a press that takes a
              moment does not look like a press that did nothing. */}
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
        )}
        <span className="pr-2.5 text-[11px] tabular-nums text-gray-400">v{packageJson.version}</span>
      </div>
    </div>
  );
};

export default AvatarContent;
