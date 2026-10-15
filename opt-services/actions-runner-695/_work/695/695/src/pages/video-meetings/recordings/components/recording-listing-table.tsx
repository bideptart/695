import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDownUp,
  Check,
  ChevronDown,
  Download,
  FileText,
  FolderOpen,
  Info,
  Loader2,
  MessageCircle,
  Play,
  PlayCircle,
  Search,
  Share2,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { formatFileSize, getEnv, handleAlert, SESSION_NAME } from '@/lib/utils';
import { useUser } from '@/hooks/use-user';
import { ErrorBox, LoadingBox } from '../../pages/components';
import { errorText } from '@/lib/request-error-redaction';

/*
 * The prototype's Recordings view (#view-recordings): header with the folder
 * icon and "{n} items found", a toolbar with search, a Filter popover (Owner,
 * Size) and Sort (Newest / Oldest / Largest / Smallest), then the table
 * NAME | SIZE | RECORDED ON | OWNER | MEMBERS | ACTIONS. Every row action is
 * shown only when the caller says it is allowed.
 */

type SortKey = 'newest' | 'oldest' | 'largest' | 'smallest';
type SizeFilter = 'all' | 'small' | 'large';

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'newest', label: 'Newest' },
  { key: 'oldest', label: 'Oldest' },
  { key: 'largest', label: 'Largest' },
  { key: 'smallest', label: 'Smallest' },
];
const SIZE_THRESHOLD = 15 * 1024 * 1024;

export interface RecordingPermissions {
  canPlay: (record: any) => boolean;
  canDownload: (record: any) => boolean;
  canShare: (record: any) => boolean;
  canOpenChat: (record: any) => boolean;
  canViewTranscript: (record: any) => boolean;
}

interface RecordingListingTableProps extends RecordingPermissions {
  title: string;
  records?: any[];
  isLoading: boolean;
  isError?: boolean;
  isRetrying?: boolean;
  onRetry?: () => void;
  onPlay: (record: any) => void;
  onChat: (record: any) => void;
  onShare: (record: any) => void;
}

export const formatRecordedOn = (dateValue?: string) => {
  if (!dateValue) return '—';
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
};

const formatRecordingDuration = (value?: number | string) => {
  const duration = Number(value);
  if (!Number.isFinite(duration) || duration <= 0) return '';
  const totalSeconds = Math.round(duration);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;
};

export const getFlatMeetingMembers = (record: any): any[] => {
  const rawMembers = record?.meeting?.members;
  if (!Array.isArray(rawMembers)) return [];
  return rawMembers.flatMap((memberGroup: any) => {
    if (Array.isArray(memberGroup)) return memberGroup;
    if (Array.isArray(memberGroup?.user_detail)) return memberGroup.user_detail;
    return [memberGroup];
  });
};

export const getOwnerLabel = (record: any) => {
  const sharedBy = record?.videoSharedBy;
  if (sharedBy && typeof sharedBy === 'object') {
    const fullName = `${sharedBy?.firstName || ''} ${sharedBy?.lastName || ''}`.trim();
    return fullName || sharedBy?.email || 'Shared user';
  }
  const creator = getFlatMeetingMembers(record).find(
    (member: any) => member?.userId === record?.createdById,
  );
  if (creator?.name) return creator.name;
  if (creator?.email) return creator.email;
  return 'You';
};

const getMemberNames = (record: any): string[] => {
  const rawMembers = record?.meeting?.members;
  if (!Array.isArray(rawMembers)) return [];
  return rawMembers
    .map((member: any) =>
      member?.type === 'GUEST'
        ? `${member?.name || member?.email || 'Guest'} (Guest)`
        : String(member?.name || ''),
    )
    .map((name: string) => name.trim())
    .filter(Boolean);
};

const isSharedWithCurrentUserNonAdmin = (record: any, user: any): boolean => {
  const uuid = String(user?.user_info?.uuid || user?.uuid || '').trim();
  const email = String(user?.user_info?.email || user?.email || '')
    .trim()
    .toLowerCase();
  if (!uuid && !email) return false;
  const match = getFlatMeetingMembers(record).find((member: any) => {
    const memberId = String(member?.userId || member?.user_uuid || member?.uuid || '').trim();
    const memberEmail = String(member?.email || '')
      .trim()
      .toLowerCase();
    return (uuid && memberId === uuid) || (email && memberEmail === email);
  });
  return (
    Boolean(match) &&
    String(match?.type || '')
      .trim()
      .toUpperCase() !== 'ADMIN'
  );
};

export const recordingSizeBytes = (record: any) =>
  Number(record?.recordingSize ?? record?.fileSize ?? 0) || 0;

