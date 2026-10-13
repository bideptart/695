/* One holiday calendar for the whole company.
 *
 * Today a holiday can only be entered inside one object's business-hours dialog
 * (`src/components/custom/bussiness-hours-dialog.tsx`): capped at ten, stored as
 * a one-off date range with no recurrence, and repeated for every object that
 * needs it. A company with an IVR, three queues and forty users therefore types
 * Christmas forty-four times, and again next year. established systems keeps a holiday
 * catalogue at office level with per-country defaults and a repeat frequency;
 * other established systems keeps RRULE schedules grouped into open/closed/holiday sets. This is
 * the same idea at the level where it belongs — the company.
 *
 * This list is now read at call time. The inbound dialplan
 * (`/opt/fs-xml-api-1.2.5/dialplan_service.py`) looks the company record up on
 * every incoming call and, if today is on this list, treats the company as
 * closed - so the caller gets the number's closed-hours destination instead of
 * its normal one. Until 1 Sep 2026 it did not: the dialplan read the holiday
 * date off the keys `date`/`day`/`value`/`start`, and a stored holiday carries
 * none of them, so every holiday in the system silently missed. That is fixed in
 * `backend-patches/fs-xml-api/`.
 *
 * NOTHING ON THE SCREEN EXPLAINS THIS ANY MORE. Both notes were removed on
 * request - first the warning banner, then the pair that replaced it. So the one
 * real gap is recorded here and nowhere a customer will see it: a number pointed
 * at a menu or a queue with no closed-hours destination has nothing to divert
 * to, and rings through on a holiday like any other day. A main line pointed at
 * an auto attendant is the commonest setup there is, so this will be somebody's
 * surprise eventually. Raise it again before it is.
 *
 * Storage is the company level of the settings cascade — the reserved
 * `user_template` row named "Company Default" whose `settings` field is an
 * arbitrary JSON blob (see `src/lib/company-defaults.ts`). The calendar lives
 * under `settings.company_holidays`. The rest of `settings` and the whole of
 * `greetings` are read, kept and written back untouched, so saving a holiday
 * cannot wipe the company's business hours or voicemail rules.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Clock, Pencil, Plus, Search, Trash2, X } from 'lucide-react';

import { handleAlert } from '@/lib/utils';
/* The rules that turn "United States, 2026" into eleven dates live in their own
   modules so they can be run and checked without React - see
   `scripts/verify-holiday-presets.mjs` and tests/holiday-presets-world-test.cjs. */
import { HOLIDAY_COUNTRIES, publicHolidays } from '@/lib/holiday-presets-world';
import { useHomeCountry } from '@/lib/home-country';
/* One definition of "the company record", shared by every company-level screen.
   Two definitions of where the company rules live is how they start
   disagreeing. */
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
  type CompanyDefaultTemplate,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import {
  CrBanner,
  CrCard,
  CrEmpty,
  CrPill,
  CrSeg,
  CrSkeleton,
  CrToggle,
  sameValue,
  scrollInPanel,
  useSaveUnit,
} from './rules-kit';
import './crb-calls2.css';

/* --------------------------------------------------------------- the shape */

/* `settings.company_holidays` is versioned from day one. The per-object holiday
   shape already has two generations of data in it because it never was, and the
   business-hours dialog now has to guess which it is holding. */
export interface CompanyHoliday {
  id: string;
  title: string;
  /* Inclusive YYYY-MM-DD. A single day has from === to. */
  from: string;
  to: string;
  /* True only when the same calendar date is correct every year. Anything that
     moves — Thanksgiving, Easter, a weekend substitute day — is false, so nobody
     is told a date will hold when it will not. */
  repeats_yearly: boolean;
  /* 'preset' rows came from a country list; 'manual' rows were typed. */
  source: 'preset' | 'manual';
  country?: string;
  note?: string;
  /* Reduced opening hours on the day ('HH:MM'). Both empty = shut all day,
     which is what every holiday written before 14 Sep 2026 means. The router
     honours them (patch_holiday_hours) and so does the Right now column. */
  open_from?: string;
  open_until?: string;
}

