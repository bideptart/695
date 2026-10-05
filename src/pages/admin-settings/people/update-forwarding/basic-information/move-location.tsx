/* Location field and the dialog that moves a person to another office.
 *
 * Save (/api/user/update) ignores site_uuid, so a move goes through
 * POST /api/user/office-transfer/:uuid: a dry run on pick, the write on
 * confirm. Same country only; desk phones stay behind. That route is not
 * built yet, so the button stays off (OFFICE_TRANSFER_AVAILABLE).
 *
 * `mcm-fitem`, not `mcm-field`: the latter is input chrome and stretches into
 * a tall card beside Extension. The dialog portals outside `.mcm-page`, so it
 * carries `.mcm-dialog` for the tokens and `.btn` styles.
 */
import { FC, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  Check,
  Clock3,
  Hash,
  Loader2,
  MonitorSmartphone,
  Phone,
  Search,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { cn, formatPhoneNumber, handleAlert } from '@/lib/utils';
import { officeTransfer, type OfficeTransferBody } from '@/services/api';
import { v4 as uuidv4 } from 'uuid';

type SiteRow = {
  uuid: string;
  name: string;
  country?: string | null;
  city?: string | null;
  state?: string | null;
};

type Props = {
  personUuid: string | null;
  personName: string;
  currentSiteUuid: string;
  currentSiteLabel: string;
  sites: SiteRow[];
  isLoading?: boolean;
  onMoved: (destination: { uuid: string; name: string }) => void;
};

type PreviewRow = { kind: string; label: string; uuid: string; action: string; note: string };

type PreviewState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'ready'; rows: PreviewRow[] }
  | { status: 'blocked'; message: string };

const SEARCH_THRESHOLD = 6;

/* POST /api/user/office-transfer/:uuid is not on the server yet (404 on every
   live service, 2 Oct 2026). Turn this on in the change that installs it. */
export const OFFICE_TRANSFER_AVAILABLE = false;

const describeTransferError = (error: any, fallback: string): string => {
  const data = error?.response?.data;
  const fromBody =
    data?.message ||
    data?.data?.message ||
    data?.error?.message ||
    (typeof data === 'string' ? data : '');
  if (fromBody) return String(fromBody);
  if (error?.code === 'ERR_NETWORK' || error?.message === 'Network Error') {
    return "We couldn't reach the server. Check your connection and try again.";
  }
  if (error?.message) return String(error.message);
  return fallback;
};

const unwrap = (res: any) => {
  const payload = res?.data?.data ?? res?.data ?? {};
  return { message: String(payload?.message || ''), result: payload?.result ?? payload ?? {} };
};

const sameCountry = (a?: SiteRow, b?: SiteRow) => {
  const from = String(a?.country || '').toUpperCase();
  const to = String(b?.country || '').toUpperCase();
  return !from || !to || from === to;
};

const placeOf = (site?: SiteRow) =>
  [site?.city, site?.state || site?.country].map((part) => String(part || '').trim()).filter(Boolean).join(', ');

const prettyNumber = (raw: string) => formatPhoneNumber(raw) || raw;

const listOf = (items: string[]) =>
  items.length <= 1
    ? items[0] || ''
    : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

const Strong: FC<{ children: ReactNode }> = ({ children }) => (
  <span className="font-medium text-[var(--ink)]">{children}</span>
);

type Line = { key: string; icon: ReactNode; tone?: 'warn' | 'muted'; body: ReactNode };

/* Turns the server's dry-run rows into plain sentences. The server decides
   WHAT happens; this only decides how it reads. */
