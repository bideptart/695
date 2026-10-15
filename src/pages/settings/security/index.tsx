import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { deviceSecurityList, logout } from '@/services/api';
import { ownLogoutBody, type OwnLogoutKind } from '@/lib/sign-out';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { AxiosResponse } from 'axios';
import {
  LucideMonitor,
  LucideShieldCheck,
  LucideTablet,
  LogOut,
  MonitorSmartphone,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import Loader from '@/components/custom/loader';
import AlertConfirm from '@/components/custom/alert-confirm';
import { SearchLine } from '@/assets/icons';
import { useEffect, useState, useMemo, type ReactNode } from 'react';
import useDebounce from '@/hooks/use-debounce';
import ChangePassword from '@/pages/change-password';
import { KeyRound } from 'lucide-react';
import { AccountPage } from '@/pages/settings/account-shell/account-page';
import TrustedDevices from './trusted-devices';
import { trustedDevicesQuery } from './trusted-devices-api';

/* A readable name for a session, from its user-agent. The trusted-devices list
   above gets this label from the server; this list is only given the raw
   string, and printed it in full on every row - the same 90 characters of
   "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like
   Gecko) Chrome/152.0.0.0 Safari/537.36" three times down one screen. Display
   only: nothing is sent anywhere, and the exact string is still one hover away
   for whoever actually needs it. */
const describeAgent = (agent?: string): string => {
  const ua = String(agent || '');
  if (!ua) return 'Unknown device';
  const browser =
    /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /Chrome\//.test(ua) ? 'Chrome'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Safari\//.test(ua) ? 'Safari'
    : '';
  const platform =
    /Windows/.test(ua) ? 'Windows'
    : /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iOS/.test(ua) ? 'iOS'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : '';
  if (browser && platform) return `${browser} on ${platform}`;
  return browser || platform || 'Unknown device';
};

/* A session search with no matches is not a failure: the server answers 422
   "Device securities not found", which the interceptor used to turn into a red
   toast. While a search is typed, that one answer is read as "no rows" and
   the list says "No sessions match your search." instead. */
const isNoMatchAnswer = (error: any): boolean =>
  Number(error?.response?.status) === 422 &&
  /not found/i.test(String(error?.response?.data?.message || ''));

const NO_MATCHES = { data: { data: { result: [] } } } as unknown as AxiosResponse;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/* One row of the Security checkup. `neutral` is for "we do not know yet" -
   loading, an older server, or a failed read - so nothing is ever shown as
   fine before the server has said so. */
type CheckState = 'ok' | 'warn' | 'neutral';

const CheckRow = ({
  state,
  icon,
  title,
  line,
  chip,
}: {
  state: CheckState;
  icon: ReactNode;
  title: string;
  line: string;
  chip: string;
}) => (
  <div className={`acct-check${state === 'warn' ? ' warn' : ''}`}>
    <span className={`acct-cki${state === 'ok' ? '' : ` ${state}`}`} aria-hidden="true">
      {state === 'warn' ? <TriangleAlert /> : icon}
    </span>
    <div className="acct-check-m">
      <b>{title}</b>
      <p>{line}</p>
    </div>
    <span className={`acct-chip${state === 'ok' ? ' on' : state === 'warn' ? ' warn' : ''}`}>{chip}</span>
  </div>
);

const Security = () => {
  const { user } = useUser();
  const [search, setSearch] = useState('');
  const [selectedUserExtension, setSelectedUserExtension] = useState<string>('');
  /* The change-password dialog was written and then never mounted anywhere, so
     there has been no way to change a password from inside the console. */
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  /* The two bulk sign-outs used to fire on one click. They ask first now; the
     calls they make are unchanged. */
  const [confirmSignOut, setConfirmSignOut] = useState<'except' | 'all' | null>(null);
  const debouncedSearch = useDebounce(search || '', 1000);
  const searching = debouncedSearch !== '';

  const {
    data: loggedInUsers = [],
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['deviceSecurityList', debouncedSearch, selectedUserExtension],
    queryFn: () =>
      deviceSecurityList(
        {
          search: debouncedSearch,
          filter: selectedUserExtension ? [{ key: 'extension', value: [selectedUserExtension] }] : [],
        },
        /* Only a search is kept quiet; the plain list still toasts on failure. */
        searching ? { hideToastOnError: true } : undefined,
      ).catch((error) => {
        if (searching && isNoMatchAnswer(error)) return NO_MATCHES;
        throw error;
      }),
    select: (data) => {
      const result = data?.data?.data?.result || [];
      // Sort to show current device first
      return result.sort((a: any, b: any) => {
        if (user?.device_token === a?.uuid) return -1;
        if (user?.device_token === b?.uuid) return 1;
        return 0;
      });
    },
  });

  /* This page is titled "your password, and every device signed in as you", and
     that is what it should show.

     It used to say the server did not check who you were targeting. That is no
     longer true, and the note is kept accurate on purpose: the three server-side
     gaps behind it are all closed and live as of 29 August 2026.
       - logout() gives a non-privileged caller `undefined` for the target, so it
         falls back to their own uuid, and the payload cannot smuggle one past it.
       - getDeviceSecurities scopes to the caller's company, and to the caller's
         own uuid unless they are an ADMIN.
       - logOutUser now refuses a target outside the admin's own company.

     The filter below stays regardless. Ending someone else's session is an
     administrative act and belongs on an admin screen, not on a page about your
     own account — so this page shows you your own devices whatever your role. */
  const currentUserUuid = `${user?.uuid || user?.user_info?.uuid || ''}`.trim();

  /* Until it is known who is signed in, no device is theirs: showing the
     whole list in the meantime showed an administrator other people's. */
  const ownDevices = useMemo(
    () =>
      currentUserUuid
        ? loggedInUsers.filter((item: any) => `${item?.user_uuid || ''}`.trim() === currentUserUuid)
        : [],
    [loggedInUsers, currentUserUuid],
  );

  /* The checkup's session count comes from the unfiltered list only, so typing
     a search does not change it. It is null until that list has answered. */
  const unfiltered = !searching && !selectedUserExtension;
  const [sessionCount, setSessionCount] = useState<number | null>(null);
  useEffect(() => {
    if (unfiltered && !isLoading && !isError) setSessionCount(ownDevices.length);
  }, [unfiltered, isLoading, isError, ownDevices]);

  /* The same cache entry the Trusted devices card reads: no second request. */
  const trusted = useQuery(trustedDevicesQuery);

  const { mutate: logoutMutate } = useMutation({
    mutationFn: logout,
    onSuccess: (data) => {
      handleAlert({ text: data?.data?.data?.message, type: 'success' });
      setSelectedUserExtension('');

      refetch();
    },
  });

  /* `POST /api/logout` is about the caller's own sessions. The person it
     names is always the one signed in - never whoever a pressed row belongs
     to - and a row that is somebody else's is not sent at all
     (lib/sign-out.ts: ownLogoutBody). */
  const logoutDevice = (type: OwnLogoutKind = 'single', item?: any) => {
    const payload = ownLogoutBody(type, user, item);
    if (!payload) return;
    logoutMutate(payload);
  };

  const handleLogoutAll = () => logoutDevice('all');

  const handleLogoutExcept = () => logoutDevice('except_himself');

  /* ---- Security checkup: only what the server has told us ---- */
  const trustedData = trusted.data?.kind === 'ok' ? trusted.data.list : null;
  const trustedUnknownLine = trusted.isLoading
    ? 'Checking…'
    : trusted.data?.kind === 'absent'
      ? 'This server does not report this yet.'
      : 'Could not check right now.';
  const trustedUnknownChip = trusted.isLoading ? 'Checking' : 'Unknown';

  const twoStep = trustedData?.two_step ?? null;
  const twoStepCheck: { state: CheckState; line: string; chip: string } = !trustedData
    ? { state: 'neutral', line: trustedUnknownLine, chip: trustedUnknownChip }
    : !twoStep
      ? { state: 'neutral', line: 'This server does not report the rule yet.', chip: 'Unknown' }
      : twoStep.enforced
        ? { state: 'ok', line: twoStep.reason || 'Every sign-in asks for a code emailed to you.', chip: 'On' }
        : { state: 'warn', line: twoStep.reason || 'Sign-in does not ask for a code.', chip: 'Off' };

  const trustedCount = trustedData ? trustedData.devices.filter((d) => d.trusted).length : 0;
  const trustedCheck: { state: CheckState; line: string; chip: string } = !trustedData
    ? { state: 'neutral', line: trustedUnknownLine, chip: trustedUnknownChip }
    : trustedCount > 0
      ? {
          state: 'ok',
          line: `${plural(trustedCount, 'device has', 'devices have')} passed a sign-in code recently.`,
          chip: `${trustedCount} trusted`,
        }
      : { state: 'warn', line: 'No device has passed a sign-in code recently.', chip: 'None' };

  const sessionsCheck: { state: CheckState; line: string; chip: string } =
    sessionCount === null || sessionCount === 0
      ? {
          state: 'neutral',
          line:
            sessionCount === 0
              ? 'No sessions are listed for you.'
              : isLoading && unfiltered
                ? 'Checking…'
                : 'Could not count your sessions right now.',
          chip: sessionCount === 0 ? 'None' : isLoading && unfiltered ? 'Checking' : 'Unknown',
        }
      : {
          state: 'ok',
          line: `Signed in on ${plural(sessionCount, 'device or browser', 'devices or browsers')}, this one included.`,
          chip: `${sessionCount} active`,
        };

  return (
    <AccountPage
      title="Security & Privacy"
      description="Your password, and every device currently signed in as you."
    >
      <div className="acct-body">
        {/* Security checkup. Built only from what the server reports: the
            two-step rule and trusted devices from /api/security/devices/list,
            sessions from the list further down. There is no "password last
            changed" or recovery email on this platform, so neither is shown. */}
        <div className="acct-card">
          <h3 className="acct-card-title">
            <ShieldCheck aria-hidden="true" />
            Security checkup
          </h3>
          <p className="acct-card-sub">How your account is protected right now, as the server reports it.</p>
          <div className="acct-checklist">
            <CheckRow
              state={twoStepCheck.state}
              icon={<ShieldCheck />}
              title="Two-step sign-in"
              line={twoStepCheck.line}
              chip={twoStepCheck.chip}
            />
            <CheckRow
              state={trustedCheck.state}
              icon={<MonitorSmartphone />}
              title="Trusted devices"
              line={trustedCheck.line}
              chip={trustedCheck.chip}
            />
            <CheckRow
              state={sessionsCheck.state}
              icon={<LucideMonitor />}
              title="Active sessions"
              line={sessionsCheck.line}
              chip={sessionsCheck.chip}
            />
          </div>
        </div>

        <div className="acct-card">
          <div className="acct-card-h">
            <div className="min-w-0 flex-1">
              <h3 className="acct-card-title">
                <KeyRound aria-hidden="true" />
                Password
              </h3>
              {/* The server signs out every session, this one included, the moment
                  the password changes (changePassword calls logOutUser with
                  type "all"), and the same password is what the phone app
                  registers with. Both are said here so nobody is surprised by a
                  sign-in screen or a phone that stops ringing. */}
              <p className="acct-card-sub">
                Signs you out everywhere, this device included, and your phone app will need the new
                password too.
              </p>
            </div>
            <Button variant="outline" onClick={() => setIsChangePasswordOpen(true)}>
              Change password
            </Button>
          </div>
        </div>

        {/* Two-step sign-in status and the devices allowed to skip the code.
            Own account only; reads and revokes through /api/security/devices. */}
        <TrustedDevices />

        <div className="acct-card">
          <div className="acct-card-h">
            <div className="min-w-0 flex-1">
              <h3 className="acct-card-title">
                <LogOut aria-hidden="true" />
                Sign out everywhere
              </h3>
              <p className="acct-card-sub">
                Ends every session signed in as you &mdash; useful if you have lost a phone or used a
                shared computer.
              </p>
            </div>
            <div className="acct-actions">
              <Button
                variant="destructiveOutline"
                onClick={() => setConfirmSignOut('except')}
                disabled={!currentUserUuid}
                className="whitespace-nowrap transition-all duration-200"
              >
                <LogOut className="w-4 h-4" />
                Sign out my other devices
              </Button>
              <Button
                variant="destructiveOutline"
                onClick={() => setConfirmSignOut('all')}
                disabled={!currentUserUuid}
                className="whitespace-nowrap transition-all duration-200"
              >
                <LogOut className="w-4 h-4" />
                Sign out everywhere
              </Button>
            </div>
          </div>
        </div>

        <div className="acct-card">
          <h3 className="acct-card-title">
            <LucideMonitor aria-hidden="true" />
            Active sessions
          </h3>
          <div className="acct-sec-sessions-h">
            <p className="acct-lead">
              These are sessions from devices and browsers that are successfully signed into your
              account. You can sign out of any session you don't recognize or that's from a public
              computer.
            </p>
            {/* `SearchLine` carries width/height 20 on the svg itself; 16px, in
                the same grey as the placeholder, keeps it from reading larger
                than the text it labels. */}
            <label className="acct-search">
              <SearchLine className="h-4 w-4 flex-none text-gray-400" aria-hidden="true" />
              <input
                type="search"
                placeholder="Search"
                aria-label="Search sessions"
                value={search}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value.startsWith(' ')) return;
                  setSearch(e.target.value);
                }}
              />
            </label>
          </div>
          <div className="acct-devlist">
            {isLoading ? (
              <div className="flex h-full items-center justify-center">
                <Loader variant="blue" />
              </div>
            ) : ownDevices.length === 0 ? (
              <p className="acct-empty" role="status">
                {isError
                  ? searching
                    ? 'Could not search your sessions. Try again in a moment.'
                    : 'Could not load your sessions.'
                  : searching
                    ? 'No sessions match your search.'
                    : 'No sessions to show.'}
              </p>
            ) : (
              ownDevices.map((item: any, index: number) => {
                return (
                  <div key={item?.uuid ?? index} className="acct-dev acct-sec-dev">
                    {/* One line per session. The avatar, your name and your email
                        stood on every row - identical on all of them, because the
                        heading already says these are sessions signed in as you -
                        above the raw user-agent. What tells two rows apart is the
                        device and the IP, so that is what is left, with the exact
                        agent string behind the mark. */}
                    <span className="acct-dev-i" aria-hidden="true">
                      {item?.device_type === 'W' ? <LucideMonitor /> : <LucideTablet />}
                    </span>
                    <div className="acct-dev-m">
                      <div className="acct-dev-t">
                        <b className="truncate">{describeAgent(item?.user_agent)}</b>
                      </div>
                      <div className="acct-dev-meta">
                        {item?.ip_address ? <span>IP {item.ip_address}</span> : null}
                        {item?.user_agent ? (
                          <Tooltip>
                            <TooltipTrigger
                              type="button"
                              aria-label="Session details"
                              className="flex cursor-pointer items-center text-gray-400 transition-colors hover:text-gray-600"
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-3.5">
                                <circle cx="12" cy="12" r="9" />
                                <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                              </svg>
                            </TooltipTrigger>
                            <TooltipContent side="bottom" align="start" className="mcm-infotip">
                              <span className="block break-all font-mono text-[11px] leading-snug">
                                {item.user_agent}
                              </span>
                            </TooltipContent>
                          </Tooltip>
                        ) : null}
                      </div>
                    </div>
                    {user?.device_token === item?.uuid ? (
                      <span className="acct-current whitespace-nowrap">
                        <LucideShieldCheck className="h-4 w-4" aria-hidden="true" />
                        Current Device
                      </span>
                    ) : (
                      <Button
                        variant={'outline'}
                        onClick={() => logoutDevice('single', item)}
                        className="flex flex-none items-center justify-center"
                      >
                        Logout
                      </Button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      <AlertConfirm
        open={confirmSignOut !== null}
        setOpen={(open) => {
          if (!open) setConfirmSignOut(null);
        }}
        headerText={confirmSignOut === 'all' ? 'Sign out everywhere?' : 'Sign out your other devices?'}
        descriptionTextComp={
          <span className="block text-sm">
            {confirmSignOut === 'all'
              ? 'Ends every session signed in as you, this one included. You will need to sign in again here too.'
              : 'Ends every session signed in as you except this one. You stay signed in here.'}
          </span>
        }
        confirmBtnText={confirmSignOut === 'all' ? 'Sign out everywhere' : 'Sign out other devices'}
        onConfirm={() => {
          const which = confirmSignOut;
          setConfirmSignOut(null);
          if (which === 'all') handleLogoutAll();
          else if (which === 'except') handleLogoutExcept();
        }}
      />
      <ChangePassword modalState={isChangePasswordOpen} setModalState={setIsChangePasswordOpen} />
    </AccountPage>
  );
};

export default Security;