export interface CompanyHolidayCalendar {
  version: 1;
  updated_at: string;
  items: CompanyHoliday[];
}

const SETTINGS_KEY = 'company_holidays';

const readCalendar = (settings: any): CompanyHoliday[] => {
  const raw = settings?.[SETTINGS_KEY];
  const items = Array.isArray(raw) ? raw : raw?.items;
  if (!Array.isArray(items)) return [];

  return items
    .filter((item: any) => item && typeof item === 'object')
    .map((item: any, index: number): CompanyHoliday => ({
      id: `${item.id || `holiday-${index}`}`,
      title: `${item.title || ''}`,
      from: `${item.from || ''}`,
      to: `${item.to || item.from || ''}`,
      repeats_yearly: !!item.repeats_yearly,
      source: item.source === 'preset' ? 'preset' : 'manual',
      country: item.country ? `${item.country}` : undefined,
      note: item.note ? `${item.note}` : undefined,
      open_from: item.open_from ? `${item.open_from}` : '',
      open_until: item.open_until ? `${item.open_until}` : '',
    }))
    .filter((item: CompanyHoliday) => item.title && item.from);
};

/* The bridge to what call routing actually reads today. Each object's
   business-hours dialog stores holidays in the shape `getHolidaysFormVal`
   produces, so a company holiday has to be expressible in it. Exported rather
   than used here: wiring it into the dialog means editing that dialog, which
   this change is not allowed to do. It is the whole point of the storage shape,
   so it is written down and typed now rather than guessed at later. */
/* Converting this list into rows on a line's business hours lives in
   src/lib/company-holiday-import.ts. It is not a plain field copy: every holiday
   on a line must carry an action or it fails validation, so the import has to
   resolve one from that line's closed-hours behaviour. */

/* ------------------------------------------------------------ date helpers */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* Parsed into a local-noon Date so a browser west of UTC cannot render
   2026-12-25 as the 24th. */
const isoToDate = (iso: string): Date | null => {
  const parts = `${iso}`.split('-').map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2], 12, 0, 0);
};

/* A real calendar day, compared part by part rather than through
   toISOString, which shifts by the UTC offset. */
const isRealDate = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return false;
  const date = new Date(+m[1], +m[2] - 1, +m[3]);
  return date.getFullYear() === +m[1] && date.getMonth() === +m[2] - 1 && date.getDate() === +m[3];
};

const prettyDate = (iso: string) => {
  const date = isoToDate(iso);
  if (!date) return iso || 'No date';
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
};

/* "28–31 Dec 2026", "30 Dec 2026 – 2 Jan 2027": the prototype's short form. */
const prettyRange = (item: Pick<CompanyHoliday, 'from' | 'to'>) => {
  if (!item.to || item.to === item.from) return prettyDate(item.from);
  const a = isoToDate(item.from);
  const b = isoToDate(item.to);
  if (!a || !b || a.getFullYear() !== b.getFullYear())
    return `${prettyDate(item.from)} – ${prettyDate(item.to)}`;
  if (a.getMonth() === b.getMonth())
    return `${a.getDate()}–${b.getDate()} ${MONTHS[a.getMonth()]} ${a.getFullYear()}`;
  return `${a.getDate()} ${MONTHS[a.getMonth()]} – ${b.getDate()} ${MONTHS[b.getMonth()]} ${a.getFullYear()}`;
};

/* '13:00' -> '1:00 PM' */
const t12 = (hhmm?: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return hhmm || '';
  const hour = +m[1];
  return `${hour % 12 || 12}:${m[2]} ${hour >= 12 ? 'PM' : 'AM'}`;
};

const minutesOf = (hhmm: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm || '');
  return m ? +m[1] * 60 + +m[2] : NaN;
};

const isReduced = (item: CompanyHoliday) => Boolean(item.open_from && item.open_until);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ------------------------------------------------------------------ the UI */