const describeRows = (rows: PreviewRow[], fromName: string, toName: string, hasFrom: boolean): Line[] => {
  const lines: Line[] = [];
  const of = (kind: string, action?: string) =>
    rows.filter((row) => row.kind === kind && (!action || row.action === action));

  lines.push({
    key: 'office',
    icon: <Building2 className="size-4" />,
    body: hasFrom ? (
      <>
        They'll work from <Strong>{toName}</Strong> instead of {fromName}.
      </>
    ) : (
      <>
        They'll be placed at <Strong>{toName}</Strong>.
      </>
    ),
  });

  const moving = of('number', 'moves').map((row) => prettyNumber(row.label));
  if (moving.length === 1) {
    lines.push({
      key: 'numbers',
      icon: <Phone className="size-4" />,
      body: (
        <>
          <Strong>{moving[0]}</Strong> goes with them. Callers won't notice a thing.
        </>
      ),
    });
  } else if (moving.length > 1) {
    lines.push({
      key: 'numbers',
      icon: <Phone className="size-4" />,
      body: (
        <>
          Their {moving.length} numbers go with them: <Strong>{listOf(moving)}</Strong>.
        </>
      ),
    });
  }

  const released = of('number', 'released').map((row) => prettyNumber(row.label));
  if (released.length) {
    lines.push({
      key: 'released',
      icon: <Phone className="size-4" />,
      tone: 'warn',
      body: (
        <>
          <Strong>{listOf(released)}</Strong> can't be used at {toName}, so{' '}
          {released.length === 1 ? 'it comes' : 'they come'} off them.
        </>
      ),
    });
  }

  const staying = of('device', 'left-behind').map((row) => row.label);
  if (staying.length) {
    lines.push({
      key: 'devices',
      icon: <MonitorSmartphone className="size-4" />,
      body:
        staying.length === 1 ? (
          <>
            <Strong>{staying[0]}</Strong> stays {hasFrom ? `at ${fromName}` : 'where it is'} for
            whoever sits there next.
          </>
        ) : (
          <>
            Their {staying.length} desk phones stay {hasFrom ? `at ${fromName}` : 'where they are'}.
          </>
        ),
    });
  }

  of('extension').forEach((row) => {
    const range = row.note.match(/\((\d+)\D+(\d+)\)/);
    lines.push({
      key: `ext-${row.label}`,
      icon: <Hash className="size-4" />,
      tone: 'warn',
      body: (
        <>
          Extension <Strong>{row.label}</Strong> is outside {toName}'s range
          {range ? ` (${range[1]}–${range[2]})` : ''}. It still works, and you can change it
          afterwards.
        </>
      ),
    });
  });

  if (hasFrom) {
    lines.push({
      key: 'history',
      icon: <Clock3 className="size-4" />,
      tone: 'muted',
      body: <>Past calls stay in {fromName}'s reports.</>,
    });
  }

  return lines;
};

