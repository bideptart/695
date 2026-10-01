import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  Info,
  KeyRound,
  ShieldCheck,
  Users,
  UsersRound,
} from 'lucide-react';
import { handleAlert } from '@/lib/utils';
import { generatePrivateMeetingLink, getPrivateMeetingLink } from '@/services/api';
import {
  useVideoAccess,
  VIDEO_PERMISSIONS,
  VIDEO_TIER_LABEL,
  type VideoTier,
} from '@/lib/video-access';
import { AccessDenied, PageTable, SectionTitle, VideoPage } from './components';

type SectionKey = 'personal' | 'roles';

const SECTIONS: Array<{ key: SectionKey; label: string; desc: string; adminOnly: boolean }> = [
  {
    key: 'personal',
    label: 'Personal meeting',
    desc: 'Your personal meeting link, which anyone with the link can use to join you.',
    adminOnly: false,
  },
  {
    key: 'roles',
    label: 'Roles & permissions',
    desc: 'What each role may do in Video, and over which scope.',
    adminOnly: true,
  },
];

const TIERS: VideoTier[] = ['admin', 'location_admin', 'manager', 'agent'];
const SCOPE_LABEL = { all: 'All', own: 'Own' } as const;

/** The app's own administration screens (routes in src/router/index.tsx). */
const ADMIN_LINKS = [
  { to: '/admin-settings/people', label: 'Users', note: 'People and their roles', icon: Users },
  { to: '/admin-settings/roles', label: 'Roles', note: 'Role definitions', icon: ShieldCheck },
  {
    to: '/admin-settings/company/locations',
    label: 'Locations',
    note: 'Company locations',
    icon: Building2,
  },
  { to: '/teams', label: 'Teams', note: 'Teams and members', icon: UsersRound },
];

const PersonalMeeting = () => {
  const origin = window.location.origin;
  const [copied, setCopied] = useState(false);

  const { data: privateLink, isPending, isError, refetch } = useQuery({
    queryKey: ['getPrivateLinkQueryFn'],
    queryFn: () => getPrivateMeetingLink(),
    select: (data: any) => data?.data?.data?.result,
  });
  const { mutate: generate, isPending: isGenerating } = useMutation({
    mutationFn: generatePrivateMeetingLink,
    onSuccess: () => refetch(),
  });

  const meetCode = privateLink?.meetingId;
  const link = meetCode ? `${origin}/video-meet?meetCode=${meetCode}` : '';

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
      handleAlert({ text: 'Meeting link copied successfully!', type: 'success' });
    } catch {
      handleAlert({ text: "Couldn't copy the link. Copy it from the page instead.", type: 'error' });
    }
  };

  return (
    <div className="vmx-card vmx-settings-card">
      <h3>Personal meeting</h3>
      <p>Generate or copy your personal meeting link.</p>
      {isPending ? (
        <p className="page-note">Loading your meeting link...</p>
      ) : link ? (
        <div className="vmx-link-row">
          <span className="text-[0.8125rem] text-[color:var(--text-secondary)]">
            Personal meeting link:
          </span>
          <a href={link} target="_blank" rel="noreferrer">
            {link}
          </a>
          <button
            type="button"
            className="rec-action-btn"
            onClick={copyLink}
            aria-label={copied ? 'Link copied' : 'Copy meeting link'}
            title={copied ? 'Copied' : 'Copy link'}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
          </button>
          <a
            href={link}
            target="_blank"
            rel="noreferrer"
            className="rec-action-btn"
            aria-label="Open meeting link in a new tab"
            title="Open"
          >
            <ExternalLink size={14} />
          </a>
        </div>
      ) : (
        <>
          <span className="vmx-callout" role={isError ? 'alert' : undefined}>
            <Info size={16} aria-hidden="true" />
            The private meeting link has not been generated yet
          </span>
          <button
            type="button"
            className="vmx-btn vmx-btn-primary vmx-btn-sm w-fit"
            onClick={() => generate()}
            disabled={isGenerating}
          >
            <KeyRound size={14} aria-hidden="true" />
            {isGenerating ? 'Generating...' : 'Generate'}
          </button>
        </>
      )}
    </div>
  );
};

const RolesMatrix = () => (
  <>
    <PageTable
      heads={['Permission', ...TIERS.map((tier) => VIDEO_TIER_LABEL[tier])]}
      caption="Video roles and permissions"
    >
      {Object.entries(VIDEO_PERMISSIONS).map(([perm, grant]) => (
        <tr key={perm}>
          <td>
            <code>{perm}</code>
          </td>
          {TIERS.map((tier) => {
            const scope = grant[tier];
            return (
              <td key={tier}>
                {scope === 'never' ? (
                  <span className="perm-no" aria-label="Not allowed">
                    —
                  </span>
                ) : (
                  <span className="perm-yes">{SCOPE_LABEL[scope]}</span>
                )}
              </td>
            );
          })}
        </tr>
      ))}
    </PageTable>
    <p className="page-note">
      “Own” means meetings the person created or hosts. These rules are applied in the app only;
      the server does not enforce them yet.
    </p>
  </>
);

const AdminLinks = () => (
  <div className="mt-5">
    <SectionTitle>Administration</SectionTitle>
    <div className="vmx-card vmx-settings-card">
      <p>Users, roles, locations and teams are managed in the app’s admin settings.</p>
      <div className="vmx-admin-links">
        {ADMIN_LINKS.map(({ to, label, note, icon: LinkIcon }) => (
          <Link key={to} to={to} className="vmx-admin-link">
            <span className="rec-icon" aria-hidden="true">
              <LinkIcon size={15} />
            </span>
            <span>
              {label}
              <small>{note}</small>
            </span>
          </Link>
        ))}
      </div>
    </div>
  </div>
);

const VideoSettingsPage = () => {
  const { can, isAdmin } = useVideoAccess();
  const [searchParams, setSearchParams] = useSearchParams();

  if (!can('settings.view')) return <AccessDenied pageKey="settings" />;

  const sections = SECTIONS.filter((section) => !section.adminOnly || isAdmin);
  const requested = searchParams.get('section');
  const current = sections.find((section) => section.key === requested) || sections[0];

  return (
    <VideoPage title={current.label} description={current.desc}>
      <nav className="page-subnav" aria-label="Settings pages">
        {sections.map((section) => (
          <button
            key={section.key}
            type="button"
            className={`nav-tab${section.key === current.key ? ' active' : ''}`}
            aria-current={section.key === current.key ? 'page' : undefined}
            onClick={() =>
              setSearchParams(
                (prev) => {
                  const next = new URLSearchParams(prev);
                  next.set('section', section.key);
                  return next;
                },
                { replace: true },
              )
            }
          >
            {section.label}
          </button>
        ))}
      </nav>

      {current.key === 'roles' ? <RolesMatrix /> : <PersonalMeeting />}
      {isAdmin ? <AdminLinks /> : null}
    </VideoPage>
  );
};

export default VideoSettingsPage;