export const recordingTitle = (record: any) =>
  record?.meeting?.name || record?.meetName || record?.name || 'Untitled recording';

/** Authenticated blob download of a recording file (the media URL needs the bearer token). */
export const useRecordingDownload = () => {
  const { user: userInfo } = useUser();
  const [downloadingRecordId, setDownloadingRecordId] = useState('');

  const download = async (record: any) => {
    const recordId = String(record?._id || '');
    if (!recordId || downloadingRecordId === recordId) return;
    const companyUuid = userInfo?.company_info?.uuid || '';
    const fileName = record?.name || '';
    if (!companyUuid || !fileName) return;

    const mediaUrl = `${getEnv().VITE_API_BASE_URL}/api/media/${companyUuid}/video_recording/${encodeURIComponent(fileName)}`;
    setDownloadingRecordId(recordId);
    try {
      const accessToken = localStorage.getItem(SESSION_NAME) || '';
      const response = await fetch(mediaUrl, {
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      const link = document.createElement('a');
      link.href = window.URL.createObjectURL(blob);
      link.download = fileName || 'download';
      document.body.appendChild(link);
      link.click();
      window.URL.revokeObjectURL(link.href);
      link.remove();
    } catch (error) {
      console.error('Failed to download recording:', errorText(error));
      handleAlert({ text: "Couldn't download this recording. Please try again.", type: 'error' });
    } finally {
      setDownloadingRecordId('');
    }
  };

  return { download, downloadingRecordId };
};

/** A popover anchored under its toolbar button; closes on outside click and Escape. */
const ToolbarPopover = ({
  label,
  icon,
  active,
  className,
  children,
}: {
  label: string;
  icon: ReactNode;
  active?: boolean;
  className?: string;
  children: (close: () => void) => ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div className="toolbar-popover-wrap" ref={wrapRef}>
      <button
        ref={buttonRef}
        type="button"
        className="btn-toolbar"
        aria-expanded={open}
        aria-haspopup="dialog"
        data-active={active || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        {icon}
        {label}
        <span className="chevron" aria-hidden="true">
          <ChevronDown size={14} />
        </span>
      </button>
      {open ? (
        <div className={`vmx-popover ${className || ''}`} role="dialog" aria-label={label}>
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  );
};

const RecordingListingTable = ({
  title,
  records,
  isLoading,
  isError,
  isRetrying,
  onRetry,
  onPlay,
  onChat,
  onShare,
  canPlay,
  canDownload,
  canShare,
  canOpenChat,
  canViewTranscript,
}: RecordingListingTableProps) => {
  const { user: userInfo } = useUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const searchParamValue = searchParams.get('search') || '';
  const [searchText, setSearchText] = useState(searchParamValue);
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>('all');
  const [draftOwner, setDraftOwner] = useState('all');
  const [draftSize, setDraftSize] = useState<SizeFilter>('all');
  const { download: handleDownloadRecording, downloadingRecordId } = useRecordingDownload();

  useEffect(() => {
    setSearchText(searchParamValue);
  }, [searchParamValue]);

  const handleSearchChange = (value: string) => {
    setSearchText(value);
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set('search', value);
        else next.delete('search');
        return next;
      },
      { replace: true },
    );
  };

  // `records` is undefined while loading and when the API returns no rows.
  const allRecords = useMemo(() => (Array.isArray(records) ? records : []), [records]);

  const normalizedRecords = useMemo(
    () =>
      allRecords.map((record, index) => ({
        record,
        key: String(record?._id || record?.name || index),
        title: recordingTitle(record),
        fileName: record?.meetName || record?.name || '',
        ownerLabel: getOwnerLabel(record),
        recordedOn: formatRecordedOn(record?.createdAt),
        createdMs: new Date(record?.createdAt || 0).getTime() || 0,
        sizeBytes: recordingSizeBytes(record),
        duration: formatRecordingDuration(record?.recordingDuration),
        memberNames: getMemberNames(record),
        sharedWithMe: isSharedWithCurrentUserNonAdmin(record, userInfo),
      })),
    [allRecords, userInfo],
  );

  const ownerOptions = useMemo(
    () =>
      Array.from(new Set(normalizedRecords.map((row) => row.ownerLabel))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [normalizedRecords],
  );

  const filteredRecords = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    const rows = normalizedRecords.filter((row) => {
      if (query) {
        const haystack =
          `${row.title} ${row.fileName} ${row.ownerLabel} ${row.record?.meetingId || ''} ${row.memberNames.join(' ')}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      if (ownerFilter !== 'all' && row.ownerLabel !== ownerFilter) return false;
      if (sizeFilter === 'small' && row.sizeBytes >= SIZE_THRESHOLD) return false;
      if (sizeFilter === 'large' && row.sizeBytes < SIZE_THRESHOLD) return false;
      return true;
    });
    return rows.sort((a, b) => {
      switch (sortBy) {
        case 'oldest':
          return a.createdMs - b.createdMs;
        case 'largest':
          return b.sizeBytes - a.sizeBytes;
        case 'smallest':
          return a.sizeBytes - b.sizeBytes;
        case 'newest':
        default:
          return b.createdMs - a.createdMs;
      }
    });
  }, [normalizedRecords, searchText, ownerFilter, sizeFilter, sortBy]);

  const filterActive = ownerFilter !== 'all' || sizeFilter !== 'all';
  const showCount = !isLoading && !isError;

  const renderMembers = (names: string[]) => {
    if (!names.length) return <span>—</span>;
    const label = `${names.length} ${names.length === 1 ? 'member' : 'members'}`;
    return (
      <CustomTooltip
        side="top"
        className="bg-black text-white border-black max-w-[260px]"
        text={
          <div className="min-w-[170px]">
            <p className="mb-1 text-sm font-semibold">{label}</p>
            <div className="max-h-40 overflow-y-auto pr-1">
              {names.map((name, index) => (
                <p
                  key={`${name}-${index}`}
                  className="border-t border-white/25 py-0.5 text-xs first:border-t-0"
                >
                  {name}
                </p>
              ))}
            </div>
          </div>
        }
      >
        <button
          type="button"
          className="cursor-default whitespace-nowrap bg-transparent text-inherit"
        >
          {label}
        </button>
      </CustomTooltip>
    );
  };

  const renderActions = (record: any, rowTitle: string) => {
    const isDownloading = downloadingRecordId === String(record?._id || '');
    const meetingCode = String(record?.meetingId || '').trim();
    return (
      <div className="rec-actions">
        {canPlay(record) ? (
          <button
            type="button"
            className="rec-action-btn"
            title="Play"
            aria-label={`Play ${rowTitle}`}
            onClick={() => onPlay(record)}
          >
            <Play size={14} />
          </button>
        ) : null}
        {canViewTranscript(record) && meetingCode && record?._id ? (
          <Link
            className="rec-action-btn"
            title="Transcript"
            aria-label={`Transcript and details for ${rowTitle}`}
            to={`/recording-details?meetingCode=${encodeURIComponent(meetingCode)}&id=${encodeURIComponent(record._id)}`}
          >
            <FileText size={14} />
          </Link>
        ) : null}
        {canDownload(record) ? (
          <button
            type="button"
            className="rec-action-btn"
            title={isDownloading ? 'Downloading…' : 'Download'}
            aria-label={`Download ${rowTitle}`}
            onClick={() => handleDownloadRecording(record)}
            disabled={isDownloading}
          >
            {isDownloading ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Download size={14} />
            )}
          </button>
        ) : null}
        {canShare(record) ? (
          <button
            type="button"
            className="rec-action-btn"
            title="Share"
            aria-label={`Share ${rowTitle}`}
            onClick={() => onShare(record)}
          >
            <Share2 size={14} />
          </button>
        ) : null}
        {canOpenChat(record) ? (
          <button
            type="button"
            className="rec-action-btn"
            title="Meeting chat"
            aria-label={`Open meeting chat for ${rowTitle}`}
            onClick={() => onChat(record)}
          >
            <MessageCircle size={14} />
          </button>
        ) : null}
      </div>
    );
  };

  return (
    <>
      <div className="recordings-header">
        <div className="recordings-heading">
          <span className="folder-icon" aria-hidden="true">
            <FolderOpen size={18} />
          </span>
          <div>
            <div className="recordings-title-row">
              <h3>{title}</h3>
              <CustomTooltip text="Recordings of meetings you can access" side="top">
                <span className="info-dot" aria-hidden="true">
                  <Info size={13} />
                </span>
              </CustomTooltip>
            </div>
            <p>Manage recordings, archives, and meeting transcripts.</p>
          </div>
        </div>
        {showCount ? (
          <div className="recordings-count" aria-live="polite">
            {filteredRecords.length} {filteredRecords.length === 1 ? 'item' : 'items'} found
          </div>
        ) : null}
      </div>

      <div className="list-toolbar">
        <label className="search-box">
          <Search size={14} aria-hidden="true" />
          <span className="sr-only">Search recordings</span>
          <input
            type="text"
            value={searchText}
            onChange={(event) => handleSearchChange(event.target.value)}
            placeholder="Search recordings..."
          />
          {searchText ? (
            <button
              type="button"
              className="search-clear-btn"
              aria-label="Clear search"
              onClick={() => handleSearchChange('')}
            >
              <X size={11} />
            </button>
          ) : null}
        </label>

        <ToolbarPopover
          label="Filter"
          icon={<SlidersHorizontal size={14} aria-hidden="true" />}
          active={filterActive}
          className="filter-popover"
        >
          {(close) => (
            <>
              <div className="popover-group">
                <label htmlFor="vmx-rec-owner">Owner</label>
                <select
                  id="vmx-rec-owner"
                  value={draftOwner}
                  onChange={(event) => setDraftOwner(event.target.value)}
                >
                  <option value="all">All Owners</option>
                  {ownerOptions.map((owner) => (
                    <option key={owner} value={owner}>
                      {owner}
                    </option>
                  ))}
                </select>
              </div>
              <div className="popover-group">
                <label htmlFor="vmx-rec-size">Size</label>
                <select
                  id="vmx-rec-size"
                  value={draftSize}
                  onChange={(event) => setDraftSize(event.target.value as SizeFilter)}
                >
                  <option value="all">Any Size</option>
                  <option value="small">Under 15 MB</option>
                  <option value="large">15 MB and above</option>
                </select>
              </div>
              <div className="popover-actions">
                <button
                  type="button"
                  className="vmx-btn vmx-btn-ghost vmx-btn-sm"
                  onClick={() => {
                    setDraftOwner('all');
                    setDraftSize('all');
                    setOwnerFilter('all');
                    setSizeFilter('all');
                    close();
                  }}
                >
                  Reset
                </button>
                <button
                  type="button"
                  className="vmx-btn vmx-btn-primary vmx-btn-sm"
                  onClick={() => {
                    setOwnerFilter(draftOwner);
                    setSizeFilter(draftSize);
                    close();
                  }}
                >
                  Apply
                </button>
              </div>
            </>
          )}
        </ToolbarPopover>

        <ToolbarPopover
          label="Sort"
          icon={<ArrowDownUp size={14} aria-hidden="true" />}
          active={sortBy !== 'newest'}
        >
          {(close) => (
            <div role="menu" aria-label="Sort recordings">
              {SORT_OPTIONS.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={sortBy === option.key}
                  className="popover-option"
                  onClick={() => {
                    setSortBy(option.key);
                    close();
                  }}
                >
                  {option.label}
                  {sortBy === option.key ? <Check size={14} aria-hidden="true" /> : null}
                </button>
              ))}
            </div>
          )}
        </ToolbarPopover>
      </div>

      {isLoading ? (
        <LoadingBox text="Loading recordings..." />
      ) : isError ? (
        <ErrorBox text="Unable to load recordings." onRetry={onRetry} retrying={isRetrying} />
      ) : !allRecords.length ? (
        <div className="empty-state">
          <FolderOpen size={40} strokeWidth={1.5} aria-hidden="true" />
          <h4>No recordings available!</h4>
          <p>Recorded meetings will appear here once available.</p>
        </div>
      ) : !filteredRecords.length ? (
        <div className="empty-state">
          <Search size={34} strokeWidth={1.5} aria-hidden="true" />
          <h4>No matching results</h4>
          <p>Try changing search text or filters.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="recordings-table">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Size</th>
                <th scope="col">Recorded on</th>
                <th scope="col">Owner</th>
                <th scope="col">Members</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRecords.map((row) => (
                <tr key={row.key}>
                  <td>
                    <div className="rec-name-cell">
                      <span className="rec-icon" aria-hidden="true">
                        <PlayCircle size={15} />
                      </span>
                      <div className="rec-name-text">
                        <span className="rec-title" title={row.title}>
                          {row.title}
                        </span>
                        <span className="rec-sub">
                          {[row.duration, row.record?.meetingId].filter(Boolean).join(' · ') ||
                            'Meeting'}
                          {row.sharedWithMe ? (
                            <CustomTooltip text="Shared with you" side="top">
                              <span className="inline-flex" aria-label="Shared with you">
                                <Share2 size={11} />
                              </span>
                            </CustomTooltip>
                          ) : null}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="num">{row.sizeBytes ? formatFileSize(row.sizeBytes) : '—'}</td>
                  <td className="num">{row.recordedOn}</td>
                  <td>{row.ownerLabel}</td>
                  <td>{renderMembers(row.memberNames)}</td>
                  <td>{renderActions(row.record, row.title)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
};

export default RecordingListingTable;
