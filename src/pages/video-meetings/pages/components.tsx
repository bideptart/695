import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Crown, Lock, User, Users } from 'lucide-react';
import { useVideoAccess, type VideoTier } from '@/lib/video-access';
import { cn } from '@/lib/utils';
import '@/styles/video-redesign.css';
import './pages.css';

const TIER_ICON: Record<VideoTier, typeof Crown> = {
  admin: Crown,
  location_admin: Building2,
  manager: Users,
  agent: User,
};

/** The signed-in user's video role, coloured like the prototype's role pill. */
export const RolePill = () => {
  const { tier, tierLabel } = useVideoAccess();
  const TierIcon = TIER_ICON[tier];
  return (
    <span className="vmx-role-pill" data-role={tier} title={`Your role: ${tierLabel}`}>
      <span className="vmx-role-pill-icon" aria-hidden="true">
        <TierIcon size={13} strokeWidth={2.25} />
      </span>
      {tierLabel}
    </span>
  );
};

export const RoleTag = ({ tier, label }: { tier: VideoTier; label: string }) => (
  <span className="vmx-role-tag" data-role={tier}>
    {label}
  </span>
);

/** Page root: `.vmx` scope, a centred column and the prototype's page banner. */
export const VideoPage = ({
  title,
  description,
  children,
  className,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) => (
  <section className={cn('vmx vmx-page', className)} aria-label={title}>
    <div className="vmx-page-inner">
      <header className="page-header-banner">
        <div className="min-w-0">
          <h1>{title}</h1>
          {description ? <p>{description}</p> : null}
        </div>
        <RolePill />
      </header>
      {children}
    </div>
  </section>
);

export const AccessDenied = ({ pageKey }: { pageKey: string }) => {
  const { tierLabel } = useVideoAccess();
  return (
    <VideoPage title="Access denied">
      <div className="state-box" role="alert">
        <Lock size={34} strokeWidth={1.5} aria-hidden="true" />
        <h4>You do not have access to this page.</h4>
        <p>
          {tierLabel} is not allowed to open “{pageKey}”.
        </p>
        <Link to="/video" className="vmx-btn vmx-btn-primary vmx-btn-sm">
          Back to Meetings
        </Link>
      </div>
    </VideoPage>
  );
};

export const KpiGrid = ({ children }: { children: ReactNode }) => (
  <div className="kpi-grid">{children}</div>
);

export const KpiCard = ({
  label,
  value,
  sub,
  loading,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  loading?: boolean;
}) => (
  <div className="kpi-card">
    <div className="kpi-value" aria-busy={loading || undefined}>
      {loading ? '…' : value}
    </div>
    <div className="kpi-label">{label}</div>
    {sub ? <div className="kpi-sub">{sub}</div> : null}
  </div>
);

export const LoadingBox = ({ text }: { text: string }) => (
  <div className="state-box" role="status">
    <div className="vmx-spinner" aria-hidden="true" />
    <h4>{text}</h4>
  </div>
);

export const ErrorBox = ({
  text,
  onRetry,
  retrying,
}: {
  text: string;
  onRetry?: () => void;
  retrying?: boolean;
}) => (
  <div className="state-box error-box" role="alert">
    <h4>{text}</h4>
    {onRetry ? (
      <button
        type="button"
        className="vmx-btn vmx-btn-outline vmx-btn-sm"
        onClick={onRetry}
        disabled={retrying}
      >
        {retrying ? 'Trying again…' : 'Try again'}
      </button>
    ) : null}
  </div>
);

export const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h2 className="page-section-title">{children}</h2>
);

/** Prototype `pageTable`: a plain table in a card, with an empty row. */
export const PageTable = ({
  heads,
  children,
  isEmpty,
  empty = 'Nothing to show.',
  caption,
}: {
  heads: ReactNode[];
  children?: ReactNode;
  isEmpty?: boolean;
  empty?: string;
  caption?: string;
}) => (
  <div className="table-wrap page-table">
    <table className="recordings-table">
      {caption ? <caption className="sr-only">{caption}</caption> : null}
      <thead>
        <tr>
          {heads.map((head, index) => (
            <th key={index} scope="col">
              {head}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {isEmpty ? (
          <tr>
            <td colSpan={heads.length} className="td-empty">
              {empty}
            </td>
          </tr>
        ) : (
          children
        )}
      </tbody>
    </table>
  </div>
);
