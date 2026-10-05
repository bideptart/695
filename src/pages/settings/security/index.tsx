import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Button } from '@/components/ui/button';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import { deviceSecurityList, logout } from '@/services/api';
import { ownLogoutBody, type OwnLogoutKind } from '@/lib/sign-out';
import { useMutation, useQuery } from '@tanstack/react-query';
import { LucideMonitor, LucideShieldCheck, LucideTablet, LogOut } from 'lucide-react';
import Loader from '@/components/custom/loader';
import { Input } from '@/components/ui/input';
import { SearchLine } from '@/assets/icons';
import { useState, useMemo } from 'react';
import useDebounce from '@/hooks/use-debounce';
import ChangePassword from '@/pages/change-password';
import { KeyRound } from 'lucide-react';
import TrustedDevices from './trusted-devices';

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

const Security = () => {
  const { user } = useUser();
  const [search, setSearch] = useState('');
  const [selectedUserExtension, setSelectedUserExtension] = useState<string>('');
  /* The change-password dialog was written and then never mounted anywhere, so
     there has been no way to change a password from inside the console. */
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const debouncedSearch = useDebounce(search || '', 1000);

  const {
    data: loggedInUsers = [],
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ['deviceSecurityList', debouncedSearch, selectedUserExtension],
    queryFn: () =>
      deviceSecurityList({
        search: debouncedSearch,
        filter: selectedUserExtension ? [{ key: 'extension', value: [selectedUserExtension] }] : [],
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

  return (
    <section
      /* The page scrolls here. It used to be `overflow-y-hidden`, which clipped
        everything below the fold with no way to reach it. The sticky footer is
        `position: sticky; bottom: 0`, so it pins to this container rather than
        scrolling away with the content. */
      className="flex h-full min-h-0 w-full flex-col overflow-x-auto overflow-y-auto bg-gray-200/15"
    >
      <div className="flex min-h-[65px] items-center justify-between gap-3 border-b border-gray-200 bg-white px-4 py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-9 flex-none items-center justify-center rounded-xl bg-blue-50 text-blue-600"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5">
              <path
                d="M12 3l7.5 3v5.2c0 4.3-3 8.3-7.5 9.8-4.5-1.5-7.5-5.5-7.5-9.8V6L12 3Z"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path d="m9 12 2 2 4-4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h1 className="text-lg font-semibold leading-tight text-gray-900">Security &amp; Privacy</h1>
              <Tooltip>
                <TooltipTrigger
                  type="button"
                  aria-label="About this page"
                  className="flex cursor-pointer items-center text-gray-400 transition-colors hover:text-gray-600"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 16v-4M12 8h.01" strokeLinecap="round" />
                  </svg>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="start" className="mcm-infotip">
                  Your password, and every device currently signed in as you.
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      </div>
      <div className="gap-3 flex flex-col w-full min-h-full p-3">
        <div className="flex sm:flex-row flex-col sm:items-center justify-between gap-4 bg-white p-4 rounded-lg border border-gray-200">
          <div className="flex flex-col gap-1 sm:w-1/2 w-full">
            <p className="flex items-center gap-2 text-gray-900 font-semibold text-sm">
              <KeyRound className="h-4 w-4 text-primary" />
              Password
            </p>
            {/* The server signs out every session, this one included, the moment
                the password changes (changePassword calls logOutUser with
                type "all"), and the same password is what the phone app
                registers with. Both are said here so nobody is surprised by a
                sign-in screen or a phone that stops ringing. */}
            {/* Three lines to one. The warning is the part that matters - a
                password change signs every session out, this one included, and
                the phone app re-registers with the new one - so that is what it
                leads with now. */}
            <p className="text-xs leading-relaxed text-gray-500">
              Signs you out everywhere, this device included, and your phone app will need the new
              password too.
            </p>
          </div>
          <Button variant="outline" onClick={() => setIsChangePasswordOpen(true)}>
            Change password
          </Button>
        </div>
        {/* Two-step sign-in status and the devices allowed to skip the code.
            Own account only; reads and revokes through /api/security/devices. */}
        <TrustedDevices />
        <div className="flex sm:flex-row flex-col items-center justify-between gap-4 bg-white p-4 rounded-lg border border-gray-200">
          <div className="flex flex-col gap-1 sm:w-1/2 w-full">
            <p className="text-gray-900 font-semibold text-sm">Sign out everywhere</p>
            <p className="text-gray-500 text-xs">
              Ends every session signed in as you &mdash; useful if you have lost a phone or used a
              shared computer.
            </p>
          </div>
          <div className="flex items-center gap-3 sm:flex-row flex-col sm:w-auto w-full">
            <Button
              variant="destructiveOutline"
              onClick={handleLogoutExcept}
              disabled={!currentUserUuid}
              className="whitespace-nowrap transition-all duration-200"
            >
              <LogOut className="w-4 h-4" />
              Sign out my other devices
            </Button>
            <Button
              variant="destructiveOutline"
              onClick={handleLogoutAll}
              disabled={!currentUserUuid}
              className="whitespace-nowrap transition-all duration-200"
            >
              <LogOut className="w-4 h-4" />
              Sign out everywhere
            </Button>
          </div>
        </div>
        <div className="w-full flex sm:flex-row flex-col items-center justify-between gap-5">
          <p className="text-gray-800 text-sm">
            These are sessions from devices and browsers that are successfully signed into your
            account. You can sign out of any session you don't recognize or that's from a public
            computer.
          </p>
          <div className="flex items-end sm:w-auto w-full">
            {/* `SearchLine` carries width/height 20 on the svg itself, so with
                no size class it drew at 20px inside a field whose text is 14px
                - the icon read as larger than the thing it labels. 16px, in the
                same grey as the placeholder, and the left padding brought in to
                match: the gap was sized for the bigger glyph. */}
            <Input
              placeholder="Search"
              className="max-w-64 pl-9"
              IconPosition="left-0 pl-3 inset-y-0"
              value={search}
              onChange={(e) => {
                const value = e.target.value;
                if (value.startsWith(' ')) return;
                setSearch(e.target.value);
              }}
              Icon={<SearchLine className="h-4 w-4 text-gray-400" />}
            />
          </div>
        </div>
        <div className="gap-3 flex flex-col w-full pr-1">
          {isLoading ? (
            <div className="flex justify-center h-full items-center">
              <Loader variant="blue" />
            </div>
          ) : (
            ownDevices &&
            ownDevices?.map((item: any, index: number) => {
              return (
                <div
                  key={item?.uuid ?? index}
                  className="border cursor-pointer p-3 flex sm:flex-row flex-col  gap-2 rounded-lg sm:justify-between bg-white
                  "
                >
                  {/* One line per session. The avatar, your name and your email
                      stood on every row - identical on all of them, because the
                      heading already says these are sessions signed in as you -
                      above the raw user-agent. What tells two rows apart is the
                      device and the IP, so that is what is left, with the exact
                      agent string behind the mark. */}
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-8 min-w-8 flex-none items-center justify-center rounded-sm bg-ucass-primary-200 p-1.5 text-primary">
                      {item?.device_type === 'W' ? (
                        <LucideMonitor className="w-4 h-4" />
                      ) : (
                        <LucideTablet className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-gray-900">
                        {describeAgent(item?.user_agent)}
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-gray-500">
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
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center">
                    {user?.device_token === item?.uuid ? (
                      <div className="inline-flex items-center gap-2 px-3 py-2 bg-green-50 border border-green-200 rounded-lg whitespace-nowrap">
                        <LucideShieldCheck className="text-green-600 w-4 h-4" />
                        <span className="text-green-700 text-sm font-medium">Current Device</span>
                      </div>
                    ) : (
                      <Button
                        variant={'outline'}
                        onClick={() => logoutDevice('single', item)}
                        className="flex items-center justify-center"
                      >
                        Logout
                      </Button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      <ChangePassword modalState={isChangePasswordOpen} setModalState={setIsChangePasswordOpen} />
    </section>
  );
};

export default Security;
