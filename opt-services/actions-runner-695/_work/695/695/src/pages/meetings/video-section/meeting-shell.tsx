/* The frame every meeting screen outside the call itself sits in: the device
 * check before joining, waiting for the host, the lobby, the guest sign-in and
 * the card after a meeting ends.
 *
 * Those screens each carried their own bare strip - the vendor's LogoIcon and a
 * line of grey text - so `/video-meet` looked like a different product from the
 * console that links to it. This is the console's own top bar, cut down to what
 * a join page can honestly show: the organisation's mark and colours, which
 * meeting this is, and who you are about to join as.
 *
 * It has to serve two very different people. A signed-in user gets the areas
 * they can walk back to and the platform clock, the same as any other page. A
 * guest following an invite link has no session at all, so they get the brand
 * and the meeting, and nothing that would call an authenticated endpoint - the
 * clock reads the company's locations, and a 401 there would clear the very
 * session the page is trying not to have.
 */

import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, Copy, Users, Video } from 'lucide-react';

import CustomAvatar from '@/components/custom/custom-avatar';
import HeaderClock from '@/components/custom/header/HeaderClock';
import { useOrganization } from '@/hooks/use-organisation';
import { useUser } from '@/hooks/use-user';
import { cn, getEnv } from '@/lib/utils';
import { useHasMeetingAppChrome } from './meeting-app-shell';

type MeetingShellProps = {
  /* Where this screen sits in the flow — "Device check", "Waiting to join",
     "Meeting ended". Shown beside the meeting name, not instead of it. */
  status?: string;
  meetingName?: string;
  hostName?: string;
  meetingCode?: string;
  /* The device check needs the full width; the small confirmation cards do
     not, and centring a 200px card in 1100px reads as a broken layout. */
  width?: 'wide' | 'narrow';
  children: ReactNode;
};

const PORTAL_LINKS = [
  { label: 'Dashboard', to: '/dashboard' },
  { label: 'Meetings', to: '/video' },
  { label: 'Calendar', to: '/calendar' },
];