const LocationField: FC<Props> = ({
  personUuid,
  personName,
  currentSiteUuid,
  currentSiteLabel,
  sites,
  isLoading,
  onMoved,
}) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [destinationUuid, setDestinationUuid] = useState('');
  const [preview, setPreview] = useState<PreviewState>({ status: 'idle' });
  const [confirmError, setConfirmError] = useState('');
  const [query, setQuery] = useState('');
  const [flash, setFlash] = useState(false);
  const requestUuidRef = useRef(uuidv4());
  const selectedRef = useRef('');

  const currentSite = sites.find((s) => s.uuid === currentSiteUuid);
  const hasFrom = !!currentSiteUuid;
  const fromName = currentSiteLabel || currentSite?.name || 'their current office';
  const destination = sites.find((s) => s.uuid === destinationUuid);
  const toName = destination?.name || '';
  const who = personName || 'this person';
  const canChange = OFFICE_TRANSFER_AVAILABLE && !!personUuid && !isLoading;

  const previewRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (preview.status !== 'ready' && preview.status !== 'blocked') return;
    previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [preview.status]);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(false), 1800);
    return () => window.clearTimeout(timer);
  }, [flash]);

  const offices = useMemo(
    () =>
      sites
        .filter((site) => site.uuid && site.uuid !== currentSiteUuid)
        .map((site) => ({ site, allowed: !hasFrom || sameCountry(currentSite, site) }))
        .sort((a, b) => Number(b.allowed) - Number(a.allowed) || a.site.name.localeCompare(b.site.name)),
    [sites, currentSiteUuid, currentSite, hasFrom],
  );
  const allowedCount = offices.filter((o) => o.allowed).length;
  const visibleOffices = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return offices;
    return offices.filter(({ site }) =>
      `${site.name} ${placeOf(site)}`.toLowerCase().includes(needle),
    );
  }, [offices, query]);

  const buildBody = (dryRun: boolean, siteUuid: string): OfficeTransferBody => ({
    site_uuid: siteUuid,
    expected_site_uuid: currentSiteUuid || null,
    expected_no_office: !currentSiteUuid,
    move_device_uuids: [],
    transfer_request_uuid: requestUuidRef.current,
    dry_run: dryRun,
  });

  const check = useMutation({
    mutationFn: (siteUuid: string) => officeTransfer(personUuid as string, buildBody(true, siteUuid)),
    onSuccess: (res: any, siteUuid) => {
      if (siteUuid !== selectedRef.current) return;
      const { message, result } = unwrap(res);
      if (result?.would_go_ahead === false) {
        setPreview({ status: 'blocked', message: message || "This move can't go ahead." });
        return;
      }
      setPreview({ status: 'ready', rows: result?.preview?.rows || [] });
    },
    onError: (error: any, siteUuid) => {
      if (siteUuid !== selectedRef.current) return;
      setPreview({
        status: 'blocked',
        message: describeTransferError(error, "We couldn't check this move. Try again."),
      });
    },
  });

  const move = useMutation({
    mutationFn: () => officeTransfer(personUuid as string, buildBody(false, destinationUuid)),
    onSuccess: () => {
      const dest = destination;
      handleAlert({
        type: 'success',
        text: `${personName || 'They'} now ${personName ? 'works' : 'work'} from ${dest?.name || 'the new office'}.`,
      });
      setOpen(false);
      setFlash(true);
      if (dest) onMoved({ uuid: dest.uuid, name: dest.name });
      queryClient.invalidateQueries({ queryKey: ['fetchUsersList'] });
      queryClient.invalidateQueries({ queryKey: ['admin', 'desk-phones'] });
      queryClient.invalidateQueries({ queryKey: ['c12NextFreeExtension'] });
      queryClient.invalidateQueries({ queryKey: ['c12ExtensionCheck'] });
    },
    onError: (error: any) => {
      setConfirmError(describeTransferError(error, "The move didn't go through. Nothing was changed."));
    },
  });

  const openDialog = () => {
    if (!canChange) return;
    requestUuidRef.current = uuidv4();
    selectedRef.current = '';
    setDestinationUuid('');
    setPreview({ status: 'idle' });
    setConfirmError('');
    setQuery('');
    setOpen(true);
  };

  const pick = (siteUuid: string) => {
    if (siteUuid === destinationUuid || move.isPending) return;
    /* A new destination is a new intention; reusing the id would let a retry
       of the old one be mistaken for this one. */
    requestUuidRef.current = uuidv4();
    selectedRef.current = siteUuid;
    setDestinationUuid(siteUuid);
    setConfirmError('');
    setPreview({ status: 'checking' });
    check.mutate(siteUuid);
  };

  const canConfirm = preview.status === 'ready' && !move.isPending;
  const lines =
    preview.status === 'ready' ? describeRows(preview.rows, fromName, toName, hasFrom) : [];

  return (
    <div className="mcm-fitem self-start">
      <div className="rounded-[var(--r)] border border-[var(--line)] bg-[var(--surface)] p-3 space-y-2">
        <div className="mcm-field-h">
          <Label>Location</Label>
        </div>

        <div
          className={cn(
            'flex items-center gap-3 rounded-[var(--r-sm)] border px-2.5 py-2 transition-[background-color,border-color,box-shadow] duration-500',
            flash
              ? 'border-[var(--accent-edge)] bg-[var(--accent-wash)] shadow-[0_0_0_3px_var(--accent-wash)]'
              : 'border-[var(--line)] bg-[var(--surface-2)]',
          )}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-[var(--r-sm)] bg-[var(--accent-wash)] text-[var(--accent)]">
            {flash ? <Check className="size-4" /> : <Building2 className="size-4" />}
          </span>
          <div className="min-w-0 flex-1">
            {isLoading ? (
              <div className="space-y-1.5 py-0.5">
                <div className="h-3 w-28 animate-pulse rounded bg-[var(--surface-3)]" />
                <div className="h-2.5 w-20 animate-pulse rounded bg-[var(--surface-3)]" />
              </div>
            ) : (
              <>
                <div className="line-clamp-2 break-words text-sm leading-snug font-medium text-[var(--ink)]">
                  {currentSiteLabel || 'No office yet'}
                </div>
                <div className="line-clamp-1 break-words text-xs text-[var(--ink-4)]">
                  {currentSiteLabel ? placeOf(currentSite) || 'Office' : 'Pick where they work'}
                </div>
              </>
            )}
          </div>
          <button
            type="button"
            className="btn ghost sm shrink-0"
            disabled={!canChange}
            aria-describedby="person-location-note"
            onClick={openDialog}
          >
            {currentSiteLabel ? 'Change' : 'Set office'}
          </button>
        </div>
        <p className="mcm-field-note !mt-0" id="person-location-note">
          {OFFICE_TRANSFER_AVAILABLE
            ? 'Their number goes with them if they change office.'
            : 'Moving people between locations is coming soon.'}
        </p>
      </div>

      <Dialog open={open} onOpenChange={(next) => !move.isPending && setOpen(next)}>
        <DialogContent
          className="mcm-dialog gap-0 overflow-hidden p-0 sm:max-w-[520px]"
          showCloseButton={!move.isPending}
        >
          <DialogHeader className="gap-1.5 border-b border-[var(--line-2)] px-5 pt-5 pb-4 text-left sm:px-6">
            <DialogTitle className="text-[17px] font-semibold text-[var(--ink)]">
              {hasFrom ? `Move ${who} to another office` : `Choose an office for ${who}`}
            </DialogTitle>
            <DialogDescription className="text-sm text-[var(--ink-3)]">
              {hasFrom
                ? 'Pick where they’ll work from. We’ll show you exactly what changes before anything happens.'
                : 'Pick where they work. We’ll show you what changes before anything happens.'}
            </DialogDescription>
          </DialogHeader>

          <div className="max-h-[min(62dvh,560px)] space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
            {hasFrom ? (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface-2)] px-2.5 py-1 text-[var(--ink-2)]">
                  <Building2 className="size-3.5 shrink-0 text-[var(--ink-4)]" />
                  <span className="truncate">{fromName}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-[var(--ink-4)]" />
                <span
                  className={cn(
                    'inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 transition-colors duration-200',
                    toName
                      ? 'border-[var(--accent-edge)] bg-[var(--accent-wash)] font-medium text-[var(--accent-ink)]'
                      : 'border-dashed border-[var(--line)] text-[var(--ink-4)]',
                  )}
                >
                  <Building2 className="size-3.5 shrink-0" />
                  <span className="truncate">{toName || 'New office'}</span>
                </span>
              </div>
            ) : null}

            <div className="space-y-2">
              {offices.length > SEARCH_THRESHOLD ? (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[var(--ink-4)]" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search offices"
                    className="h-9 w-full rounded-[var(--r-sm)] border border-[var(--line)] bg-[var(--surface)] pr-3 pl-9 text-sm text-[var(--ink)] outline-none placeholder:text-[var(--ink-4)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-wash)]"
                  />
                </div>
              ) : null}

              {offices.length === 0 ? (
                <div className="rounded-[var(--r-sm)] border border-dashed border-[var(--line)] px-4 py-6 text-center">
                  <p className="text-sm font-medium text-[var(--ink-2)]">There's no other office yet</p>
                  <p className="mt-1 text-xs text-[var(--ink-4)]">
                    Add one under Company &amp; Locations, then come back here.
                  </p>
                </div>
              ) : (
                <div role="radiogroup" aria-label="New office" className="grid gap-1.5">
                  {visibleOffices.map(({ site, allowed }) => {
                    const selected = site.uuid === destinationUuid;
                    const place = placeOf(site);
                    return (
                      <label
                        key={site.uuid}
                        className={cn(
                          'group flex items-center gap-3 rounded-[var(--r-sm)] border px-3 py-2.5 transition-[background-color,border-color,box-shadow] duration-150',
                          'has-[:focus-visible]:shadow-[0_0_0_3px_var(--accent-wash)]',
                          !allowed && 'cursor-not-allowed opacity-60',
                          allowed && !selected && 'cursor-pointer border-[var(--line)] hover:border-[var(--accent-edge)] hover:bg-[var(--surface-2)]',
                          selected && 'border-[var(--accent)] bg-[var(--accent-wash)] shadow-[0_0_0_3px_var(--accent-wash)]',
                          !allowed && 'border-[var(--line-2)]',
                        )}
                      >
                        <input
                          type="radio"
                          name="office-transfer-destination"
                          className="sr-only"
                          value={site.uuid}
                          checked={selected}
                          disabled={!allowed || move.isPending}
                          onChange={() => pick(site.uuid)}
                        />
                        <span
                          className={cn(
                            'grid size-8 shrink-0 place-items-center rounded-[var(--r-sm)] transition-colors',
                            selected
                              ? 'bg-[var(--accent)] text-white'
                              : 'bg-[var(--surface-3)] text-[var(--ink-3)]',
                          )}
                        >
                          <Building2 className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-[var(--ink)]">
                            {site.name}
                          </span>
                          <span className="block truncate text-xs text-[var(--ink-4)]">
                            {allowed ? place || 'Office' : `${place ? `${place} · ` : ''}Different country`}
                          </span>
                        </span>
                        <span
                          className={cn(
                            'grid size-[18px] shrink-0 place-items-center rounded-full border transition-colors',
                            selected ? 'border-[var(--accent)] bg-[var(--accent)]' : 'border-[var(--line)] bg-[var(--surface)]',
                          )}
                          aria-hidden
                        >
                          {selected ? <Check className="size-3 text-white" strokeWidth={3} /> : null}
                        </span>
                      </label>
                    );
                  })}
                  {visibleOffices.length === 0 ? (
                    <p className="px-1 py-3 text-center text-sm text-[var(--ink-4)]">
                      No office matches “{query.trim()}”.
                    </p>
                  ) : null}
                  {allowedCount < offices.length ? (
                    <p className="px-1 pt-1 text-xs text-[var(--ink-4)]">
                      Moving to another country isn't supported yet, because their number can't go
                      with them.
                    </p>
                  ) : null}
                </div>
              )}
            </div>

            {preview.status !== 'idle' ? (
              <section
                ref={previewRef}
                aria-live="polite"
                className="animate-in fade-in-0 slide-in-from-top-1 rounded-[var(--r)] border border-[var(--line)] bg-[var(--surface-2)] duration-200"
              >
                <div className="flex items-center justify-between px-4 pt-3 pb-1">
                  <h3 className="text-xs font-semibold tracking-wide text-[var(--ink-3)] uppercase">
                    What changes
                  </h3>
                  {preview.status === 'checking' ? (
                    <Loader2 className="size-3.5 animate-spin text-[var(--ink-4)]" />
                  ) : null}
                </div>

                {preview.status === 'checking' ? (
                  <ul className="space-y-3 px-4 pt-2 pb-4">
                    {[72, 88, 60].map((width) => (
                      <li key={width} className="flex items-center gap-3">
                        <span className="size-7 shrink-0 animate-pulse rounded-full bg-[var(--surface-3)]" />
                        <span
                          className="h-3 animate-pulse rounded bg-[var(--surface-3)]"
                          style={{ width: `${width}%` }}
                        />
                      </li>
                    ))}
                  </ul>
                ) : null}

                {preview.status === 'blocked' ? (
                  <div className="flex gap-3 px-4 pt-2 pb-4" role="alert">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--crit-wash)] text-[var(--crit)]">
                      <AlertCircle className="size-4" />
                    </span>
                    <p className="pt-1 text-sm text-[var(--ink-2)]">{preview.message}</p>
                  </div>
                ) : null}

                {preview.status === 'ready' ? (
                  <ul className="space-y-2.5 px-4 pt-2 pb-4">
                    {lines.map((line) => (
                      <li
                        key={line.key}
                        className="animate-in fade-in-0 flex items-start gap-3 duration-300"
                      >
                        <span
                          className={cn(
                            'grid size-7 shrink-0 place-items-center rounded-full',
                            line.tone === 'warn'
                              ? 'bg-[var(--warn-wash)] text-[var(--warn)]'
                              : line.tone === 'muted'
                                ? 'bg-[var(--surface-3)] text-[var(--ink-4)]'
                                : 'bg-[var(--surface)] text-[var(--accent)] shadow-[var(--shadow-sm)]',
                          )}
                        >
                          {line.icon}
                        </span>
                        <p
                          className={cn(
                            'pt-1 text-sm leading-snug',
                            line.tone === 'muted' ? 'text-[var(--ink-4)]' : 'text-[var(--ink-2)]',
                          )}
                        >
                          {line.body}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : null}

            {confirmError ? (
              <div
                role="alert"
                className="animate-in fade-in-0 flex gap-2.5 rounded-[var(--r-sm)] border border-[var(--crit-wash)] bg-[var(--crit-wash)] px-3 py-2.5 text-sm text-[var(--crit)] duration-200"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <span>{confirmError}</span>
              </div>
            ) : null}
          </div>

          <DialogFooter className="flex-col-reverse gap-2 border-t border-[var(--line-2)] bg-[var(--surface-2)] px-5 py-3.5 min-[480px]:flex-row min-[480px]:justify-end sm:px-6">
            <button
              type="button"
              className="btn ghost w-full justify-center min-[480px]:w-auto"
              disabled={move.isPending}
              onClick={() => setOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn primary w-full justify-center min-[480px]:w-auto"
              disabled={!canConfirm}
              onClick={() => {
                setConfirmError('');
                move.mutate();
              }}
            >
              {move.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Moving…
                </>
              ) : toName ? (
                `Move to ${toName}`
              ) : (
                'Move'
              )}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default LocationField;