const makeId = () => `hol-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

interface Draft {
  id: string | null;
  title: string;
  from: string;
  to: string;
  repeats_yearly: boolean;
  /* Open with reduced hours instead of shut all day. */
  reduced: boolean;
  open_from: string;
  open_until: string;
}

const EMPTY_DRAFT: Draft = {
  id: null,
  title: '',
  from: '',
  to: '',
  repeats_yearly: true,
  reduced: false,
  open_from: '09:00',
  open_until: '13:00',
};

const YEAR_OPTIONS = (() => {
  const current = new Date().getFullYear();
  return [current, current + 1, current + 2];
})();

/* What would stop the list saving. The add/edit form already refuses these
   one holiday at a time; this catches the list as a whole. */
const listProblem = (items: CompanyHoliday[]): string | null => {
  const seen = new Set<string>();
  for (const item of items) {
    const key = `${item.title.trim().toLowerCase()}|${item.from}`;
    if (!item.title.trim()) return 'Every holiday needs a name.';
    if (seen.has(key))
      return `Two holidays are both called “${item.title}” on ${prettyDate(item.from)}.`;
    if (item.to && item.to < item.from) return `“${item.title}” ends before it starts.`;
    seen.add(key);
  }
  return null;
};

/* --------------------------------------------------------- add / edit form */

type DraftErrors = Partial<Record<'title' | 'from' | 'to' | 'time', string>>;

const HolidayDialog = ({
  initial,
  items,
  onSubmit,
  onClose,
}: {
  /* null: closed. */
  initial: Draft | null;
  items: CompanyHoliday[];
  onSubmit: (draft: Draft) => void;
  onClose: () => void;
}) => {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [askDiscard, setAskDiscard] = useState(false);

  useEffect(() => {
    if (initial) {
      setDraft(initial);
      setErrors({});
      setAskDiscard(false);
    }
  }, [initial]);

  const set = (patch: Partial<Draft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      Object.keys(patch).forEach((key) => {
        if (key === 'title') delete next.title;
        if (key === 'from') delete next.from;
        if (key === 'to') delete next.to;
        if (key === 'open_from' || key === 'open_until' || key === 'reduced') delete next.time;
      });
      return next;
    });
    setAskDiscard(false);
  };

  const changed = !!initial && !sameValue(draft, initial);
  const tryClose = () => (changed && !askDiscard ? setAskDiscard(true) : onClose());

  const submit = () => {
    const next: DraftErrors = {};
    const title = draft.title.trim();
    if (!title) next.title = 'Enter a name for the holiday.';
    if (!draft.from) next.from = 'Pick the first day.';
    else if (!isRealDate(draft.from)) next.from = 'That is not a valid date.';
    const to = draft.to || draft.from;
    if (draft.to && !isRealDate(draft.to)) next.to = 'That is not a valid date.';
    else if (draft.from && isRealDate(draft.from) && to < draft.from)
      next.to = 'The last day cannot be before the first day.';
    if (
      !next.title &&
      !next.from &&
      items.some(
        (item) =>
          item.id !== draft.id &&
          item.title.trim().toLowerCase() === title.toLowerCase() &&
          item.from === draft.from,
      )
    )
      next.title = 'There is already a holiday with this name on that day.';
    if (draft.reduced) {
      const opens = minutesOf(draft.open_from);
      const closes = minutesOf(draft.open_until);
      if (Number.isNaN(opens) || Number.isNaN(closes))
        next.time = 'Set when you open and when you close.';
      else if (closes <= opens) next.time = 'Closing time must be later than opening time.';
    }
    setErrors(next);
    if (Object.keys(next).length) {
      const first = next.title
        ? 'hf-name'
        : next.from
          ? 'hf-from'
          : next.to
            ? 'hf-to'
            : 'hf-closes';
      document.getElementById(first)?.focus();
      return;
    }
    onSubmit({ ...draft, title, to });
  };

  const editing = !!initial?.id;

  return (
    <DialogPrimitive.Root open={!!initial} onOpenChange={(o) => !o && tryClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[99] bg-[#0f172a73]" />
        <DialogPrimitive.Content
          className="mcm-dialog crb-hdlg fixed top-1/2 left-1/2 z-[100] flex max-h-[calc(100dvh-32px)] w-[560px] max-w-[calc(100%-32px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[10px] bg-[var(--surface)] shadow-[var(--shadow-lg)]"
          aria-describedby="crb-hdlg-desc"
          /* A stray click on the backdrop must not throw away what was typed. */
          onInteractOutside={(e) => e.preventDefault()}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            document.getElementById('hf-name')?.focus();
          }}
        >
          <header className="cr-ov-head">
            <div>
              <DialogPrimitive.Title className="cr-ov-title">
                {editing ? 'Edit holiday' : 'New holiday'}
              </DialogPrimitive.Title>
              <p className="cr-ov-desc" id="crb-hdlg-desc">
                {editing
                  ? 'Change the details, then save.'
                  : 'A day (or run of days) your company is closed.'}
              </p>
            </div>
            <button type="button" className="cr-btn ghost sq" aria-label="Close" onClick={tryClose}>
              <X size={16} aria-hidden />
            </button>
          </header>
          <form
            className="cr-ov-body crb-hform"
            aria-label={editing ? 'Edit holiday' : 'New holiday'}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className="crb-hf-grid">
              <div className={errors.title ? 'cr-fld crb-hf-name has-error' : 'cr-fld crb-hf-name'}>
                <label className="cr-fld-l" htmlFor="hf-name">
                  Name <span className="cr-req">*</span>
                </label>
                <input
                  id="hf-name"
                  className="cr-inp"
                  maxLength={60}
                  placeholder="e.g. Christmas Day"
                  value={draft.title}
                  aria-invalid={!!errors.title || undefined}
                  onChange={(event) => set({ title: event.target.value })}
                />
                {errors.title ? (
                  <div className="cr-fld-e" role="alert">
                    {errors.title}
                  </div>
                ) : null}
              </div>
              <div className="cr-fld">
                <label className="cr-fld-l" htmlFor="hf-from">
                  First day <span className="cr-req">*</span>
                </label>
                <input
                  id="hf-from"
                  type="date"
                  className="cr-inp"
                  value={draft.from}
                  aria-invalid={!!errors.from || undefined}
                  onChange={(event) => {
                    const iso = event.target.value;
                    /* A one-day holiday is the common case, so the last day
                       follows the first until it is set apart. */
                    set({ from: iso, ...(draft.to && draft.to < iso ? { to: '' } : {}) });
                  }}
                />
                {errors.from ? (
                  <div className="cr-fld-e" role="alert">
                    {errors.from}
                  </div>
                ) : null}
              </div>
              <div className="cr-fld">
                <label className="cr-fld-l" htmlFor="hf-to">
                  Last day <span className="cr-mut">(optional)</span>
                </label>
                <input
                  id="hf-to"
                  type="date"
                  className="cr-inp"
                  min={draft.from || undefined}
                  value={draft.to}
                  aria-invalid={!!errors.to || undefined}
                  onChange={(event) => set({ to: event.target.value })}
                />
                {errors.to ? (
                  <div className="cr-fld-e" role="alert">
                    {errors.to}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="crb-hf-opts">
              <div className="crb-hf-tile">
                <div className="crb-hf-tile-top">
                  <div>
                    <div className="crb-hf-tile-t">How often</div>
                    <div className="crb-hf-tile-d">
                      Once: this date only. Every year: applies again on the same date each year.
                    </div>
                  </div>
                  <CrSeg
                    pill
                    label="How often this holiday applies"
                    value={draft.repeats_yearly ? 'every' : 'once'}
                    options={[
                      { value: 'once', label: 'Once' },
                      { value: 'every', label: 'Every year' },
                    ]}
                    onChange={(v) => set({ repeats_yearly: v === 'every' })}
                  />
                </div>
              </div>
              <div className={draft.reduced ? 'crb-hf-tile on' : 'crb-hf-tile'}>
                <div className="crb-hf-tile-top">
                  <div>
                    <div className="crb-hf-tile-t" id="hf-reduced-t">
                      Open with reduced hours
                    </div>
                    <div className="crb-hf-tile-d">
                      Open for part of the day instead of shutting all day.
                    </div>
                  </div>
                  <CrToggle
                    labelledby="hf-reduced-t"
                    checked={draft.reduced}
                    onChange={(checked) => set({ reduced: checked })}
                  />
                </div>
                {draft.reduced ? (
                  <div className="crb-hf-times">
                    <div className="cr-fld">
                      <label className="cr-fld-l" htmlFor="hf-opens">
                        Opens at
                      </label>
                      <input
                        id="hf-opens"
                        type="time"
                        className="cr-inp"
                        value={draft.open_from}
                        onChange={(event) => set({ open_from: event.target.value })}
                      />
                    </div>
                    <div className="cr-fld">
                      <label className="cr-fld-l" htmlFor="hf-closes">
                        Closes at
                      </label>
                      <input
                        id="hf-closes"
                        type="time"
                        className="cr-inp"
                        value={draft.open_until}
                        aria-invalid={!!errors.time || undefined}
                        onChange={(event) => set({ open_until: event.target.value })}
                      />
                    </div>
                    {errors.time ? (
                      <div className="cr-fld-e crb-hf-terr" role="alert">
                        {errors.time}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>

            <p className="cr-fld-h">
              Leave the last day empty for a single-day holiday. Choose “Once” for anything that
              moves — Thanksgiving, Easter, Diwali, Eid — and add next year’s date when you know it.
            </p>
            {/* Lets Enter submit from any field. */}
            <button type="submit" hidden tabIndex={-1} aria-hidden="true" />
          </form>
          <footer className={askDiscard ? 'cr-ov-foot split' : 'cr-ov-foot'}>
            {askDiscard ? (
              <>
                <span className="crb-hf-ask" role="status">
                  Discard this holiday? What you entered has not been added.
                </span>
                <span className="crb-acts">
                  <button type="button" className="cr-btn" onClick={() => setAskDiscard(false)}>
                    Keep editing
                  </button>
                  <button type="button" className="cr-btn danger" onClick={onClose}>
                    Discard
                  </button>
                </span>
              </>
            ) : (
              <>
                <button type="button" className="cr-btn" onClick={tryClose}>
                  Cancel
                </button>
                <button type="button" className="cr-btn primary" onClick={submit}>
                  {editing ? 'Save changes' : 'Add holiday'}
                </button>
              </>
            )}
          </footer>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
};

/* ------------------------------------------------------------- the screen */

const CompanyHolidays = ({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void }) => {
  const queryClient = useQueryClient();
  const { homeCountry } = useHomeCountry();

  const { data, isLoading, isError } = useQuery<CompanyDefaultTemplate | null>({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
    staleTime: 5 * 60 * 1000,
  });

  const [items, setItems] = useState<CompanyHoliday[]>([]);
  /* What the list is compared with: what was loaded, and what was sent from
     the moment a save succeeds, so the header settles without waiting for the
     re-read. */
  const [baseline, setBaseline] = useState<CompanyHoliday[]>([]);
  const [dialogDraft, setDialogDraft] = useState<Draft | null>(null);
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState('');
  const [year, setYear] = useState(YEAR_OPTIONS[0]);
  const listRef = useRef<HTMLDivElement | null>(null);

  const dirty = !sameValue(items, baseline);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  /* Re-seeded from the server only while there is nothing unsaved, so a refetch
     landing mid-edit cannot throw away typing. */
  useEffect(() => {
    if (dirtyRef.current) return;
    const loaded = readCalendar(data?.settings);
    setItems(loaded);
    setBaseline(loaded);
  }, [data]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  /* Starts on the company's own country when there is a list for it. */
  useEffect(() => {
    if (!country && homeCountry && HOLIDAY_COUNTRIES.some((c) => c.code === homeCountry)) {
      setCountry(homeCountry);
    }
  }, [homeCountry, country]);

  const selectedCountry = HOLIDAY_COUNTRIES.find((c) => c.code === country) || null;

  /* A year re-added, or added twice, must not double up. */
  const fresh = useMemo(() => {
    if (!country) return null;
    const list = publicHolidays(country, year);
    if (!list) return null;
    const existing = new Set(items.map((item) => `${item.title.toLowerCase()}|${item.from}`));
    return list.filter((entry) => !existing.has(`${entry.title.toLowerCase()}|${entry.iso}`));
  }, [country, year, items]);

  /* Scrolls to what was just added and flashes it - it always lands at the
     bottom of a list that may be long. */
  const reveal = (ids: string[]) => {
    window.setTimeout(() => {
      const rows = ids
        .map((id) => listRef.current?.querySelector<HTMLElement>(`[data-id="${id}"]`))
        .filter((row): row is HTMLElement => !!row);
      if (!rows.length) return;
      scrollInPanel(rows[rows.length - 1], { block: 'nearest' });
      rows.forEach((row) => {
        row.classList.add('flash');
        window.setTimeout(() => row.classList.remove('flash'), 1800);
      });
    }, 60);
  };

  const addPreset = () => {
    if (!selectedCountry || !fresh?.length) return;
    const additions: CompanyHoliday[] = fresh.map((entry) => ({
      id: makeId(),
      title: entry.title,
      from: entry.iso,
      to: entry.iso,
      repeats_yearly: entry.repeats_yearly,
      source: 'preset' as const,
      country: selectedCountry.code,
      note: entry.note,
    }));
    setItems((previous) => [...previous, ...additions]);
    setQuery('');
    reveal(additions.map((item) => item.id));
    handleAlert({
      text: `Added ${plural(additions.length, 'public holiday')} for ${selectedCountry.label} ${year}. Not saved yet.`,
      type: 'success',
    });
  };

  const commitDraft = (draft: Draft) => {
    const open_from = draft.reduced ? draft.open_from : '';
    const open_until = draft.reduced ? draft.open_until : '';
    if (draft.id) {
      setItems((previous) =>
        previous.map((item) =>
          item.id === draft.id
            ? {
                ...item,
                title: draft.title,
                from: draft.from,
                to: draft.to,
                repeats_yearly: draft.repeats_yearly,
                open_from,
                open_until,
              }
            : item,
        ),
      );
    } else {
      const id = makeId();
      setItems((previous) => [
        ...previous,
        {
          id,
          title: draft.title,
          from: draft.from,
          to: draft.to,
          open_from,
          open_until,
          repeats_yearly: draft.repeats_yearly,
          source: 'manual' as const,
        },
      ]);
      setQuery('');
      reveal([id]);
    }
    setDialogDraft(null);
  };

  const openEdit = (item: CompanyHoliday) =>
    setDialogDraft({
      id: item.id,
      title: item.title,
      from: item.from,
      /* Shown empty for a one-day holiday, so moving its first day moves it. */
      to: item.to === item.from ? '' : item.to,
      repeats_yearly: item.repeats_yearly,
      reduced: isReduced(item),
      open_from: item.open_from || '09:00',
      open_until: item.open_until || '13:00',
    });

  const removeItem = (id: string) =>
    setItems((previous) => previous.filter((item) => item.id !== id));

  const setRepeat = (id: string, repeats: boolean) =>
    setItems((previous) =>
      previous.map((item) =>
        item.id === id ? { ...item, repeats_yearly: repeats, note: undefined } : item,
      ),
    );

  const { mutateAsync: save, isPending } = useMutation({
    mutationFn: (list: CompanyHoliday[]) => {
      const calendar: CompanyHolidayCalendar = {
        version: 1,
        updated_at: new Date().toISOString(),
        items: list,
      };
      /* Everything else in the company record is carried through untouched.
         `settings` here is the whole blob, not just this key. */
      return saveCompanyDefaults({
        uuid: data?.uuid,
        settings: { ...(data?.settings || {}), [SETTINGS_KEY]: calendar },
        greetings: data?.greetings || {},
        only: [SETTINGS_KEY],
      });
    },
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.data?.message || 'Company holidays saved.',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
    },
    onError: () => {
      handleAlert({ text: 'Could not save the holidays. Nothing was changed.', type: 'error' });
    },
  });

  /* Saving is refused while the record is still loading, already saving, or -
     the one that loses data - failed to load. A failed read leaves `items`
     empty, which reads exactly like a company that has no holidays; adding one
     and saving would write a calendar of one over the year the company
     already had. `only` does not help - the key being erased is this screen's
     own. */
  const gate = companySaveGate({ loading: isLoading, loadFailed: isError, saving: isPending });

  const baselineById = useMemo(() => new Map(baseline.map((item) => [item.id, item])), [baseline]);

  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). */
  useSaveUnit({
    id: 'company-holidays',
    label: 'Company holidays',
    anchor: 'holidays',
    dirty,
    saving: isPending,
    blockedReason: gate.canSave || isPending ? null : gate.reason,
    invalid: dirty ? listProblem(items) : null,
    save: async () => {
      if (!gate.canSave) return false;
      const sent = items;
      try {
        await save(sent);
      } catch {
        return false;
      }
      setBaseline(sent);
      return true;
    },
    discard: () => {
      setItems(baseline);
      setDialogDraft(null);
    },
    changes: () => {
      const ids = new Set(items.map((item) => item.id));
      const out = [];
      for (const item of items) {
        const before = baselineById.get(item.id);
        if (!before)
          out.push({
            label: item.title,
            from: 'Not on the list',
            to: prettyRange(item),
            anchor: 'holidays',
          });
        else if (!sameValue(before, item))
          out.push({
            label: item.title,
            from: `${prettyRange(before)}, ${before.repeats_yearly ? 'every year' : 'once'}`,
            to: `${prettyRange(item)}, ${item.repeats_yearly ? 'every year' : 'once'}`,
            anchor: 'holidays',
          });
      }
      for (const item of baseline)
        if (!ids.has(item.id))
          out.push({
            label: item.title,
            from: prettyRange(item),
            to: 'Removed',
            anchor: 'holidays',
          });
      return out;
    },
  });

  const needle = query.trim().toLowerCase();
  const rows = needle
    ? items.filter((item) => `${item.title} ${prettyRange(item)}`.toLowerCase().includes(needle))
    : items;

  const importLabel = !country
    ? 'Add holidays'
    : !fresh
      ? 'No list yet'
      : fresh.length
        ? `Add ${plural(fresh.length, 'holiday')}`
        : 'Already added';

  return (
    <>
      <CrCard
        title="Add a country’s public holidays"
        desc="Fixed dates, moving ones (like Thanksgiving or Easter) and weekend shifts are worked out for the year you pick."
      >
        <div className="crb-hol-add">
          <div className="cr-fld">
            <label className="cr-fld-l" htmlFor="hol-country">
              Country
            </label>
            <select
              id="hol-country"
              className="cr-sel"
              aria-label="Holiday country"
              value={country}
              onChange={(event) => setCountry(event.target.value)}
            >
              <option value="">Select a country…</option>
              {HOLIDAY_COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="cr-fld crb-hol-year">
            <label className="cr-fld-l" htmlFor="hol-year">
              Year
            </label>
            <select
              id="hol-year"
              className="cr-sel"
              aria-label="Holiday year"
              value={year}
              onChange={(event) => setYear(Number(event.target.value))}
            >
              {YEAR_OPTIONS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="cr-btn primary"
            onClick={addPreset}
            disabled={!fresh?.length || isLoading || isError}
          >
            <Plus size={14} aria-hidden />
            {importLabel}
          </button>
        </div>
        <p className="crb-hol-cnote" aria-live="polite">
          {selectedCountry ? (
            <>
              <b>{selectedCountry.label}: </b>
              {selectedCountry.scope}
            </>
          ) : (
            'Choose a country to see which public holidays are included.'
          )}
        </p>
      </CrCard>

      <CrCard
        id="holidays"
        title="Company holidays"
        desc="Days your company is closed."
        center={
          items.length ? (
            <label className="cr-tb-s crb-hol-search">
              <Search size={14} aria-hidden />
              <input
                type="search"
                placeholder="Search holidays…"
                aria-label="Search holidays"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
          ) : undefined
        }
        actions={
          <>
            <span className="cr-mut crb-hol-count">{plural(items.length, 'holiday')}</span>
            <button
              type="button"
              className="cr-btn sm"
              onClick={() => setDialogDraft({ ...EMPTY_DRAFT })}
              disabled={isLoading || isError}
            >
              <Plus size={14} aria-hidden />
              Add holiday
            </button>
          </>
        }
      >
        <div className="crb-hol-list" ref={listRef}>
          {isLoading ? (
            <CrSkeleton lines={4} />
          ) : isError ? (
            /* Said outright. An empty list after a failed read looks exactly
               like a company with no holidays, which invites somebody to type
               the year in again and save a calendar of one over the real one. */
            <CrEmpty
              icon={<CalendarDays size={20} />}
              title="Your holidays could not be loaded"
              body="The list is empty because nothing could be read, not because you have no holidays. Nothing has been changed or lost, and saving is switched off until they load. Reload the page."
            />
          ) : !items.length ? (
            <CrEmpty
              icon={<CalendarDays size={20} />}
              title="No company holidays yet"
              body="Holidays are days your company is closed; calls follow the closed-hours behaviour on those days."
              why="Nothing has been added. Add a country’s public holidays above, or add one by hand."
              actions={
                <button
                  type="button"
                  className="cr-btn primary"
                  onClick={() => setDialogDraft({ ...EMPTY_DRAFT })}
                >
                  <Plus size={14} aria-hidden />
                  Add holiday
                </button>
              }
            />
          ) : !rows.length ? (
            <CrEmpty
              icon={<Search size={20} />}
              title="No holidays match"
              body="Try a different search."
            />
          ) : (
            rows.map((item) => {
              const before = baselineById.get(item.id);
              return (
                <div
                  key={item.id}
                  data-id={item.id}
                  className={dialogDraft?.id === item.id ? 'crb-hol editing' : 'crb-hol'}
                >
                  <div className="crb-hol-l">
                    <div className="crb-hol-n">
                      <span>{item.title}</span>
                      {!before ? (
                        <CrPill tone="info">New</CrPill>
                      ) : !sameValue(before, item) ? (
                        <CrPill tone="warn">Edited</CrPill>
                      ) : null}
                    </div>
                    <div className="crb-hol-d">
                      {prettyRange(item)}
                      <span className="crb-hol-sep" aria-hidden>
                        {' · '}
                      </span>
                      {isReduced(item) ? (
                        <span className="crb-hol-h part">
                          <Clock size={12} aria-hidden />
                          Open {t12(item.open_from)} – {t12(item.open_until)}
                        </span>
                      ) : (
                        <span className="crb-hol-h">Shut all day</span>
                      )}
                    </div>
                    {item.note ? <div className="crb-hol-note">{item.note}</div> : null}
                  </div>
                  <div className="crb-hol-r">
                    <CrSeg
                      pill
                      label={`How often ${item.title} applies`}
                      value={item.repeats_yearly ? 'every' : 'once'}
                      options={[
                        { value: 'once', label: 'Once' },
                        { value: 'every', label: 'Every year' },
                      ]}
                      onChange={(v) => setRepeat(item.id, v === 'every')}
                    />
                    <button
                      type="button"
                      className="cr-btn ghost sq"
                      aria-label={`Edit ${item.title}`}
                      title="Edit"
                      onClick={() => openEdit(item)}
                    >
                      <Pencil size={15} aria-hidden />
                    </button>
                    <button
                      type="button"
                      className="cr-btn ghost sq crb-del"
                      aria-label={`Remove ${item.title}`}
                      title="Remove"
                      onClick={() => removeItem(item.id)}
                    >
                      <Trash2 size={15} aria-hidden />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
        {dirty && listProblem(items) ? (
          <CrBanner tone="danger" compact title="Fix this before saving">
            {listProblem(items)}
          </CrBanner>
        ) : null}
      </CrCard>

      <HolidayDialog
        initial={dialogDraft}
        items={items}
        onSubmit={commitDraft}
        onClose={() => setDialogDraft(null)}
      />
    </>
  );
};

export default CompanyHolidays;