const MeetingShell = ({
  status = '',
  meetingName = '',
  hostName = '',
  meetingCode = '',
  width = 'wide',
  children,
}: MeetingShellProps) => {
  const navigate = useNavigate();
  /* When the real rail and header are already on screen this must not add a
     second bar beneath them. The page heading below is content, not chrome, so
     it stays either way - it is the only place the meeting's own name and ID
     appear. */
  const hasAppChrome = useHasMeetingAppChrome();
  const { user } = useUser();
  const { mainSiteInfo } = useOrganization();
  const [hasCopied, setHasCopied] = useState(false);

  /* A portal user is somebody with a real account behind this tab. A guest has
     a meeting token and nothing else, so everything account-shaped is hidden
     from them rather than shown empty. */
  const isPortalUser = Boolean(user?.uuid);

  const siteBrand = (mainSiteInfo || {}) as {
    site_name?: string;
    company_name?: string;
    source_name?: string;
    small_logo?: string;
  };
  const brandName =
    siteBrand.site_name || siteBrand.company_name || siteBrand.source_name || 'Meetings';

  const guestName = String(user?.guest_info?.name || '').trim();
  const portalName =
    `${user?.user_info?.first_name || ''} ${user?.user_info?.last_name || ''}`.trim();
  const displayName = portalName || guestName || 'Guest';

  const meetingLink = useMemo(
    () => (meetingCode ? `${window.location.origin}/video-meet?meetCode=${meetingCode}` : ''),
    [meetingCode],
  );

  const handleCopyLink = async () => {
    if (!meetingLink) return;
    try {
      await navigator.clipboard.writeText(meetingLink);
      setHasCopied(true);
      window.setTimeout(() => setHasCopied(false), 2000);
    } catch {
      /* A browser that refuses clipboard access still shows the ID beside the
         button, which is the part somebody actually needs to read out. */
    }
  };

  return (
    <div
      className={cn(
        'mcm-meet-shell flex w-full flex-col bg-gray-50',
        hasAppChrome ? 'h-full min-h-0 overflow-auto' : 'h-full min-h-screen',
      )}
    >
      {hasAppChrome ? null : (
        <header className="mcm-app-header sticky top-0 z-30 flex min-h-16 w-full shrink-0 items-center gap-3 border-b border-gray-200 bg-white px-3 py-2 sm:px-4">
          {/* The same mark, in the same tile, as the console header — this is one
            product, and the join page is the first screen an invited guest
            ever sees of it. */}
          <div className="flex shrink-0 items-center gap-2.5">
            {/* Only a mark somebody can actually follow is a button. A guest has
              nowhere to go from here, and a focusable control that does nothing
              on Enter is worse than a picture. */}
            {isPortalUser ? (
              <button
                type="button"
                className="mcm-brand cursor-pointer"
                onClick={() => navigate('/video')}
                aria-label="Go to Meetings"
              >
                <span className="mcm-brand-mark" title={brandName}>
                  {siteBrand.small_logo ? (
                    <img src={`${getEnv().VITE_API_BASE_URL}/${siteBrand.small_logo}`} alt="" />
                  ) : (
                    <span className="mcm-brand-initial">{brandName.charAt(0).toUpperCase()}</span>
                  )}
                </span>
              </button>
            ) : (
              <span className="mcm-brand">
                <span className="mcm-brand-mark" title={brandName}>
                  {siteBrand.small_logo ? (
                    <img src={`${getEnv().VITE_API_BASE_URL}/${siteBrand.small_logo}`} alt="" />
                  ) : (
                    <span className="mcm-brand-initial">{brandName.charAt(0).toUpperCase()}</span>
                  )}
                </span>
              </span>
            )}
            <div className="hidden flex-col leading-tight sm:flex">
              <span className="text-sm font-semibold text-gray-900">{brandName}</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-gray-500">
                <Video className="h-3 w-3 text-primary" />
                Video Meetings
              </span>
            </div>
          </div>

          {/* Where this screen sits in the console, for anyone who can actually
            go there. A guest has nowhere to navigate to and is not offered
            links that would only bounce them off a protected route. */}
          {isPortalUser ? (
            <nav
              aria-label="Meetings"
              className="ml-2 hidden items-center gap-1 border-l border-gray-200 pl-3 lg:flex"
            >
              {PORTAL_LINKS.map((link) => (
                <button
                  key={link.to}
                  type="button"
                  onClick={() => navigate(link.to)}
                  className="cursor-pointer rounded-lg px-2.5 py-1.5 text-[13px] font-medium text-gray-600 transition-colors hover:bg-ucass-primary-100 hover:text-primary"
                >
                  {link.label}
                </button>
              ))}
            </nav>
          ) : null}

          <div className="ml-auto flex min-w-0 items-center gap-2 sm:gap-3">
            {isPortalUser ? (
              <div className="hidden md:block">
                <HeaderClock />
              </div>
            ) : null}
            <div className="flex min-w-0 items-center gap-2 rounded-lg bg-gray-100 px-2 py-1.5">
              <CustomAvatar
                name={displayName}
                image={isPortalUser ? user?.user_info?.profile : ''}
                isActivityInfo={false}
                disablePreview
                size="28"
              />
              <div className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[13px] font-semibold text-gray-900">
                  {displayName}
                </span>
                <span className="text-[11px] font-medium text-gray-500">
                  {isPortalUser ? 'Joining as you' : 'Guest'}
                </span>
              </div>
            </div>
          </div>
        </header>
      )}

      <div className="flex min-h-0 w-full flex-1 flex-col items-center overflow-auto px-3 py-5 sm:px-5">
        <div
          className={cn('flex w-full flex-col gap-4', width === 'wide' ? 'max-w-4xl' : 'max-w-xl')}
        >
          {/* The page heading the console gives every other screen. Before this
              the meeting's own name appeared nowhere on the page you join it
              from — the tab said "Meeting Settings" and nothing said which
              meeting's settings they were. */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex min-w-0 flex-col gap-1">
              {status ? (
                <span className="text-[11px] font-semibold uppercase tracking-wide text-primary">
                  {status}
                </span>
              ) : null}
              <h1 className="truncate text-xl font-semibold text-gray-900 sm:text-2xl">
                {meetingName || 'Meeting'}
              </h1>
              {hostName ? (
                <p className="inline-flex items-center gap-1.5 text-sm text-gray-600">
                  <Users className="h-3.5 w-3.5 text-gray-400" />
                  Hosted by {hostName}
                </p>
              ) : null}
            </div>

            {meetingCode ? (
              <div className="flex shrink-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5">
                <span className="text-[11px] font-medium text-gray-500">Meeting ID</span>
                <span className="max-w-[12rem] truncate text-[13px] font-semibold text-gray-900">
                  {meetingCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-ucass-primary-100"
                  aria-label="Copy the joining link"
                >
                  {hasCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {hasCopied ? 'Copied' : 'Copy link'}
                </button>
              </div>
            ) : null}
          </div>

          {children}
        </div>
      </div>
    </div>
  );
};

export default MeetingShell;
